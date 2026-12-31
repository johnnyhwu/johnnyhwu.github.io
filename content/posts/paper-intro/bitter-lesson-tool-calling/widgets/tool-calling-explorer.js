/**
 * Interactive explorer for "The Bitter Lesson of Tool Calling" (arXiv:2608.06370v1):
 * 1) 14-model BFCL v4 comparison with a toggle to exclude the 3 models hit by the `\n` escape bug.
 * 2) Fan-out token break-even (N ≈ 26, anchored at N=30 & N=48) and the Sonnet 5 cliff (N=70→72→100).
 */

const MODELS = [
  { name: 'Haiku 4.5', family: 'anthropic', json: 81.9, ptc: 85.8, bug: false },
  { name: 'Sonnet 4.5', family: 'anthropic', json: 86.4, ptc: 87.7, bug: false },
  { name: 'Sonnet 4.6', family: 'anthropic', json: 80.9, ptc: 87.4, bug: false },
  { name: 'Opus 4.8', family: 'anthropic', json: 84.8, ptc: 84.8, bug: false },
  { name: 'Sonnet 5', family: 'anthropic', json: 84.5, ptc: 86.1, bug: false },
  { name: 'GPT-4o', family: 'openai', json: 81.9, ptc: 55.0, bug: true },
  { name: 'GPT-4.1', family: 'openai', json: 81.9, ptc: 62.1, bug: true },
  { name: 'GPT-5-nano', family: 'openai', json: 66.7, ptc: 68.3, bug: false },
  { name: 'GPT-5', family: 'openai', json: 71.5, ptc: 76.1, bug: false },
  { name: 'GPT-5.4-mini', family: 'openai', json: 79.3, ptc: 55.0, bug: true },
  { name: 'GPT-5.4', family: 'openai', json: 79.3, ptc: 81.9, bug: false },
  { name: 'GPT-5.6-Luna', family: 'openai', json: 76.1, ptc: 80.3, bug: false },
  { name: 'GPT-5.6-Sol', family: 'openai', json: 72.2, ptc: 82.8, bug: false },
  { name: 'GPT-5.6-Terra', family: 'openai', json: 73.5, ptc: 84.1, bug: false },
];

