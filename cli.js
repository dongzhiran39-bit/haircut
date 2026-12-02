#!/usr/bin/env node
// CLI: node cli.js <wallet-address>            -> wallet exit-cost report
//      node cli.js --token <mint> [sizes...]   -> pre-trade sizer for one token
//      add --json for machine-readable output
import { scanWallet, analyzeToken } from './src/analyze.js';

const args = process.argv.slice(2);
const json = args.includes('--json');
const rest = args.filter((a) => a !== '--json');

const usd = (n) => (n == null ? '   n/a' : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}k` : `$${n.toFixed(2)}`);
const pct = (n) => (n == null ? 'n/a' : `${n.toFixed(2)}%`);
const pad = (s, n) => String(s).slice(0, n).padEnd(n);

async function main() {
  if (!rest.length) {
    console.error('Usage: node cli.js <wallet> | node cli.js --token <mint> [usdSize ...] [--json]');
    process.exit(2);
  }
  if (rest[0] === '--token') {
    const sizes = rest.slice(2).map(Number).filter((x) => x > 0);
    const r = await analyzeToken(rest[1], { sizesUsd: sizes });
    if (json) return console.log(JSON.stringify(r, null, 2));
    console.log(`\n${r.token.name} (${r.token.symbol})  price ${usd(r.token.priceUsd)}  liquidity ${usd(r.token.reserveUsd)}  24h vol ${usd(r.token.volume24hUsd)}`);
    console.log(`Risk grade ${r.risk.grade} (${r.risk.points} pts)`);
    for (const x of r.risk.reasons) console.log(`  +${x.points}  ${x.why}`);
    console.log('\nSell size     live haircut   CPMM model   route');
    for (const l of r.ladder) console.log(`${pad(usd(l.sizeUsd), 13)} ${pad(pct(l.haircutPct), 14)} ${pad(pct(l.modelHaircutPct), 12)} ${l.route.join(' > ') || l.reason || ''}`);
    console.log(`\nMax size within 1% / 3% / 5%: ${[1, 3, 5].map((k) => usd(r.maxSize[k].sizeUsd) + (r.maxSize[k].bound === 'interpolated' ? '' : ` (${r.maxSize[k].bound})`)).join(' / ')}`);
    console.log(`\n${r.dataSource}. Data by CoinGecko API. Quotes: Jupiter.`);
    return;
  }
  const r = await scanWallet(rest[0], { onProgress: (m) => !json && process.stderr.write(`  ${m}\n`) });
  if (json) return console.log(JSON.stringify(r, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
  const s = r.summary;
  console.log(`\nWallet ${r.owner}  (slot ${r.slot}, SOL ${usd(r.solUsd)})`);
  console.log(`Mark value ${usd(s.markUsd)}   realizable now ${usd(s.realizableUsd + (s.markUsd - s.analyzedMarkUsd - s.noRouteMarkUsd))}   exit haircut ${usd(s.haircutUsd)} (${pct(s.haircutPct)} of analysed)`);
  if (s.noRouteMarkUsd) console.log(`No live sell route: ${usd(s.noRouteMarkUsd)} at mark`);
  console.log('\nAsset      Mark        Sell-all     Haircut   Days-out  Vol(ann)  Grade');
  for (const p of r.positions) {
    if (!p.analyzed) continue;
    console.log(`${pad(p.symbol, 10)} ${pad(usd(p.markUsd), 11)} ${pad(p.noRoute ? 'no route' : usd(p.realizedUsd), 12)} ${pad(pct(p.haircutPct), 9)} ${pad(p.daysToExit == null ? '-' : p.daysToExit === Infinity ? 'inf' : p.daysToExit.toFixed(1), 9)} ${pad(p.vol ? p.vol.annualizedPct.toFixed(0) + '%' : 'n/a', 9)} ${p.risk?.grade}`);
  }
  for (const n of r.notes) console.log(`note: ${n}`);
  if (r.unpriced.length) console.log(`${r.unpriced.length} token(s) without a CoinGecko price were left out.`);
  console.log(`\n${r.dataSource}. Data by CoinGecko API. Quotes: Jupiter.`);
}

main().catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
