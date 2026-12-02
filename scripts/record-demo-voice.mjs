// Narrated version of the demo recorder. Same captions as record-demo.mjs, plus a TTS voice-over.
// Each narration line is synthesised first (edge-tts), and the scene is held for as long as the line runs,
// so voice and on-screen captions stay in sync. Numbers spoken are read from the live page, like the captions.
// Usage: TTS_BIN=path/to/edge-tts node scripts/record-demo-voice.mjs [baseUrl] -> docs/demo/haircut-demo-voice.mp4
import { launch, sleep } from './cdp.mjs';
import { mkdirSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const base = process.argv[2] || 'http://localhost:8787';
const WALLET = process.env.DEMO_WALLET || 'Ew58rptSs81EDh1BCGzdbuZjmowfADzHgf4cNKrgoeNP';
const TOKEN = process.env.DEMO_TOKEN || '2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM';
const TTS = process.env.TTS_BIN || 'edge-tts';
const VOICE = process.env.TTS_VOICE || 'en-US-AndrewNeural';
const RATE = process.env.TTS_RATE || '-4%';
const OUT = 'docs/demo';
const FR = path.join('/tmp', `haircut-frames-${Date.now()}`);
const AUD = '/tmp/haircut-voice-cache';
mkdirSync(OUT, { recursive: true });
mkdirSync(FR, { recursive: true });
mkdirSync(AUD, { recursive: true });

// ---- TTS ----
const speedSegments = [];
let recording = false;
const spoken = (s) => s
  .replace(/<[^>]+>/g, '')
  .replace(/\$([\d.]+)k\b/g, '$$$1 thousand')
  .replace(/\$([\d.]+)M\b/g, '$$$1 million')
  .replace(/\$([\d,]+)\.\d\d\b/g, '$$$1')
  .replace(/\b24h\b/g, 'twenty-four hour')
  .replace(/~\s*/g, 'about ')
  .replace(/−/g, 'minus ');
function synth(text) {
  const t = spoken(text);
  const file = path.join(AUD, createHash('sha1').update(`${VOICE}|${RATE}|${t}`).digest('hex') + '.mp3');
  const synthStart = Date.now() / 1000;
  for (let i = 0; !(existsSync(file) && statSync(file).size > 0); i++) {
    try { execFileSync(TTS, ['-v', VOICE, `--rate=${RATE}`, '-t', t, '--write-media', file], { stdio: 'ignore' }); }
    catch (e) { if (i >= 4) throw e; execFileSync('sleep', [String(2 + i * 2)]); }
  }
  // nothing changes on screen while we wait for the TTS service, so cut that time out of the video
  const synthEnd = Date.now() / 1000;
  if (recording && synthEnd - synthStart > 0.3) speedSegments.push({ from: synthStart, to: synthEnd, factor: 1000 });
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
  return { file, dur, text: t };
}

const b = await launch({ width: 1440, height: 900 });
const frames = [];

const voice = []; // {file, at (real time), dur, text}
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
/** Start a narration line now; returns a promise that resolves when the line (plus a breath) is over. */
function say(text, tail = 1.2) {
  const a = synth(text);
  voice.push({ ...a, at: now() });
  return sleep((a.dur + tail) * 1000);
}
/** Caption + narration, held for at least minMs. */
async function scene(caption, line, minMs = 0) {
  synth(line); // make sure the audio exists before the caption appears, so they start together
  if (caption !== null) await ui.caption(caption);
  const t0 = Date.now();
  await say(line);
  const left = minMs - (Date.now() - t0);
  if (left > 0) await sleep(left);
}

const INJECT = `
(() => {
  const st = document.createElement('style');
  st.textContent = \`
  #__cap { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); max-width: 1100px; background: rgba(8,10,16,.92); color: #fff; font: 600 21px/1.4 Inter, system-ui, sans-serif; padding: 14px 22px; border-radius: 14px; border: 1px solid #2c3550; box-shadow: 0 10px 40px #000a; z-index: 99999; text-align: center; }
  #__cap b { color: #14f195; } #__cap em { color: #ffb547; font-style: normal; }
  #__card { position: fixed; inset: 0; display: grid; place-items: center; background: radial-gradient(900px 500px at 30% 20%, #241a55, #07090e); z-index: 99998; color: #fff; font-family: Inter, system-ui, sans-serif; text-align: center; }
  #__card h1 { font-size: 64px; margin: 0 0 10px; letter-spacing: -1.5px; } #__card p { font-size: 26px; color: #b8c0d6; margin: 6px; } #__card .s { color: #14f195; }
  .__ring { outline: 3px solid #14f195 !important; outline-offset: 3px; }\`;
  document.head.appendChild(st);
  window.__cap = (h) => { let c = document.getElementById('__cap'); if (!h) { c && c.remove(); return; } if (!c) { c = document.createElement('div'); c.id='__cap'; document.body.appendChild(c); } c.innerHTML = h; };
  window.__card = (h) => { let c = document.getElementById('__card'); if (!h) { c && c.remove(); return; } if (!c) { c = document.createElement('div'); c.id='__card'; document.body.appendChild(c); } c.innerHTML = '<div>' + h + '</div>'; };
  window.__ring = (sel) => { const el = document.querySelector(sel); if (!el) return; el.classList.add('__ring'); setTimeout(() => el.classList.remove('__ring'), 900); };
})();`;

async function fastForward(fn, factor) {
  const from = now();
  await fn();
  speedSegments.push({ from, to: now(), factor });
}

// Pre-synthesise every fixed narration line (double-quoted literals in this file) so TTS latency
// never lands inside a scene. Lines with live numbers are synthesised just before their caption appears.
{
  const src = (await import('node:fs')).readFileSync(new URL(import.meta.url), 'utf8');
  for (const m of src.matchAll(/"([^"$\n]{25,})"/g)) synth(m[1]);
}

try {
  await b.goto(`${base}/`);
  await b.evaluate(INJECT);
  recording = true;
  await b.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });

  await ui.card('<h1>Haircut</h1><p>What your Solana bag is <span class="s">really</span> worth if you had to sell it now.</p><p style="font-size:20px;margin-top:26px">CoinGecko API · Solana RPC · Jupiter quotes</p>');
  await sleep(600);
  await say("Hey. So this is Haircut. It's a small tool I built that tells you what your Solana wallet is actually worth... like, if you had to sell it right now.");
  await ui.hideCard();

  await scene('Wallet prices show <em>mark value</em>. Haircut asks a harder question: <b>what would you actually get if you sold?</b>',
    "Most wallets just show your balance times the last price. For long-tail tokens, that number can be pretty far off.");
  await ui.caption('Paste any Solana wallet, or let Phantom fill in yours. It is <b>read-only</b>: nothing is signed.');
  const typing = ui.type('#wallet', WALLET, 22);
  await say("You paste in any wallet address, or grab yours from Phantom. It's read-only. Nothing gets signed.");
  await typing;
  await ui.ring('#wallet-form .primary');
  await sleep(400);
  await b.evaluate(`document.querySelector('#wallet-form').requestSubmit()`);

  await ui.caption('Holdings from <b>Solana RPC</b> → prices, liquidity, holders and history from the <b>CoinGecko API</b> → live <b>Jupiter</b> sell quotes <em>(sped up)</em>');
  await say("It pulls the holdings from Solana, prices everything with the CoinGecko API, then asks Jupiter for a live quote to sell each position. I sped this bit up.", 0.6);
  await fastForward(() => b.waitFor(`document.querySelector('#wallet-result table')`, 240000), 12);
  await sleep(500);

  const mark = await ui.text('#wallet-result .cards .card:nth-child(1) .v');
  const sell = await ui.text('#wallet-result .cards .card:nth-child(2) .v');
  const stuck = await ui.text('#wallet-result .cards .card:nth-child(4) .v');
  await scene(`Marked at <em>${mark}</em> — but selling everything right now returns about <b>${sell}</b>.`,
    `Okay. This wallet's marked at ${mark}. But if you sold everything right now, you'd get about ${sell}.`);
  const cut = await ui.text('#wallet-result .cards .card:nth-child(3) .v');
  if (cut && cut !== '$0.00' && !cut.startsWith('−')) {
    await scene(`About <em>${cut}</em> goes to price impact and fees on the way out.`, `So roughly ${cut} just... goes to price impact and fees on the way out.`);
  }
  if (stuck && stuck !== '$0.00') {
    await scene(`<em>${stuck}</em> of it has <b>no live sell route at all</b>.`, `And ${stuck} of that... there's no way to sell it at all. No route.`);
  }
  await ui.scroll(300);
  await scene('Every position gets exit cost, days-to-exit at 10% of daily volume, 30-day volatility, holder concentration and contract flags.',
    "For each position you get the exit cost, roughly how many days it'd take to get out, thirty-day volatility, how concentrated the holders are, and any contract red flags.");

  const worst = await b.evaluate(`(() => { const rows=[...document.querySelectorAll('#wallet-result tr.row')]; const r = rows.find(r => r.querySelector('td.neg')) || rows.find(r => r.querySelector('.g-E, .g-D')) || rows[0]; r.click(); return { sym: r.querySelector('.sym').innerText, grade: r.querySelector('.grade').innerText }; })()`);
  await sleep(500);
  await b.evaluate(`document.querySelector('#wallet-result tr.detail:not(.hidden)')?.scrollIntoView({block:'center', behavior:'smooth'})`);
  const reasons = await b.evaluate(`[...document.querySelectorAll('#wallet-result tr.detail:not(.hidden) .reasons li')].map(l => l.innerText.replace(/^\\+?\\d+\\s*/, '')).slice(0,3)`);
  const sayReasons = reasons.slice(0, 3).map((r) => r.replace(/:.*$/, '')).join('. ');
  await scene(`Why does <em>${worst.sym}</em> get a ${worst.grade}? Every point has a reason: ${reasons.map((x) => x.toLowerCase()).join('; ')}.`,
    `Let's open ${worst.sym}. It gets ${/^[AEF]/.test(worst.grade) ? "an" : "a"} ${worst.grade}, and every point comes with a reason. ${sayReasons}.`);
  await scene('Contract checks (mint / freeze authority, Token-2022 extensions) are read straight from the mint account on <b>Solana</b>.',
    "The mint and freeze authority checks are read straight from the token's mint account on Solana.");

  await ui.scroll(0);
  await sleep(400);
  await b.evaluate(`document.querySelector('[data-tab=token]').click()`);
  await ui.caption('Before you buy: the <b>pre-trade sizer</b> quotes a sell at five sizes and measures each against the CoinGecko price.');
  const typing2 = ui.type('#mint', TOKEN, 18);
  await say("Then there's the pre-trade sizer, for before you buy. It quotes a sell at five different sizes, and checks each one against the CoinGecko price.", 0.6);
  await typing2;
  await ui.ring('#token-form .primary');
  await b.evaluate(`document.querySelector('#token-form').requestSubmit()`);
  await fastForward(() => b.waitFor(`document.querySelector('#token-result .chart')`, 180000), 6);
  await sleep(500);
  const name = (await ui.text('#token-result h2')).replace(/\s+[A-E]$/, '');
  const sym = name.split(/\s+/).pop();
  const m1 = await ui.text('#token-result .cards .card:nth-child(3) .v');
  const m35 = await ui.text('#token-result .cards .card:nth-child(4) .v');
  const [m3, m5] = m35.split('/').map((x) => x.trim());
  await scene(`${name}: you can exit about <b>${m1}</b> for under 1% cost, ${m35} within 3% / 5%.`,
    `So for ${sym}, you could get out of about ${m1} for under one percent. Allow three or five percent, and that's ${m3} or ${m5}.`);
  await scene('Green: live Jupiter quotes. Purple: a constant-product model on CoinGecko’s reported reserve, as a cross-check.',
    "Green is the live Jupiter quote. The purple dashed line is a simple pool model on CoinGecko's reserve numbers... just a sanity check.");
  await ui.scroll(560);
  await scene('Quote ladder with the actual route, plus the deepest pools from CoinGecko’s onchain data.',
    "Down here you've got each quote with the route it took, and the deepest pools from CoinGecko's onchain data.");

  await ui.scroll(0);
  await b.evaluate(`document.querySelector('[data-tab=method]').click()`);
  await scene('Every number has a source. If a quote or data point is missing, Haircut says <em>n/a</em> or <em>no route</em> instead of guessing.',
    "Every number has a source. And if something's missing, it just says n/a, or no route. It doesn't guess.");
  await ui.caption('');
  await ui.card('<h1>Haircut</h1><p>Know your exit before you need it.</p><p style="font-size:20px;margin-top:26px">Data by <span class="s">CoinGecko API</span> · Quotes by Jupiter · Built on Solana</p><p style="font-size:18px">Open source · MIT</p>');
  const endLine = synth("That's it. Data from CoinGecko, quotes from Jupiter, and it all runs on Solana. Thanks for watching.");
  stopTs = now();
  voice.push({ ...endLine, at: stopTs + 0.4 });
  await sleep(800);
  await b.send('Page.stopScreencast');
  const shot = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
  writeFileSync(path.join(FR, 'end.jpg'), Buffer.from(shot.data, 'base64'));
} finally {
  await b.close();
}

