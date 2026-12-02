// Live integration checks against CoinGecko, Solana RPC and Jupiter. Run with: npm run test:live
import test from 'node:test';
import assert from 'node:assert/strict';

const live = process.env.LIVE === '1';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

test('CoinGecko onchain multi-token returns prices and pools', { skip: !live }, async () => {
  const { tokensMulti } = await import('../src/coingecko.js');
  const m = await tokensMulti([JUP, 'So11111111111111111111111111111111111111112']);
  const j = m.get(JUP);
  assert.ok(j.priceUsd > 0);
  assert.ok(j.reserveUsd > 0);
  assert.ok(j.topPools.length > 0);
});

test('Solana RPC reads mint authorities', { skip: !live }, async () => {
  const { mintInfo } = await import('../src/solana.js');
  const m = await mintInfo([JUP]);
  assert.equal(m.get(JUP).decimals, 6);
});

test('token sizer returns a monotone-ish ladder from live quotes', { skip: !live, timeout: 180_000 }, async () => {
  const { analyzeToken } = await import('../src/analyze.js');
  const r = await analyzeToken(JUP, { sizesUsd: [100, 10_000, 200_000] });
  const h = r.ladder.map((l) => l.haircutPct);
  assert.ok(h.every((x) => x != null), 'all sizes quoted');
  assert.ok(h[2] > h[0], 'bigger trades cost more');
  assert.ok(['A', 'B', 'C', 'D', 'E'].includes(r.risk.grade));
});
