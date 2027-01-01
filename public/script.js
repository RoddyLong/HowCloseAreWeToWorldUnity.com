const BASELINE = {
  scientific: 30,
  trade: 25,
  humanitarian: 25,
  peacekeeping: 20
};

const CATEGORY_META = {
  scientific: {
    label: 'Scientific & Technical Collaboration',
    badgeClass: 'badge-green',
    badge: 'Nature Journal • Peer-Reviewed',
    source: 'Data Source: OpenAlex'
  },
  trade: {
    label: 'Trade, Infrastructure & Shared Treaties',
    badgeClass: 'badge-navy',
    badge: 'UN Treaty Series • Official Doc',
    source: 'Data Source: UN / WITS'
  },
  humanitarian: {
    label: 'Humanitarian Aid & Climate Agreements',
    badgeClass: 'badge-terracotta',
    badge: 'WHO Report • Public Health',
    source: 'Data Source: UN OCHA'
  },
  peacekeeping: {
    label: 'Diplomatic Ties & Multilateral Governance',
    badgeClass: 'badge-steel',
    badge: 'UN Peacekeeping • Official Data',
    source: 'Data Source: UN PSData'
  }
};

const DEFAULT_INDICATOR_SCORES = { scientific: 38, trade: 42, humanitarian: 31.2, peacekeeping: 22.5 };
const DEFAULT_EVIDENCE = [];
const DEFAULT_HISTORY = [
  { year: 1950, value: 13.0 },
  { year: 1957, value: 14.5 },
  { year: 1967, value: 18.8, label: '1967: Outer Space Treaty' },
  { year: 1975, value: 19.5 },
  { year: 1985, value: 21.0 },
  { year: 1995, value: 25.6, label: '1995: WTO Established' },
  { year: 2005, value: 28.0 },
  { year: 2015, value: 31.5, label: '2015: Paris Accord' },
  { year: 2020, value: 32.6 },
  { year: 2026, value: 34.2 }
];

const state = {
  weights: { ...BASELINE },
  data: null,
  query: '',
  ledgerView: 'verified',
  indicatorScores: { ...DEFAULT_INDICATOR_SCORES },
  history: DEFAULT_HISTORY,
  baseScore: 34.2,
  microOffset: 0,
  chartGeom: null
};

function clamp(n,min,max){ return Math.min(max, Math.max(min, n)); }

function weightedScore(weights) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  let sum = 0;
  for (const k of Object.keys(BASELINE)) {
    sum += (weights[k] / total) * (state.indicatorScores[k] ?? DEFAULT_INDICATOR_SCORES[k]);
  }
  return sum;
}

function formatScore(n) { return Number(n).toFixed(1) + '%'; }
function formatScore6(n) { return Number(n).toFixed(6) + '%'; }

function renderLiveScore(score) {
  const n = Number(score);
  const el = document.getElementById('score-number');
  if (el) el.textContent = formatScore6(n);
  const inline = document.getElementById('score-inline');
  if (inline) inline.textContent = n.toFixed(6);
  const range = document.getElementById('score-range');
  if (range && state.data?.index?.confidenceRange) {
    const c = Number(state.data.index.confidenceInterval ?? 1.4);
    range.innerHTML = (n - c).toFixed(1) + '% &ndash; ' + (n + c).toFixed(1) + '%';
  }
}

function getDisplayBaseScore() {
  const defaults = state.data?.weights || BASELINE;
  const atDefault = Object.keys(BASELINE).every(k => Number(state.weights[k]) === Number(defaults[k]));
  if (atDefault) return Number(state.baseScore);
  return weightedScore(state.weights);
}

function updateWeightsUI() {
  for (const k of Object.keys(BASELINE)) {
    const input = document.getElementById('range-' + k);
    const label = document.getElementById('w-' + k);
    if (!input || !label) continue;
    const val = state.weights[k];
    input.value = val;
    label.textContent = val + '%';
    input.style.setProperty('--fill', val + '%');
  }
  const score = getDisplayBaseScore() + (state.microOffset || 0);
  const scoreEl = document.getElementById('custom-score');
  if (scoreEl) scoreEl.textContent = formatScore6(score);
  const baselineScore = Number(state.baseScore) + (state.microOffset || 0);
  const diff = Math.abs(score - baselineScore);
  const note = document.getElementById('custom-note');
  if (note) {
    if (diff < 0.00005) note.textContent = '(Matches Baseline)';
    else if (score > baselineScore) note.textContent = '(+' + (score - baselineScore).toFixed(6) + ' pts vs. baseline)';
    else note.textContent = '(' + (score - baselineScore).toFixed(6) + ' pts vs. baseline)';
  }
  renderLiveScore(score);
}

function bindSliders() {
  for (const k of Object.keys(BASELINE)) {
    const input = document.getElementById('range-' + k);
    if (!input) continue;
    input.addEventListener('input', (e) => {
      state.weights[k] = Number(e.target.value);
      updateWeightsUI();
    });
  }
  const reset = document.getElementById('reset-weights');
  if (reset) reset.addEventListener('click', () => {
    state.weights = { ...(state.data?.weights || BASELINE) };
    updateWeightsUI();
  });
}

