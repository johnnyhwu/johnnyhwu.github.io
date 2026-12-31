/**
 * Widget 2: Compaction & Prefix-Cache Cost Auditor.
 * Uses exact SWE-bench Verified (16K/12K) numbers from arXiv:2611.05306 Table 3:
 * - Claude Opus 4.5: FHA $420.00 (420.0M cached, 20.0M fresh, 4.4M out) vs EoCC $312.65 (127.3M cached, 28.3M fresh, 4.3M out)
 * - GPT 5.6 Sol: FHA $167.68 vs EoCC $203.12 (nominal retail)
 * Paper's hypothetical short-window discount: C^est(W) = C(W_max) * [r + (1 - r) * (max(W, 16) - 16) / (W_max - 16)], r = 0.20.
 * Prefix-cache write premium (upper bound assuming all fresh input tokens are cache writes):
 * - 5-min Anthropic cache: +$1.25 / M fresh tokens (1.25x vs 1.0x base $5/M)
 * - 1-hour Anthropic cache: +$5.00 / M fresh tokens (2.0x vs 1.0x base $5/M)
 */

const MODELS = {
  opus: {
    name: 'Claude Opus 4.5',
    wMax: 200,
    fhaNominal: 420.0,
    eoccNominal: 312.65,
    fhaFreshM: 20.0,
    eoccFreshM: 28.3,
    fhaCachedM: 420.0,
    eoccCachedM: 127.3,
    supportsCachePremium: true,
  },
  gpt: {
    name: 'GPT 5.6 Sol',
    wMax: 272,
    fhaNominal: 167.68,
    eoccNominal: 203.12,
    supportsCachePremium: false,
  },
};

const CACHE_MODES = [
  { id: 'none', extraPerM: 0 },
  { id: '5m', extraPerM: 1.25 },
  { id: '1h', extraPerM: 5.0 },
];

