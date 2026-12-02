// Haircut front end: vanilla JS, no build step.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const EXAMPLE_WALLET = 'F34Pd6DgZKE6iRDe5CRLauHSaonkqxZHv9dSjsR7syJd';

function usd(n, opts = {}) {
  if (n == null || !Number.isFinite(n)) return '<span class="muted">n/a</span>';
  const a = Math.abs(n);
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4 && !opts.full) return `$${(n / 1e3).toFixed(1)}k`;
  if (a >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
  if (a === 0) return '$0';
  if (a >= 0.01) return `$${n.toFixed(4)}`;
  // small prices: show 4 significant digits
  return `$${n.toPrecision(4)}`;
}
// money totals: never show sub-cent noise
const money = (n) => {
  if (n == null || !Number.isFinite(n)) return usd(n);
  if (Math.abs(n) < 0.005) return '$0.00';
  if (n < 0) return `−${money(-n)}`;
  return n < 1 ? `$${n.toFixed(2)}` : usd(n);
};
const compact = (n) => (n >= 1e6 ? `$${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${+(n / 1e3).toFixed(1)}k` : `$${n}`);
const pct = (n, d = 2) => (n == null || !Number.isFinite(n) ? '<span class="muted">n/a</span>' : Math.abs(n) < 0.5 * 10 ** -d ? `${(0).toFixed(d)}%` : `${n.toFixed(d)}%`);
const amt = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : n.toLocaleString('en-US', { maximumFractionDigits: 4 }));
const days = (d) => (d == null ? '–' : d === 'Infinity' || d === Infinity ? '<span class="neg">∞</span>' : d < 0.1 ? '<0.1' : d.toFixed(1));
const hcClass = (h) => (h == null ? '' : h > 10 ? 'neg' : h > 3 ? 'warn' : '');
const gradeBadge = (g) => `<span class="grade g-${esc(g)}" title="Risk grade">${esc(g)}</span>`;
const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

// ---------- mode pill ----------
fetch('/api/health').then((r) => r.json()).then((h) => {
  const el = $('#mode');
  el.textContent = h.coingeckoMode === 'keyless' ? 'CoinGecko · keyless mode' : `CoinGecko API · ${h.coingeckoMode} key`;
  el.title = h.dataSource;
  el.classList.toggle('live', h.coingeckoMode !== 'keyless');
}).catch(() => {});

// ---------- Phantom (read-only) ----------
$('#phantom').addEventListener('click', async () => {
  const provider = window.phantom?.solana || window.solana;
  if (!provider?.isPhantom) {
    window.open('https://phantom.app/', '_blank', 'noopener');
    return;
  }
  try {
    const { publicKey } = await provider.connect();
    $('#wallet').value = publicKey.toString();
    $('#wallet-form').requestSubmit();
  } catch (e) { showError('#wallet-error', `Phantom: ${e.message}`); }
});

function showError(sel, msg) { const el = $(sel); el.textContent = msg; el.classList.toggle('hidden', !msg); }

// ---------- wallet scan ----------
let lastReport = null;
$('#wallet-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const wallet = $('#wallet').value.trim();
  if (!wallet) return;
  history.replaceState(null, '', `?wallet=${encodeURIComponent(wallet)}`);
  runScan(wallet);
});

function runScan(wallet) {
  showError('#wallet-error', '');
  $('#wallet-result').innerHTML = '';
  const prog = $('#progress');
  prog.classList.remove('hidden');
  $('.fill', prog).style.width = '3%';
  $('.msg', prog).textContent = 'Starting…';
  const es = new EventSource(`/api/scan?wallet=${encodeURIComponent(wallet)}`);
  es.addEventListener('progress', (e) => {
    const d = JSON.parse(e.data);
    $('.fill', prog).style.width = `${d.pct ?? 10}%`;
    $('.msg', prog).textContent = d.message;
  });
  es.addEventListener('result', (e) => {
    es.close();
    prog.classList.add('hidden');
    lastReport = JSON.parse(e.data);
    renderWallet(lastReport);
  });
  es.addEventListener('fail', (e) => { es.close(); prog.classList.add('hidden'); showError('#wallet-error', JSON.parse(e.data).error); });
  es.onerror = () => { if (es.readyState === EventSource.CLOSED) return; es.close(); prog.classList.add('hidden'); showError('#wallet-error', 'Lost connection to the server.'); };
}

