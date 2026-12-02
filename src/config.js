// Runtime configuration. Reads .env (if present) without extra dependencies.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(root, '.env');
if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const env = (k, d = '') => (process.env[k] ?? '').trim() || d;

const key = env('COINGECKO_API_KEY');
const plan = env('COINGECKO_API_PLAN', 'pro').toLowerCase() === 'demo' ? 'demo' : 'pro';

/**
 * CoinGecko modes:
 *  - pro:     https://pro-api.coingecko.com/api/v3 + x-cg-pro-api-key (hackathon Analyst key, Lite, any paid plan)
 *  - demo:    https://api.coingecko.com/api/v3    + x-cg-demo-api-key (free Demo key)
 *  - keyless: CoinGecko public API for /simple/price and GeckoTerminal's public API
 *             (CoinGecko's onchain DEX API, same JSON schema) for onchain endpoints.
 */
export const coingecko = key
  ? {
      mode: plan,
      base: plan === 'demo' ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3',
      onchainBase: (plan === 'demo' ? 'https://api.coingecko.com/api/v3' : 'https://pro-api.coingecko.com/api/v3') + '/onchain',
      headers: { [plan === 'demo' ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key']: key, accept: 'application/json' },
      minIntervalMs: Number(env('CG_MIN_INTERVAL_MS', plan === 'demo' ? '2100' : '130')),
    }
  : {
      mode: 'keyless',
      base: 'https://api.coingecko.com/api/v3',
      onchainBase: 'https://api.geckoterminal.com/api/v2',
      headers: { accept: 'application/json' },
      minIntervalMs: Number(env('CG_MIN_INTERVAL_MS', '2100')),
    };

export const solana = {
  rpcUrl: env('SOLANA_RPC_URL', 'https://api.mainnet-beta.solana.com'),
  minIntervalMs: Number(env('RPC_MIN_INTERVAL_MS', '120')),
};

export const jupiter = {
  quoteUrl: env('JUPITER_QUOTE_URL', 'https://lite-api.jup.ag/swap/v1/quote'),
  apiKey: env('JUPITER_API_KEY'),
  minIntervalMs: Number(env('JUP_MIN_INTERVAL_MS', '1100')),
};

export const app = {
  port: Number(env('PORT', '8787')),
  maxPositions: Number(env('MAX_POSITIONS', '12')),
  root,
};

export const MINTS = {
  WSOL: 'So11111111111111111111111111111111111111112',
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
};

export const PROGRAMS = {
  TOKEN: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  TOKEN_2022: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
};
