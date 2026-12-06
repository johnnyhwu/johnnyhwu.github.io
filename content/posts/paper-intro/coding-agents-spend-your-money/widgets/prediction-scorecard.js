/**
 * Coding-agent cost widget 2: self-prediction scorecard.
 * Real numbers read from the paper's Figure 10: Pearson r between predicted and actual
 * input / output tokens, and the overhead of predicting (prediction cost ÷ task cost).
 * Three views: accuracy, overhead, and an "is it worth estimating?" quadrant.
 */

const MODELS = [
  { id: 's37', name: 'Claude Sonnet 3.7', inR: 0.24, outR: 0.21, ovh: 2.29 },
  { id: 's4', name: 'Claude Sonnet 4', inR: 0.28, outR: 0.33, ovh: 2.09 },
  { id: 's45', name: 'Claude Sonnet 4.5', inR: 0.34, outR: 0.39, ovh: 0.32 },
  { id: 'qwen', name: 'Qwen3-Coder-480B', inR: 0.21, outR: 0.21, ovh: 0.52 },
  { id: 'gem', name: 'Gemini-3-Pro', inR: 0.05, outR: 0.04, ovh: 0.36 },
  { id: 'kimi', name: 'Kimi-K2', inR: 0.38, outR: 0.12, ovh: 0.19 },
  { id: 'gpt5', name: 'GPT-5', inR: 0.26, outR: 0.32, ovh: 0.47 },
  { id: 'gpt52', name: 'GPT-5.2', inR: 0.24, outR: 0.26, ovh: 0.05 },
];

const COMMENT = {
  zh: {
    s37: '估價花掉的錢是做完任務的 2.29 倍，相關性又只有 0.2 出頭，是最不划算的組合。',
    s4: 'Output 相關性 0.33 還可以，但估價開銷 2.09 倍，比直接開工還貴。',
    s45: 'Output 預測 0.39 是全場最高，開銷 32%，Claude 家族裡第一個「估得起」的世代。',
    qwen: '兩項相關性都只有 0.21，開銷 52%，估了跟沒估差不多。',
    gem: '相關性接近 0，幾乎是亂猜；開銷 36% 等於白花。',
    kimi: 'Input 預測 0.38 是全場最高，output 卻只有 0.12，兩邊落差最大。',
    gpt5: '兩項都在 0.26～0.32 的中段，開銷 47%，表現中規中矩。',
    gpt52: '開銷只有 5%，相關性 0.24～0.26 仍屬中等，最適合當前置探勘的便宜估價員。',
  },
  en: {
    s37: 'Estimating costs 2.29× the task itself and the correlation barely clears 0.2: the worst deal of the eight.',
    s4: 'Output r of 0.33 is decent, but at 2.09× overhead the estimate costs more than just doing the task.',
    s45: 'Best output-token r in the study (0.39) at 32% overhead: the first Claude generation where estimating is affordable.',
    qwen: 'Both correlations sit at 0.21 with 52% overhead; the estimate adds little.',
    gem: 'Correlations near zero, essentially guessing, and 36% overhead spent for nothing.',
    kimi: 'Highest input-token r (0.38) but only 0.12 on output: the widest gap between the two.',
    gpt5: 'Middle of the pack on both correlations (0.26–0.32) at 47% overhead.',
    gpt52: 'Only 5% overhead with moderate correlations (0.24–0.26): the natural cheap scout for a pre-flight estimate.',
  },
};

