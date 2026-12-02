// Pure risk math. No network calls here, so every number is unit-testable.

/** Exit haircut: the share of mark-to-market value you lose by actually selling. */
export function haircutPct(markUsd, realizedUsd) {
  if (!(markUsd > 0) || realizedUsd == null || !Number.isFinite(realizedUsd)) return null;
  return (1 - realizedUsd / markUsd) * 100;
}

/**
 * Constant-product (x*y=k) price-impact model on a pool's USD reserve.
 * Each side holds ~reserve/2. Selling x USD returns x*R/(R+x), so the loss is x/(R+x).
 * Concentrated-liquidity pools can be deeper or shallower near the price; this is a sanity check
 * next to the live quote, not a replacement for it.
 */
export function cpmmHaircutPct(sizeUsd, reserveUsd, feePct = 0) {
  if (!(sizeUsd > 0) || !(reserveUsd > 0)) return null;
  const R = reserveUsd / 2;
  const received = (sizeUsd * (1 - feePct / 100) * R) / (R + sizeUsd * (1 - feePct / 100));
  return (1 - received / sizeUsd) * 100;
}

/** Realized volatility from daily closes (oldest -> newest). */
export function realizedVol(closes) {
  const c = closes.filter((x) => x > 0);
  if (c.length < 8) return null; // need at least a week of returns
  const r = [];
  for (let i = 1; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const variance = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  const daily = Math.sqrt(variance);
  return { dailyPct: daily * 100, annualizedPct: daily * Math.sqrt(365) * 100, observations: r.length };
}

/** One-day 95% value-at-risk under a lognormal approximation (z = 1.645). */
export function var95Usd(markUsd, dailyVolPct) {
  if (!(markUsd > 0) || dailyVolPct == null) return null;
  return markUsd * (1 - Math.exp(-1.645 * (dailyVolPct / 100)));
}

/** Days needed to exit if you never sell more than `participation` of the 24h volume per day. */
export function daysToExit(markUsd, volume24hUsd, participation = 0.1) {
  if (!(markUsd > 0)) return 0;
  if (!(volume24hUsd > 0)) return Infinity;
  return markUsd / (volume24hUsd * participation);
}

/**
 * Largest trade size (USD) whose haircut stays at or under `tolPct`, interpolated in log-size space
 * between measured quote points.
 * @param {{sizeUsd:number, haircutPct:number|null}[]} ladder
 */
export function maxSizeWithin(ladder, tolPct) {
  const pts = ladder.filter((p) => p.haircutPct != null && p.sizeUsd > 0).sort((a, b) => a.sizeUsd - b.sizeUsd);
  if (!pts.length) return { sizeUsd: null, bound: 'no-data' };
  if (pts[0].haircutPct > tolPct) return { sizeUsd: pts[0].sizeUsd, bound: 'below-smallest' };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (b.haircutPct > tolPct) {
      if (b.haircutPct === a.haircutPct) return { sizeUsd: a.sizeUsd, bound: 'interpolated' };
      const f = (tolPct - a.haircutPct) / (b.haircutPct - a.haircutPct);
      const ls = Math.log(a.sizeUsd) + f * (Math.log(b.sizeUsd) - Math.log(a.sizeUsd));
      return { sizeUsd: Math.exp(ls), bound: 'interpolated' };
    }
  }
  return { sizeUsd: pts[pts.length - 1].sizeUsd, bound: 'above-largest' };
}

// Issuer-backed stablecoins whose mint/freeze authority is expected (regulated issuer controls).
export const ISSUER_CONTROLLED = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC (Circle)
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT (Tether)
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', // PYUSD (Paxos)
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', // USD1 (World Liberty Financial)
]);

/**
 * Transparent points-based risk grade. Each rule adds points and a human-readable reason.
 * @param {object} p position facts (all optional)
 */