// ---- real time -> output time (fast-forward segments are compressed) ----
const t0 = frames[0].ts;
const outTime = (t) => {
  let x = t - t0;
  for (const s of speedSegments) {
    const ov = Math.max(0, Math.min(t, s.to) - s.from);
    x -= ov * (1 - 1 / s.factor);
  }
  return Math.max(0, x);
};
const factorAt = (t) => speedSegments.find((s) => t >= s.from && t < s.to)?.factor || 1;
const lines = [];
let total = 0;
for (let i = 0; i < frames.length; i++) {
  const t = frames[i].ts;
  const next = i + 1 < frames.length ? frames[i + 1].ts : Math.max(t + 0.04, stopTs ?? t + 1);
  const d = Math.max(0.001, outTime(next) - outTime(t));
  total += d;
  lines.push(`file '${frames[i].file}'`, `duration ${d.toFixed(4)}`);
}
const endVoice = voice.at(-1);
const endHold = Math.max(4, endVoice.dur + 1.5);
lines.push(`file '${path.join(FR, 'end.jpg')}'`, `duration ${endHold.toFixed(4)}`, `file '${path.join(FR, 'end.jpg')}'`);
total += endHold;
writeFileSync(path.join(FR, 'list.txt'), lines.join('\n'));
const silent = path.join(FR, 'silent.mp4');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(FR, 'list.txt'), '-vf', 'fps=30,scale=1440:900:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', silent]);