const COPY = {
  zh: {
    tabModels: '14 模型 BFCL 對照（過濾 \\n Bug）',
    tabFanout: '高扇出成本交叉點與斷崖',
    all: '全部 (14)',
    anthropic: 'Anthropic (5)',
    openai: 'OpenAI (9)',
    excludeBug: '排除 3 個受 \\n 逃逸 Bug 影響的模型',
    avgJson: 'JSON 平均準確率',
    avgPtc: 'PTC 平均準確率',
    avgDelta: '平均差距（PTC − JSON）',
    bugTag: '\\n bug',
    colModel: '模型',
    colJson: 'JSON',
    colPtc: 'PTC',
    colDelta: '差距',
    fanoutLabel: '單次並行呼叫數 N（扇出數）',
    jsonTok: 'JSON 預估 Tokens',
    ptcTok: 'PTC 預估 Tokens',
    cheaper: '較省 Token',
    sonnetCliff: 'Claude Sonnet 5 實測 JSON Enumeration',
    ptcEnum: 'Claude Sonnet 5 實測 PTC Enumeration',
    fanoutNote: 'Token 曲線依論文 N=30（JSON 3,559 vs PTC 3,380）與 N=48（5,097 vs 3,535）線性內外插（損益平衡點 N ≈ 26）；斷崖數字僅在 Claude Sonnet 5 單一模型上量測，不可直接外推至所有模型。',
    cliffOk: '100%（安全區）',
    cliffDrop: '75%（開始斷崖下跌）',
    cliffZero: '0%（結構性崩潰）',
  },
  en: {
    tabModels: '14-Model BFCL Audit (\\n Bug Filter)',
    tabFanout: 'Fan-Out Break-Even & Cliff',
    all: 'All (14)',
    anthropic: 'Anthropic (5)',
    openai: 'OpenAI (9)',
    excludeBug: 'Exclude 3 models hit by \\n escaping bug',
    avgJson: 'Mean JSON Acc.',
    avgPtc: 'Mean PTC Acc.',
    avgDelta: 'Mean Delta (PTC − JSON)',
    bugTag: '\\n bug',
    colModel: 'Model',
    colJson: 'JSON',
    colPtc: 'PTC',
    colDelta: 'Delta',
    fanoutLabel: 'Parallel tool calls per turn (N)',
    jsonTok: 'Est. JSON Tokens',
    ptcTok: 'Est. PTC Tokens',
    cheaper: 'Lower Token Cost',
    sonnetCliff: 'Sonnet 5 JSON Enumeration (Measured)',
    ptcEnum: 'Sonnet 5 PTC Enumeration (Measured)',
    fanoutNote: 'Token curves interpolate linearly from paper anchors N=30 (JSON 3,559 vs PTC 3,380) and N=48 (5,097 vs 3,535), crossing at N ≈ 26. The enumeration cliff was measured on Claude Sonnet 5 only and does not generalize to all models.',
    cliffOk: '100% (stable)',
    cliffDrop: '75% (cliff onset)',
    cliffZero: '0% (structural collapse)',
  },
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function estTokens(n) {
  // Anchored to paper values: N=30 -> JSON 3559, PTC 3380; N=48 -> JSON 5097, PTC 3535
  const json = Math.round(996 + 85.44 * n);
  const ptc = Math.round(3122 + 8.61 * n);
  return { json, ptc };
}

function sonnetJsonStatus(n, t) {
  if (n <= 70) return { pct: '100%', label: t.cliffOk, tone: 'var(--emerald)' };
  if (n < 75) return { pct: '75%', label: t.cliffDrop, tone: 'var(--amber)' };
  return { pct: '0%', label: t.cliffZero, tone: 'var(--rose)' };
}

export default function initWidget(rootEl, { lang }) {
  const t = COPY[lang === 'en' ? 'en' : 'zh'];
  let activeTab = 'models';
  let family = 'all';
  let excludeBug = false;
  let fanoutN = 30;

  function render() {
    const filtered = MODELS.filter((m) => (family === 'all' || m.family === family) && (!excludeBug || !m.bug));
    const avgJson = filtered.reduce((s, m) => s + m.json, 0) / (filtered.length || 1);
    const avgPtc = filtered.reduce((s, m) => s + m.ptc, 0) / (filtered.length || 1);
    const avgDelta = avgPtc - avgJson;

    const tok = estTokens(fanoutN);
    const cheaper = tok.ptc < tok.json ? 'PTC' : 'JSON';
    const cliff = sonnetJsonStatus(fanoutN, t);

    const btnStyle = (on) =>
      `padding:6px 12px;border-radius:6px;border:1px solid var(--border);cursor:pointer;font-size:0.85rem;font-weight:600;background:${on ? 'var(--accent)' : 'var(--bg-surface)'};color:${on ? '#fff' : 'var(--text-primary)'};`;

    const modelRows = filtered
      .map((m) => {
        const d = m.ptc - m.json;
        const dColor = d > 0.5 ? 'var(--emerald)' : d < -0.5 ? 'var(--rose)' : 'var(--text-muted)';
        const bugBadge = m.bug
          ? ` <span style="font-size:0.72rem;padding:1px 6px;border-radius:4px;background:var(--rose);color:#fff;margin-left:4px;">${esc(t.bugTag)}</span>`
          : '';
        return `<tr>
          <td style="padding:6px 8px;border-bottom:1px solid var(--border);font-weight:500;">${esc(m.name)}${bugBadge}</td>
          <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;">${m.json.toFixed(1)}%</td>
          <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;">${m.ptc.toFixed(1)}%</td>
          <td style="padding:6px 8px;border-bottom:1px solid var(--border);text-align:right;font-weight:700;color:${dColor};">${d >= 0 ? '+' : ''}${d.toFixed(1)}</td>
        </tr>`;
      })
      .join('');

    rootEl.innerHTML = `
      <div style="background:var(--bg-surface);border:1px solid var(--border);border-radius:10px;padding:16px;color:var(--text-primary);font-size:0.92rem;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          <button type="button" data-tab="models" style="${btnStyle(activeTab === 'models')}">${esc(t.tabModels)}</button>
          <button type="button" data-tab="fanout" style="${btnStyle(activeTab === 'fanout')}">${esc(t.tabFanout)}</button>
        </div>

        ${
          activeTab === 'models'
            ? `
          <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" data-fam="all" style="${btnStyle(family === 'all')}">${esc(t.all)}</button>
              <button type="button" data-fam="anthropic" style="${btnStyle(family === 'anthropic')}">${esc(t.anthropic)}</button>
              <button type="button" data-fam="openai" style="${btnStyle(family === 'openai')}">${esc(t.openai)}</button>
            </div>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-weight:600;color:var(--text-heading);">
              <input type="checkbox" data-bug="1" ${excludeBug ? 'checked' : ''} />
              <span>${esc(t.excludeBug)}</span>
            </label>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:14px;">
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.avgJson)}</div>
              <div style="font-size:1.3rem;font-weight:700;color:var(--text-heading);">${avgJson.toFixed(1)}%</div>
            </div>
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.avgPtc)}</div>
              <div style="font-size:1.3rem;font-weight:700;color:var(--text-heading);">${avgPtc.toFixed(1)}%</div>
            </div>
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.avgDelta)}</div>
              <div style="font-size:1.3rem;font-weight:700;color:${avgDelta >= 0 ? 'var(--emerald)' : 'var(--rose)'};">${avgDelta >= 0 ? '+' : ''}${avgDelta.toFixed(1)} pp</div>
            </div>
          </div>
          <div style="overflow-x:auto;">
            <table style="width:100%;border-collapse:collapse;font-size:0.86rem;">
              <thead>
                <tr style="border-bottom:2px solid var(--border);color:var(--text-muted);">
                  <th style="text-align:left;padding:6px 8px;">${esc(t.colModel)}</th>
                  <th style="text-align:right;padding:6px 8px;">${esc(t.colJson)}</th>
                  <th style="text-align:right;padding:6px 8px;">${esc(t.colPtc)}</th>
                  <th style="text-align:right;padding:6px 8px;">${esc(t.colDelta)}</th>
                </tr>
              </thead>
              <tbody>${modelRows}</tbody>
            </table>
          </div>
        `
            : `
          <div style="margin-bottom:14px;">
            <label style="display:flex;justify-content:space-between;font-weight:600;margin-bottom:6px;color:var(--text-heading);">
              <span>${esc(t.fanoutLabel)}</span>
              <span>N = ${fanoutN}</span>
            </label>
            <input type="range" data-fanout="1" min="5" max="100" step="1" value="${fanoutN}" style="width:100%;" />
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px;">
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.jsonTok)}</div>
              <div style="font-size:1.25rem;font-weight:700;color:var(--text-heading);">${tok.json.toLocaleString()}</div>
            </div>
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.ptcTok)}</div>
              <div style="font-size:1.25rem;font-weight:700;color:var(--text-heading);">${tok.ptc.toLocaleString()}</div>
            </div>
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.cheaper)}</div>
              <div style="font-size:1.25rem;font-weight:700;color:${cheaper === 'PTC' ? 'var(--emerald)' : 'var(--accent)'};">${cheaper}</div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-bottom:12px;">
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.sonnetCliff)}</div>
              <div style="font-size:1.1rem;font-weight:700;color:${cliff.tone};">${esc(cliff.label)}</div>
            </div>
            <div style="background:var(--bg-page);border:1px solid var(--border);border-radius:8px;padding:10px;">
              <div style="font-size:0.78rem;color:var(--text-muted);">${esc(t.ptcEnum)}</div>
              <div style="font-size:1.1rem;font-weight:700;color:var(--emerald);">100%</div>
            </div>
          </div>
          <p style="margin:0;font-size:0.8rem;color:var(--text-muted);line-height:1.5;">${esc(t.fanoutNote)}</p>
        `
        }
      </div>
    `;

    rootEl.querySelectorAll('[data-tab]').forEach((el) =>
      el.addEventListener('click', () => {
        activeTab = el.getAttribute('data-tab');
        render();
      })
    );
    rootEl.querySelectorAll('[data-fam]').forEach((el) =>
      el.addEventListener('click', () => {
        family = el.getAttribute('data-fam');
        render();
      })
    );
    const bugInput = rootEl.querySelector('[data-bug]');
    if (bugInput) {
      bugInput.addEventListener('change', () => {
        excludeBug = bugInput.checked;
        render();
      });
    }
    const slider = rootEl.querySelector('[data-fanout]');
    if (slider) {
      slider.addEventListener('input', () => {
        fanoutN = Number(slider.value);
        render();
      });
    }
  }

  render();
}