function bindSearch() {
  const input = document.getElementById('source-search');
  if (!input) return;
  input.addEventListener('input', () => {
    state.query = input.value || '';
    renderLedger();
    if (state.query.trim()) {
      const ledger = document.getElementById('ledger');
      if (ledger) ledger.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

function categoryKeyFromLabel(label) {
  const l = (label || '').toLowerCase();
  if (l.includes('scientific') || l.includes('technical')) return 'scientific';
  if (l.includes('trade') || l.includes('infrastructure') || l.includes('treat')) return 'trade';
  if (l.includes('humanitarian') || l.includes('climate') || l.includes('health') || l.includes('aid')) return 'humanitarian';
  if (l.includes('diplomatic') || l.includes('peace') || l.includes('governance') || l.includes('multilateral')) return 'peacekeeping';
  return 'trade';
}

function mapEvidenceItem(item) {
  const key = categoryKeyFromLabel(item.category);
  const meta = CATEGORY_META[key];
  return {
    title: item.title || '',
    url: item.url || '',
    category: item.category || meta.label,
    source: item.source || '',
    countries: Array.isArray(item.countries) ? item.countries.join(', ') : (item.countries || ''),
    badge: item.source === 'OpenAlex' ? 'OpenAlex • DOI Link' : (item.citation || meta.badge),
    badgeClass: key === 'scientific' ? 'badge-green' : (key === 'humanitarian' ? 'badge-terracotta' : (key === 'peacekeeping' ? 'badge-steel' : 'badge-navy')),
    sourceLabel: meta.source,
    date: item.date || '',
    verified: true
  };
}

function readPending() {
  try { const raw = JSON.parse(localStorage.getItem('pending-submissions') || '[]'); return Array.isArray(raw) ? raw : []; } catch (_) { return []; }
}
function writePending(items) { localStorage.setItem('pending-submissions', JSON.stringify(items)); }

function isDisallowedSourceUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return 'URL must use https://';
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const blocked = ['x.com','twitter.com','facebook.com','instagram.com','tiktok.com','reddit.com','youtube.com','youtu.be','medium.com','substack.com','blogspot.com','wordpress.com'];
    if (blocked.some(d => host === d || host.endsWith('.' + d))) return 'Please use a primary source (DOI, treaty registry, government/UN portal, or established news outlet), not a social/blog link.';
    return '';
  } catch (_) { return 'Enter a valid https:// URL.'; }
}

function syncLedgerTabs() {
  const tabs = Array.from(document.querySelectorAll('.ledger-tab[data-view]'));
  tabs.forEach(t => {
    const active = t.dataset.view === state.ledgerView;
    t.classList.toggle('is-active', active);
    t.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const count = document.getElementById('pending-count');
  if (count) count.textContent = String(readPending().length);
}
let ledgerTabsBound = false;
function bindLedgerTabs() {
  if (ledgerTabsBound) { syncLedgerTabs(); return; }
  const tabs = Array.from(document.querySelectorAll('.ledger-tab[data-view]'));
  tabs.forEach(t => t.addEventListener('click', () => { state.ledgerView = t.dataset.view || 'verified'; syncLedgerTabs(); renderLedger(); }));
  ledgerTabsBound = true;
  syncLedgerTabs();
}

function getLedgerItems() {
  if (state.ledgerView === 'pending') {
    const pending = readPending().slice().reverse();
    const q = state.query.trim().toLowerCase();
    const filtered = q ? pending.filter(i => ((i.title||'')+' '+(i.category||'')+' '+(i.countries||'')+' '+(i.url||'')).toLowerCase().includes(q)) : pending;
    return filtered.map(item => ({ title:item.title, url:item.url, badge:'Pending Verification', badgeClass:'badge-pending', sourceLabel:item.countries ? ('Submitted: '+item.countries) : 'Community submission', date:item.submittedAt, pending:true }));
  }
  const fromData = (state.data && Array.isArray(state.data.evidence) ? state.data.evidence : []).map(mapEvidenceItem);
  const seen = new Set();
  const merged = [];
  for (const item of fromData) {
    const k = (item.title || '').toLowerCase();
    if (!k || !item.url || seen.has(k)) continue;
    seen.add(k); merged.push(item);
  }
  const q = state.query.trim().toLowerCase();
  const filtered = q ? merged.filter(i => ((i.title||'')+' '+(i.sourceLabel||'')+' '+(i.badge||'')+' '+(i.category||'')+' '+(i.source||'')+' '+(i.countries||'')).toLowerCase().includes(q)) : merged;
  return { items: filtered.slice(0, 8), totalMatches: filtered.length, total: merged.length, query: q };
}

function renderLedger() {
  const container = document.getElementById('ledger-list');
  if (!container) return;
  const result = getLedgerItems();
  const items = Array.isArray(result) ? result : result.items;
  const statusEl = document.getElementById('search-status');
  const q = (state.query || '').trim();
  if (statusEl) {
    if (q && state.ledgerView !== 'pending') {
      const matchCount = Array.isArray(result) ? items.length : result.totalMatches;
      statusEl.innerHTML = 'Showing ' + matchCount + ' matching ' + (matchCount === 1 ? 'source' : 'sources') + ' <a href="#" id="clear-search">Clear</a>';
      statusEl.classList.add('is-visible');
      const clear = document.getElementById('clear-search');
      if (clear) clear.addEventListener('click', (e) => { e.preventDefault(); const input = document.getElementById('source-search'); if (input) input.value=''; state.query=''; renderLedger(); });
    } else { statusEl.textContent=''; statusEl.classList.remove('is-visible'); }
  }
  if (!items.length) {
    container.innerHTML = '<div class="ledger-empty">' + (q ? 'No verified entries match your search.' : (state.ledgerView === 'pending' ? 'No pending submissions yet.' : 'No verified items match your search.')) + '</div>';
    return;
  }
  container.innerHTML = items.map(item => {
    const date = formatDate(item.date);
    const href = item.url ? escapeHtml(item.url) : '#';
    const badge = escapeHtml(item.badge);
    const statusLabel = item.pending ? 'Pending Review' : 'Verified';
    return '<article class="ledger-item">' +
      '<p class="ledger-title">' + escapeHtml(item.title) + '</p>' +
      '<div class="ledger-meta">' +
        '<a class="badge ' + item.badgeClass + '" href="' + href + '" target="_blank" rel="noopener noreferrer">' + badge + '</a>' +
        '<span class="source-pill">' + escapeHtml(item.sourceLabel) + '</span>' +
        '<span class="ledger-date">' + (date ? escapeHtml(date) + ' • ' + statusLabel : statusLabel) + '</span>' +
      '</div></article>';
  }).join('');
}

function getChartSeries() {
  return (state.data && Array.isArray(state.data.history) && state.data.history.length) ? state.data.history : state.history;
}
function getMilestoneForYear(year) {
  const map = { 1967: 'Outer Space Treaty', 1995: 'WTO Established', 2015: 'Paris Accord', 1945: 'UN Founded' };
  return map[year] || '';
}
function renderChart() {
  const svg = document.getElementById('trend-chart');
  if (!svg) return;
  const series = getChartSeries();
  const W = 640, H = 360;
  const m = { top: 28, right: 30, bottom: 40, left: 52 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const xMin = 1950, xMax = 2026;
  const yMin = 0, yMax = 100;
  const x = (year) => m.left + ((year - xMin) / (xMax - xMin)) * iw;
  const y = (val) => m.top + ih - ((clamp(val, yMin, yMax) - yMin) / (yMax - yMin)) * ih;
  state.chartGeom = { W, H, m, iw, ih, xMin, xMax, yMin, yMax };

  const points = series.map(p => [x(p.year), y(Number(p.value ?? 0))]);
  const lineD = points.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const upper = series.map((p, i) => { const t = i / Math.max(1, series.length - 1); const band = 3.5 - t * 2.1; return [x(p.year), y(clamp(Number(p.value ?? 0) + band, 0, 100))]; });
  const lower = series.map((p, i) => { const t = i / Math.max(1, series.length - 1); const band = 3.5 - t * 2.1; return [x(p.year), y(clamp(Number(p.value ?? 0) - band, 0, 100))]; }).reverse();
  const areaD = upper.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + ' ' + lower.map(p => 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + ' Z';

  const yTicks = [0, 20, 40, 60, 80, 100];
  const xTicks = [1950, 1965, 1980, 1995, 2010, 2026];
  const grid = yTicks.map(t => { const yy = y(t); return '<line x1="' + m.left + '" y1="' + yy.toFixed(1) + '" x2="' + (W - m.right).toFixed(1) + '" y2="' + yy.toFixed(1) + '" stroke="#EAE8E1" stroke-width="1" stroke-dasharray="' + (t === 0 ? '' : '4 4') + '" />'; }).join('');
  const yLabels = yTicks.map(t => '<text x="' + (m.left - 10) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#7A7872" font-family="Inter, sans-serif">' + t + '%</text>').join('');
  const xLabels = xTicks.map(t => '<text x="' + x(t).toFixed(1) + '" y="' + (H - 8).toFixed(1) + '" text-anchor="middle" font-size="11" fill="#7A7872" font-family="Inter, sans-serif">' + t + '</text>').join('');

  const milestones = [
    { year: 1967, label: '1967: Outer Space Treaty', dy: -38 },
    { year: 1995, label: '1995: WTO Established', dy: -50 },
    { year: 2015, label: '2015: Paris Accord', dy: -38 }
  ].map(ms => { const p = series.find(r => Number(r.year) === ms.year) || series.reduce((a,b)=> Math.abs(Number(b.year)-ms.year) < Math.abs(Number(a.year)-ms.year) ? b : a, series[0]); return { ...ms, value: p ? Number(p.value ?? 0) : 0 }; });
  const milestoneSvg = milestones.map(ms => {
    const px = x(ms.year); const py = y(ms.value); const ly = py + ms.dy; const boxW = ms.label.length * 5.8 + 16; const bx = px - boxW / 2;
    return '<line x1="' + px.toFixed(1) + '" y1="' + (py - 6).toFixed(1) + '" x2="' + px.toFixed(1) + '" y2="' + (ly + 14).toFixed(1) + '" stroke="#CFCBC2" stroke-width="1"/>' +
      '<rect x="' + bx.toFixed(1) + '" y="' + (ly - 6).toFixed(1) + '" width="' + boxW.toFixed(1) + '" height="22" rx="2" fill="#FBFAF7" stroke="#D9D7D0"/>' +
      '<text x="' + px.toFixed(1) + '" y="' + (ly + 9).toFixed(1) + '" text-anchor="middle" font-size="10.5" fill="#5A5852" font-family="Inter, sans-serif">' + escapeHtml(ms.label) + '</text>';
  }).join('');

  const last = series[series.length - 1] || { year: 2026, value: state.baseScore };
  const endX = x(Number(last.year));
  const endY = y(Number(last.value ?? state.baseScore));

  svg.innerHTML = '<g>' + grid + yLabels + xLabels +
    '<path d="' + areaD + '" fill="rgba(29, 60, 106, 0.12)" stroke="none"></path>' +
    '<path d="' + lineD + '" fill="none" stroke="#1D3C6A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></path>' +
    milestoneSvg +
    '<circle cx="' + endX.toFixed(1) + '" cy="' + endY.toFixed(1) + '" r="3.5" fill="#1D3C6A"></circle>' +
    '<circle cx="' + endX.toFixed(1) + '" cy="' + endY.toFixed(1) + '" r="7" fill="none" stroke="#1D3C6A" stroke-width="1" opacity="0.25"></circle>' +
    '<g id="chart-hover" style="display:none">' +
      '<line id="chart-hover-line" x1="0" y1="' + m.top + '" x2="0" y2="' + (H - m.bottom) + '" stroke="#8A8A84" stroke-width="1" stroke-dasharray="4 3"></line>' +
      '<circle id="chart-hover-dot" cx="0" cy="0" r="4.5" fill="#1D3C6A" stroke="#FAF9F6" stroke-width="2"></circle>' +
    '</g></g>';
}

function getHistoryPoint(year) {
  const series = getChartSeries();
  if (!series.length) return null;
  const y = clamp(Math.round(year), 1950, 2026);
  let found = series.find(p => Number(p.year) === y);
  if (!found) found = series.reduce((a,b)=> Math.abs(Number(b.year)-y) < Math.abs(Number(a.year)-y) ? b : a, series[0]);
  return found;
}
function renderChartTooltip(point, clientX, clientY) {
  const tip = document.getElementById('chart-tooltip');
  const wrap = document.getElementById('chart-wrap');
  if (!tip || !wrap || !point) return;
  const milestone = getMilestoneForYear(Number(point.year));
  tip.innerHTML = '<div class="chart-tooltip-year">' + point.year + '</div>' +
    '<div class="chart-tooltip-score">Index Score: ' + Number(point.value ?? 0).toFixed(1) + '%</div>' +
    '<div class="chart-tooltip-grid">' +
      '<span>Science</span><span>' + Number(point.scientific ?? 0).toFixed(1) + '</span>' +
      '<span>Trade</span><span>' + Number(point.trade ?? 0).toFixed(1) + '</span>' +
      '<span>Aid</span><span>' + Number(point.humanitarian ?? 0).toFixed(1) + '</span>' +
      '<span>Connectivity</span><span>' + Number(point.peacekeeping ?? 0).toFixed(1) + '</span>' +
    '</div>' +
    (milestone ? '<div class="chart-tooltip-milestone">Milestone: ' + escapeHtml(String(point.year) + ' ' + milestone) + '</div>' : '');
  tip.classList.add('is-visible');
  tip.setAttribute('aria-hidden', 'false');
  const rect = wrap.getBoundingClientRect();
  const left = clamp(clientX - rect.left + 14, 8, Math.max(8, rect.width - 240));
  const top = clamp(clientY - rect.top - 10, 8, Math.max(8, rect.height - 140));
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}
function hideChartTooltip() {
  const tip = document.getElementById('chart-tooltip');
  const hover = document.getElementById('chart-hover');
  if (tip) { tip.classList.remove('is-visible'); tip.setAttribute('aria-hidden', 'true'); }
  if (hover) hover.style.display = 'none';
}
function updateChartHover(clientX, clientY) {
  const svg = document.getElementById('trend-chart');
  const geom = state.chartGeom;
  if (!svg || !geom) return;
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const px = (clientX - rect.left) * (geom.W / rect.width);
  const year = geom.xMin + ((clamp(px, geom.m.left, geom.W - geom.m.right) - geom.m.left) / geom.iw) * (geom.xMax - geom.xMin);
  const point = getHistoryPoint(year);
  if (!point) return;
  const x = geom.m.left + ((Number(point.year) - geom.xMin) / (geom.xMax - geom.xMin)) * geom.iw;
  const y = geom.m.top + geom.ih - ((clamp(Number(point.value ?? 0), geom.yMin, geom.yMax) - geom.yMin) / (geom.yMax - geom.yMin)) * geom.ih;
  const hover = document.getElementById('chart-hover');
  const line = document.getElementById('chart-hover-line');
  const dot = document.getElementById('chart-hover-dot');
  if (hover) hover.style.display = 'block';
  if (line) { line.setAttribute('x1', x.toFixed(1)); line.setAttribute('x2', x.toFixed(1)); }
  if (dot) { dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1)); }
  renderChartTooltip(point, clientX, clientY);
}
function bindChartInteractions() {
  const wrap = document.getElementById('chart-wrap');
  if (!wrap || wrap.dataset.bound === 'true') return;
  wrap.dataset.bound = 'true';
  let dragging = false;
  wrap.addEventListener('mousemove', (e) => { updateChartHover(e.clientX, e.clientY); });
  wrap.addEventListener('mouseleave', () => { if (!dragging) hideChartTooltip(); });
  wrap.addEventListener('mousedown', (e) => { dragging = true; updateChartHover(e.clientX, e.clientY); });
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('mouseup', () => { dragging = false; });
  wrap.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (t) updateChartHover(t.clientX, t.clientY); }, { passive: true });
  wrap.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t) updateChartHover(t.clientX, t.clientY); }, { passive: true });
  wrap.addEventListener('touchend', hideChartTooltip);
}
function renderComparePanel() {
  const panel = document.getElementById('compare-panel');
  if (!panel) return;
  const a = getHistoryPoint(1950) || {};
  const b = getHistoryPoint(2026) || {};
  const rows = [
    ['Overall Index', a.value, b.value],
    ['Cross-Border Research', a.scientific, b.scientific],
    ['Global Trade / GDP', a.trade, b.trade],
    ['Humanitarian Aid', a.humanitarian, b.humanitarian],
    ['Connectivity & Treaties', a.peacekeeping, b.peacekeeping]
  ];
  panel.innerHTML = '<div class="compare-grid">' +
    '<div class="compare-head">Indicator</div><div class="compare-head">1950</div><div class="compare-head">2026</div><div class="compare-head">Delta</div>' +
    rows.map(([name,av,bv]) => {
      const d = Number(bv ?? 0) - Number(av ?? 0);
      const cls = d >= 0 ? 'pos' : 'neg';
      const sign = d >= 0 ? '+' : '';
      return '<div class="compare-name">' + escapeHtml(name) + '</div><div class="compare-num">' + Number(av ?? 0).toFixed(1) + '</div><div class="compare-num">' + Number(bv ?? 0).toFixed(1) + '</div><div class="compare-delta ' + cls + '">' + sign + d.toFixed(1) + ' pts</div>';
    }).join('') +
  '</div><p class="compare-note">Values are normalized pillar scores (0–100) and the weighted overall index, calculated from OpenAlex and World Bank series.</p>';
}
function bindCompareToggle() {
  const btn = document.getElementById('compare-toggle');
  const panel = document.getElementById('compare-panel');
  if (!btn || !panel || btn.dataset.bound === 'true') return;
  btn.dataset.bound = 'true';
  btn.addEventListener('click', () => {
    const open = panel.hasAttribute('hidden');
    if (open) { panel.removeAttribute('hidden'); btn.classList.add('is-active'); btn.setAttribute('aria-pressed', 'true'); renderComparePanel(); }
    else { panel.setAttribute('hidden', ''); btn.classList.remove('is-active'); btn.setAttribute('aria-pressed', 'false'); }
  });
}




