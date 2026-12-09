/**
 * DataSci Ocean — Fake LLM for the site-wide AI assistant (env.LLM_PROVIDER = "fake").
 *
 * A deterministic stand-in that speaks the real pi-ai stream protocol (it is a pi-agent-core `streamFn`), so the
 * whole Agent Loop — tool calls, tool execution, multi-round turns, SSE status / sources / delta — runs end to end
 * without any API key. It reads the transcript like a model would:
 *
 *   intent (from the last user message + <page_context> in the system prompt)      tool plan
 *   ---------------------------------------------------------------------------    ---------------------------------
 *   live news / weather / stock / "search the web"                                 none: honest "no internet access"
 *   "this post / this section / summarise"  (page_context.slug present)            fetch_article(slug, section_heading?)
 *   "later sections / outline / table of contents" (slug present)                  get_article_outline, then
 *                                                                                    fetch_article(section_heading) (2 rounds)
 *   "where does this post mention X" (slug present)                                grep_article(slug, X)
 *   "recommend my next post / my progress"                                         get_reader_progress + list_roadmaps,
 *                                                                                    then get_roadmap  (2 rounds)
 *   "related topics / tags / knowledge graph"                                      explore_knowledge_graph(tag?)
 *   "learning path / roadmap / where to start"                                     list_roadmaps | get_roadmap(active)
 *   anything else                                                                  search_articles(query)
 *   "[loop-test]" (tests only)                                                     search_articles every round, never
 *                                                                                    answers -> exercises the 10-round cap
 *   "what did you just do / 你剛剛做了什麼" (v4.2)                                   none: lists the tool calls (name +
 *                                                                                    arguments) found in earlier turns of
 *                                                                                    the history, + <compacted_memory>
 *   system prompt with <compaction_request> (v4.2 summariser)                      none: deterministic bullet summary
 *                                                                                    of the transcript it was given
 *
 * Every model call reports a usage estimate (input ~ transcript chars / 4, output ~ text chars / 4), like a real
 * provider, so the Weekly Credit accounting in src/chat.js is exercised end to end.
 *
 * After the tools ran, it writes a grounded answer from the real tool results (titles, snippets, site links),
 * streamed in small text deltas. Optional env.FAKE_LLM_DELAY_MS (max 200) adds a short "thinking" pause per model call
 * and between deltas, for demos / screenshots / E2E.
 */
import { getSystemMessageText } from '@earendil-works/pi-ai';
import { createAssistantWriter, contentToText, toolCallId } from './assistant-stream.js';

export const FAKE_MODEL = { id: 'fake-agent-1', name: 'Fake Agent', api: 'fake', provider: 'fake', baseUrl: 'http://localhost:0', reasoning: false, input: ['text'] };

const RE = {
  web: /(最新消息|最新新聞|新聞|即時|天氣|下雨|股價|股市|匯率|上網查|聯網|網路上|google 一下|搜尋網路|上網搜尋|latest news|breaking news|news today|weather|stock price|exchange rate|search the web|browse the web|look it up online|on the internet)/i,
  loop: /\[loop-test\]/i,
  recap: /(剛剛做了什麼|剛才做了什麼|剛剛查了(什麼|哪些)|你查了哪些|用了哪些工具|what did you (just )?do|what (have you|did you) (just )?(look(ed)? up|check(ed)?|read)|which tools did you use)/i,
  outline: /(後半段|後面的?章節|最後一節|大綱|目錄|有哪些章節|outline|table of contents|later sections?|second half|last section)/i,
  grep: /(哪裡提到|在哪裡提到|在哪一段提到|提到.{1,30}的地方|where does (it|this post|the post) (say|mention)|find .{1,30} in this post)/i,
  next: /(下一篇|下一站|接下來(要|該)?讀|推薦.{0,6}(讀|文章)|讀到哪|我的進度|閱讀進度|next (post|read|article)|what should i read|recommend.{0,20}(read|next)|my (reading )?progress)/i,
  thisPost: /(這篇|本文|這段|這一節|這個章節|這部分|this (post|article|section|part)|summari[sz]e|重點|總結|摘要|tl;?dr|在講什麼|講了什麼)/i,
  section: /(這段|這一節|這個章節|這部分|this (section|part))/i,
  graph: /(相關主題|相關標籤|標籤|知識圖譜|延伸主題|related (topics|tags)|knowledge graph|\btags?\b)/i,
  roadmap: /(學習路線|學習地圖|路線|從哪(裡)?開始|roadmap|learning path|where (do|should) i start)/i,
};