function flagsFor(p) {
  const f = [];
  const m = p.mintInfo || {};
  if (p.noRoute) f.push('<span class="chip bad">no route</span>');
  if (!p.issuerControlled && m.mintAuthority) f.push('<span class="chip bad">mintable</span>');
  if (!p.issuerControlled && m.freezeAuthority) f.push('<span class="chip bad">freezable</span>');
  if (m.permanentDelegate) f.push('<span class="chip bad">perm. delegate</span>');
  if (m.transferFeeBps > 0) f.push(`<span class="chip warn">fee ${(m.transferFeeBps / 100).toFixed(2)}%</span>`);
  if (p.holders?.isHoneypot === 'yes') f.push('<span class="chip bad">honeypot</span>');
  if (p.volume24hUsd === 0) f.push('<span class="chip warn">no 24h volume</span>');
  if (p.issuerControlled) f.push('<span class="chip">issuer stablecoin</span>');
  return f.join('');
}

function sparkline(closes, w = 220, h = 48) {
  const c = (closes || []).filter((x) => x > 0);
  if (c.length < 2) return '<span class="muted">no price history</span>';
  const min = Math.min(...c), max = Math.max(...c), span = max - min || 1;
  const pts = c.map((v, i) => `${(i / (c.length - 1)) * w},${h - 4 - ((v - min) / span) * (h - 8)}`).join(' ');
  const up = c[c.length - 1] >= c[0];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${up ? '#14f195' : '#ff5c7a'}" stroke-width="2" points="${pts}"/></svg>`;
}

function assetCell(p) {
  const img = p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ph"></span>';
  const name = p.coingeckoUrl ? `<a href="${esc(p.coingeckoUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">${esc(p.name)}</a>` : esc(p.name);
  return `<div class="asset">${img}<div><div class="sym">${esc(p.symbol)}</div><div class="nm">${name}</div></div></div>`;
}

