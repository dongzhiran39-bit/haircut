// Tiny Chrome DevTools Protocol helper (no puppeteer): launch headless Chrome, drive one tab.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1440, height = 900, port = 9333 } = {}) {
  const profile = mkdtempSync(path.join(tmpdir(), 'haircut-chrome-'));
  const proc = spawn(process.env.CHROME || 'google-chrome', [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-device-scale-factor=1', '--no-sandbox', 'about:blank',
  ], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {}
    await sleep(200);
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
    else if (msg.method) (listeners.get(msg.method) || []).forEach((f) => f(msg.params));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const on = (ev, f) => listeners.set(ev, [...(listeners.get(ev) || []), f]);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
    return r.result.value;
  };
  return {
    send, on, evaluate,
    async goto(url) { await send('Page.navigate', { url }); await sleep(800); },
    async waitFor(expr, timeoutMs = 180000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) { if (await evaluate(`!!(${expr})`)) return; await sleep(300); }
      throw new Error(`timeout waiting for ${expr}`);
    },
    async screenshot(file, { fullPage = false } = {}) {
      const { writeFile } = await import('node:fs/promises');
      let clip;
      if (fullPage) {
        const h = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
        await send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: false });
        await sleep(300);
      }
      const r = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: fullPage });
      await writeFile(file, Buffer.from(r.data, 'base64'));
      if (fullPage) await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    },
    async close() { try { await send('Browser.close'); } catch {} ws.close(); proc.kill(); },
  };
}
export { sleep };