function getAllEvidenceItems() {
  const fromData = (state.data && Array.isArray(state.data.evidence) ? state.data.evidence : []).map(item => {
    const key = categoryKeyFromLabel(item.category);
    const meta = CATEGORY_META[key];
    return { title: item.title||'', url:item.url||'', category:item.category||meta.label, source:item.source||'', countries:Array.isArray(item.countries)?item.countries.join(', '):(item.countries||''), date:item.date||'', badge:item.source==='OpenAlex'?'OpenAlex • DOI Link':(item.citation||meta.badge), status:'Verified' };
  });
  const pending = readPending().map(p => ({ title:p.title||'', url:p.url||'', category:p.category||'', source:p.contributor||'Community submission', countries:p.countries||'', date:p.submittedAt||'', badge:'Pending Verification', status:'Pending Review' }));
  const merged = [...pending.reverse(), ...fromData];
  const seen = new Set();
  return merged.filter(i => { const k=(i.title+'|'+i.url).toLowerCase(); if(!i.title||!i.url||seen.has(k)) return false; seen.add(k); return true; });
}
function renderArchive() {
  const list = document.getElementById('archive-list');
  const countEl = document.getElementById('archive-count');
  if (!list) return;
  const q = (state.archiveQuery || '').trim().toLowerCase();
  const cat = state.archiveCategory || 'all';
  let items = getAllEvidenceItems();
  if (cat !== 'all') items = items.filter(i => i.category === cat);
  if (q) items = items.filter(i => (i.title+' '+i.category+' '+i.source+' '+i.countries+' '+i.badge).toLowerCase().includes(q));
  if (countEl) countEl.textContent = 'Showing ' + items.length + ' matching ' + (items.length === 1 ? 'entry' : 'entries') + '.';
  if (!items.length) { list.innerHTML = '<div class="archive-empty">No entries match your filters.</div>'; return; }
  list.innerHTML = items.map(item => {
    const date = formatDate(item.date);
    return '<article class="archive-item"><p class="archive-item-title">' + escapeHtml(item.title) + '</p><div class="archive-meta"><span>' + escapeHtml(item.category || 'Uncategorized') + '</span><span>' + escapeHtml(item.source || '') + '</span>' + (item.countries ? '<span>' + escapeHtml(item.countries) + '</span>' : '') + '<span>' + (date ? escapeHtml(date) + ' • ' : '') + escapeHtml(item.status) + '</span><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener noreferrer">Primary source</a></div></article>';
  }).join('');
}
function bindArchive() {
  const modal = document.getElementById('archive-modal');
  const openLink = document.getElementById('view-all');
  const closeBtn = document.getElementById('archive-close');
  const backdrop = document.getElementById('archive-backdrop');
  const search = document.getElementById('archive-search');
  const pills = Array.from(document.querySelectorAll('.filter-pill[data-cat]'));
  if (!modal) return;
  state.archiveQuery = ''; state.archiveCategory = 'all';
  const open = (e) => { if (e) e.preventDefault(); modal.hidden = false; modal.style.display = 'flex'; renderArchive(); const s = document.getElementById('archive-search'); if (s) s.focus(); };
  const close = () => { modal.hidden = true; modal.style.display = 'none'; };
  if (openLink) openLink.addEventListener('click', open);
  if (closeBtn) closeBtn.addEventListener('click', close);
  if (backdrop) backdrop.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  if (search) search.addEventListener('input', (e) => { state.archiveQuery = e.target.value || ''; renderArchive(); });
  pills.forEach(p => p.addEventListener('click', () => { state.archiveCategory = p.dataset.cat || 'all'; pills.forEach(x => x.classList.toggle('is-active', x === p)); renderArchive(); }));
}
function downloadCSV() {
  const rows = [['type','year_or_date','label','value_or_title','detail','url']];
  const ci = state.data?.index?.confidenceRange || [32.8, 35.6];
  rows.push(['index_baseline','2026','Global Cooperation Index (baseline)', String(Number(state.baseScore).toFixed(6)), 'Range ' + ci[0] + '-' + ci[1] + '; ' + (state.data?.index?.label || 'Moderate Functional Integration'), '']);
  rows.push(['method','','Formula','Index = Sum(w_i * S_i)','Weights normalized to 100%; indicators normalized 0-100; CI +/-1.4pp','']);

  const history = (state.data && Array.isArray(state.data.history) ? state.data.history : state.history);
  for (const h of history) {
    rows.push(['history', String(h.year || ''), 'Global Cooperation Index', String(h.value ?? ''), 'scientific=' + (h.scientific ?? '') + '; trade=' + (h.trade ?? '') + '; humanitarian=' + (h.humanitarian ?? '') + '; peacekeeping=' + (h.peacekeeping ?? '') + '; sciRaw=' + (h.raw?.scientificIntlSharePct ?? '') + '; tradeRaw=' + (h.raw?.tradePctGdp ?? '') + '; odaRaw=' + (h.raw?.odaConstantUsd ?? '') + '; internetRaw=' + (h.raw?.internetUsersPct ?? ''), '']);
  }

  const weights = (state.data && state.data.weights) ? state.data.weights : BASELINE;
  const p = (state.data && state.data.pillars) ? state.data.pillars : {};
  const pillarRows = [
    ['pillar','2026','Scientific & Technical Collaboration', String(p.scientific?.score ?? state.indicatorScores.scientific), 'weight=' + weights.scientific + '%; raw=' + (p.scientific?.raw ?? '') + ' ' + (p.scientific?.rawUnit ?? ''), p.scientific?.sourceUrl || 'https://openalex.org'],
    ['pillar','2026','Global Trade & Integration', String(p.trade?.score ?? state.indicatorScores.trade), 'weight=' + weights.trade + '%; raw=' + (p.trade?.raw ?? '') + ' ' + (p.trade?.rawUnit ?? ''), p.trade?.sourceUrl || 'https://api.worldbank.org/v2/country/WLD/indicator/NE.TRD.GNFS.ZS?format=json'],
    ['pillar','2026','Humanitarian Aid & Development', String(p.humanitarian?.score ?? state.indicatorScores.humanitarian), 'weight=' + weights.humanitarian + '%; raw=' + (p.humanitarian?.raw ?? '') + ' ' + (p.humanitarian?.rawUnit ?? ''), p.humanitarian?.sourceUrl || 'https://api.worldbank.org/v2/country/DAC/indicator/DT.ODA.ODAT.KD?format=json'],
    ['pillar','2026','Global Connectivity & Multilateral Governance', String(p.peacekeeping?.score ?? state.indicatorScores.peacekeeping), 'weight=' + weights.peacekeeping + '%; raw=' + (p.peacekeeping?.raw ?? '') + ' ' + (p.peacekeeping?.rawUnit ?? '') + '; treatyScore=' + (p.peacekeeping?.treatyScore ?? ''), p.peacekeeping?.sourceUrl || 'https://api.worldbank.org/v2/country/WLD/indicator/IT.NET.USER.ZS?format=json']
  ];
  for (const r of pillarRows) rows.push(r);

  const items = (state.data && Array.isArray(state.data.evidence) ? state.data.evidence : []);
  for (const item of items) rows.push(['evidence', item.date || '', item.category || '', item.title || '', item.source || '', item.url || '']);

  const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'world-unity-index-2026.csv';
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(a.href);
}