// ---- mix narration ----
const endStart = total - endHold;
const timeline = voice.map((v) => ({ ...v, start: v === endVoice ? endStart + 0.4 : outTime(v.at) }));
const args = ['-y', '-loglevel', 'error', '-i', silent];
timeline.forEach((v) => args.push('-i', v.file));
const filt = timeline.map((v, i) => `[${i + 1}:a]aresample=48000,adelay=${Math.round(v.start * 1000)}:all=1[a${i}]`).join(';') +
  `;${timeline.map((_, i) => `[a${i}]`).join('')}amix=inputs=${timeline.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`;
const mp4 = path.join(OUT, 'haircut-demo-voice.mp4');
execFileSync('ffmpeg', [...args, '-filter_complex', filt, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-t', total.toFixed(3), '-movflags', '+faststart', mp4]);
const report = timeline.map((v) => ({ start: +v.start.toFixed(2), end: +(v.start + v.dur).toFixed(2), text: v.text }));
writeFileSync(path.join(OUT, 'haircut-demo-voice.timeline.json'), JSON.stringify({ voice: VOICE, rate: RATE, durationSec: +total.toFixed(2), lines: report }, null, 2));
rmSync(FR, { recursive: true, force: true });
console.log(`wrote ${mp4} (${total.toFixed(1)}s, ${timeline.length} voice lines)`);
for (const r of report) console.log(`${r.start.toFixed(1).padStart(6)}–${r.end.toFixed(1).padStart(6)}  ${r.text}`);