function renderWallet(r) {
  const s = r.summary;
  const realizableTotal = s.realizableUsd + s.unanalyzedMarkUsd; // unanalysed carried at mark
  const analysed = r.positions.filter((p) => p.analyzed);
  const worst = analysed.filter((p) => !p.isNumeraire).sort((a, b) => ((b.markUsd - (b.realizedUsd ?? 0)) - (a.markUsd - (a.realizedUsd ?? 0))))[0];
  const stuckShare = s.markUsd > 0 ? (s.noRouteMarkUsd / s.markUsd) * 100 : 0;

  let headline = `If this wallet sold everything right now it would get about <b>${money(realizableTotal)}</b> for holdings marked at ${money(s.markUsd)}.`;
  if (s.noRouteMarkUsd > 0) headline += ` <b>${money(s.noRouteMarkUsd)}</b> (${stuckShare.toFixed(0)}% of mark) has no live sell route at all.`;
  else if (worst && worst.haircutPct > 1) headline += ` The costliest exit is <b>${esc(worst.symbol)}</b>, losing ${pct(worst.haircutPct, 1)} to price impact.`;

  const segs = [
    { v: s.realizableUsd, c: '#14f195', l: 'Realizable now (live quotes)' },
    { v: s.haircutUsd > 0 ? s.haircutUsd : 0, c: '#ffb547', l: 'Lost to exit cost' },
    { v: s.noRouteMarkUsd, c: '#ff5c7a', l: 'No live route' },
    { v: s.unanalyzedMarkUsd, c: '#3a4560', l: 'Small positions (at mark)' },
  ];
  const tot = segs.reduce((a, x) => a + x.v, 0) || 1;

  const rows = r.positions.filter((p) => p.analyzed).map((p, i) => `
    <tr class="row" data-i="${i}">
      <td>${assetCell(p)}</td>
      <td>${amt(p.amount)}</td>
      <td>${usd(p.priceUsd)}</td>
      <td>${money(p.markUsd)}</td>
      <td>${p.noRoute ? '<span class="neg">no route</span>' : money(p.realizedUsd)}</td>
      <td class="${hcClass(p.haircutPct)}">${p.isNumeraire ? '<span class="muted">base</span>' : pct(p.haircutPct)}</td>
      <td>${p.isNumeraire ? '–' : p.quote?.quarter?.ok ? pct(p.quote.quarter.haircutPct) : '<span class="muted">n/a</span>'}</td>
      <td>${days(p.daysToExit)}</td>
      <td>${p.vol ? pct(p.vol.annualizedPct, 0) : '<span class="muted">n/a</span>'}</td>
      <td>${p.holders?.top10Pct != null ? pct(p.holders.top10Pct, 0) : '<span class="muted">n/a</span>'}</td>
      <td class="flags">${flagsFor(p)}</td>
      <td>${gradeBadge(p.risk?.grade ?? '?')}</td>
    </tr>
    <tr class="detail hidden" data-d="${i}"><td colspan="12">${detail(p)}</td></tr>`).join('');

  $('#wallet-result').innerHTML = `
    <div class="headline">${headline}
      <div class="stack">${segs.filter((x) => x.v > 0).map((x) => `<div style="width:${(x.v / tot) * 100}%;background:${x.c}" title="${x.l}"></div>`).join('')}</div>
      <div class="legend">${segs.filter((x) => x.v > 0).map((x) => `<span><i style="background:${x.c}"></i>${x.l} ${money(x.v)}</span>`).join('')}</div>
    </div>
    <div class="cards">
      <div class="card"><div class="k">Mark value</div><div class="v">${money(s.markUsd)}</div><div class="s">CoinGecko prices</div></div>
      <div class="card"><div class="k">Sell-all value</div><div class="v green">${money(realizableTotal)}</div><div class="s">live Jupiter quotes</div></div>
      <div class="card"><div class="k">Exit haircut</div><div class="v amber">${money(s.haircutUsd)}</div><div class="s">${pct(s.haircutPct)} of routable value</div></div>
      <div class="card"><div class="k">No live route</div><div class="v ${s.noRouteMarkUsd > 0 ? 'red' : ''}">${money(s.noRouteMarkUsd)}</div><div class="s">marked, but can't be sold now</div></div>
      <div class="card"><div class="k">1-day VaR 95%</div><div class="v">${money(s.var95UsdUndiversified)}</div><div class="s">undiversified, from 30d vol</div></div>
    </div>
    <table>
      <thead><tr><th>Asset</th><th>Amount</th><th>Price</th><th>Mark</th><th>Sell all</th><th>Haircut</th><th>Sell 25%</th><th>Days out</th><th>Vol 30d</th><th>Top 10</th><th style="text-align:left">Flags</th><th>Grade</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="notes">
      ${r.notes.map((n) => `<div>• ${esc(n)}</div>`).join('')}
      ${r.unpriced.length ? `<div>• ${r.unpriced.length} token(s) have no CoinGecko price on Solana and are left out (often spam airdrops).</div>` : ''}
      <div>• Wallet <code>${esc(short(r.owner))}</code> at slot ${esc(r.slot)}, SOL ${usd(r.solUsd)}, scanned ${esc(new Date(r.finishedAt).toLocaleString())}. ${esc(r.dataSource)}.</div>
    </div>
    <div class="actions"><button class="ghost" id="dl-json">Download JSON</button><button class="ghost" id="dl-csv">Download CSV</button></div>`;

  document.querySelectorAll('#wallet-result tr.row').forEach((tr) => tr.addEventListener('click', () => {
    document.querySelector(`#wallet-result tr[data-d="${tr.dataset.i}"]`).classList.toggle('hidden');
  }));
  document.querySelectorAll('#wallet-result [data-size]').forEach((b) => b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    $('#mint').value = b.dataset.size;
    showTab('token');
    $('#token-form').requestSubmit();
  }));
  $('#dl-json').onclick = () => download(`haircut-${r.owner}.json`, JSON.stringify(r, null, 2), 'application/json');
  $('#dl-csv').onclick = () => download(`haircut-${r.owner}.csv`, toCsv(r), 'text/csv');
}

