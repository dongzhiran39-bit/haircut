// Orchestration: pulls CoinGecko, Solana RPC and Jupiter data together into a risk report.
import * as cg from './coingecko.js';
import * as sol from './solana.js';
import { quoteSellForSol } from './jupiter.js';
import * as risk from './risk.js';
import { MINTS, app } from './config.js';

const MAX_MINTS = 150;
const DUST_USD = 1;

const coinUrl = (t) =>
  t?.coingeckoCoinId
    ? `https://www.coingecko.com/en/coins/${t.coingeckoCoinId}`
    : t?.topPools?.[0]?.address
      ? `https://www.geckoterminal.com/solana/pools/${t.topPools[0].address}`
      : null;

const rawFor = (usd, priceUsd, decimals) => {
  const units = usd / priceUsd;
  // BigInt via string to avoid float overflow on 18-decimal tokens
  const raw = BigInt(Math.floor(units * 10 ** Math.min(decimals, 9))) * 10n ** BigInt(Math.max(0, decimals - 9));
  return raw;
};

function scaleRaw(raw, fraction) {
  const big = BigInt(raw);
  return (big * BigInt(Math.round(fraction * 1e6))) / 1_000_000n;
}

async function exitQuote(mint, raw, markUsd, solUsd) {
  const q = await quoteSellForSol(mint, raw);
  if (!q.ok) return { ok: false, reason: q.reason, markUsd };
  const outSol = Number(q.outLamports) / 1e9;
  const realizedUsd = outSol * solUsd;
  return {
    ok: true,
    markUsd,
    outSol,
    realizedUsd,
    haircutPct: risk.haircutPct(markUsd, realizedUsd),
    jupiterPriceImpactPct: q.priceImpactPct,
    route: q.route,
  };
}

/**
 * 30-day realized volatility. Listed coins use CoinGecko's cross-venue daily price;
 * long-tail tokens fall back to daily OHLCV of their deepest Solana pool.
 */
async function volatility(token) {
  if (token?.coingeckoCoinId) {
    try {
      const closes = (await cg.coinDailyCloses(token.coingeckoCoinId, 30)).map((x) => x.c);
      const vol = risk.realizedVol(closes);
      if (vol) return { vol: { ...vol, source: 'coin market_chart (all venues)' }, closes };
    } catch { /* fall through to pool OHLCV */ }
  }
  const pool = token?.topPools?.[0];
  if (!pool) return { vol: null, closes: [] };
  try {
    const candles = await cg.poolOhlcvDaily(pool.address, token.address, 31);
    const closes = candles.map((c) => c.c);
    const vol = risk.realizedVol(closes);
    return { vol: vol ? { ...vol, source: `pool OHLCV ${pool.name}` } : null, closes };
  } catch (e) {
    return { vol: null, closes: [], error: e.message };
  }
}

async function holders(mint) {
  try { return await cg.tokenInfo(mint); } catch (e) { return { error: e.message }; }
}

/**
 * Full wallet scan.
 * @param {string} owner wallet address
 * @param {{onProgress?:(msg:string, pct?:number)=>void, maxPositions?:number}} opt
 */