function bindModal() {
  const modal = document.getElementById('submit-modal');
  const note = document.getElementById('submit-note');
  if (!modal || !note) return;
  const open = () => { modal.hidden = false; modal.style.display = 'flex'; note.textContent = ''; note.className = 'modal-note'; const first = modal.querySelector('input[name="title"]'); if (first) first.focus(); };
  const close = () => { modal.hidden = true; modal.style.display = 'none'; note.textContent = ''; note.className = 'modal-note'; };
  const openBtn = document.getElementById('open-submit');
  const cancelBtn = document.getElementById('cancel-submit');
  const backdrop = document.getElementById('modal-backdrop');
  const form = document.getElementById('submit-form');
  if (openBtn) openBtn.addEventListener('click', open);
  if (cancelBtn) cancelBtn.addEventListener('click', close);
  if (backdrop) backdrop.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const entry = {
      title: String(fd.get('title') || '').trim(),
      url: String(fd.get('url') || '').trim(),
      category: String(fd.get('category') || '').trim(),
      countries: String(fd.get('countries') || '').trim(),
      contributor: String(fd.get('contributor') || '').trim(),
      submittedAt: new Date().toISOString(),
      status: 'pending'
    };
    if (!entry.title) { note.textContent = 'Headline is required.'; note.className = 'modal-note is-error'; return; }
    const urlError = isDisallowedSourceUrl(entry.url);
    if (urlError) { note.textContent = urlError; note.className = 'modal-note is-error'; return; }
    try { const existing = readPending(); existing.push(entry); writePending(existing); } catch (_) {}
    try { await fetch('/api/submissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) }); } catch (_) {}
    note.textContent = 'Submitted for Editorial Verification — Your source has been queued for primary-source review.';
    note.className = 'modal-note is-success';
    e.target.reset();
    const pendingCount = document.getElementById('pending-count');
    if (pendingCount) pendingCount.textContent = String(readPending().length);
    state.ledgerView = 'pending';
    bindLedgerTabs();
    renderLedger();
    setTimeout(close, 1400);
  });
}

