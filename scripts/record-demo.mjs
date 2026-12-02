// Records an automated demo video of the running app with captions drawn from the live page.
// Usage: node scripts/record-demo.mjs [baseUrl]   -> docs/demo/haircut-demo.mp4
// Long network waits are fast-forwarded and labelled as such in the caption.
import { launch, sleep } from './cdp.mjs';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const base = process.argv[2] || 'http://localhost:8787';
const WALLET = process.env.DEMO_WALLET || 'F34Pd6DgZKE6iRDe5CRLauHSaonkqxZHv9dSjsR7syJd';
const TOKEN = process.env.DEMO_TOKEN || 'Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk';
const OUT = 'docs/demo';
const FR = path.join('/tmp', `haircut-frames-${Date.now()}`);
mkdirSync(OUT, { recursive: true });
mkdirSync(FR, { recursive: true });

const b = await launch({ width: 1440, height: 900 });
const frames = []; // {file, ts}
const speedSegments = []; // {from, to, factor}
let n = 0;
let stopTs = null;
b.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
  const file = path.join(FR, `f${String(n++).padStart(6, '0')}.jpg`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  frames.push({ file, ts: metadata.timestamp });
  b.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
});

const now = () => Date.now() / 1000;
const ui = {
  caption: (html) => b.evaluate(`window.__cap(${JSON.stringify(html)})`),
  card: (html) => b.evaluate(`window.__card(${JSON.stringify(html)})`),
  hideCard: () => b.evaluate('window.__card(null)'),
  ring: (sel) => b.evaluate(`window.__ring(${JSON.stringify(sel)})`),
  type: (sel, text, ms = 18) => b.evaluate(`(async () => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.value=''; for (const ch of ${JSON.stringify(text)}) { el.value += ch; await new Promise(r => setTimeout(r, ${ms})); } })()`),
  scroll: (y) => b.evaluate(`window.scrollTo({top:${y}, behavior:'smooth'})`),
  text: (sel) => b.evaluate(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? ''`),
};
const INJECT = `
(() => {
  const st = document.createElement('style');
  st.textContent = \`
  #__cap { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); max-width: 1100px; background: rgba(8,10,16,.92); color: #fff; font: 600 21px/1.4 Inter, system-ui, sans-serif; padding: 14px 22px; border-radius: 14px; border: 1px solid #2c3550; box-shadow: 0 10px 40px #000a; z-index: 99999; transition: opacity .25s; text-align: center; }
  #__cap b { color: #14f195; } #__cap em { color: #ffb547; font-style: normal; }
  #__card { position: fixed; inset: 0; display: grid; place-items: center; background: radial-gradient(900px 500px at 30% 20%, #241a55, #07090e); z-index: 99998; color: #fff; font-family: Inter, system-ui, sans-serif; text-align: center; }
  #__card h1 { font-size: 64px; margin: 0 0 10px; letter-spacing: -1.5px; } #__card p { font-size: 26px; color: #b8c0d6; margin: 6px; } #__card .s { color: #14f195; }
  .__ring { outline: 3px solid #14f195 !important; outline-offset: 3px; transition: outline .2s; }\`;
  document.head.appendChild(st);
  window.__cap = (h) => { let c = document.getElementById('__cap'); if (!h) { c && c.remove(); return; } if (!c) { c = document.createElement('div'); c.id='__cap'; document.body.appendChild(c); } c.innerHTML = h; };
  window.__card = (h) => { let c = document.getElementById('__card'); if (!h) { c && c.remove(); return; } if (!c) { c = document.createElement('div'); c.id='__card'; document.body.appendChild(c); } c.innerHTML = '<div>' + h + '</div>'; };
  window.__ring = (sel) => { const el = document.querySelector(sel); if (!el) return; el.classList.add('__ring'); setTimeout(() => el.classList.remove('__ring'), 900); };
})();`;

async function fastForward(fn, factor = 10) {
  const from = now();
  await fn();
  speedSegments.push({ from, to: now(), factor });
}

try {
  await b.goto(`${base}/`);
  await b.evaluate(INJECT);
  await b.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });

  // 1. Title
  await ui.card('<h1>Haircut</h1><p>What your Solana bag is <span class="s">really</span> worth if you had to sell it now.</p><p style="font-size:20px;margin-top:26px">CoinGecko API · Solana RPC · Jupiter quotes</p>');
  await sleep(5850);
  await ui.hideCard();

  // 2. Wallet input
  await ui.caption('Wallet prices show <em>mark value</em>. Haircut asks a harder question: <b>what would you actually get if you sold?</b>');
  await sleep(5850);
  await ui.caption('Paste any Solana wallet, or let Phantom fill in yours. It is <b>read-only</b>: nothing is signed.');
  await ui.type('#wallet', WALLET, 22);
  await sleep(800);
  await ui.ring('#wallet-form .primary');
  await sleep(400);
  await b.evaluate(`document.querySelector('#wallet-form').requestSubmit()`);

  // 3. Scan (fast-forwarded)
  await ui.caption('Holdings from <b>Solana RPC</b> → prices, liquidity, holders and history from the <b>CoinGecko API</b> → live <b>Jupiter</b> sell quotes <em>(sped up)</em>');
  await fastForward(() => b.waitFor(`document.querySelector('#wallet-result table')`, 240000), 12);
  await sleep(800);

  // 4. Result: captions built from the numbers on screen
  const mark = await ui.text('#wallet-result .cards .card:nth-child(1) .v');
  const sell = await ui.text('#wallet-result .cards .card:nth-child(2) .v');
  const stuck = await ui.text('#wallet-result .cards .card:nth-child(4) .v');
  await ui.caption(`Marked at <em>${mark}</em> — but selling everything right now returns about <b>${sell}</b>.`);
  await sleep(7150);
  if (stuck && stuck !== '$0.00') {
    await ui.caption(`<em>${stuck}</em> of it has <b>no live sell route at all</b>.`);
    await sleep(5200);
  }
  await ui.caption('Every position gets exit cost, days-to-exit at 10% of daily volume, 30-day volatility, holder concentration and contract flags.');
  await ui.scroll(300);
  await sleep(7150);

  // 5. Drill into the worst position
  const worstSym = await b.evaluate(`(() => { const rows=[...document.querySelectorAll('#wallet-result tr.row')]; const r = rows.find(r => r.querySelector('.g-E, .g-D')) || rows[0]; r.click(); return r.querySelector('.sym').innerText; })()`);
  await sleep(700);
  await b.evaluate(`document.querySelector('#wallet-result tr.detail:not(.hidden)')?.scrollIntoView({block:'center', behavior:'smooth'})`);
  const reasons = await b.evaluate(`[...document.querySelectorAll('#wallet-result tr.detail:not(.hidden) .reasons li')].map(l => l.innerText.replace(/^\\+?\\d+\\s*/, '')).slice(0,3)`);
  await ui.caption(`Why is <em>${worstSym}</em> graded so low? Every point has a reason: ${reasons.map((x) => x.toLowerCase()).join('; ')}.`);
  await sleep(10400);
  await ui.caption('Contract checks (mint / freeze authority, Token-2022 extensions) are read straight from the mint account on <b>Solana</b>.');
  await sleep(6500);

  // 6. Pre-trade sizer
  await ui.scroll(0);
  await sleep(600);
  await b.evaluate(`document.querySelector('[data-tab=token]').click()`);
  await ui.caption('Before you buy: the <b>pre-trade sizer</b> quotes a sell at five sizes and measures each against the CoinGecko price.');
  await ui.type('#mint', TOKEN, 18);
  await sleep(500);
  await ui.ring('#token-form .primary');
  await b.evaluate(`document.querySelector('#token-form').requestSubmit()`);
  await fastForward(() => b.waitFor(`document.querySelector('#token-result .chart')`, 180000), 6);
  await sleep(800);
  const name = await ui.text('#token-result h2');
  const m1 = await ui.text('#token-result .cards .card:nth-child(3) .v');
  const m35 = await ui.text('#token-result .cards .card:nth-child(4) .v');
  await ui.caption(`${name.replace(/\s+[A-E]$/, '')}: you can exit about <b>${m1}</b> for under 1% cost, ${m35} within 3% / 5%.`);
  await sleep(7800);
  await ui.caption('Green: live Jupiter quotes. Purple: a constant-product model on CoinGecko’s reported reserve, as a cross-check.');
  await sleep(7800);
  await ui.scroll(560);
  await ui.caption('Quote ladder with the actual route, plus the deepest pools from CoinGecko’s onchain data.');
  await sleep(7150);

  // 7. Method + attribution
  await ui.scroll(0);
  await b.evaluate(`document.querySelector('[data-tab=method]').click()`);
  await ui.caption('Every number has a source. If a quote or data point is missing, Haircut says <em>n/a</em> or <em>no route</em> instead of guessing.');
  await sleep(7800);
  await ui.caption('');
  await ui.card('<h1>Haircut</h1><p>Know your exit before you need it.</p><p style="font-size:20px;margin-top:26px">Data by <span class="s">CoinGecko API</span> · Quotes by Jupiter · Built on Solana</p><p style="font-size:18px">Open source · MIT</p>');
  stopTs = now(); // the last screencast frame lasts until the end card appears
  await sleep(800);
  await b.send('Page.stopScreencast');
  // headless Chrome may not emit a screencast frame for a static overlay, so grab the end card as a still
  const shot = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
  writeFileSync(path.join(FR, 'end.jpg'), Buffer.from(shot.data, 'base64'));
} finally {
  await b.close();
}

// ---- assemble: per-frame durations, compressing fast-forward segments ----
const factorAt = (t) => speedSegments.find((s) => t >= s.from && t < s.to)?.factor || 1;
const lines = [];
let total = 0;
for (let i = 0; i < frames.length; i++) {
  const t = frames[i].ts;
  const next = i + 1 < frames.length ? frames[i + 1].ts : Math.max(t + 0.04, stopTs ?? t + 1);
  const d = Math.max(0.001, (next - t) / factorAt(t));
  total += d;
  lines.push(`file '${frames[i].file}'`, `duration ${d.toFixed(4)}`);
}
lines.push(`file '${path.join(FR, 'end.jpg')}'`, 'duration 5.0000', `file '${path.join(FR, 'end.jpg')}'`);
total += 5;
const list = path.join(FR, 'list.txt');
writeFileSync(list, lines.join('\n'));
const mp4 = path.join(OUT, 'haircut-demo.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30,scale=1440:900:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', mp4]);
rmSync(FR, { recursive: true, force: true });
console.log(`wrote ${mp4} (${total.toFixed(1)}s, ${frames.length} frames, fast-forward segments: ${speedSegments.map((s) => `${(s.to - s.from).toFixed(0)}s/${s.factor}x`).join(', ')})`);