function detail(p) {
  const m = p.mintInfo || {};
  const q = p.quote?.full;
  const reasons = (p.risk?.reasons || []).map((x) => `<li><span class="pts">${x.points ? '+' + x.points : '·'}</span>${esc(x.why)}</li>`).join('') || '<li class="muted">No risk points.</li>';
  return `<div class="detail-grid">
    <div>
      <div class="muted" style="margin-bottom:6px">Why grade ${esc(p.risk?.grade)} (${p.risk?.points ?? 0} points)</div>
      <ul class="reasons">${reasons}</ul>
      ${p.isNumeraire ? '' : `<div style="margin-top:10px"><button class="ghost" style="height:30px" data-size="${esc(p.mint)}">Size a trade in ${esc(p.symbol)} →</button></div>`}
    </div>
    <div>
      ${sparkline(p.closes)}
      <div class="kv" style="margin-top:8px">
        <span>Mint</span><span><code>${esc(short(p.mint))}</code> ${esc(p.program || '')}</span>
        ${p.isNumeraire ? '' : `<span>Sell route</span><span>${q?.ok ? esc(q.route.join(' → ')) : `<span class="neg">${esc(q?.reason || 'n/a')}</span>`}</span>
        <span>CPMM model</span><span>${pct(p.modelHaircutPct)} on ${usd(p.reserveUsd)} reserve</span>
        <span>Liquidity / 24h vol</span><span>${usd(p.reserveUsd)} / ${usd(p.volume24hUsd)}</span>
        <span>Mint authority</span><span>${m.mintAuthority ? `<code>${esc(short(m.mintAuthority))}</code>` : 'renounced'}</span>
        <span>Freeze authority</span><span>${m.freezeAuthority ? `<code>${esc(short(m.freezeAuthority))}</code>` : 'none'}</span>
        <span>Holders</span><span>${p.holders?.holdersCount != null ? p.holders.holdersCount.toLocaleString() : 'n/a'}${p.holders?.top10Pct != null ? `, top 10 hold ${pct(p.holders.top10Pct, 1)}` : ''}</span>`}
        <span>Volatility</span><span>${p.vol ? `${pct(p.vol.dailyPct)} daily, ${esc(p.vol.source)}` : 'n/a'}</span>
        <span>1-day VaR 95%</span><span>${money(p.var95Usd)}</span>
      </div>
    </div>
  </div>`;
}