async function loadData() {
  const MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const isFresh = (d) => {
    const t = d && d.lastUpdated ? Date.parse(d.lastUpdated) : NaN;
    return Number.isFinite(t) && (Date.now() - t) < MAX_AGE_MS;
  };
  const tryFetch = async (url) => {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  };
  try {
    const local = await tryFetch('/data/unity-data.json');
    if (isFresh(local)) { state.data = local; return; }
    try {
      const fresh = await tryFetch('/api/cron-update');
      if (fresh && (fresh.index || fresh.pillars)) { state.data = fresh; return; }
    } catch (_) {}
    state.data = local;
  } catch (_) {
    try {
      const fresh = await tryFetch('/api/cron-update');
      if (fresh && (fresh.index || fresh.pillars)) { state.data = fresh; return; }
    } catch (_) {}
    state.data = null;
  }
}

function renderDrivers() {
  const el = document.getElementById('drivers-grid');
  if (!el) return;
  const p = (state.data && state.data.pillars) || {};
  const fmtRaw = (key, pillar) => {
    if (!pillar) return 'n/a';
    const v = pillar.raw;
    if (v == null) return 'n/a';
    if (key === 'scientific') return Number(v).toFixed(2) + '% cross-border share';
    if (key === 'trade') return Number(v).toFixed(2) + '% trade / GDP';
    if (key === 'humanitarian') return '$' + (Number(v) / 1e9).toFixed(1) + 'B ODA (constant US$)';
    if (key === 'peacekeeping') return Number(v).toFixed(1) + '% internet users; treaty score ' + Number(pillar.treatyScore ?? 0).toFixed(0) + '/100';
    return String(v);
  };
  const rows = [
    ['scientific', 'OpenAlex Cross-Border Research Share'],
    ['trade', 'World Bank Global Trade / GDP'],
    ['humanitarian', 'OECD/World Bank Global Aid (ODA)'],
    ['peacekeeping', 'Global Connectivity & Treaties']
  ];
  el.innerHTML = rows.map(([key, label]) => {
    const pillar = p[key] || {};
    const score = pillar.score != null ? Number(pillar.score).toFixed(2) : (state.indicatorScores[key] ?? 0).toFixed(2);
    const raw = fmtRaw(key, pillar);
    const src = pillar.source || '';
    return '<div class="driver-item"><span class="driver-name">' + escapeHtml(label) + '</span><span class="driver-raw">' + escapeHtml(raw) + '</span> <span class="driver-score">→ Pillar Score ' + score + '/100</span><span class="driver-src">' + escapeHtml(src) + '</span></div>';
  }).join('');
}