export async function scanWallet(owner, opt = {}) {
  const progress = opt.onProgress || (() => {});
  const maxPositions = opt.maxPositions ?? app.maxPositions;
  if (!sol.isAddress(owner)) throw new Error('Not a valid Solana address');
  const startedAt = new Date().toISOString();

  progress('Reading balances from Solana RPC', 5);
  const h = await sol.walletHoldings(owner);
  const notes = [];
  let tokens = h.tokens;
  if (tokens.length > MAX_MINTS) {
    notes.push(`Wallet holds ${tokens.length} token mints; the ${MAX_MINTS} largest balances by raw amount were priced.`);
    tokens = [...tokens].sort((a, b) => (BigInt(b.raw) > BigInt(a.raw) ? 1 : -1)).slice(0, MAX_MINTS);
  }

  progress(`Pricing ${tokens.length + 1} assets with CoinGecko onchain data`, 15);
  const info = await cg.tokensMulti([MINTS.WSOL, ...tokens.map((t) => t.mint)]);
  const solInfo = info.get(MINTS.WSOL);
  const solUsd = solInfo?.priceUsd;
  if (!solUsd) throw new Error('CoinGecko returned no SOL price');

  // Native SOL plus any wrapped SOL account are one position.
  const wsol = tokens.find((t) => t.mint === MINTS.WSOL);
  const solAmount = h.sol + (wsol?.amount || 0);
  const positions = [];
  if (solAmount > 0) {
    positions.push({
      mint: MINTS.WSOL, symbol: 'SOL', name: 'Solana', image: solInfo.image, program: 'native',
      amount: solAmount, priceUsd: solUsd, markUsd: solAmount * solUsd,
      reserveUsd: solInfo.reserveUsd, volume24hUsd: solInfo.volume24hUsd, coingeckoUrl: coinUrl(solInfo),
      isNumeraire: true,
    });
  }
  const unpriced = [];
  for (const t of tokens) {
    if (t.mint === MINTS.WSOL) continue;
    const ti = info.get(t.mint);
    if (!ti || !(ti.priceUsd > 0)) { unpriced.push({ mint: t.mint, amount: t.amount }); continue; }
    positions.push({
      mint: t.mint, symbol: ti.symbol, name: ti.name, image: ti.image, program: t.program,
      amount: t.amount, raw: t.raw, decimals: t.decimals, priceUsd: ti.priceUsd, markUsd: t.amount * ti.priceUsd,
      reserveUsd: ti.reserveUsd, volume24hUsd: ti.volume24hUsd, fdvUsd: ti.fdvUsd,
      topPool: ti.topPools?.[0] || null, coingeckoUrl: coinUrl(ti),
    });
  }
  positions.sort((a, b) => b.markUsd - a.markUsd);

  const work = positions.filter((p) => !p.isNumeraire && p.markUsd >= DUST_USD).slice(0, maxPositions);
  const skipped = positions.filter((p) => !p.isNumeraire && !work.includes(p));
  if (skipped.length) notes.push(`${skipped.length} position(s) under $${DUST_USD} or beyond the top ${maxPositions} are carried at mark value without a risk workup.`);

  progress('Reading mint authorities from Solana', 25);
  const mints = await sol.mintInfo(work.map((p) => p.mint));

  let done = 0;
  const total = work.length + (positions[0]?.isNumeraire || positions.some((p) => p.isNumeraire) ? 1 : 0);
  const tick = (sym) => progress(`Analysed ${sym} (${++done}/${total})`, 30 + Math.round((65 * done) / Math.max(total, 1)));

  await Promise.all([
    ...work.map(async (p) => {
      const m = mints.get(p.mint) || {};
      const ti = info.get(p.mint);
      const [full, quarter, v, hold] = await Promise.all([
        exitQuote(p.mint, p.raw, p.markUsd, solUsd),
        exitQuote(p.mint, scaleRaw(p.raw, 0.25), p.markUsd * 0.25, solUsd),
        volatility(ti),
        holders(p.mint),
      ]);
      Object.assign(p, {
        analyzed: true,
        quote: { full, quarter },
        noRoute: !full.ok,
        realizedUsd: full.ok ? full.realizedUsd : null,
        haircutPct: full.ok ? full.haircutPct : null,
        // CPMM estimate is only shown when the reserve is backed by real trading in the last 24h.
        modelHaircutPct: p.volume24hUsd > 0 ? risk.cpmmHaircutPct(p.markUsd, p.reserveUsd) : null,
        daysToExit: risk.daysToExit(p.markUsd, p.volume24hUsd),
        vol: v.vol, closes: v.closes,
        var95Usd: v.vol ? risk.var95Usd(p.markUsd, v.vol.dailyPct) : null,
        mintInfo: { mintAuthority: m.mintAuthority ?? null, freezeAuthority: m.freezeAuthority ?? null, extensions: m.extensions || [], permanentDelegate: m.permanentDelegate ?? null, transferFeeBps: m.transferFeeBps || 0 },
        holders: hold,
        issuerControlled: risk.ISSUER_CONTROLLED.has(p.mint),
      });
      p.risk = risk.grade({
        noRoute: p.noRoute, haircutPct: p.haircutPct, daysToExit: p.daysToExit,
        mintAuthority: p.mintInfo.mintAuthority, freezeAuthority: p.mintInfo.freezeAuthority,
        permanentDelegate: p.mintInfo.permanentDelegate, transferFeeBps: p.mintInfo.transferFeeBps,
        top10Pct: hold?.top10Pct ?? null, isHoneypot: hold?.isHoneypot, annualVolPct: p.vol?.annualizedPct ?? null, issuerControlled: p.issuerControlled,
      });
      tick(p.symbol);
    }),
    ...positions.filter((p) => p.isNumeraire).map(async (p) => {
      const v = await volatility(solInfo);
      Object.assign(p, {
        analyzed: true, realizedUsd: p.markUsd, haircutPct: 0, noRoute: false,
        vol: v.vol, closes: v.closes, var95Usd: v.vol ? risk.var95Usd(p.markUsd, v.vol.dailyPct) : null,
        risk: { grade: 'A', points: 0, reasons: [{ points: 0, why: 'Exit values are measured in SOL, so SOL has no exit haircut here' }] },
      });
      tick('SOL');
    }),
  ]);

  progress('Done', 100);
  return {
    kind: 'wallet',
    owner,
    slot: h.slot,
    startedAt,
    finishedAt: new Date().toISOString(),
    solUsd,
    dataSource: cg.sourceLabel(),
    positions,
    unpriced,
    summary: risk.summarize(positions),
    notes,
  };
}

