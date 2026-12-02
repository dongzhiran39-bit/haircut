// Capture README screenshots from a running server: node scripts/screenshots.mjs [baseUrl]
import { launch, sleep } from './cdp.mjs';
const base = process.argv[2] || 'http://localhost:8787';
const WALLET = process.env.DEMO_WALLET || 'Ew58rptSs81EDh1BCGzdbuZjmowfADzHgf4cNKrgoeNP';
const TOKEN = process.env.DEMO_TOKEN || '2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM';
const out = 'docs/screenshots';

const b = await launch();
try {
  await b.goto(`${base}/?wallet=${WALLET}`);
  await b.waitFor(`document.querySelector('#wallet-result table')`);
  await sleep(1500);
  await b.screenshot(`${out}/1-wallet-exit-check.png`);
  // expand the first non-SOL row
  await b.evaluate(`(() => { const rows = [...document.querySelectorAll('#wallet-result tr.row')]; (rows.find(r => r.querySelector('td.neg')) || rows.find(r => !r.textContent.includes('base')))?.click(); })()`);
  await sleep(600);
  await b.evaluate(`document.querySelector('#wallet-result tr.detail:not(.hidden)')?.scrollIntoView({block:'center'})`);
  await sleep(400);
  await b.screenshot(`${out}/2-position-detail.png`);
  await b.goto(`${base}/?mint=${TOKEN}`);
  await b.waitFor(`document.querySelector('#token-result .chart')`);
  await sleep(1500);
  await b.screenshot(`${out}/3-pre-trade-sizer.png`);
  await b.goto(`${base}/`);
  await b.evaluate(`document.querySelector('[data-tab=method]').click()`);
  await sleep(500);
  await b.screenshot(`${out}/4-how-it-works.png`);
  console.log('screenshots written to', out);
} finally {
  await b.close();
}