function applyDataToScore() {
  const d = state.data?.index;
  if (!d) return;
  const score = Number(d?.baselineScore ?? 34.2);
  state.baseScore = Number.isFinite(score) ? score : 34.2;
  if (state.data?.weights && typeof state.data.weights === 'object') {
    state.weights = { ...state.weights, ...state.data.weights };
  }
  const p = state.data?.pillars || {};
  state.indicatorScores = {
    scientific: Number(p?.scientific?.score ?? state.indicatorScores?.scientific ?? DEFAULT_INDICATOR_SCORES.scientific),
    trade: Number(p?.trade?.score ?? state.indicatorScores?.trade ?? DEFAULT_INDICATOR_SCORES.trade),
    humanitarian: Number(p?.humanitarian?.score ?? state.indicatorScores?.humanitarian ?? DEFAULT_INDICATOR_SCORES.humanitarian),
    peacekeeping: Number(p?.peacekeeping?.score ?? state.indicatorScores?.peacekeeping ?? DEFAULT_INDICATOR_SCORES.peacekeeping)
  };
  if (Array.isArray(state.data?.history) && state.data.history.length) state.history = state.data.history;

  const scoreEl = document.getElementById('score-number');
  if (scoreEl) scoreEl.textContent = formatScore6(state.baseScore);
  const inline = document.getElementById('score-inline');
  if (inline) inline.textContent = Number(state.baseScore).toFixed(6);
  const labelEl = document.getElementById('score-label');
  if (labelEl && d?.label) labelEl.textContent = d.label;
  const rangeEl = document.getElementById('score-range');
  if (rangeEl && Array.isArray(d?.confidenceRange) && d.confidenceRange.length === 2) {
    rangeEl.innerHTML = Number(d.confidenceRange[0]).toFixed(1) + '% &ndash; ' + Number(d.confidenceRange[1]).toFixed(1) + '%';
  }

  try { renderDrivers(); } catch (e) { console.error('renderDrivers failed:', e); }
  try { renderChart(); } catch (e) { console.error('renderChart failed:', e); }
  try { updateWeightsUI(); } catch (e) { console.error('updateWeightsUI failed:', e); }
}

function getUtcMicroOffset() {
  // Deterministic, globally synchronized offset: same value for every visitor at the same UTC moment.
  const evidenceCount = (state.data && Array.isArray(state.data.evidence)) ? state.data.evidence.filter(e => e && e.url).length : 0;
  const dailyMicroGain = Math.min(evidenceCount * 0.000008, 0.0008); // total gain over one 24h refresh window
  const lastUpdatedMs = Date.parse(state.data?.lastUpdated || '');
  if (!Number.isFinite(lastUpdatedMs)) return 0;
  const elapsedSeconds = Math.max(0, (Date.now() - lastUpdatedMs) / 1000);
  const windowSeconds = 24 * 60 * 60;
  const progress = Math.min(elapsedSeconds / windowSeconds, 1); // cap at daily update window (no wild drift)
  return dailyMicroGain * progress;
}

function startLiveTicker() {
  if (state.tickerInterval) clearInterval(state.tickerInterval);
  const apply = () => {
    state.microOffset = getUtcMicroOffset();
    updateWeightsUI();
  };
  apply(); // immediate, no reset-to-zero on refresh
  state.tickerInterval = setInterval(apply, 1000);
}