const COPY = {
  zh: {
    modelLabel: '模型（SWE-bench Verified, 16K/12K）',
    pricingLabel: '計費假設',
    pricingApi: '現行 API 官方價（無短視窗折扣）',
    pricingPaper: '論文假設（16K 打兩折 r=0.20）',
    windowLabel: '假設視窗上限 W',
    discountFactor: '視窗折扣係數',
    cacheLabel: 'Anthropic 前綴快取寫入溢價（上限估算）',
    cacheOpts: { none: '無溢價（論文模型）', '5m': '5 分鐘快取（+25%）', '1h': '1 小時快取（+100%）' },
    gptCacheNote: '論文未揭露 GPT 5.6 Sol 的快取寫入明細，僅套用官方價與視窗折扣對比。',
    fhaBar: '全程記錄 FHA',
    eoccBar: '壓縮 16K/12K EoCC',
    verdictCheaper: (x) => `壓縮較省：約 ${x.toFixed(2)}×`,
    verdictPricier: (pct) => `壓縮反而貴 ${pct.toFixed(0)}%`,
    paperClaim: '論文圖上宣稱節省倍數',
    actualBill: '目前設定下的實付倍數',
    tokenShift: (fc, ec, ff, ef) => `Opus Token 變化：快取命中 ${fc}M → ${ec}M（大減），高價新輸入 ${ff}M → ${ef}M（反增）`,
    note: '數據來源：論文 Table 3（SWE-bench Verified 16K/12K）。快取寫入溢價為上限推算（假設全部新輸入皆為快取寫入，Anthropic 基本輸入 $5/M）。',
  },
  en: {
    modelLabel: 'Model (SWE-bench Verified, 16K/12K)',
    pricingLabel: 'Pricing Regime',
    pricingApi: 'Current API Retail (Flat Rate)',
    pricingPaper: 'Paper Model (r=0.20 at 16K)',
    windowLabel: 'Assumed window cap W',
    discountFactor: 'Window discount factor',
    cacheLabel: 'Anthropic Prefix-Cache Write Premium (Upper Bound)',
    cacheOpts: { none: 'None (Paper Model)', '5m': '5-min write (+25%)', '1h': '1-hour write (+100%)' },
    gptCacheNote: 'The paper does not break out GPT 5.6 Sol cache-write billing; showing retail vs window-discount comparison.',
    fhaBar: 'Full History (FHA)',
    eoccBar: 'Compacted 16K/12K (EoCC)',
    verdictCheaper: (x) => `Compaction saves ~${x.toFixed(2)}×`,
    verdictPricier: (pct) => `Compaction costs +${pct.toFixed(0)}% more`,
    paperClaim: 'Claimed savings in paper chart',
    actualBill: 'Effective multiplier under current settings',
    tokenShift: (fc, ec, ff, ef) => `Opus token shift: cached hits ${fc}M → ${ec}M (down), costly fresh input ${ff}M → ${ef}M (up)`,
    note: 'Data: Table 3 of arXiv:2611.05306 (SWE-bench Verified 16K/12K). Cache write premium is an upper-bound estimate assuming all fresh input is cache writes ($5/M base input).',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export default function initWidget(rootEl, { lang }) {
  const t = COPY[lang === 'en' ? 'en' : 'zh'];
  let modelKey = 'opus';
  let pricing = 'api';
  let windowW = 16;
  let cacheId = 'none';

  const wrap = document.createElement('div');
  wrap.className = 'dso-nlc-cost';
  rootEl.innerHTML = '';
  rootEl.appendChild(wrap);

  function render() {
    const m = MODELS[modelKey];
    const r = 0.2;
    const factor = pricing === 'paper'
      ? r + (1 - r) * (Math.max(windowW, 16) - 16) / (m.wMax - 16)
      : 1.0;

    const cm = CACHE_MODES.find((c) => c.id === cacheId) || CACHE_MODES[0];
    const fhaExtra = m.supportsCachePremium ? m.fhaFreshM * cm.extraPerM : 0;
    const eoccExtra = m.supportsCachePremium ? m.eoccFreshM * cm.extraPerM : 0;

    const fhaCost = m.fhaNominal + fhaExtra;
    const eoccCost = (m.eoccNominal + eoccExtra) * factor;
    const ratio = fhaCost / eoccCost;
    const claimedRatio = m.fhaNominal / (m.eoccNominal * 0.2);

    const maxCost = Math.max(fhaCost, eoccCost, 1);
    const fhaPct = (fhaCost / maxCost) * 100;
    const eoccPct = (eoccCost / maxCost) * 100;
    const isCheaper = eoccCost <= fhaCost;

    wrap.innerHTML = `
      <style>
        .dso-nlc-cost { font-family: var(--font-sans, inherit); color: var(--text-primary); }
        .dso-nlc-row { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; margin-bottom: 12px; }
        .dso-nlc-lbl { font-size: 0.82rem; font-weight: 600; color: var(--text-heading); }
        .dso-nlc-btns { display: flex; flex-wrap: wrap; gap: 6px; }
        .dso-nlc-b { padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-primary); font-size: 0.82rem; cursor: pointer; }
        .dso-nlc-b[aria-pressed="true"] { background: var(--accent); color: #fff; border-color: var(--accent); font-weight: 600; }
        .dso-nlc-b:disabled { opacity: 0.45; cursor: not-allowed; }
        .dso-nlc-bars { background: var(--bg-page); border: 1px solid var(--border); border-radius: 8px; padding: 14px; margin: 12px 0; }
        .dso-nlc-bar-row { margin-bottom: 12px; }
        .dso-nlc-bar-row:last-child { margin-bottom: 0; }
        .dso-nlc-bar-hd { display: flex; justify-content: space-between; font-size: 0.84rem; margin-bottom: 5px; }
        .dso-nlc-track { height: 22px; background: var(--bg-surface); border-radius: 6px; overflow: hidden; border: 1px solid var(--border); }
        .dso-nlc-fill { height: 100%; border-radius: 5px; transition: width 0.25s ease; }
        .dso-nlc-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 10px; }
        @media (max-width: 520px) { .dso-nlc-summary { grid-template-columns: 1fr; } }
        .dso-nlc-card { background: var(--bg-surface); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
        .dso-nlc-card-k { font-size: 0.78rem; opacity: 0.8; margin-bottom: 4px; }
        .dso-nlc-card-v { font-size: 1.08rem; font-weight: 700; }
        .dso-nlc-shift { font-size: 0.8rem; padding: 8px 10px; border-radius: 6px; background: var(--bg-surface); border-left: 3px solid var(--amber); margin-bottom: 8px; }
        .dso-nlc-c-note { font-size: 0.76rem; opacity: 0.78; line-height: 1.45; }
      </style>

      <div class="dso-nlc-row">
        <span class="dso-nlc-lbl">${esc(t.modelLabel)}</span>
        <div class="dso-nlc-btns">
          <button type="button" class="dso-nlc-b" data-model="opus" aria-pressed="${modelKey === 'opus'}">Claude Opus 4.5</button>
          <button type="button" class="dso-nlc-b" data-model="gpt" aria-pressed="${modelKey === 'gpt'}">GPT 5.6 Sol</button>
        </div>
      </div>

      <div class="dso-nlc-row">
        <span class="dso-nlc-lbl">${esc(t.pricingLabel)}</span>
        <div class="dso-nlc-btns">
          <button type="button" class="dso-nlc-b" data-pricing="api" aria-pressed="${pricing === 'api'}">${esc(t.pricingApi)}</button>
          <button type="button" class="dso-nlc-b" data-pricing="paper" aria-pressed="${pricing === 'paper'}">${esc(t.pricingPaper)}</button>
        </div>
      </div>

      ${pricing === 'paper' ? `
        <div class="dso-nlc-row">
          <label class="dso-nlc-lbl" for="nlc-win">${esc(t.windowLabel)}: <strong>${windowW}K</strong> (${esc(t.discountFactor)} = ${factor.toFixed(2)}×)</label>
          <input id="nlc-win" type="range" min="16" max="${m.wMax}" step="8" value="${windowW}" style="width:150px;accent-color:var(--accent)">
        </div>
      ` : ''}

      <div class="dso-nlc-row">
        <span class="dso-nlc-lbl">${esc(t.cacheLabel)}</span>
        <div class="dso-nlc-btns">
          ${CACHE_MODES.map((c) => `
            <button type="button" class="dso-nlc-b" data-cache="${c.id}" aria-pressed="${cacheId === c.id}" ${!m.supportsCachePremium && c.id !== 'none' ? 'disabled' : ''}>${esc(t.cacheOpts[c.id])}</button>
          `).join('')}
        </div>
      </div>

      <div class="dso-nlc-bars">
        <div class="dso-nlc-bar-row">
          <div class="dso-nlc-bar-hd"><span>${esc(t.fhaBar)}</span><strong>$${fhaCost.toFixed(2)}</strong></div>
          <div class="dso-nlc-track"><div class="dso-nlc-fill" style="width:${fhaPct.toFixed(1)}%;background:var(--text-muted, #64748b)"></div></div>
        </div>
        <div class="dso-nlc-bar-row">
          <div class="dso-nlc-bar-hd"><span>${esc(t.eoccBar)}</span><strong>$${eoccCost.toFixed(2)}</strong></div>
          <div class="dso-nlc-track"><div class="dso-nlc-fill" style="width:${eoccPct.toFixed(1)}%;background:${isCheaper ? 'var(--emerald)' : 'var(--rose)'}"></div></div>
        </div>
      </div>

      <div class="dso-nlc-summary">
        <div class="dso-nlc-card">
          <div class="dso-nlc-card-k">${esc(t.actualBill)}</div>
          <div class="dso-nlc-card-v" style="color:${isCheaper ? 'var(--emerald)' : 'var(--rose)'}">
            ${isCheaper ? esc(t.verdictCheaper(ratio)) : esc(t.verdictPricier(((eoccCost / fhaCost) - 1) * 100))}
          </div>
        </div>
        <div class="dso-nlc-card">
          <div class="dso-nlc-card-k">${esc(t.paperClaim)} (16K, r=0.20)</div>
          <div class="dso-nlc-card-v" style="color:var(--accent)">${claimedRatio.toFixed(1)}×</div>
        </div>
      </div>

      ${m.supportsCachePremium
        ? `<div class="dso-nlc-shift">${esc(t.tokenShift(m.fhaCachedM, m.eoccCachedM, m.fhaFreshM, m.eoccFreshM))}</div>`
        : `<div class="dso-nlc-shift">${esc(t.gptCacheNote)}</div>`
      }
      <div class="dso-nlc-c-note">${esc(t.note)}</div>
    `;

    wrap.querySelectorAll('[data-model]').forEach((b) => {
      b.addEventListener('click', () => {
        modelKey = b.getAttribute('data-model');
        if (!MODELS[modelKey].supportsCachePremium) cacheId = 'none';
        if (windowW > MODELS[modelKey].wMax) windowW = MODELS[modelKey].wMax;
        render();
      });
    });
    wrap.querySelectorAll('[data-pricing]').forEach((b) => {
      b.addEventListener('click', () => {
        pricing = b.getAttribute('data-pricing');
        render();
      });
    });
    wrap.querySelectorAll('[data-cache]').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.disabled) return;
        cacheId = b.getAttribute('data-cache');
        render();
      });
    });
    const winSlider = wrap.querySelector('#nlc-win');
    if (winSlider) {
      winSlider.addEventListener('input', (e) => {
        windowW = Number(e.target.value);
        render();
      });
    }
  }

  render();
}
