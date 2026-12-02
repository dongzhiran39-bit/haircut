// Small fetch wrapper: per-host pacing, retries on 429/5xx, and a TTL cache.
const cache = new Map(); // key -> { exp, value }
const lanes = new Map(); // lane -> promise chain tail

export class HttpError extends Error {
  constructor(status, url, body) {
    super(`HTTP ${status} for ${redact(url)}${body ? `: ${String(body).slice(0, 300)}` : ''}`);
    this.status = status;
    this.body = body;
  }
}

function redact(url) {
  return String(url).replace(/(api[-_]?key=)[^&]+/gi, '$1***');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Serialise calls on a lane with a minimum interval between request starts. */
function paced(lane, minIntervalMs, fn) {
  const prev = lanes.get(lane) || Promise.resolve();
  let release;
  const gate = new Promise((r) => (release = r));
  lanes.set(lane, prev.then(() => gate));
  return prev.then(async () => {
    const started = Date.now();
    try {
      return await fn();
    } finally {
      const wait = Math.max(0, minIntervalMs - (Date.now() - started));
      setTimeout(release, wait);
    }
  });
}

/**
 * @param {string} url
 * @param {{method?:string, headers?:object, body?:any, ttlMs?:number, lane?:string, minIntervalMs?:number, retries?:number, timeoutMs?:number}} opt
 */
export async function fetchJSON(url, opt = {}) {
  const { method = 'GET', headers = {}, body, ttlMs = 0, lane = new URL(url).host, minIntervalMs = 0, retries = 3, timeoutMs = 20000 } = opt;
  const cacheKey = ttlMs ? `${method} ${url} ${body ? JSON.stringify(body) : ''}` : null;
  if (cacheKey) {
    const hit = cache.get(cacheKey);
    if (hit && hit.exp > Date.now()) return hit.value;
  }
  let attempt = 0;
  for (;;) {
    const res = await paced(lane, minIntervalMs, () =>
      fetch(url, {
        method,
        headers: body ? { 'content-type': 'application/json', ...headers } : headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      }).catch((e) => ({ networkError: e })),
    );
    if (res.networkError) {
      if (attempt++ < retries) { await sleep(500 * 2 ** attempt); continue; }
      throw res.networkError;
    }
    const text = await res.text();
    if (res.ok) {
      const value = text ? JSON.parse(text) : null;
      if (cacheKey) cache.set(cacheKey, { exp: Date.now() + ttlMs, value });
      return value;
    }
    if ((res.status === 429 || res.status >= 500) && attempt++ < retries) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1500 * 2 ** attempt);
      continue;
    }
    throw new HttpError(res.status, url, text);
  }
}

export function clearCache() { cache.clear(); }