const SIM_ROUNDS = [
  { title: 'Global Pandemic & Vaccine Data Sharing', desc: 'A novel outbreak spreads across borders. Governments must decide how to share genomic data, vaccines, and emergency funding.', options: [
    { title: 'Binding Global Data & Vaccine Pact', desc: 'Join a binding WHO accord for real-time genomic sharing and pooled vaccine distribution.', cost: 30, effects: { scientific: 2.8, trade: 0.4, humanitarian: 3.8, peacekeeping: 1.2 }, tag: '+3.8 Aid, +2.8 Science' },
    { title: 'Regional Research Coalition', desc: 'Fund open regional labs and voluntary data exchange without binding commitments.', cost: 15, effects: { scientific: 1.8, trade: 0.2, humanitarian: 1.6, peacekeeping: 0.6 }, tag: '+1.8 Science, +1.6 Aid' },
    { title: 'National Stockpile First', desc: 'Restrict exports and keep data domestic until national needs are met.', cost: 0, effects: { scientific: -0.6, trade: -1.0, humanitarian: -1.8, peacekeeping: -0.4 }, tag: '-1.8 Aid, -1.0 Trade' }
  ]},
  { title: 'Cross-Border Clean Energy & Climate Accord', desc: 'Energy prices spike as climate targets slip. A coordinated transition could cut costs but requires concessions.', options: [
    { title: 'Multilateral Clean Grid Treaty', desc: 'Commit to shared grid standards, climate finance, and verifiable emissions targets.', cost: 25, effects: { scientific: 1.6, trade: 2.2, humanitarian: 2.4, peacekeeping: 1.4 }, tag: '+2.4 Aid, +2.2 Trade' },
    { title: 'Voluntary Technology Transfer', desc: 'Share green tech and financing through opt-in partnerships.', cost: 10, effects: { scientific: 1.0, trade: 1.0, humanitarian: 1.2, peacekeeping: 0.4 }, tag: '+1.2 Aid, +1.0 Trade' },
    { title: 'Fossil Subsidy Protection', desc: 'Prioritize domestic fuel subsidies and delay joint targets.', cost: 0, effects: { scientific: -0.4, trade: -1.2, humanitarian: -2.2, peacekeeping: -0.8 }, tag: '-2.2 Aid, -1.2 Trade' }
  ]},
  { title: 'Open-Source AI & Space Research Treaty', desc: 'A breakthrough in AI and satellite monitoring creates an opportunity for shared scientific infrastructure.', options: [
    { title: 'Open Science & Orbit Treaty', desc: 'Fund open models, shared satellite data, and binding debris/safety rules.', cost: 25, effects: { scientific: 4.0, trade: 0.8, humanitarian: 0.6, peacekeeping: 1.8 }, tag: '+4.0 Science, +1.8 Gov' },
    { title: 'Joint Research Consortium', desc: 'Create a multinational research consortium with shared licensing.', cost: 15, effects: { scientific: 2.4, trade: 0.6, humanitarian: 0.3, peacekeeping: 0.8 }, tag: '+2.4 Science' },
    { title: 'Closed National Programs', desc: 'Keep models and orbital data restricted to national champions.', cost: 0, effects: { scientific: -1.2, trade: -0.4, humanitarian: 0.0, peacekeeping: -1.0 }, tag: '-1.2 Science' }
  ]},
  { title: 'Multilateral Trade & Tariff Reduction', desc: 'Supply chains fragment. Countries can rebuild trust through trade rules or retreat into blocs.', options: [
    { title: 'Broad Tariff Reduction Deal', desc: 'Negotiate a broad tariff-reduction package with dispute resolution.', cost: 20, effects: { scientific: 0.6, trade: 4.2, humanitarian: 0.8, peacekeeping: 1.0 }, tag: '+4.2 Trade' },
    { title: 'Sector-by-Sector Accords', desc: 'Targeted agreements for critical goods and digital services.', cost: 10, effects: { scientific: 0.3, trade: 2.2, humanitarian: 0.4, peacekeeping: 0.5 }, tag: '+2.2 Trade' },
    { title: 'Tariff Escalation', desc: 'Raise barriers to protect domestic industry.', cost: 0, effects: { scientific: -0.2, trade: -3.0, humanitarian: -0.6, peacekeeping: -0.8 }, tag: '-3.0 Trade' }
  ]},
  { title: 'UN Peacekeeping & Humanitarian Rapid Response', desc: 'Concurrent crises strain response systems. The world needs a faster, coordinated mechanism.', options: [
    { title: 'Standing Rapid Response Compact', desc: 'Fund a standing UN rapid-response corps and pooled humanitarian logistics.', cost: 25, effects: { scientific: 0.4, trade: 0.4, humanitarian: 3.6, peacekeeping: 3.2 }, tag: '+3.6 Aid, +3.2 Gov' },
    { title: 'Regional Response Network', desc: 'Build interoperable regional response teams with shared procurement.', cost: 10, effects: { scientific: 0.2, trade: 0.3, humanitarian: 1.8, peacekeeping: 1.6 }, tag: '+1.8 Aid, +1.6 Gov' },
    { title: 'Uncoordinated National Responses', desc: 'Handle crises case-by-case with minimal multilateral coordination.', cost: 0, effects: { scientific: 0.0, trade: -0.2, humanitarian: -1.4, peacekeeping: -2.0 }, tag: '-2.0 Gov' }
  ]}
];

function getSimBaseline() {
  const base = (state.data && state.data.pillars) ? state.data.pillars : null;
  return {
    scientific: Number(base?.scientific?.score ?? state.indicatorScores.scientific ?? 38),
    trade: Number(base?.trade?.score ?? state.indicatorScores.trade ?? 42),
    humanitarian: Number(base?.humanitarian?.score ?? state.indicatorScores.humanitarian ?? 31.2),
    peacekeeping: Number(base?.peacekeeping?.score ?? state.indicatorScores.peacekeeping ?? 22.5)
  };
}
function simScoreFromPillars(pillars) {
  const w = (state.data && state.data.weights) ? state.data.weights : BASELINE;
  const total = (Number(w.scientific)||0) + (Number(w.trade)||0) + (Number(w.humanitarian)||0) + (Number(w.peacekeeping)||0) || 100;
  return (pillars.scientific * (Number(w.scientific)||0) + pillars.trade * (Number(w.trade)||0) + pillars.humanitarian * (Number(w.humanitarian)||0) + pillars.peacekeeping * (Number(w.peacekeeping)||0)) / total;
}
function clampPillar(v) { return clamp(Number(v), 0, 100); }

const simState = { round: 0, capital: 100, pillars: null, baseline: null, history: [], done: false };

