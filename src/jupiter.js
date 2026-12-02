// Live sell quotes from Jupiter's aggregator: what the market would actually pay right now.
import { jupiter as cfg, MINTS } from './config.js';
import { fetchJSON, HttpError } from './http.js';

/**
 * Quote selling `rawAmount` of `mint` for wSOL (ExactIn).
 * @returns {Promise<{ok:true, outLamports:bigint, priceImpactPct:number|null, route:string[], slippageBps:number} | {ok:false, reason:string}>}
 */
export async function quoteSellForSol(mint, rawAmount, slippageBps = 100) {
  if (mint === MINTS.WSOL) return { ok: true, outLamports: BigInt(rawAmount), priceImpactPct: 0, route: ['(native SOL)'], slippageBps: 0 };
  if (BigInt(rawAmount) <= 0n) return { ok: false, reason: 'zero amount' };
  const q = new URLSearchParams({
    inputMint: mint,
    outputMint: MINTS.WSOL,
    amount: BigInt(rawAmount).toString(),
    slippageBps: String(slippageBps),
    swapMode: 'ExactIn',
  });
  try {
    const json = await fetchJSON(`${cfg.quoteUrl}?${q}`, {
      headers: cfg.apiKey ? { 'x-api-key': cfg.apiKey } : {},
      lane: 'jupiter',
      minIntervalMs: cfg.minIntervalMs,
      ttlMs: 30_000,
      retries: 2,
    });
    if (!json?.outAmount) return { ok: false, reason: json?.error || 'no route' };
    return {
      ok: true,
      outLamports: BigInt(json.outAmount),
      priceImpactPct: json.priceImpactPct != null ? Number(json.priceImpactPct) * 100 : null,
      route: [...new Set((json.routePlan || []).map((r) => r.swapInfo?.label).filter(Boolean))],
      slippageBps,
    };
  } catch (e) {
    if (e instanceof HttpError) {
      let reason = `HTTP ${e.status}`;
      try { const b = JSON.parse(e.body); reason = b.errorCode || b.error || reason; } catch {}
      return { ok: false, reason };
    }
    return { ok: false, reason: e.message };
  }
}