const COPY = {
  zh: {
    tabs: { acc: '預測準不準', ovh: '估價要花多少', quad: '值不值得估' },
    input: 'Input token r',
    output: 'Output token r',
    ovhLabel: '預測成本 ÷ 實際任務成本',
    breakEven: '100%：估價跟做完一樣貴',
    quadX: '估價開銷（對數刻度）',
    quadY: '較好那一項的相關係數 r',
    good: '便宜又相對準',
    bad: '又貴又不準',
    pick: '點選模型看解讀',
    noteAcc: '皮爾森相關係數：0 代表毫無關聯，1 代表完全線性對應。全部模型都落在 0.4 以下，屬於弱到中等。',
    noteOvh: '超過 100% 就代表估價比施工還貴。Sonnet 3.7 與 Sonnet 4 都超過 200%。',
    noteQuad: '右下角是最糟的區域：開銷高、相關性低。左上角才是能拿來做前置分級的候選。',
    src: '資料：原論文 Figure 10，每個模型在 500 題上各做 3 次預測。',
  },
  en: {
    tabs: { acc: 'How accurate', ovh: 'What it costs', quad: 'Worth it?' },
    input: 'Input-token r',
    output: 'Output-token r',
    ovhLabel: 'Prediction cost ÷ actual task cost',
    breakEven: '100%: estimating costs as much as the task',
    quadX: 'Prediction overhead (log scale)',
    quadY: 'Better of the two correlations (r)',
    good: 'Cheap and relatively accurate',
    bad: 'Expensive and inaccurate',
    pick: 'Click a model for the takeaway',
    noteAcc: 'Pearson r: 0 means no relationship, 1 a perfect linear match. Every model stays below 0.4, i.e. weak to moderate.',
    noteOvh: 'Above 100% the estimate costs more than doing the work. Sonnet 3.7 and Sonnet 4 both exceed 200%.',
    noteQuad: 'Bottom-right is the worst zone: high overhead, low correlation. Only the top-left is a candidate for pre-flight triage.',
    src: 'Data: the paper’s Figure 10; three predictions per model on each of the 500 tasks.',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const isEn = lang === 'en';
  const t = isEn ? COPY.en : COPY.zh;
  const cm = isEn ? COMMENT.en : COMMENT.zh;
  let view = 'acc';
  let sel = 'gpt52';

  const styleId = 'dso-cas-pred-style';
  if (!document.getElementById(styleId)) {
    const s = document.createElement('style');
    s.id = styleId;
    s.textContent = `
      .cap-wrap { display: flex; flex-direction: column; gap: 12px; font-family: var(--font-sans); min-width: 0; }
      .cap-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
      .cap-tab { flex: 1 1 110px; padding: 7px 10px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg-page); color: var(--text-secondary); font: inherit; font-size: 0.8rem; font-weight: 700; cursor: pointer; }
      .cap-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
      .cap-chart { width: 100%; height: auto; display: block; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-page); }
      .cap-chart text { font-family: var(--font-sans); }
      .cap-chart .cap-hit { cursor: pointer; }
      .cap-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 0.76rem; color: var(--text-secondary); }
      .cap-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
      .cap-card { padding: 10px 12px; border: 1px solid var(--accent-border); border-radius: var(--radius-sm); background: var(--accent-bg); font-size: 0.84rem; line-height: 1.55; color: var(--text-primary); }
      .cap-card b { color: var(--text-heading); }
      .cap-card .cap-nums { display: block; font-family: var(--font-mono); font-size: 0.76rem; color: var(--accent); margin: 2px 0 4px; overflow-wrap: anywhere; }
      .cap-chips { display: flex; flex-wrap: wrap; gap: 5px; }
      .cap-chip { padding: 4px 9px; border-radius: var(--radius-full); border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-secondary); font: inherit; font-size: 0.74rem; cursor: pointer; }
      .cap-chip.active { border-color: var(--accent); color: var(--accent); font-weight: 700; }
      .cap-note { font-size: 0.8rem; line-height: 1.55; color: var(--text-secondary); margin: 0; }
    `;
    document.head.appendChild(s);
  }

  function barChart(W, narrow) {
    const isAcc = view === 'acc';
    const rowH = isAcc ? 30 : 24;
    const m = { l: narrow ? 118 : 138, r: 46, t: 10, b: 30 };
    const H = m.t + m.b + rowH * MODELS.length;
    const max = isAcc ? 0.5 : 2.5;
    const sx = (v) => m.l + (v / max) * (W - m.l - m.r);
    const rows = MODELS.map((d, i) => {
      const y = m.t + i * rowH;
      const active = d.id === sel;
      const label = `<text x="${m.l - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" font-size="12" font-weight="${active ? 800 : 500}" fill="${active ? 'var(--accent)' : 'var(--text-heading)'}">${esc(narrow ? d.name.replace('Claude ', '') : d.name)}</text>`;
      let bars = '';
      if (isAcc) {
        const bh = (rowH - 8) / 2;
        bars = [
          [d.inR, 'var(--blue)', 0],
          [d.outR, 'var(--amber)', bh],
        ]
          .map(
            ([v, c, off]) => `<rect x="${m.l}" y="${y + 4 + off}" width="${(sx(v) - m.l).toFixed(1)}" height="${bh - 1}" rx="2" fill="${c}" opacity="${active ? 1 : 0.75}"/>
              <text x="${sx(v) + 4}" y="${y + 4 + off + bh - 3}" font-size="11" fill="var(--text-secondary)">${v.toFixed(2)}</text>`
          )
          .join('');
      } else {
        const c = d.ovh > 1 ? 'var(--rose)' : d.ovh < 0.1 ? 'var(--emerald)' : 'var(--accent)';
        bars = `<rect x="${m.l}" y="${y + 4}" width="${(sx(d.ovh) - m.l).toFixed(1)}" height="${rowH - 8}" rx="2" fill="${c}" opacity="${active ? 1 : 0.75}"/>
          <text x="${sx(d.ovh) + 4}" y="${y + rowH / 2 + 4}" font-size="11" fill="var(--text-secondary)">${Math.round(d.ovh * 100)}%</text>`;
      }
      return `<g class="cap-hit" data-m="${d.id}"><rect x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>${label}${bars}</g>`;
    }).join('');
    const ticks = isAcc ? [0, 0.1, 0.2, 0.3, 0.4, 0.5] : [0, 0.5, 1, 1.5, 2, 2.5];
    const axis = ticks
      .map((v) => `<line x1="${sx(v)}" x2="${sx(v)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--border)"/>
        <text x="${sx(v)}" y="${H - m.b + 16}" text-anchor="middle" font-size="11" fill="var(--text-secondary)">${isAcc ? v.toFixed(1) : v * 100 + '%'}</text>`)
      .join('');
    const be = isAcc
      ? ''
      : `<line x1="${sx(1)}" x2="${sx(1)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--rose)" stroke-width="2" stroke-dasharray="5 4"/>`;
    return `<svg class="cap-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(isAcc ? t.tabs.acc : t.ovhLabel)}">${axis}${be}${rows}</svg>`;
  }

  function quadChart(W) {
    const H = W < 480 ? 300 : 320;
    const m = { l: 46, r: 16, t: 16, b: 42 };
    const lx0 = Math.log10(0.03);
    const lx1 = Math.log10(4);
    const sx = (v) => m.l + ((Math.log10(v) - lx0) / (lx1 - lx0)) * (W - m.l - m.r);
    const sy = (v) => H - m.b - (v / 0.45) * (H - m.t - m.b);
    const ticksX = [0.05, 0.1, 0.25, 0.5, 1, 2];
    const ticksY = [0, 0.1, 0.2, 0.3, 0.4];
    const pts = MODELS.map((d) => {
      const r = Math.max(d.inR, d.outR);
      const active = d.id === sel;
      const short = d.name.replace('Claude ', '').replace('-Coder-480B', '-Coder');
      const cx = sx(d.ovh);
      const cy = sy(r);
      // hand-placed labels so nothing collides with dots, the 100% line or the zone captions
      const place = {
        s37: { x: W - m.r - 4, y: cy - 11, a: 'end' },
        s4: { x: W - m.r - 4, y: cy - 11, a: 'end' },
        s45: { x: cx + 11, y: cy + 4, a: 'start' },
        kimi: { x: cx - 11, y: cy + 4, a: 'end' },
        gpt5: { x: cx - 11, y: cy + 4, a: 'end' },
        qwen: { x: cx, y: cy + 21, a: 'middle' },
        gem: { x: cx - 11, y: cy - 6, a: 'end' },
        gpt52: { x: cx + 11, y: cy + 4, a: 'start' },
      }[d.id];
      return `<g class="cap-hit" data-m="${d.id}">
        <circle cx="${cx}" cy="${cy}" r="14" fill="transparent"/>
        <circle cx="${cx}" cy="${cy}" r="${active ? 8 : 6}" fill="${active ? 'var(--accent)' : 'var(--text-secondary)'}" stroke="var(--bg-page)" stroke-width="2"/>
        <text x="${place.x}" y="${place.y}" text-anchor="${place.a}" font-size="12" font-weight="${active ? 800 : 600}" fill="var(--text-heading)">${esc(short)}</text>
      </g>`;
    }).join('');
    return `<svg class="cap-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t.tabs.quad)}">
      <rect x="${m.l}" y="${m.t}" width="${sx(0.25) - m.l}" height="${sy(0.25) - m.t}" fill="var(--emerald-bg)"/>
      <rect x="${sx(1)}" y="${sy(0.25)}" width="${W - m.r - sx(1)}" height="${H - m.b - sy(0.25)}" fill="var(--rose-bg)"/>
      <text x="${m.l + 6}" y="${m.t + 14}" font-size="11" font-weight="700" fill="var(--emerald)">${esc(t.good)}</text>
      <text x="${W - m.r - 6}" y="${H - m.b - 8}" text-anchor="end" font-size="11" font-weight="700" fill="var(--rose)">${esc(t.bad)}</text>
      ${ticksY.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--border)"/><text x="${m.l - 6}" y="${sy(v) + 4}" text-anchor="end" font-size="11" fill="var(--text-secondary)">${v.toFixed(1)}</text>`).join('')}
      ${ticksX.map((v) => `<text x="${sx(v)}" y="${H - m.b + 16}" text-anchor="middle" font-size="11" fill="var(--text-secondary)">${Math.round(v * 100)}%</text>`).join('')}
      <line x1="${sx(1)}" x2="${sx(1)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--rose)" stroke-width="1.5" stroke-dasharray="5 4"/>
      <text x="${(W + m.l) / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--text-secondary)">${esc(t.quadX)}</text>
      <text x="13" y="${(H - m.b + m.t) / 2}" text-anchor="middle" font-size="12" fill="var(--text-secondary)" transform="rotate(-90 13 ${(H - m.b + m.t) / 2})">${esc(t.quadY)}</text>
      ${pts}
    </svg>`;
  }

  function render() {
    const W = Math.max(300, Math.min(760, Math.round(rootEl.clientWidth || 640)));
    const narrow = W < 480;
    const d = MODELS.find((x) => x.id === sel);
    const legend =
      view === 'acc'
        ? `<div class="cap-legend"><span><i style="background: var(--blue)"></i>${t.input}</span><span><i style="background: var(--amber)"></i>${t.output}</span></div>`
        : view === 'ovh'
          ? `<div class="cap-legend"><span><i style="background: var(--rose)"></i>${t.breakEven}</span></div>`
          : '';
    const note = view === 'acc' ? t.noteAcc : view === 'ovh' ? t.noteOvh : t.noteQuad;
    rootEl.innerHTML = `
      <div class="cap-wrap">
        <div class="cap-tabs" role="tablist">
          ${Object.keys(t.tabs)
            .map((k) => `<button type="button" class="cap-tab${k === view ? ' active' : ''}" data-view="${k}" role="tab" aria-selected="${k === view}">${t.tabs[k]}</button>`)
            .join('')}
        </div>
        ${view === 'quad' ? quadChart(W) : barChart(W, narrow)}
        ${legend}
        <div class="cap-chips" aria-label="${esc(t.pick)}">
          ${MODELS.map((x) => `<button type="button" class="cap-chip${x.id === sel ? ' active' : ''}" data-m="${x.id}">${esc(x.name.replace('Claude ', ''))}</button>`).join('')}
        </div>
        <div class="cap-card" aria-live="polite">
          <b>${esc(d.name)}</b>
          <span class="cap-nums">input r ${d.inR.toFixed(2)} · output r ${d.outR.toFixed(2)} · ${isEn ? 'overhead' : '開銷'} ${Math.round(d.ovh * 100)}%</span>
          ${esc(cm[d.id])}
        </div>
        <p class="cap-note">${note}</p>
        <p class="cap-note">${t.src}</p>
      </div>`;

    rootEl.querySelectorAll('[data-view]').forEach((b) =>
      b.addEventListener('click', () => {
        view = b.dataset.view;
        render();
      })
    );
    rootEl.querySelectorAll('[data-m]').forEach((b) =>
      b.addEventListener('click', () => {
        sel = b.dataset.m;
        render();
      })
    );
  }

  render();
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(render, 150);
  });
}