function renderSim() {
  const card = document.getElementById('sim-card');
  if (!card) return;
  const score = simScoreFromPillars(simState.pillars);
  const baseScore = simScoreFromPillars(simState.baseline);
  const delta = score - baseScore;
  const scoreEl = document.getElementById('sim-score');
  const deltaEl = document.getElementById('sim-delta');
  const capFill = document.getElementById('sim-capital-fill');
  const capNum = document.getElementById('sim-capital-num');
  const roundEl = document.getElementById('sim-round');
  if (scoreEl) scoreEl.textContent = score.toFixed(1) + '%';
  if (deltaEl) { deltaEl.textContent = (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' pts vs. baseline ' + baseScore.toFixed(1) + '%'; deltaEl.style.color = delta >= 0 ? '#2B5B3F' : '#A64B2A'; }
  if (capFill) capFill.style.width = simState.capital + '%';
  if (capNum) capNum.textContent = simState.capital + ' / 100';
  if (roundEl) roundEl.textContent = simState.done ? 'Complete' : ('Round ' + (simState.round + 1) + ' of 5');

  const pillarsEl = document.getElementById('sim-pillars');
  if (pillarsEl) {
    const items = [['scientific','Scientific Collaboration'],['trade','Trade & Integration'],['humanitarian','Aid & Climate'],['peacekeeping','Connectivity & Governance']];
    pillarsEl.innerHTML = items.map(([k,label]) => {
      const v = simState.pillars[k]; const b = simState.baseline[k]; const d = v - b; const cls = d > 0.05 ? 'pos' : (d < -0.05 ? 'neg' : ''); const sign = d > 0 ? '+' : '';
      return '<div class="sim-pillar" data-key="' + k + '"><span class="sim-pillar-name">' + label + '</span><div><span class="sim-pillar-val">' + v.toFixed(1) + '</span><span class="sim-pillar-delta ' + cls + '">' + sign + d.toFixed(1) + '</span></div><div class="sim-pillar-bar"><span style="width:' + clamp(v,0,100) + '%"></span></div></div>';
    }).join('');
  }

  const label = document.getElementById('sim-round-label');
  const title = document.getElementById('sim-scenario-title');
  const desc = document.getElementById('sim-scenario-desc');
  const options = document.getElementById('sim-options');
  const result = document.getElementById('sim-result');

  if (simState.done) {
    if (label) label.textContent = 'Simulation Complete';
    if (title) title.textContent = 'Your 2035 Cooperation Outcome';
    if (desc) desc.textContent = 'You used ' + (100 - simState.capital) + ' Diplomatic Capital across 5 policy rounds.';
    if (options) options.innerHTML = '';
    renderSimResult(baseScore, score);
    return;
  }
  if (result) result.hidden = true;
  const round = SIM_ROUNDS[simState.round];
  if (label) label.textContent = 'Round ' + (simState.round + 1) + ' of 5';
  if (title) title.textContent = round.title;
  if (desc) desc.textContent = round.desc;
  if (options) {
    options.innerHTML = round.options.map((opt, i) => {
      const disabled = opt.cost > simState.capital ? ' disabled' : '';
      const note = opt.cost > simState.capital ? ' (insufficient capital)' : '';
      return '<button type="button" class="sim-option" data-opt="' + i + '"' + disabled + '><span class="sim-option-title">' + escapeHtml(opt.title) + '</span><span class="sim-option-desc">' + escapeHtml(opt.desc) + '</span><span class="sim-option-meta"><span class="sim-option-cost">Cost ' + opt.cost + note + '</span><span class="sim-option-effect">' + escapeHtml(opt.tag) + '</span></span></button>';
    }).join('');
    options.querySelectorAll('.sim-option[data-opt]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-opt'));
        const opt = round.options[idx];
        if (!opt || opt.cost > simState.capital || simState.done) return;
        simState.capital -= opt.cost;
        simState.pillars.scientific = clampPillar(simState.pillars.scientific + opt.effects.scientific);
        simState.pillars.trade = clampPillar(simState.pillars.trade + opt.effects.trade);
        simState.pillars.humanitarian = clampPillar(simState.pillars.humanitarian + opt.effects.humanitarian);
        simState.pillars.peacekeeping = clampPillar(simState.pillars.peacekeeping + opt.effects.peacekeeping);
        simState.history.push({ round: simState.round + 1, title: round.title, option: opt.title });
        simState.round += 1;
        if (simState.round >= SIM_ROUNDS.length) simState.done = true;
        renderSim();
      });
    });
  }
}

function simArchetype(base, finalPillars) {
  const gains = { scientific: finalPillars.scientific - base.scientific, trade: finalPillars.trade - base.trade, humanitarian: finalPillars.humanitarian - base.humanitarian, peacekeeping: finalPillars.peacekeeping - base.peacekeeping };
  const entries = Object.entries(gains).sort((a,b)=>b[1]-a[1]);
  const top = entries[0][0];
  const total = entries.reduce((s,[,v])=>s+v,0);
  if (total < -0.5) return { name: 'Fragmentation Risk-Taker', summary: 'Your choices reduced overall integration. Protectionist or uncoordinated moves outweighed cooperative gains, leaving the system more fragile than the 2026 baseline.' };
  if (top === 'scientific') return { name: 'Scientific Internationalist', summary: 'You prioritized shared research, open data, and technical cooperation. That strategy delivered the strongest gains in cross-border knowledge infrastructure.' };
  if (top === 'trade') return { name: 'Pragmatic Trade Builder', summary: 'You leaned into market integration and rules-based trade. Your path strengthened economic interdependence and supply-chain resilience.' };
  if (top === 'humanitarian') return { name: 'Humanitarian Stabilizer', summary: 'You invested in aid, climate coordination, and crisis response. Your choices improved collective capacity to protect people across borders.' };
  return { name: 'Multilateral Institution Builder', summary: 'You focused on governance, treaties, and peacekeeping capacity. Your approach strengthened the institutions that make cooperation durable.' };
}

function renderSimResult(baseScore, score) {
  const result = document.getElementById('sim-result');
  if (!result) return;
  result.hidden = false;
  const arch = simArchetype(simState.baseline, simState.pillars);
  const delta = score - baseScore;
  result.innerHTML = '<h3 class="sim-result-title">' + escapeHtml(arch.name) + '</h3>' +
    '<p class="sim-result-score">Final score: <strong>' + score.toFixed(1) + '%</strong> (' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' pts vs. real 2026 baseline ' + baseScore.toFixed(1) + '%) · Diplomatic Capital left: ' + simState.capital + '</p>' +
    '<p class="sim-result-summary">' + escapeHtml(arch.summary) + '</p>' +
    '<div class="sim-result-actions"><button type="button" class="btn-outline" id="sim-copy">Copy Results to Share</button><button type="button" class="btn-text" id="sim-restart">Play Again</button><span class="sim-copy-note" id="sim-copy-note" aria-live="polite"></span></div>';
  const copy = document.getElementById('sim-copy');
  const restart = document.getElementById('sim-restart');
  const note = document.getElementById('sim-copy-note');
  if (copy) copy.addEventListener('click', async () => {
    const text = 'I scored ' + score.toFixed(1) + '% (' + (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' pts vs. the 2026 baseline) in the Global Cooperation Simulator on How Close Are We To World Unity? Profile: ' + arch.name + '. ' + window.location.href;
    try { await navigator.clipboard.writeText(text); if (note) note.textContent = 'Copied to clipboard.'; } catch (_) { if (note) note.textContent = 'Copy failed — you can copy manually.'; }
  });
  if (restart) restart.addEventListener('click', () => { initSimulator(true); });
}

function initSimulator(reset) {
  const card = document.getElementById('sim-card');
  if (!card) return;
  const base = getSimBaseline();
  simState.round = 0; simState.capital = 100; simState.pillars = { ...base }; simState.baseline = { ...base }; simState.history = []; simState.done = false;
  renderSim();
}

async function init() {
  bindSliders();
  updateWeightsUI();
  bindSearch();
  bindLedgerTabs();
  bindModal();
  bindArchive();
  const downloadBtn = document.getElementById('download-csv');
  if (downloadBtn) downloadBtn.addEventListener('click', downloadCSV);
  const downloadLink = document.getElementById('download-dataset-link');
  if (downloadLink) downloadLink.addEventListener('click', (e) => { e.preventDefault(); downloadCSV(); });
  renderChart();
  await loadData();
  applyDataToScore();
  renderLedger();
  bindChartInteractions();
  bindCompareToggle();
  initSimulator();
  startLiveTicker();
  const count = (state.data && state.data.evidence ? state.data.evidence.filter(e => e && e.url).length : 0);
  const viewAll = document.getElementById('view-all');
  if (viewAll) viewAll.textContent = 'View All ' + count.toLocaleString() + ' Verified Entries →';
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