function parsePageContext(messages) {
  const sys = messages.find((m) => m.role === 'system');
  const text = sys ? getSystemMessageText(sys) : '';
  const block = (text.match(/<page_context>([\s\S]*?)<\/page_context>/) || [])[1] || '';
  const pc = {};
  block.split('\n').forEach((line) => {
    const m = line.match(/^(\w+):\s*(.*)$/);
    if (m) pc[m[1]] = m[2].trim();
  });
  const rs = (text.match(/<reader_state>([\s\S]*?)<\/reader_state>/) || [])[1] || '';
  pc.signed_in = /signed_in: true/.test(rs);
  pc.compacted_memory = ((text.match(/<compacted_memory>([\s\S]*?)<\/compacted_memory>/) || [])[1] || '').trim();
  pc.compaction_request = text.includes('<compaction_request>');
  return pc;
}

/** Turn state since the last user message: the question, tool rounds already made and their parsed results. */
function readTurn(messages) {
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') { lastUser = i; break; }
  const question = lastUser >= 0 ? contentToText(messages[lastUser].content) : '';
  const after = messages.slice(lastUser + 1);
  const rounds = after.filter((m) => m.role === 'assistant' && m.content.some((c) => c.type === 'toolCall')).length;
  const results = {};
  let blocked = false;
  for (const m of after) {
    if (m.role !== 'toolResult') continue;
    const txt = contentToText(m.content);
    if (m.isError) { if (/TOOL_BUDGET/.test(txt)) blocked = true; continue; }
    try { results[m.toolName] = JSON.parse(txt); } catch (_) { /* not JSON */ }
  }
  return { question, rounds, results, blocked };
}

function intentOf(question, pc) {
  if (RE.loop.test(question)) return 'loop';
  if (RE.recap.test(question)) return 'recap';
  if (RE.web.test(question)) return 'web';
  if (RE.next.test(question)) return 'next';
  if (RE.grep.test(question) && pc.slug) return 'grep';
  if (RE.outline.test(question) && pc.slug) return 'outline';
  if (RE.thisPost.test(question) && pc.slug) return 'thisPost';
  if (RE.graph.test(question)) return 'graph';
  if (RE.roadmap.test(question)) return 'roadmap';
  return 'search';
}