function toCsv(r) {
  const head = ['symbol', 'mint', 'amount', 'price_usd', 'mark_usd', 'sell_all_usd', 'haircut_pct', 'sell_25pct_haircut_pct', 'cpmm_model_pct', 'days_to_exit', 'vol_30d_annual_pct', 'top10_pct', 'mint_authority', 'freeze_authority', 'grade', 'route_or_reason'];
  const lines = [head.join(',')];
  for (const p of r.positions) {
    lines.push([p.symbol, p.mint, p.amount, p.priceUsd, p.markUsd, p.realizedUsd ?? '', p.haircutPct ?? '', p.quote?.quarter?.haircutPct ?? '', p.modelHaircutPct ?? '', p.daysToExit ?? '', p.vol?.annualizedPct ?? '', p.holders?.top10Pct ?? '', p.mintInfo?.mintAuthority ?? '', p.mintInfo?.freezeAuthority ?? '', p.risk?.grade ?? (p.analyzed ? '' : 'not analysed'), p.quote?.full ? (p.quote.full.ok ? p.quote.full.route.join('>') : p.quote.full.reason) : '']
      .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
  }
  return lines.join('\n');
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

// ---------- token sizer ----------
$('#token-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const mint = $('#mint').value.trim();
  if (!mint) return;
  showError('#token-error', '');
  $('#token-result').innerHTML = '';
  $('#token-loading').classList.remove('hidden');
  try {
    const res = await fetch(`/api/token?mint=${encodeURIComponent(mint)}&sizes=${encodeURIComponent($('#sizes').value)}`);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    renderToken(body);
  } catch (e) {
    showError('#token-error', e.message);
  } finally {
    $('#token-loading').classList.add('hidden');
  }
});

function ladderChart(ladder, w = 640, h = 260) {
  const pts = ladder.filter((l) => l.sizeUsd > 0);
  if (!pts.length) return '';
  const pad = { l: 46, r: 14, t: 14, b: 34 };
  const xs = pts.map((p) => Math.log10(p.sizeUsd));
  const xmin = Math.min(...xs), xmax = Math.max(...xs) || xmin + 1;
  const ys = pts.flatMap((p) => [p.haircutPct, p.modelHaircutPct]).filter((v) => v != null);
  const raw = Math.max(1, ...ys) * 1.05;
  const step = [0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50].find((st) => raw / st <= 5) || 100;
  const ymax = Math.ceil(raw / step) * step;
  const X = (s) => pad.l + ((Math.log10(s) - xmin) / (xmax - xmin || 1)) * (w - pad.l - pad.r);
  const Y = (v) => h - pad.b - (Math.max(0, v) / ymax) * (h - pad.t - pad.b);
  const line = (key, color, dash) => {
    const seg = pts.filter((p) => p[key] != null);
    if (!seg.length) return '';
    return `<polyline fill="none" stroke="${color}" stroke-width="2.5" ${dash ? 'stroke-dasharray="6 5"' : ''} points="${seg.map((p) => `${X(p.sizeUsd)},${Y(p[key])}`).join(' ')}"/>` +
      seg.map((p) => `<circle cx="${X(p.sizeUsd)}" cy="${Y(p[key])}" r="4" fill="${color}"><title>${p.sizeUsd} USD: ${p[key].toFixed(2)}%</title></circle>`).join('');
  };
  const ticks = []; for (let v = 0; v <= ymax + 1e-9; v += step) ticks.push(v);
  const grid = ticks.map((v) => { return `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#232b3d"/><text x="${pad.l - 6}" y="${Y(v) + 4}" fill="#8a93a8" font-size="11" text-anchor="end">${+v.toFixed(2)}%</text>`; }).join('');
  const xl = pts.map((p) => `<text x="${X(p.sizeUsd)}" y="${h - 12}" fill="#8a93a8" font-size="11" text-anchor="middle">${compact(p.sizeUsd)}</text>`).join('');
  const tol = [1, 3, 5].filter((t) => t < ymax).map((t) => `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#ffb54755" stroke-dasharray="2 4"/>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%">${grid}${tol}${line('modelHaircutPct', '#9945ff', true)}${line('haircutPct', '#14f195')}${xl}</svg>
    <div class="legend"><span><i style="background:#14f195"></i>Live Jupiter quote vs CoinGecko price</span><span><i style="background:#9945ff"></i>CPMM model on CoinGecko reserve</span><span><i style="background:#ffb547"></i>1% / 3% / 5% lines</span></div>`;
}

function renderToken(r) {
  const t = r.token;
  const m = r.mintInfo;
  const ms = (k) => {
    const x = r.maxSize[k];
    if (!x || x.sizeUsd == null) return '<span class="muted">n/a</span>';
    if (x.bound === 'below-smallest') return `< ${usd(x.sizeUsd)}`;
    if (x.bound === 'above-largest') return `> ${usd(x.sizeUsd)}`;
    return usd(x.sizeUsd);
  };
  const reasons = (r.risk.reasons || []).map((x) => `<li><span class="pts">${x.points ? '+' + x.points : '·'}</span>${esc(x.why)}</li>`).join('') || '<li class="muted">No risk points.</li>';
  $('#token-result').innerHTML = `
    <div class="tokenhead">
      ${t.image ? `<img src="${esc(t.image)}" alt="" referrerpolicy="no-referrer">` : ''}
      <div><h2>${esc(t.name)} <span class="muted">${esc(t.symbol)}</span> ${gradeBadge(r.risk.grade)}</h2>
      <div class="muted"><code>${esc(t.address)}</code> ${t.coingeckoUrl ? `· <a href="${esc(t.coingeckoUrl)}" target="_blank" rel="noopener">View on CoinGecko</a>` : ''}</div></div>
    </div>
    <div class="cards">
      <div class="card"><div class="k">Price</div><div class="v">${usd(t.priceUsd)}</div><div class="s">CoinGecko onchain</div></div>
      <div class="card"><div class="k">Liquidity</div><div class="v">${usd(t.reserveUsd)}</div><div class="s">24h vol ${usd(t.volume24hUsd)}</div></div>
      <div class="card"><div class="k">Max size ≤ 1%</div><div class="v green">${ms(1)}</div><div class="s">exit cost, interpolated</div></div>
      <div class="card"><div class="k">Max size ≤ 3% / 5%</div><div class="v amber" style="font-size:20px">${ms(3)} / ${ms(5)}</div><div class="s">exit cost, interpolated</div></div>
      <div class="card"><div class="k">Vol 30d</div><div class="v">${r.vol ? pct(r.vol.annualizedPct, 0) : 'n/a'}</div><div class="s">${r.vol ? `${pct(r.vol.dailyPct)} daily` : 'not enough history'}</div></div>
    </div>
    <div class="two">
      <div class="chart"><div class="muted" style="margin-bottom:6px">Exit cost by trade size</div>${ladderChart(r.ladder)}</div>
      <div class="card">
        <div class="muted" style="margin-bottom:6px">Why grade ${esc(r.risk.grade)} at ${usd(r.refSizeUsd)} (${r.risk.points} points)</div>
        <ul class="reasons">${reasons}</ul>
        <div class="kv" style="margin-top:12px">
          <span>Mint authority</span><span>${m.mintAuthority ? `<code>${esc(short(m.mintAuthority))}</code>` : 'renounced'}</span>
          <span>Freeze authority</span><span>${m.freezeAuthority ? `<code>${esc(short(m.freezeAuthority))}</code>` : 'none'}</span>
          <span>Program</span><span>${esc(m.program || 'n/a')}${m.extensions?.length ? ` · ${esc(m.extensions.join(', '))}` : ''}</span>
          <span>Holders</span><span>${r.holders?.holdersCount != null ? r.holders.holdersCount.toLocaleString() : 'n/a'}${r.holders?.top10Pct != null ? `, top 10 hold ${pct(r.holders.top10Pct, 1)}` : ''}</span>
          <span>Honeypot check</span><span>${esc(r.holders?.isHoneypot ?? 'n/a')}</span>
          <span>30d price</span><span>${sparkline(r.closes, 180, 36)}</span>
        </div>
      </div>
    </div>
    <div class="section-title">Quote ladder</div>
    <table><thead><tr><th>Sell size</th><th>You receive</th><th>Live haircut</th><th>CPMM model</th><th style="text-align:left">Route</th></tr></thead><tbody>
      ${r.ladder.map((l) => `<tr><td>${usd(l.sizeUsd, { full: true })}</td><td>${usd(l.realizedUsd, { full: true })}</td><td class="${hcClass(l.haircutPct)}">${pct(l.haircutPct)}</td><td>${pct(l.modelHaircutPct)}</td><td style="text-align:left">${l.haircutPct != null ? esc(l.route.join(' → ')) : `<span class="neg">${esc(l.reason || 'no route')}</span>`}</td></tr>`).join('')}
    </tbody></table>
    <div class="section-title">Deepest pools (CoinGecko)</div>
    <table><thead><tr><th>Pool</th><th>DEX</th><th>Reserve</th><th>24h volume</th><th>24h change</th><th>Created</th></tr></thead><tbody>
      ${r.pools.map((p) => `<tr><td><a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener">${esc(p.name)}</a></td><td>${esc(p.dex || '')}</td><td>${usd(p.reserveUsd)}</td><td>${usd(p.volume24hUsd)}</td><td class="${p.priceChange24hPct < 0 ? 'neg' : 'pos'}">${pct(p.priceChange24hPct)}</td><td>${p.createdAt ? esc(p.createdAt.slice(0, 10)) : ''}</td></tr>`).join('')}
    </tbody></table>
    <div class="notes">${esc(r.dataSource)} · SOL ${usd(r.solUsd)} · generated ${esc(new Date(r.generatedAt).toLocaleString())}</div>`;
}

// ---------- deep links ----------
const params = new URLSearchParams(location.search);
if (params.get('wallet')) { $('#wallet').value = params.get('wallet'); runScan(params.get('wallet')); }
else if (params.get('mint')) { $('#mint').value = params.get('mint'); showTab('token'); $('#token-form').requestSubmit(); }
else {
  $('.hint').insertAdjacentHTML('beforeend', ` Try an <span class="example" id="ex">example wallet</span>.`);
  $('#ex').onclick = () => { $('#wallet').value = EXAMPLE_WALLET; $('#wallet-form').requestSubmit(); };
}