/**
 * Pre-trade sizer for one token: live exit cost at a ladder of trade sizes.
 * @param {string} mint
 * @param {{sizesUsd?:number[]}} opt
 */
export async function analyzeToken(mint, opt = {}) {
  if (!sol.isAddress(mint)) throw new Error('Not a valid Solana mint address');
  const sizesUsd = (opt.sizesUsd?.length ? opt.sizesUsd : [100, 1_000, 10_000, 50_000, 250_000]).slice(0, 8).sort((a, b) => a - b);
  const info = await cg.tokensMulti([mint, MINTS.WSOL]);
  const t = info.get(mint);
  const solUsd = info.get(MINTS.WSOL)?.priceUsd;
  if (!t || !(t.priceUsd > 0)) throw new Error('CoinGecko has no onchain price for this token on Solana');
  if (!solUsd) throw new Error('CoinGecko returned no SOL price');
  const [pools, mints, v] = await Promise.all([cg.tokenPools(mint).catch(() => t.topPools), sol.mintInfo([mint]), volatility(t)]);
  const m = mints.get(mint) || {};
  const decimals = m.decimals ?? t.decimals;
  const [hold, ...quotes] = await Promise.all([
    holders(mint),
    ...sizesUsd.map((usd) => (mint === MINTS.WSOL ? { ok: true, haircutPct: 0, realizedUsd: usd, markUsd: usd, outSol: usd / solUsd, route: [] } : exitQuote(mint, rawFor(usd, t.priceUsd, decimals), usd, solUsd))),
  ]);
  const ladder = sizesUsd.map((sizeUsd, i) => ({
    sizeUsd,
    haircutPct: quotes[i].ok ? quotes[i].haircutPct : null,
    realizedUsd: quotes[i].ok ? quotes[i].realizedUsd : null,
    route: quotes[i].route || [],
    reason: quotes[i].ok ? null : quotes[i].reason,
    modelHaircutPct: t.volume24hUsd > 0 ? risk.cpmmHaircutPct(sizeUsd, t.reserveUsd) : null,
  }));
  const refSize = sizesUsd.includes(10_000) ? 10_000 : sizesUsd[Math.floor(sizesUsd.length / 2)];
  const ref = ladder.find((l) => l.sizeUsd === refSize);
  const issuerControlled = risk.ISSUER_CONTROLLED.has(mint);
  return {
    kind: 'token',
    generatedAt: new Date().toISOString(),
    dataSource: cg.sourceLabel(),
    solUsd,
    token: { ...t, coingeckoUrl: coinUrl(t) },
    pools: (pools || []).slice(0, 10),
    ladder,
    maxSize: { 1: risk.maxSizeWithin(ladder, 1), 3: risk.maxSizeWithin(ladder, 3), 5: risk.maxSizeWithin(ladder, 5) },
    vol: v.vol, closes: v.closes,
    mintInfo: { mintAuthority: m.mintAuthority ?? null, freezeAuthority: m.freezeAuthority ?? null, extensions: m.extensions || [], permanentDelegate: m.permanentDelegate ?? null, transferFeeBps: m.transferFeeBps || 0, program: m.program },
    holders: hold,
    issuerControlled,
    refSizeUsd: refSize,
    risk: risk.grade({
      noRoute: ref ? ref.haircutPct == null : false, haircutPct: ref?.haircutPct ?? null,
      daysToExit: risk.daysToExit(refSize, t.volume24hUsd),
      mintAuthority: m.mintAuthority, freezeAuthority: m.freezeAuthority, permanentDelegate: m.permanentDelegate, transferFeeBps: m.transferFeeBps,
      top10Pct: hold?.top10Pct ?? null, isHoneypot: hold?.isHoneypot, annualVolPct: v.vol?.annualizedPct ?? null, issuerControlled,
    }),
  };
}