/** Tool calls for this round, or null when it is time to answer. */
function planTools(intent, turn, pc) {
  const { question, rounds, results } = turn;
  const call = (name, args = {}) => ({ id: toolCallId('fake'), name, arguments: args });
  switch (intent) {
    case 'loop':
      return [call('search_articles', { query: question.replace(RE.loop, '').trim() || 'agent' })];
    case 'web':
    case 'recap':
      return null;
    case 'grep':
      if (rounds === 0) return [call('grep_article', { slug: pc.slug, query: grepTerm(question) })];
      return null;
    case 'outline':
      if (rounds === 0) return [call('get_article_outline', { slug: pc.slug })];
      if (rounds === 1 && results.get_article_outline && Array.isArray(results.get_article_outline.outline) && results.get_article_outline.outline.length) {
        const heads = results.get_article_outline.outline.filter((h) => h.level === 2);
        const pick = (heads.length ? heads : results.get_article_outline.outline).slice(-1)[0];
        return [call('fetch_article', { slug: pc.slug, section_heading: pick.heading })];
      }
      return null;
    case 'thisPost':
      if (rounds === 0) {
        const args = { slug: pc.slug };
        if (RE.section.test(question) && pc.active_heading) args.section_heading = pc.active_heading;
        return [call('fetch_article', args)];
      }
      return null;
    case 'next':
      if (rounds === 0) {
        return [call('get_reader_progress', {}), pc.active_roadmap ? call('get_roadmap', { roadmap_id: pc.active_roadmap }) : call('list_roadmaps')];
      }
      if (rounds === 1 && !results.get_roadmap && results.list_roadmaps && Array.isArray(results.list_roadmaps.tracks)) {
        const tracks = results.list_roadmaps.tracks;
        const words = `${pc.title || ''} ${question}`.toLowerCase();
        const pick = tracks.find((t) => t.title && words && t.title.toLowerCase().split(/[\s、與&,]+/).some((w) => w.length >= 2 && words.includes(w))) || tracks[0];
        return pick ? [call('get_roadmap', { roadmap_id: pick.id })] : null;
      }
      return null;
    case 'graph':
      if (rounds === 0) {
        const quoted = (question.match(/[「"']([^」"']{2,40})[」"']/) || [])[1];
        const tag = quoted || pc.selected_tag || '';
        return [call('explore_knowledge_graph', tag ? { tag } : {})];
      }
      return null;
    case 'roadmap':
      if (rounds === 0) return [pc.active_roadmap ? call('get_roadmap', { roadmap_id: pc.active_roadmap }) : call('list_roadmaps')];
      return null;
    default:
      if (rounds === 0) return [call('search_articles', { query: question.slice(0, 200), ...(pc.lang ? { lang: pc.lang } : {}) })];
      return null;
  }
}

/** The term to grep for: a quoted phrase, else the longest Latin word / CJK run that is not question phrasing. */
function grepTerm(question) {
  const quoted = (question.match(/[「"'“]([^」"'”]{1,40})[」"'”]/) || [])[1];
  if (quoted) return quoted.trim();
  const words = (question.replace(RE.grep, ' ').match(/[A-Za-z][A-Za-z0-9._-]{1,40}|[\u4e00-\u9fff]{2,12}/g) || [])
    .filter((w) => !/^(where|does|this|post|mention|say|find|the|it)$/i.test(w));
  return (words.sort((a, b) => b.length - a.length)[0] || question).slice(0, 60);
}

function link(title, url) {
  return `[${String(title || url).replace(/[[\]]/g, '')}](${url})`;
}

