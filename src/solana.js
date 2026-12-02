// Minimal Solana JSON-RPC client: wallet holdings, mint authorities, holder concentration.
import { solana as cfg, PROGRAMS } from './config.js';
import { fetchJSON } from './http.js';

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isAddress = (s) => typeof s === 'string' && B58.test(s.trim());

let id = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function rpc(method, params, ttlMs = 0, attempt = 0) {
  const json = await fetchJSON(cfg.rpcUrl, {
    method: 'POST',
    body: { jsonrpc: '2.0', id: ++id, method, params },
    lane: 'solana-rpc',
    minIntervalMs: cfg.minIntervalMs,
    ttlMs,
    timeoutMs: 30000,
  });
  if (json.error) {
    if (json.error.code === 429 && attempt < 3) { await sleep(1500 * 2 ** attempt); return rpc(method, params, ttlMs, attempt + 1); }
    const e = new Error(`RPC ${method}: ${json.error.message}`);
    e.code = json.error.code;
    throw e;
  }
  return json.result;
}

/** SOL balance plus every non-zero SPL / Token-2022 balance, aggregated by mint. */
export async function walletHoldings(owner) {
  const [bal, legacy, t22] = await Promise.all([
    rpc('getBalance', [owner, { commitment: 'confirmed' }]),
    rpc('getTokenAccountsByOwner', [owner, { programId: PROGRAMS.TOKEN }, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
    rpc('getTokenAccountsByOwner', [owner, { programId: PROGRAMS.TOKEN_2022 }, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
  ]);
  const byMint = new Map();
  for (const [program, res] of [['spl-token', legacy], ['spl-token-2022', t22]]) {
    for (const acc of res.value || []) {
      const info = acc.account?.data?.parsed?.info;
      if (!info) continue;
      const ta = info.tokenAmount;
      if (!ta || ta.amount === '0') continue;
      const cur = byMint.get(info.mint) || { mint: info.mint, program, decimals: ta.decimals, raw: 0n, accounts: 0 };
      cur.raw += BigInt(ta.amount);
      cur.accounts += 1;
      byMint.set(info.mint, cur);
    }
  }
  const tokens = [...byMint.values()].map((t) => ({ ...t, raw: t.raw.toString(), amount: Number(t.raw) / 10 ** t.decimals }));
  return { slot: bal.context?.slot ?? null, lamports: bal.value, sol: bal.value / 1e9, tokens };
}

/** Parsed mint accounts: authorities, supply and Token-2022 extensions. */
export async function mintInfo(mints) {
  const out = new Map();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const res = await rpc('getMultipleAccounts', [chunk, { encoding: 'jsonParsed', commitment: 'confirmed' }], 5 * 60_000);
    res.value.forEach((acc, j) => {
      const parsed = acc?.data?.parsed;
      if (!parsed || parsed.type !== 'mint') return;
      const info = parsed.info;
      const ext = (info.extensions || []).map((e) => e.extension);
      const tf = (info.extensions || []).find((e) => e.extension === 'transferFeeConfig');
      out.set(chunk[j], {
        program: acc.data.program,
        mintAuthority: info.mintAuthority ?? null,
        freezeAuthority: info.freezeAuthority ?? null,
        supplyRaw: info.supply,
        decimals: info.decimals,
        extensions: ext,
        permanentDelegate: (info.extensions || []).find((e) => e.extension === 'permanentDelegate')?.state?.delegate ?? null,
        transferFeeBps: tf ? Number(tf.state?.newerTransferFee?.transferFeeBasisPoints ?? 0) : 0,
      });
    });
  }
  return out;
}

