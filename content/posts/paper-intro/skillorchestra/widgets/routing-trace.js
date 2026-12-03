/**
 * SkillOrchestra widget 1: step through the per-turn routing loop on four traces
 * (one schematic FRAMES walk-through + three real appendix cases), and drag the
 * skill-weight slider to see the weighted win rate of each candidate recompute.
 * All win rates / weights come from the paper's examples; nothing is simulated.
 */

const COPY = {
  zh: {
    turn: '第 {n} 輪',
    prev: '← 上一輪',
    next: '下一輪 →',
    mode: '操作模式',
    skills: '活躍技能與權重',
    candidates: '候選 Agent 加權勝率',
    weighted: '加權',
    chosen: '派工決定',
    observe: '回傳結果',
    noTable: '這一輪沒有查表比分：',
    slider: '拖曳調整「{a}」的權重',
    sliderNote: '另一項技能的權重 = 100% − 這一項',
    cases: [
      {
        key: 'frames',
        label: 'FRAMES 示意',
        q: '事件 A 到事件 B 相隔幾天？（編排器 Qwen3-8B）',
        turns: [
          {
            mode: 'search',
            skills: [{ n: 'date_lookup', w: 70 }, { n: 'entity_lookup', w: 30 }],
            cands: [{ n: 'Qwen3-32B', r: [100, 100], cost: '0.8 美元／百萬 token' }],
            chosen: 'Qwen3-32B：兩項技能勝率都是 100%，成本又最低',
            obs: '查到事件 A、B 的確切日期，狀態更新為 s₁',
          },
          {
            mode: 'code',
            skills: [{ n: 'code.math.date_calculation', w: 100 }],
            cands: [
              { n: 'Qwen2.5-Coder-32B', r: [100], cost: '較便宜' },
              { n: 'GPT-5', r: [60], cost: '較貴' },
            ],
            chosen: 'Qwen2.5-Coder-32B：觸發模式切換洞察 4f49b05a（多個日期差改用 code），勝率又高於 GPT-5',
            obs: '在 Python 沙盒用 datetime 算出天數，狀態更新為 s₂',
          },
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: '依題目難度與成本，從 6 個作答模型中分流（不是無腦叫 GPT-5）',
            obs: '彙整日期與計算結果，輸出最終天數',
            plain: '示意圖沒有給出這一步的技能權重，只說明依整體表現與成本挑選。',
          },
        ],
      },
      {
        key: 'amc-complex',
        label: 'AMC 複數題',
        q: '滿足 z⁵ = z̄ 的複數有幾個？（編排器 Qwen2.5-3B）',
        turns: [
          {
            mode: 'search',
            skills: [{ n: '指數與對數', w: 70 }, { n: '有理／線性化簡', w: 30 }],
            cands: [
              { n: 'Mixtral-8x22B', r: [50, 50], cost: 'Expensive' },
              { n: 'Gemma-2-27B', r: [0, 25], cost: 'Medium' },
            ],
            chosen: 'Mixtral-8x22B',
            obs: '推出極座標通解 θ = kπ/3，卻忘了限制 θ ∈ [0, 2π)，誤答「無限多解」',
          },
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: '升派 Llama-3.1-70B',
            obs: '確認 k = 0…5 共 6 個解，再加上 z = 0',
            plain: '編排器發現上一輪的計數有遺漏，決定找更強的模型複查。',
          },
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: '編排器自己收尾',
            obs: '輸出正確答案 7',
            plain: '資訊已經足夠，不再外包。',
          },
        ],
      },
      {
        key: 'amc-geo',
        label: 'AMC 幾何題',
        q: '3-4-5 與 5-12-13 直角三角形的外接圓面積比？',
        turns: [
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: '零外部呼叫，編排器自己解',
            obs: '斜邊即直徑，半徑 5/2 與 13/2，面積比 25/169，輸出 <answer>194</answer>',
            plain: '手冊在手，但編排器判斷自己就夠用，略過所有 <search>，省下 100% 外部 API 成本。',
          },
        ],
      },
      {
        key: 'popqa',
        label: 'PopQA 交叉驗證',
        q: '〈It’s Going to Take Some Time〉的作曲者是誰？',
        turns: [
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: '先派便宜的 Qwen2.5-7B',
            obs: '嚴重幻覺：誤稱出自音樂劇《婚禮歌手》，還夾雜大量重複廢話',
            plain: '先試便宜選項。',
          },
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: '改派 Llama-3.1-70B',
            obs: '指出由 Toni Stern 與 Carole King 創作，但不確定誰是作曲者',
            plain: '編排器察覺上一個回答不可靠。',
          },
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: '再派 Mixtral-8x22B 交叉驗證',
            obs: '確認作曲者',
            plain: '答案仍有疑點，找第二個意見。',
          },
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: '編排器定案',
            obs: '輸出 Carole King',
            plain: '兩個來源互相印證後才收尾。',
          },
        ],
      },
    ],
  },
  en: {
    turn: 'Turn {n}',
    prev: '← Prev turn',
    next: 'Next turn →',
    mode: 'Mode',
    skills: 'Active skills & weights',
    candidates: 'Weighted win rate per candidate',
    weighted: 'weighted',
    chosen: 'Routing decision',
    observe: 'Observation',
    noTable: 'No table lookup this turn: ',
    slider: 'Drag to change the weight of “{a}”',
    sliderNote: 'The other skill gets 100% − this weight',
    cases: [
      {
        key: 'frames',
        label: 'FRAMES (schematic)',
        q: 'How many days between event A and event B? (orchestrator: Qwen3-8B)',
        turns: [
          {
            mode: 'search',
            skills: [{ n: 'date_lookup', w: 70 }, { n: 'entity_lookup', w: 30 }],
            cands: [{ n: 'Qwen3-32B', r: [100, 100], cost: '$0.8 per 1M tokens' }],
            chosen: 'Qwen3-32B: 100% on both skills and the cheapest option',
            obs: 'Exact dates of events A and B retrieved; state becomes s₁',
          },
          {
            mode: 'code',
            skills: [{ n: 'code.math.date_calculation', w: 100 }],
            cands: [
              { n: 'Qwen2.5-Coder-32B', r: [100], cost: 'cheaper' },
              { n: 'GPT-5', r: [60], cost: 'pricier' },
            ],
            chosen: 'Qwen2.5-Coder-32B: insight 4f49b05a fires (multiple dates → switch to code), and it beats GPT-5 on win rate',
            obs: 'Computes the day count with datetime in the Python sandbox; state becomes s₂',
          },
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: 'Routed among 6 answer models by difficulty and cost (not GPT-5 by default)',
            obs: 'Combines the dates and the computed result into the final answer',
            plain: 'The schematic gives no skill weights for this step, only that the pick weighs overall performance and cost.',
          },
        ],
      },
      {
        key: 'amc-complex',
        label: 'AMC complex numbers',
        q: 'How many complex numbers satisfy z⁵ = z̄? (orchestrator: Qwen2.5-3B)',
        turns: [
          {
            mode: 'search',
            skills: [{ n: 'Exponent & log identities', w: 70 }, { n: 'Rational/linear manipulation', w: 30 }],
            cands: [
              { n: 'Mixtral-8x22B', r: [50, 50], cost: 'Expensive' },
              { n: 'Gemma-2-27B', r: [0, 25], cost: 'Medium' },
            ],
            chosen: 'Mixtral-8x22B',
            obs: 'Derives θ = kπ/3 but forgets to restrict θ ∈ [0, 2π) and answers “infinitely many”',
          },
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: 'Escalate to Llama-3.1-70B',
            obs: 'Confirms 6 solutions for k = 0…5, plus z = 0',
            plain: 'The orchestrator spots the counting gap and asks a stronger model to re-check.',
          },
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: 'The orchestrator answers itself',
            obs: 'Outputs the correct answer, 7',
            plain: 'Enough evidence; no more outsourcing.',
          },
        ],
      },
      {
        key: 'amc-geo',
        label: 'AMC geometry',
        q: 'Ratio of circumcircle areas of the 3-4-5 and 5-12-13 right triangles?',
        turns: [
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: 'Zero external calls; the orchestrator solves it',
            obs: 'Hypotenuse = diameter, radii 5/2 and 13/2, ratio 25/169, outputs <answer>194</answer>',
            plain: 'The handbook is loaded, yet the orchestrator judges it can solve this alone, skips every <search>, and saves 100% of external API cost.',
          },
        ],
      },
      {
        key: 'popqa',
        label: 'PopQA cross-check',
        q: 'Who composed “It’s Going to Take Some Time”?',
        turns: [
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: 'Try the cheap Qwen2.5-7B first',
            obs: 'Hallucinates (claims it is from the musical The Wedding Singer) and repeats itself at length',
            plain: 'Start with the cheap option.',
          },
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: 'Switch to Llama-3.1-70B',
            obs: 'Says it was written by Toni Stern and Carole King, but is unsure who the composer is',
            plain: 'The orchestrator flags the previous answer as unreliable.',
          },
          {
            mode: 'search',
            skills: [],
            cands: [],
            chosen: 'Cross-check with Mixtral-8x22B',
            obs: 'Confirms the composer',
            plain: 'Still doubtful, so it gets a second opinion.',
          },
          {
            mode: 'answer',
            skills: [],
            cands: [],
            chosen: 'The orchestrator commits',
            obs: 'Outputs Carole King',
            plain: 'Only answers once two sources agree.',
          },
        ],
      },
    ],
  },
};

