/**
 * SkillOrchestra widget 2: accuracy-vs-cost Pareto explorer.
 * Plots the paper's real numbers (FRAMES main results or the Table 2 ablation),
 * and lets the reader drag the cost weight λ to see which configuration maximises
 * "accuracy − λ × cost", i.e. the same shape as the Pareto selection objective.
 */

const DATA = {
  frames: [
    { id: 'tool', zh: 'ToolOrchestra（GRPO）', en: 'ToolOrchestra (GRPO)', acc: 76.3, cost: 92.7, dy: -9 },
    { id: 'gpt5', zh: 'GPT-5 編排', en: 'GPT-5 orchestrator', acc: 74.6, cost: 120.4, dy: 17 },
    { id: 'opus', zh: 'Claude Opus 4.5', en: 'Claude Opus 4.5', acc: 77.9, cost: 758.1 },
    { id: 'gem', zh: 'Gemini 3 Pro', en: 'Gemini 3 Pro', acc: 78.9, cost: 1729.3 },
    { id: 'so', zh: 'SkillOrchestra（Qwen3-8B）', en: 'SkillOrchestra (Qwen3-8B)', acc: 84.3, cost: 72.7, ours: true },
  ],
  ablation: [
    { id: 'nohb', zh: 'No HB（無手冊）', en: 'No HB (no handbook)', acc: 71.0, cost: 122.9 },
    { id: 'noref', zh: 'No Ref + Sel（只探索）', en: 'No Ref + Sel (discovery only)', acc: 79.0, cost: 5.5, dy: 18 },
    { id: 'nosel', zh: 'No Selection（無篩選）', en: 'No Selection', acc: 79.3, cost: 3.4, dy: -10 },
    { id: 'nofg', zh: 'No FG Skills（只留粗技能）', en: 'No FG Skills (coarse only)', acc: 80.4, cost: 15.1 },
    { id: 'full', zh: 'Full System（完整系統）', en: 'Full System', acc: 85.0, cost: 9.3, ours: true },
  ],
};