function firstParagraphs(md, max = 3) {
  return md.split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(#|!\[|\{\{|<|```|\||>)/.test(l) && l.length > 30)
    .slice(0, max)
    .map((l) => l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1'));
}

function headingsOf(md, max = 5) {
  return (md.match(/^##\s+.+$/gm) || []).slice(0, max).map((h) => h.replace(/^##\s+/, '').trim());
}

/** Tool calls (name + arguments) the history shows before the current question, oldest first. */
function earlierToolCalls(messages) {
  let lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') { lastUser = i; break; }
  const out = [];
  messages.slice(0, Math.max(0, lastUser)).forEach((m) => {
    if (m.role === 'assistant' && Array.isArray(m.content)) {
      m.content.forEach((c) => { if (c.type === 'toolCall') out.push(`${c.name}(${JSON.stringify(c.arguments || {})})`); });
    }
  });
  return out;
}

function recapAnswer(messages, pc, zh) {
  const calls = earlierToolCalls(messages);
  const lines = [];
  if (calls.length) {
    lines.push(zh ? `在這段對話裡我先前呼叫了 ${calls.length} 次工具：` : `Earlier in this conversation I made ${calls.length} tool call(s):`);
    calls.slice(-8).forEach((c) => lines.push(`- \`${c.slice(0, 160)}\``));
  }
  if (pc.compacted_memory) lines.push('', zh ? `更早的對話摘要：${pc.compacted_memory.slice(0, 200)}` : `Summary of earlier turns: ${pc.compacted_memory.slice(0, 200)}`);
  if (!lines.length) return zh ? '這是我們這段對話的第一個問題，我還沒有查過任何資料。' : 'This is the first question of our conversation; I have not looked anything up yet.';
  return lines.join('\n');
}

/** Deterministic summary for a <compaction_request> (the transcript is the user message). */
function compactionAnswer(messages) {
  const user = messages.find((m) => m.role === 'user');
  const text = user ? contentToText(user.content) : '';
  const keep = text.split('\n').filter((l) => /^(Reader|Tool call|\[Earlier memory\])/.test(l) || /^- /.test(l)).map((l) => l.slice(0, 160));
  return ['Compacted memory (fake):', ...keep.slice(0, 24).map((l) => (l.startsWith('- ') ? l : `- ${l}`))].join('\n');
}

/** Grounded answer text from the tool results. */
export function composeAnswer(intent, turn, pc, zh) {
  const r = turn.results;
  if (turn.blocked) {
    return zh ? '我已經查了好幾輪資料，先整理到這裡：建議換個更具體的關鍵字再問我一次。' : 'I have already looked this up several times; please try a more specific question.';
  }
  if (intent === 'web') {
    return zh
      ? '抱歉，我**沒有聯網搜尋能力**，無法查詢即時新聞、天氣、股價或網路上的最新消息，也不想憑印象亂猜。\n\n建議直接查看可靠的新聞或官方網站。如果你想了解相關的 AI 觀念，我可以幫你在 DataSci Ocean 站內找文章。'
      : 'Sorry, I **have no internet or web search access**, so I cannot check live news, weather, stock prices or anything recent, and I would rather not guess.\n\nPlease check a reliable news source or the official website. If you want the AI concepts behind it, I can search DataSci Ocean for you.';
  }
  if (intent === 'grep') {
    const g = r.grep_article;
    if (!g || g.error) return zh ? '我暫時讀不到這篇文章的內容，請稍後再試。' : 'I could not read this post right now; please try again later.';
    if (!g.count) return zh ? `這篇文章裡沒有找到「${g.query}」。` : `This post does not mention "${g.query}".`;
    const lines = [zh ? `${link(g.title, g.url)} 有 ${g.total_hits} 處提到「${g.query}」：` : `${link(g.title, g.url)} mentions "${g.query}" ${g.total_hits} time(s):`];
    g.matches.slice(0, 3).forEach((m) => {
      const line = m.snippet.split('\n').find((l) => l.toLowerCase().includes(String(g.query).toLowerCase().split(' ')[0])) || m.snippet.split('\n')[0];
      lines.push(`- ${m.heading ? `**${m.heading}**${zh ? '：' : ': '}` : ''}${line.replace(/^#+\s*/, '').slice(0, 140)}`);
    });
    return lines.join('\n');
  }
  if (intent === 'outline') {
    const o = r.get_article_outline;
    const a = r.fetch_article;
    if (!o || o.error) return zh ? '我暫時讀不到這篇文章的大綱，請稍後再試。' : 'I could not read the outline of this post right now.';
    const lines = [zh ? `${link(o.title, o.url)} 共 ${o.outline.length} 個章節：${o.outline.filter((h) => h.level === 2).map((h) => h.heading).join(' → ')}` : `${link(o.title, o.url)} has ${o.outline.length} sections: ${o.outline.filter((h) => h.level === 2).map((h) => h.heading).join(' → ')}`];
    if (a && !a.error && a.section) {
      lines.push('', zh ? `最後一節「${a.section}」的重點：` : `Key points of the last section "${a.section}":`);
      firstParagraphs(a.content, 2).forEach((p) => lines.push(`- ${p.replace(/\*\*/g, '').slice(0, 160)}`));
    }
    return lines.join('\n');
  }
  if (intent === 'thisPost') {
    const a = r.fetch_article;
    if (!a || a.error) return zh ? '我暫時讀不到這篇文章的內容，請稍後再試。' : 'I could not read this post right now; please try again later.';
    const paras = firstParagraphs(a.content);
    const heads = headingsOf(a.content);
    const lines = [];
    if (a.section) lines.push(zh ? `「${a.section}」這段的重點：` : `Key points of "${a.section}":`);
    else lines.push(zh ? `${link(a.title, a.url)} 的重點整理：` : `Key points of ${link(a.title, a.url)}:`);
    paras.forEach((p) => lines.push(`- ${p.replace(/\*\*/g, '').slice(0, 160)}${p.length > 160 ? '…' : ''}`));
    if (!a.section && heads.length) lines.push('', zh ? `文章架構：${heads.join(' → ')}` : `Outline: ${heads.join(' → ')}`);
    return lines.join('\n');
  }
  if (intent === 'next') {
    const prog = r.get_reader_progress || { completed: [] };
    const done = new Set(prog.completed || []);
    const rm = r.get_roadmap;
    if (!rm || rm.error || !Array.isArray(rm.posts)) return zh ? '我暫時讀不到學習路線，你可以先逛逛 [學習地圖](/roadmap/)。' : 'I could not load the roadmaps right now; have a look at the [learning roadmap](/en/roadmap/).';
    const next = rm.posts.filter((p) => !done.has(p.slug) && p.slug !== pc.slug).slice(0, 2);
    const readHere = rm.posts.filter((p) => done.has(p.slug)).length;
    const lines = [zh
      ? `你在「${link(rm.title, rm.url)}」這條路線已精讀 ${readHere} / ${rm.posts.length} 篇${prog.signed_in ? '（雲端進度）' : '（這台裝置的進度）'}。`
      : `On the ${link(rm.title, rm.url)} track you have finished ${readHere} / ${rm.posts.length} posts${prog.signed_in ? ' (account progress)' : ' (this device)'}.`];
    if (!next.length) lines.push(zh ? '這條路線你都讀完了，太強了！可以到學習地圖挑下一條。' : 'You have finished this whole track. Pick the next one on the roadmap page!');
    else {
      lines.push(zh ? '建議接著讀：' : 'Read next:');
      next.forEach((p) => lines.push(`- ${link(p.title, p.url)}${zh ? `（Lv.${p.lv}）` : ` (Lv.${p.lv})`}`));
    }
    return lines.join('\n');
  }
  if (intent === 'graph') {
    const g = r.explore_knowledge_graph;
    if (!g || g.error) return zh ? '找不到這個標籤，你可以到 [知識圖譜](/tags/) 看看所有主題。' : 'I could not find that tag; browse all topics on the [knowledge graph](/en/tags/).';
    if (g.tag) {
      const lines = [zh ? `「${g.tag}」共有 ${g.posts_total} 篇文章，最常一起出現的主題：` : `"${g.tag}" has ${g.posts_total} posts. Its closest topics:`];
      g.related.slice(0, 4).forEach((x) => lines.push(`- ${x.tag}${zh ? `（共同 ${x.shared_posts} 篇）` : ` (${x.shared_posts} shared posts)`}`));
      if (g.posts.length) {
        lines.push('', zh ? '可以從這幾篇開始：' : 'Good places to start:');
        g.posts.slice(0, 3).forEach((p) => lines.push(`- ${link(p.title, p.url)}`));
      }
      return lines.join('\n');
    }
    const lines = [zh ? `部落格的 ${g.tags_total} 個標籤分成這些主題群：` : `The blog's ${g.tags_total} tags fall into these groups:`];
    g.groups.slice(0, 6).forEach((x) => lines.push(`- **${x.title}**${zh ? '：' : ': '}${x.tags.slice(0, 4).join(zh ? '、' : ', ')}`));
    lines.push('', zh ? `完整關聯可以到 ${link('知識圖譜', g.graph)} 互動探索。` : `Explore the links interactively on the ${link('knowledge graph', g.graph)}.`);
    return lines.join('\n');
  }
  if (intent === 'roadmap') {
    if (r.get_roadmap && !r.get_roadmap.error) {
      const rm = r.get_roadmap;
      const lines = [zh ? `「${link(rm.title, rm.url)}」依難度排好的順序：` : `${link(rm.title, rm.url)}, in reading order:`];
      rm.posts.slice(0, 6).forEach((p) => lines.push(`${p.step}. ${link(p.title, p.url)} · Lv.${p.lv}`));
      return lines.join('\n');
    }
    const l = r.list_roadmaps;
    if (!l || l.error) return zh ? '我暫時讀不到學習路線。' : 'I could not load the roadmaps right now.';
    const lines = [zh ? `站上有 ${l.tracks.length} 條學習路線：` : `There are ${l.tracks.length} learning tracks:`];
    l.tracks.slice(0, 11).forEach((t) => lines.push(`- ${t.title}${zh ? `（${t.n} 篇）` : ` (${t.n} posts)`}`));
    lines.push('', zh ? `到 ${link('學習地圖', `${l.url}`)} 挑一條開始吧。` : `Pick one on the ${link('learning roadmap', l.url)}.`);
    return lines.join('\n');
  }
  const s = r.search_articles;
  if (!s || s.error || !s.count) {
    return zh
      ? '部落格目前**沒有寫到**和這個問題直接相關的文章，我不想硬湊不相關的內容。\n\n你可以換個關鍵字，或到 [知識圖譜](/tags/) 看看站上涵蓋的主題。'
      : 'The blog **does not cover** this topic yet, and I would rather not force unrelated posts.\n\nTry other keywords, or browse the topics on the [knowledge graph](/en/tags/).';
  }
  const top = s.results.slice(0, 3);
  const lines = [zh ? `站內有 ${s.count} 篇相關內容，最相關的是：` : `I found ${s.count} relevant posts. The closest ones:`];
  top.forEach((x) => {
    const where = x.heading ? (zh ? `（${x.heading}）` : ` (${x.heading})`) : '';
    lines.push(`- ${link(x.title, x.url)}${where}${zh ? '：' : ': '}${x.snippet.slice(0, 110)}${x.snippet.length > 110 ? '…' : ''}`);
  });
  return lines.join('\n');
}

function sleep(ms) {
  return ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();
}

/** pi-agent-core streamFn. options.fakeDelayMs (or env FAKE_LLM_DELAY_MS) slows the text deltas. */
export function createFakeStreamFn({ delayMs = 0 } = {}) {
  return function fakeStream(model, context) {
    const w = createAssistantWriter(model || FAKE_MODEL);
    (async () => {
      await sleep(delayMs * 6); // "thinking" time, so demos / E2E can see the status line
      const messages = context.messages || [];
      const pc = parsePageContext(messages);
      const turn = readTurn(messages);
      const zh = (pc.lang || 'zh-tw') !== 'en';
      const intent = pc.compaction_request ? 'compact' : intentOf(turn.question, pc);
      const calls = intent === 'compact' ? null : intent === 'loop' || !turn.blocked ? planTools(intent, turn, pc) : null;
      const inputTokens = Math.ceil(JSON.stringify(messages).length / 4);
      if (calls && calls.length) {
        calls.forEach((c) => w.toolCall(c));
        w.usage(inputTokens, Math.ceil(JSON.stringify(calls).length / 4));
        w.done('toolUse');
        return;
      }
      const answer = intent === 'compact' ? compactionAnswer(messages)
        : intent === 'recap' ? recapAnswer(messages, pc, zh)
          : composeAnswer(intent, turn, pc, zh);
      const parts = answer.match(/[\s\S]{1,14}/g) || [];
      for (const p of parts) {
        w.text(p);
        await sleep(delayMs);
      }
      w.usage(inputTokens, Math.ceil(answer.length / 4));
      w.done('stop');
    })().catch((e) => w.fail(e && e.message));
    return w.stream;
  };
}