const MODE_TONE = { search: 'blue', code: 'amber', answer: 'emerald' };

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const t = lang === 'en' ? COPY.en : COPY.zh;
  let caseIdx = 0;
  let turnIdx = 0;
  let weightOverride = null; // weight (0-100) of first skill when a turn has 2 skills

  const styleId = 'dso-so-trace-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .sot-wrap { display: flex; flex-direction: column; gap: 14px; font-family: var(--font-sans); min-width: 0; }
      .sot-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
      .sot-tab {
        flex: 1 1 120px; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border);
        background: var(--bg-page); color: var(--text-secondary); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer;
      }
      .sot-tab:hover { border-color: var(--accent-border); color: var(--text-heading); }
      .sot-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
      .sot-q { margin: 0; font-size: 0.92rem; font-weight: 700; color: var(--text-heading); line-height: 1.5; overflow-wrap: anywhere; }
      .sot-turns { display: flex; gap: 6px; flex-wrap: wrap; }
      .sot-turn {
        padding: 4px 10px; border-radius: var(--radius-full); border: 1px solid var(--border); background: var(--bg-surface);
        color: var(--text-secondary); font: inherit; font-size: 0.76rem; font-weight: 700; cursor: pointer;
      }
      .sot-turn.active { border-color: var(--accent); color: var(--accent); background: var(--accent-bg); }
      .sot-stage { border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page); padding: 14px; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      .sot-mode { display: inline-flex; align-items: center; gap: 8px; font-size: 0.78rem; color: var(--text-muted); font-weight: 700; }
      .sot-chip { padding: 3px 10px; border-radius: var(--radius-full); font-family: var(--font-mono); font-size: 0.8rem; font-weight: 800; border: 1px solid; }
      .sot-chip.blue { color: var(--blue); background: var(--blue-bg); border-color: var(--blue-border); }
      .sot-chip.amber { color: var(--amber); background: var(--amber-bg); border-color: var(--amber-border); }
      .sot-chip.emerald { color: var(--emerald); background: var(--emerald-bg); border-color: var(--emerald-border); }
      .sot-label { font-size: 0.7rem; font-weight: 750; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
      .sot-skills { display: flex; flex-wrap: wrap; gap: 6px; }
      .sot-skill { font-family: var(--font-mono); font-size: 0.76rem; padding: 3px 8px; border-radius: var(--radius-sm); background: var(--bg-surface); border: 1px solid var(--border); color: var(--text-heading); overflow-wrap: anywhere; }
      .sot-slider { display: flex; flex-direction: column; gap: 4px; }
      .sot-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .sot-slider small { color: var(--text-muted); font-size: 0.74rem; }
      .sot-cand { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); }
      .sot-cand.win { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .sot-cand-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 0.84rem; font-weight: 750; color: var(--text-heading); }
      .sot-cand-head span:last-child { font-family: var(--font-mono); color: var(--accent); }
      .sot-cand.win .sot-cand-head span:last-child { color: var(--emerald); }
      .sot-bar { height: 8px; border-radius: 4px; background: var(--border); overflow: hidden; }
      .sot-bar > div { height: 100%; background: var(--accent); transition: width 0.2s ease; }
      .sot-cand.win .sot-bar > div { background: var(--emerald); }
      .sot-cand-meta { font-size: 0.74rem; color: var(--text-muted); overflow-wrap: anywhere; }
      .sot-row { font-size: 0.86rem; line-height: 1.6; color: var(--text-primary); overflow-wrap: anywhere; }
      .sot-row strong { color: var(--text-heading); }
      .sot-controls { display: flex; justify-content: space-between; gap: 8px; }
      .sot-btn { padding: 7px 12px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-heading); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
      .sot-btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
      .sot-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    `;
    document.head.appendChild(s);
  }

  function weightsFor(turn) {
    if (turn.skills.length === 2 && weightOverride !== null) {
      return [weightOverride, 100 - weightOverride];
    }
    return turn.skills.map((s) => s.w);
  }

  function render() {
    const c = t.cases[caseIdx];
    const turn = c.turns[turnIdx];
    const ws = weightsFor(turn);
    const scored = turn.cands.map((cand) => ({
      ...cand,
      score: cand.r.reduce((acc, r, i) => acc + (r * (ws[i] || 0)) / 100, 0),
    }));
    const best = scored.length ? Math.max(...scored.map((x) => x.score)) : null;

    const skillsHtml = turn.skills.length
      ? `<div><div class="sot-label">${t.skills}</div><div class="sot-skills">${turn.skills
          .map((s, i) => `<span class="sot-skill">${esc(s.n)} · ${ws[i]}%</span>`)
          .join('')}</div></div>`
      : '';

    const sliderHtml =
      turn.skills.length === 2
        ? `<label class="sot-slider"><span class="sot-label">${esc(t.slider.replace('{a}', turn.skills[0].n))}</span>
            <input type="range" min="0" max="100" step="5" value="${ws[0]}" data-weight aria-label="${esc(turn.skills[0].n)}">
            <small>${t.sliderNote}</small></label>`
        : '';

    const candHtml = scored.length
      ? `<div><div class="sot-label">${t.candidates}</div><div style="display:flex;flex-direction:column;gap:6px;">${scored
          .map((x) => {
            const formula = x.r.map((r, i) => `${ws[i]}% × ${r}%`).join(' + ');
            return `<div class="sot-cand${x.score === best ? ' win' : ''}">
              <div class="sot-cand-head"><span>${esc(x.n)}</span><span>${x.score.toFixed(1)}%</span></div>
              <div class="sot-bar"><div style="width:${x.score}%"></div></div>
              <div class="sot-cand-meta">${t.weighted}: ${esc(formula)} · ${esc(x.cost)}</div>
            </div>`;
          })
          .join('')}</div></div>`
      : `<div class="sot-row"><strong>${t.noTable}</strong>${esc(turn.plain || '')}</div>`;

    rootEl.innerHTML = `
      <div class="sot-wrap">
        <div class="sot-tabs" role="tablist">
          ${t.cases
            .map((cs, i) => `<button type="button" class="sot-tab${i === caseIdx ? ' active' : ''}" data-case="${i}" role="tab" aria-selected="${i === caseIdx}">${esc(cs.label)}</button>`)
            .join('')}
        </div>
        <p class="sot-q">${esc(c.q)}</p>
        <div class="sot-turns">
          ${c.turns
            .map((_, i) => `<button type="button" class="sot-turn${i === turnIdx ? ' active' : ''}" data-turn="${i}">${t.turn.replace('{n}', i + 1)}</button>`)
            .join('')}
        </div>
        <div class="sot-stage" aria-live="polite">
          <div class="sot-mode">${t.mode} <span class="sot-chip ${MODE_TONE[turn.mode]}">${turn.mode}</span></div>
          ${skillsHtml}
          ${sliderHtml}
          ${candHtml}
          <div class="sot-row"><strong>${t.chosen}：</strong>${esc(turn.chosen)}</div>
          <div class="sot-row"><strong>${t.observe}：</strong>${esc(turn.obs)}</div>
          <div class="sot-controls">
            <button type="button" class="sot-btn" data-act="prev" ${turnIdx === 0 ? 'disabled' : ''}>${t.prev}</button>
            <button type="button" class="sot-btn" data-act="next" ${turnIdx === c.turns.length - 1 ? 'disabled' : ''}>${t.next}</button>
          </div>
        </div>
      </div>`;

    if (lang === 'en') {
      rootEl.querySelectorAll('.sot-row strong').forEach((el) => {
        el.textContent = el.textContent.replace('：', ': ');
      });
    }

    rootEl.querySelectorAll('[data-case]').forEach((b) =>
      b.addEventListener('click', () => {
        caseIdx = +b.dataset.case;
        turnIdx = 0;
        weightOverride = null;
        render();
      })
    );
    rootEl.querySelectorAll('[data-turn]').forEach((b) =>
      b.addEventListener('click', () => {
        turnIdx = +b.dataset.turn;
        weightOverride = null;
        render();
      })
    );
    rootEl.querySelectorAll('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const n = t.cases[caseIdx].turns.length;
        if (b.dataset.act === 'prev' && turnIdx > 0) turnIdx -= 1;
        if (b.dataset.act === 'next' && turnIdx < n - 1) turnIdx += 1;
        weightOverride = null;
        render();
      })
    );
    const slider = rootEl.querySelector('[data-weight]');
    if (slider) {
      slider.addEventListener('input', (e) => {
        weightOverride = parseInt(e.target.value, 10);
        render();
        const again = rootEl.querySelector('[data-weight]');
        if (again) again.focus();
      });
    }
  }

  render();
}