const COPY = {
  zh: {
    tabs: { frames: 'FRAMES 主實驗', ablation: 'Table 2 消融（100 題）' },
    lambda: '成本權重 λ（每 1 美元扣幾個百分點）',
    winner: '目前得分最高',
    score: '得分 = 準確率 − λ × 花費',
    acc: '準確率',
    cost: '總花費',
    axisX: '總花費（美元，對數刻度）',
    axisY: '準確率（%）',
    frontier: '虛線：帕累托前緣',
    noteFrames: 'SkillOrchestra 同時最準又最省，不管 λ 怎麼調都是第一名：它「支配」了其他所有方法。',
    noteAbl: (x) => `λ 小於約 ${x} 時完整系統勝出；λ 再大，最便宜的 No Selection 反超。完整系統是用多一點成本換準確率。`,
    caveat: '說明：這裡用消融設定示範目標函數的取捨，論文實際篩選比較的是不同粒度的候選手冊。',
  },
  en: {
    tabs: { frames: 'FRAMES main results', ablation: 'Table 2 ablation (100 tasks)' },
    lambda: 'Cost weight λ (accuracy points deducted per $1)',
    winner: 'Current top score',
    score: 'score = accuracy − λ × cost',
    acc: 'Accuracy',
    cost: 'Total cost',
    axisX: 'Total cost (USD, log scale)',
    axisY: 'Accuracy (%)',
    frontier: 'Dashed line: Pareto frontier',
    noteFrames: 'SkillOrchestra is both the most accurate and the cheapest, so it wins at every λ: it dominates every other method.',
    noteAbl: (x) => `Below λ ≈ ${x} the full system wins; above it the cheapest No Selection variant takes over. The full system buys accuracy with a bit more cost.`,
    caveat: 'Note: the ablation rows are used here to illustrate the objective; the paper’s selection step actually compares candidate handbooks of different granularity.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function frontier(points) {
  // points not dominated (higher acc and lower cost)
  return points
    .filter((p) => !points.some((q) => q !== p && q.acc >= p.acc && q.cost <= p.cost && (q.acc > p.acc || q.cost < p.cost)))
    .sort((a, b) => a.cost - b.cost);
}

export default function initWidget(rootEl, { lang }) {
  const isEn = lang === 'en';
  const t = isEn ? COPY.en : COPY.zh;
  let ds = 'ablation';
  let lambda = 0.5;

  const styleId = 'dso-so-pareto-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .sop-wrap { display: flex; flex-direction: column; gap: 12px; font-family: var(--font-sans); min-width: 0; }
      .sop-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
      .sop-tab { flex: 1 1 140px; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-page); color: var(--text-secondary); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
      .sop-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
      .sop-chart { width: 100%; height: auto; display: block; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page); }
      .sop-chart text { font-family: var(--font-sans); }
      .sop-slider { display: flex; flex-direction: column; gap: 4px; }
      .sop-slider-head { display: flex; justify-content: space-between; gap: 8px; font-size: 0.8rem; font-weight: 700; color: var(--text-heading); flex-wrap: wrap; }
      .sop-slider-head span:last-child { font-family: var(--font-mono); color: var(--accent); }
      .sop-slider input { width: 100%; accent-color: var(--accent); cursor: pointer; }
      .sop-list { display: flex; flex-direction: column; gap: 5px; }
      .sop-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-surface); font-size: 0.8rem; color: var(--text-primary); }
      .sop-row.win { border-color: var(--emerald-border); background: var(--emerald-bg); }
      .sop-row b { color: var(--text-heading); overflow-wrap: anywhere; }
      .sop-row small { display: block; color: var(--text-muted); font-size: 0.72rem; }
      .sop-row .sop-score { font-family: var(--font-mono); font-weight: 800; color: var(--accent); }
      .sop-row.win .sop-score { color: var(--emerald); }
      .sop-note { font-size: 0.8rem; line-height: 1.55; color: var(--text-secondary); margin: 0; }
    `;
    document.head.appendChild(s);
  }

  function render() {
    const pts = DATA[ds];
    // size the SVG to its real width so 12px text stays 12px on phones
    const W = Math.max(300, Math.min(760, Math.round(rootEl.clientWidth || 640)));
    const H = W < 480 ? 300 : 330;
    const m = { l: 46, r: 14, t: 18, b: 44 };
    const costs = pts.map((p) => p.cost);
    const lx0 = Math.log10(Math.min(...costs) * 0.6);
    const lx1 = Math.log10(Math.max(...costs) * 1.6);
    const accs = pts.map((p) => p.acc);
    const y0 = Math.floor(Math.min(...accs) - 3);
    const y1 = Math.ceil(Math.max(...accs) + 3);
    const sx = (c) => m.l + ((Math.log10(c) - lx0) / (lx1 - lx0)) * (W - m.l - m.r);
    const sy = (a) => H - m.b - ((a - y0) / (y1 - y0)) * (H - m.t - m.b);

    const scored = pts.map((p) => ({ ...p, score: p.acc - lambda * p.cost }));
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    const front = frontier(pts);

    const ticksX = [];
    for (let e = Math.ceil(lx0); e <= Math.floor(lx1); e += 1) ticksX.push(10 ** e);
    [3, 30, 300].forEach((v) => {
      const lv = Math.log10(v);
      if (lv > lx0 && lv < lx1 && !ticksX.includes(v)) ticksX.push(v);
    });
    const ticksY = [];
    const step = y1 - y0 > 12 ? 4 : 2;
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) ticksY.push(v);

    const svg = `
      <svg class="sop-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t.axisY)} vs ${esc(t.axisX)}">
        ${ticksY
          .map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--border)" stroke-width="1"/>
            <text x="${m.l - 8}" y="${sy(v) + 4}" text-anchor="end" font-size="12" fill="var(--text-secondary)">${v}</text>`)
          .join('')}
        ${ticksX
          .map((v) => `<text x="${sx(v)}" y="${H - m.b + 18}" text-anchor="middle" font-size="12" fill="var(--text-secondary)">${v}</text>`)
          .join('')}
        <text x="${(W + m.l) / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-secondary)">${esc(t.axisX)}</text>
        <text x="14" y="${(H - m.b + m.t) / 2}" text-anchor="middle" font-size="12" fill="var(--text-secondary)" transform="rotate(-90 14 ${(H - m.b + m.t) / 2})">${esc(t.axisY)}</text>
        <polyline fill="none" stroke="var(--amber)" stroke-width="2" stroke-dasharray="6 5" points="${front.map((p) => `${sx(p.cost)},${sy(p.acc)}`).join(' ')}"/>
        ${scored
          .map((p) => {
            const win = p === best;
            const r = win ? 9 : 6.5;
            const fill = win ? 'var(--emerald)' : p.ours ? 'var(--accent)' : 'var(--text-secondary)';
            const label = isEn ? p.en : p.zh;
            const right = sx(p.cost) > W * 0.5;
            return `<circle cx="${sx(p.cost)}" cy="${sy(p.acc)}" r="${r}" fill="${fill}" stroke="var(--bg-page)" stroke-width="2"/>
              <text x="${sx(p.cost) + (right ? -12 : 12)}" y="${sy(p.acc) + 4 + (p.dy || 0)}" text-anchor="${right ? 'end' : 'start'}" font-size="12" font-weight="${win ? 800 : 600}" fill="var(--text-heading)">${esc(label.split(/[（(]/)[0].trim())}</text>`;
          })
          .join('')}
      </svg>`;

    // crossover for ablation note: Full vs No Selection
    const full = DATA.ablation.find((p) => p.id === 'full');
    const nosel = DATA.ablation.find((p) => p.id === 'nosel');
    const cross = ((full.acc - nosel.acc) / (full.cost - nosel.cost)).toFixed(2);

    rootEl.innerHTML = `
      <div class="sop-wrap">
        <div class="sop-tabs" role="tablist">
          ${Object.keys(t.tabs)
            .map((k) => `<button type="button" class="sop-tab${k === ds ? ' active' : ''}" data-ds="${k}" role="tab" aria-selected="${k === ds}">${t.tabs[k]}</button>`)
            .join('')}
        </div>
        ${svg}
        <label class="sop-slider">
          <span class="sop-slider-head"><span>${t.lambda}</span><span>λ = ${lambda.toFixed(2)}</span></span>
          <input type="range" min="0" max="2" step="0.05" value="${lambda}" data-lambda aria-label="lambda">
        </label>
        <div class="sop-list" aria-live="polite">
          ${scored
            .slice()
            .sort((a, b) => b.score - a.score)
            .map((p) => `<div class="sop-row${p === best ? ' win' : ''}">
                <div><b>${esc(isEn ? p.en : p.zh)}</b><small>${t.acc} ${p.acc}% · ${t.cost} ${isEn ? '$' + p.cost : p.cost + ' 美元'}</small></div>
                <span class="sop-score">${p.score.toFixed(1)}</span>
              </div>`)
            .join('')}
        </div>
        <p class="sop-note"><strong>${t.winner}：</strong>${esc(isEn ? best.en : best.zh)}（${t.score}）。${ds === 'frames' ? t.noteFrames : t.noteAbl(cross)}</p>
        <p class="sop-note">${t.frontier}。${ds === 'ablation' ? t.caveat : ''}</p>
      </div>`;

    if (isEn) {
      rootEl.querySelectorAll('.sop-note').forEach((el) => {
        el.innerHTML = el.innerHTML.replace(/：/g, ': ').replace(/（/g, ' (').replace(/）/g, ')').replace(/。/g, '. ');
      });
    }

    rootEl.querySelectorAll('[data-ds]').forEach((b) =>
      b.addEventListener('click', () => {
        ds = b.dataset.ds;
        render();
      })
    );
    const slider = rootEl.querySelector('[data-lambda]');
    slider.addEventListener('input', (e) => {
      lambda = parseFloat(e.target.value);
      render();
      const again = rootEl.querySelector('[data-lambda]');
      if (again) again.focus();
    });
  }

  render();
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(render, 150);
  });
}
