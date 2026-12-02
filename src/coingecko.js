// CoinGecko API client (onchain DEX endpoints + simple price).
import { coingecko as cfg } from './config.js';
import { fetchJSON } from './http.js';

const NET = 'solana';
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

function get(base, path, ttlMs = 60_000) {
  // Keyless mode talks to two hosts with separate rate limits, so pace them on separate lanes.
  return fetchJSON(base + path, { headers: cfg.headers, ttlMs, lane: `cg:${new URL(base).host}`, minIntervalMs: cfg.minIntervalMs });
}

export const sourceLabel = () =>
  cfg.mode === 'keyless'
    ? 'CoinGecko public API (keyless: GeckoTerminal onchain API by CoinGecko)'
    : `CoinGecko API (${cfg.mode === 'demo' ? 'Demo' : 'Pro'} key)`;

export const mode = () => cfg.mode;

function parsePool(p) {
  const a = p.attributes || {};
  return {
    address: a.address,
    name: a.name,
    dex: p.relationships?.dex?.data?.id ?? null,
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    createdAt: a.pool_created_at ?? null,
    priceChange24hPct: num(a.price_change_percentage?.h24),
    txns24h: a.transactions?.h24 ?? null,
    baseTokenId: p.relationships?.base_token?.data?.id ?? null,
  };
}

/**
 * Token data for up to N Solana mints (batched 30 per request).
 * Endpoint: GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools
 * @returns {Promise<Map<string, object>>} keyed by mint address
 */
export async function tokensMulti(addresses) {
  const out = new Map();
  const uniq = [...new Set(addresses)];
  for (let i = 0; i < uniq.length; i += 30) {
    const chunk = uniq.slice(i, i + 30);
    const json = await get(cfg.onchainBase, `/networks/${NET}/tokens/multi/${chunk.join(',')}?include=top_pools`);
    const pools = new Map((json.included || []).filter((x) => x.type === 'pool').map((p) => [p.id, parsePool(p)]));
    for (const t of json.data || []) {
      const a = t.attributes || {};
      out.set(a.address, {
        address: a.address,
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        image: a.image_url && a.image_url !== 'missing.png' ? a.image_url : null,
        coingeckoCoinId: a.coingecko_coin_id ?? null,
        priceUsd: num(a.price_usd),
        fdvUsd: num(a.fdv_usd),
        marketCapUsd: num(a.market_cap_usd),
        reserveUsd: num(a.total_reserve_in_usd),
        volume24hUsd: num(a.volume_usd?.h24),
        topPools: (t.relationships?.top_pools?.data || []).map((r) => pools.get(r.id)).filter(Boolean),
      });
    }
  }
  return out;
}

/**
 * Daily OHLCV for a pool, priced in the given token.
 * Endpoint: GET /onchain/networks/solana/pools/{pool}/ohlcv/day
 * @returns {Promise<{t:number,o:number,h:number,l:number,c:number,v:number}[]>} oldest -> newest
 */
export async function poolOhlcvDaily(pool, tokenAddress, limit = 31) {
  const q = new URLSearchParams({ aggregate: '1', limit: String(limit), currency: 'usd' });
  if (tokenAddress) q.set('token', tokenAddress);
  const json = await get(cfg.onchainBase, `/networks/${NET}/pools/${pool}/ohlcv/day?${q}`, 15 * 60_000);
  const list = json?.data?.attributes?.ohlcv_list || [];
  return list
    .map(([t, o, h, l, c, v]) => ({ t, o: +o, h: +h, l: +l, c: +c, v: +v }))
    .sort((a, b) => a.t - b.t);
}

/**
 * Top pools for one token (used by the token sizer for the pool table).
 * Endpoint: GET /onchain/networks/solana/tokens/{address}/pools
 */
export async function tokenPools(address) {
  const json = await get(cfg.onchainBase, `/networks/${NET}/tokens/${address}/pools?page=1`);
  return (json.data || []).map(parsePool);
}

/**
 * Token info: holder distribution, authorities flags, honeypot flag, GT score, categories.
 * Endpoint: GET /onchain/networks/solana/tokens/{address}/info
 */
export async function tokenInfo(address) {
  const json = await get(cfg.onchainBase, `/networks/${NET}/tokens/${address}/info`, 10 * 60_000);
  const a = json?.data?.attributes || {};
  const d = a.holders?.distribution_percentage || {};
  return {
    holdersCount: num(a.holders?.count),
    top10Pct: num(d.top_10),
    top11to20Pct: num(d['11_20']),
    top21to40Pct: num(d['21_40']),
    restPct: num(d.rest),
    holdersUpdatedAt: a.holders?.last_updated ?? null,
    isHoneypot: a.is_honeypot ?? 'unknown',
    gtScore: num(a.gt_score),
    gtVerified: !!a.gt_verified,
    categories: a.categories || [],
    developerHoldingPct: num(a.developer_holding_percentage),
  };
}

/**
 * Daily USD closes for a listed coin, aggregated across all venues CoinGecko tracks.
 * Endpoint: GET /coins/{id}/market_chart?vs_currency=usd&days=N&interval=daily
 * @returns {Promise<{t:number,c:number}[]>} oldest -> newest
 */
export async function coinDailyCloses(coinId, days = 30) {
  const q = new URLSearchParams({ vs_currency: 'usd', days: String(days), interval: 'daily' });
  const json = await get(cfg.base, `/coins/${encodeURIComponent(coinId)}/market_chart?${q}`, 15 * 60_000);
  return (json?.prices || []).map(([t, c]) => ({ t, c: +c })).sort((a, b) => a.t - b.t);
}
