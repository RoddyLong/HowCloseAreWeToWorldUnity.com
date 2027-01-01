const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'public', 'data', 'unity-data.json');

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'HowCloseAreWeToWorldUnity/1.0 (data pipeline)' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

async function fetchText(url, accept) {
  const res = await fetch(url, { headers: { 'User-Agent': 'HowCloseAreWeToWorldUnity/1.0 (data pipeline)', 'Accept': accept || '*/*' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.text();
}

function toYearMapFromGroupBy(rows) {
  const m = new Map();
  for (const r of rows || []) {
    const y = Number(r.key);
    const c = Number(r.count);
    if (Number.isFinite(y) && Number.isFinite(c)) m.set(y, c);
  }
  return m;
}

async function fetchOpenAlexYearly() {
  const totalUrl = 'https://api.openalex.org/works?group_by=publication_year&per_page=200';
  const intlUrl = 'https://api.openalex.org/works?filter=countries_distinct_count:>1&group_by=publication_year&per_page=200';
  const [totalData, intlData] = await Promise.all([fetchJson(totalUrl), fetchJson(intlUrl)]);
  const totals = toYearMapFromGroupBy(totalData.group_by);
  const intl = toYearMapFromGroupBy(intlData.group_by);
  const years = [];
  for (let y = 1950; y <= 2026; y++) {
    const total = totals.get(y) || 0;
    const international = intl.get(y) || 0;
    const pct = total > 0 ? (international / total) * 100 : null;
    const score = pct == null ? null : Math.min(100, (pct / 50) * 100);
    years.push({ year: y, totalWorks: total, internationalWorks: international, internationalSharePct: pct, score });
  }
  return years;
}

async function fetchOpenAlexEvidence() {
  const params = new URLSearchParams({
    'filter': 'has_doi:true,authorships.institutions.country_code:!null,countries_distinct_count:>2,from_publication_date:2025-01-01,to_publication_date:2026-12-31',
    'sort': 'publication_date:desc',
    'per-page': '12',
    'select': 'id,display_name,title,publication_date,doi,authorships,primary_location'
  });
  const url = `https://api.openalex.org/works?${params.toString()}`;
  const data = await fetchJson(url);
  const items = (data.results || []).filter(w => {
    const countries = new Set((w.authorships || []).flatMap(a => (a.institutions || []).map(i => i.country_code)).filter(Boolean));
    return countries.size >= 2;
  }).slice(0, 12);
  return items.map(w => {
    const countries = [...new Set((w.authorships || []).flatMap(a => (a.institutions || []).map(i => i.country_code)).filter(Boolean))];
    const doi = w.doi ? String(w.doi).replace('https://doi.org/', '') : null;
    const landing = w.primary_location?.landing_page_url || w.primary_location?.source?.homepage_url || null;
    const urlOut = doi ? `https://doi.org/${doi}` : landing;
    return {
      id: w.id,
      title: w.display_name || w.title,
      date: w.publication_date,
      countries,
      doi,
      url: urlOut,
      source: 'OpenAlex',
      citation: 'OpenAlex â€¢ DOI Link',
      category: 'Scientific & Technical Collaboration'
    };
  }).filter(x => x.title && x.url && /^https?:\/\//.test(x.url));
}

function parseWorldBankRows(json) {
  const rows = Array.isArray(json) && Array.isArray(json[1]) ? json[1] : [];
  const m = new Map();
  for (const r of rows) {
    const y = Number(r.date);
    const v = r.value === null ? null : Number(r.value);
    if (Number.isFinite(y)) m.set(y, Number.isFinite(v) ? v : null);
  }
  return m;
}

async function fetchWorldBankIndicator(country, indicator) {
  const url = `https://api.worldbank.org/v2/country/${encodeURIComponent(country)}/indicator/${encodeURIComponent(indicator)}?format=json&per_page=20000&date=1960:2026`;
  const json = await fetchJson(url);
  return parseWorldBankRows(json);
}

async function fetchWorldBankTrade() {
  return fetchWorldBankIndicator('WLD', 'NE.TRD.GNFS.ZS');
}

async function fetchWorldBankODA() {
  try {
    const dac = await fetchWorldBankIndicator('DAC', 'DT.ODA.ODAT.KD');
    const has = [...dac.values()].some(v => v != null);
    if (has) return { series: dac, source: 'World Bank WDI (DAC, DT.ODA.ODAT.KD, constant US$)' };
  } catch (_) {}
  const wld = await fetchWorldBankIndicator('WLD', 'DT.ODA.ODAT.KD');
  return { series: wld, source: 'World Bank WDI (WLD, DT.ODA.ODAT.KD)' };
}

async function fetchWorldBankConnectivity() {
  return fetchWorldBankIndicator('WLD', 'IT.NET.USER.ZS');
}

async function fetchUNNewsRSS() {
  const url = 'https://news.un.org/feed/subscribe/en/news/all/rss.xml';
  const xml = await fetchText(url, 'application/rss+xml, application/xml, text/xml');
  const items = [];
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemBlocks) {
    const pick = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      if (!m) return '';
      return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
    };
    const title = pick('title');
    const link = pick('link');
    const pubDate = pick('pubDate');
    const date = pubDate ? new Date(pubDate).toISOString().slice(0, 10) : null;
    if (!title || !link || !/^https?:\/\/news\.un\.org\//.test(link)) continue;
    items.push({
      id: link,
      title,
      date,
      source: 'UN News',
      url: link,
      citation: 'UN News â€¢ Official Report',
      category: 'Multilateral Peacekeeping & Diplomacy'
    });
    if (items.length >= 10) break;
  }
  return items;
}

function nearestAvailable(map, year) {
  if (map.has(year) && map.get(year) != null) return { year, value: map.get(year) };
  for (let d = 1; d <= 70; d++) {
    const y1 = year - d;
    if (map.has(y1) && map.get(y1) != null) return { year: y1, value: map.get(y1) };
    const y2 = year + d;
    if (map.has(y2) && map.get(y2) != null) return { year: y2, value: map.get(y2) };
  }
  return { year: null, value: null };
}

function treatyMilestoneScore(year) {
  let score = 0;
  if (year >= 1945) score += 15; // UN founded (baseline multilateral order)
  if (year >= 1967) score += 10; // Outer Space Treaty
  if (year >= 1995) score += 15; // WTO established
  if (year >= 2015) score += 10; // Paris Accord
  return Math.min(100, score);
}

function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

async function buildUnityData() {
  const [openAlexYearly, openAlexEvidence, tradeMap, odaRes, connectivityMap, unNews] = await Promise.all([
    fetchOpenAlexYearly().catch(e => { console.error('OpenAlex yearly failed:', e.message); return []; }),
    fetchOpenAlexEvidence().catch(e => { console.error('OpenAlex evidence failed:', e.message); return []; }),
    fetchWorldBankTrade().catch(e => { console.error('World Bank trade failed:', e.message); return new Map(); }),
    fetchWorldBankODA().catch(e => { console.error('World Bank ODA failed:', e.message); return { series: new Map(), source: 'World Bank WDI' }; }),
    fetchWorldBankConnectivity().catch(e => { console.error('World Bank connectivity failed:', e.message); return new Map(); }),
    fetchUNNewsRSS().catch(e => { console.error('UN News RSS failed:', e.message); return []; })
  ]);

  const odaMap = odaRes.series || new Map();
  const odaValues = [...odaMap.values()].filter(v => v != null && Number.isFinite(v));
  const odaMax = odaValues.length ? Math.max(...odaValues) : 250000000000;
  const odaBenchmark = Math.max(odaMax, 1);

  const openAlexByYear = new Map(openAlexYearly.map(r => [r.year, r]));
  const weights = { scientific: 30, trade: 25, humanitarian: 25, peacekeeping: 20 };

  const history = [];
  for (let year = 1950; year <= 2026; year++) {
    const sci = openAlexByYear.get(year);
    const sciShare = sci ? sci.internationalSharePct : null;
    const sciScore = sciShare == null ? null : clamp((sciShare / 50) * 100, 0, 100);

    const trade = nearestAvailable(tradeMap, year);
    const tradeScore = trade.value == null ? null : clamp((trade.value / 85) * 100, 0, 100);

    const oda = nearestAvailable(odaMap, year);
    const odaScore = oda.value == null ? null : clamp((oda.value / odaBenchmark) * 100, 0, 100);

    const conn = nearestAvailable(connectivityMap, year);
    const connScore = conn.value == null ? null : clamp(conn.value, 0, 100);
    const treatyScore = treatyMilestoneScore(year);
    const govScore = connScore == null ? treatyScore : clamp(connScore * 0.75 + treatyScore * 0.25, 0, 100);

    history.push({
      year,
      pillars: {
        scientific: { raw: sciShare, rawUnit: 'pct_international_coauthorship', score: sciScore },
        trade: { raw: trade.value, rawUnit: 'trade_pct_gdp', rawYear: trade.year, score: tradeScore },
        humanitarian: { raw: oda.value, rawUnit: 'oda_constant_usd', rawYear: oda.year, score: odaScore },
        peacekeeping: { raw: conn.value, rawUnit: 'internet_users_pct', rawYear: conn.year, treatyScore, score: govScore }
      }
    });
  }

  const pillarKeys = ['scientific', 'trade', 'humanitarian', 'peacekeeping'];
  for (const key of pillarKeys) {
    let last = null;
    for (const row of history) {
      if (row.pillars[key].score != null) { last = row.pillars[key].score; }
      else if (last != null) { row.pillars[key].score = last; row.pillars[key].estimated = true; }
    }
    let next = null;
    for (let i = history.length - 1; i >= 0; i--) {
      const row = history[i];
      if (row.pillars[key].score != null && !row.pillars[key].estimated) { next = row.pillars[key].score; }
      else if (row.pillars[key].score == null && next != null) { row.pillars[key].score = next; row.pillars[key].estimated = true; }
    }
  }

  for (const row of history) {
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    const value = pillarKeys.reduce((sum, k) => sum + (row.pillars[k].score * (weights[k] / total)), 0);
    row.value = Number(value.toFixed(6));
  }

  const latest = history[history.length - 1];
  const baselineScore = latest.value;
  const confidence = 1.4;
  const evidence = [];
  const max = Math.max(openAlexEvidence.length, unNews.length);
  for (let i = 0; i < max; i++) {
    if (openAlexEvidence[i]) evidence.push(openAlexEvidence[i]);
    if (unNews[i]) evidence.push(unNews[i]);
  }
  const filteredEvidence = evidence.filter(x => x && x.url && /^https?:\/\//.test(x.url));

  const out = {
    lastUpdated: new Date().toISOString(),
    index: {
      baselineScore: Number(baselineScore.toFixed(6)),
      confidenceRange: [Number((baselineScore - confidence).toFixed(1)), Number((baselineScore + confidence).toFixed(1))],
      confidenceInterval: confidence,
      label: baselineScore < 25 ? 'Low Functional Integration' : (baselineScore < 50 ? 'Moderate Functional Integration' : (baselineScore < 75 ? 'High Functional Integration' : 'Deep Functional Integration')),
      liveNote: 'Calculated from World Bank & OpenAlex'
    },
    weights,
    pillars: {
      scientific: { name: 'Scientific & Technical Collaboration', score: Number(latest.pillars.scientific.score.toFixed(2)), raw: latest.pillars.scientific.raw, rawUnit: 'pct_international_coauthorship', source: 'OpenAlex', sourceUrl: 'https://api.openalex.org/works' },
      trade: { name: 'Global Trade & Integration', score: Number(latest.pillars.trade.score.toFixed(2)), raw: latest.pillars.trade.raw, rawUnit: 'trade_pct_gdp', rawYear: latest.pillars.trade.rawYear, source: 'World Bank WDI (NE.TRD.GNFS.ZS)', sourceUrl: 'https://api.worldbank.org/v2/country/WLD/indicator/NE.TRD.GNFS.ZS?format=json' },
      humanitarian: { name: 'Humanitarian Aid & Development', score: Number(latest.pillars.humanitarian.score.toFixed(2)), raw: latest.pillars.humanitarian.raw, rawUnit: 'oda_constant_usd', rawYear: latest.pillars.humanitarian.rawYear, source: odaRes.source || 'World Bank WDI', sourceUrl: 'https://api.worldbank.org/v2/country/DAC/indicator/DT.ODA.ODAT.KD?format=json' },
      peacekeeping: { name: 'Global Connectivity & Multilateral Governance', score: Number(latest.pillars.peacekeeping.score.toFixed(2)), raw: latest.pillars.peacekeeping.raw, rawUnit: 'internet_users_pct', rawYear: latest.pillars.peacekeeping.rawYear, treatyScore: latest.pillars.peacekeeping.treatyScore, source: 'World Bank WDI (IT.NET.USER.ZS) + UN treaty milestones', sourceUrl: 'https://api.worldbank.org/v2/country/WLD/indicator/IT.NET.USER.ZS?format=json' }
    },
    history: history.map(r => ({
      year: r.year,
      value: r.value,
      scientific: Number(r.pillars.scientific.score.toFixed(4)),
      trade: Number(r.pillars.trade.score.toFixed(4)),
      humanitarian: Number(r.pillars.humanitarian.score.toFixed(4)),
      peacekeeping: Number(r.pillars.peacekeeping.score.toFixed(4)),
      raw: {
        scientificIntlSharePct: r.pillars.scientific.raw,
        tradePctGdp: r.pillars.trade.raw,
        odaConstantUsd: r.pillars.humanitarian.raw,
        internetUsersPct: r.pillars.peacekeeping.raw
      }
    })),
    evidence: filteredEvidence
  };

  try {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    console.log(`Wrote ${filteredEvidence.length} evidence items (${openAlexEvidence.length} OpenAlex, ${unNews.length} UN News)`);
  } catch (err) {
    console.warn(`Could not write ${OUT}: ${err.message}`);
  }
  console.log(`Baseline ${out.index.baselineScore} range ${out.index.confidenceRange.join('-')}`);
  console.log(`History ${out.history.length} years (${out.history[0].year}-${out.history[out.history.length - 1].year})`);
  return out;
}

async function main() {
  return buildUnityData();
}

module.exports = { main, buildUnityData, OUT };

if (require.main === module) {
  main().catch(err => { console.error(err); process.exit(1); });
}