export function grade(p) {
  const reasons = [];
  let pts = 0;
  const add = (n, why) => { if (n > 0) { pts += n; reasons.push({ points: n, why }); } };

  if (p.noRoute) add(4, 'No aggregator route to sell this position right now');
  else if (p.haircutPct != null) {
    const h = p.haircutPct;
    if (h > 25) add(4, `Selling the full position loses ${h.toFixed(1)}% to price impact and fees`);
    else if (h > 10) add(3, `Selling the full position loses ${h.toFixed(1)}%`);
    else if (h > 3) add(2, `Selling the full position loses ${h.toFixed(1)}%`);
    else if (h > 1) add(1, `Selling the full position loses ${h.toFixed(1)}%`);
  }
  if (p.daysToExit != null) {
    const d = p.daysToExit;
    if (d === Infinity) add(3, 'No 24h trading volume recorded');
    else if (d > 30) add(3, `~${Math.round(d)} days to exit at 10% of daily volume`);
    else if (d > 7) add(2, `~${Math.round(d)} days to exit at 10% of daily volume`);
    else if (d > 1) add(1, `~${d.toFixed(1)} days to exit at 10% of daily volume`);
  }
  if (!p.issuerControlled) {
    if (p.mintAuthority) add(2, 'Mint authority is live: supply can be inflated');
    if (p.freezeAuthority) add(2, 'Freeze authority is live: your tokens can be frozen');
  }
  if (p.issuerControlled && (p.mintAuthority || p.freezeAuthority)) {
    reasons.push({ points: 0, why: 'Issuer-backed stablecoin: mint/freeze authority is held by the issuer, as expected' });
  }
  if (p.isHoneypot === 'yes') add(4, 'CoinGecko flags this token as a honeypot (sells may fail)');
  if (p.permanentDelegate) add(3, 'Token-2022 permanent delegate can move or burn any holder\'s tokens');
  if (p.transferFeeBps > 0) add(1, `Token-2022 transfer fee of ${(p.transferFeeBps / 100).toFixed(2)}% on every transfer`);
  if (p.top10Pct != null && !p.issuerControlled) {
    if (p.top10Pct > 80) add(2, `Top 10 accounts hold ${p.top10Pct.toFixed(0)}% of supply`);
    else if (p.top10Pct > 50) add(1, `Top 10 accounts hold ${p.top10Pct.toFixed(0)}% of supply`);
  }
  if (p.annualVolPct != null) {
    if (p.annualVolPct > 300) add(2, `Realized volatility ${p.annualVolPct.toFixed(0)}% annualized`);
    else if (p.annualVolPct > 150) add(1, `Realized volatility ${p.annualVolPct.toFixed(0)}% annualized`);
  }
  const letter = pts <= 1 ? 'A' : pts <= 3 ? 'B' : pts <= 5 ? 'C' : pts <= 8 ? 'D' : 'E';
  return { grade: letter, points: pts, reasons };
}

/** Portfolio roll-up. Positions not analysed are carried at mark and reported separately. */
export function summarize(positions) {
  let mark = 0, realizable = 0, analyzedMark = 0, var95 = 0, unanalyzedMark = 0, noRouteMark = 0;
  for (const p of positions) {
    mark += p.markUsd || 0;
    if (p.analyzed && p.noRoute) {
      noRouteMark += p.markUsd; // no live exit price: excluded from the haircut, shown separately
      if (p.var95Usd) var95 += p.var95Usd;
    } else if (p.analyzed) {
      analyzedMark += p.markUsd;
      realizable += p.realizedUsd ?? 0;
      if (p.var95Usd) var95 += p.var95Usd; // sum = no diversification credit (conservative)
    } else {
      unanalyzedMark += p.markUsd || 0;
    }
  }
  const haircutUsd = analyzedMark - realizable;
  return {
    markUsd: mark,
    analyzedMarkUsd: analyzedMark,
    realizableUsd: realizable,
    haircutUsd,
    haircutPct: analyzedMark > 0 ? (haircutUsd / analyzedMark) * 100 : null,
    var95UsdUndiversified: var95,
    unanalyzedMarkUsd: unanalyzedMark,
    noRouteMarkUsd: noRouteMark,
  };
}
