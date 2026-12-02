# Haircut

**What your Solana bag is really worth if you had to sell it now.**

Wallets and portfolio trackers show *mark value*: balance × last price. For long-tail Solana tokens that number can be badly wrong. A thin pool, a fake-liquidity pool, a live mint authority or simply no route on any DEX means the price on screen is not a price you can get. Haircut measures the gap.

- **Wallet exit check**: paste any Solana address (or fill it from Phantom). For every position Haircut prices it with CoinGecko, gets a **live Jupiter quote for selling the whole position**, and reports the **exit haircut**, days to exit, 30-day volatility, 1-day VaR, holder concentration and contract flags, rolled up into an A–E grade where every point has a written reason.
- **Pre-trade sizer**: for any token, live sell quotes at a ladder of sizes ($100 → $250k by default) measured against the CoinGecko price, a constant-product model on CoinGecko's reserve as a cross-check, and the **largest size you can exit within 1%, 3% and 5%**.
- **CLI and exports**: the same reports from the terminal (`--json` too), and JSON/CSV download in the UI.

Read-only by design: Haircut never asks you to sign anything.

> Long Tail hackathon (CoinGecko API × Superteam), **Trading & Financial Markets** track. New project, built from 1 Dec 2026.

| Wallet exit check | Position detail |
|---|---|
| ![Wallet exit check](docs/screenshots/1-wallet-exit-check.png) | ![Position detail](docs/screenshots/2-position-detail.png) |
| **Pre-trade sizer** | **How it works** |
| ![Pre-trade sizer](docs/screenshots/3-pre-trade-sizer.png) | ![Methodology](docs/screenshots/4-how-it-works.png) |

In the example wallet above (a public trader wallet, scanned 2 Dec 2026 with the Pro API), $33.1k of mark value turns into about $30.4k you could actually sell: $2,673 (8.2%) goes to price impact and fees. The costliest exit is `pill`, where selling the whole position loses 21.1%. Haircut also reports positions with **no live route at all** separately, rather than guessing a price for them.

## Quick start

Requires Node.js 20.6 or newer. There are **no npm dependencies**.

```bash
git clone <this repo> haircut && cd haircut
cp .env.example .env          # optional: add your CoinGecko API key
npm start                     # http://localhost:8787
```

Command line:

```bash
node cli.js <wallet-address>                        # wallet exit check
node cli.js --token <mint> 100 1000 10000 100000    # pre-trade sizer at custom USD sizes
node cli.js <wallet-address> --json > report.json   # machine-readable
```

Tests:

```bash
npm test          # unit tests for all risk math (no network)
npm run test:live # plus live checks against CoinGecko, Solana RPC and Jupiter
```

### API keys and modes

| `.env` | Host used | Notes |
|---|---|---|
| `COINGECKO_API_KEY=…`, `COINGECKO_API_PLAN=pro` | `pro-api.coingecko.com` + `x-cg-pro-api-key` | Hackathon Analyst key, Lite or any paid plan. Recommended: a full wallet scan takes ~5 s. |
| `COINGECKO_API_KEY=…`, `COINGECKO_API_PLAN=demo` | `api.coingecko.com` + `x-cg-demo-api-key` | Free Demo key. Paced to 30 calls/min. |
| no key | `api.coingecko.com` (coins) + `api.geckoterminal.com` (onchain) | Keyless fallback so anyone can run the repo. GeckoTerminal is CoinGecko's onchain DEX API and returns the same JSON schema as the `/onchain` endpoints. Paced to 30 calls/min, so a wallet scan takes ~30–60 s. |

`SOLANA_RPC_URL` defaults to the public mainnet endpoint, which rate-limits `getTokenAccountsByOwner`; Haircut retries with backoff, but a Helius/Triton/QuickNode URL makes scans much faster. Jupiter's keyless `lite-api` host is used for quotes (`JUPITER_API_KEY` optional). No keys are committed; see `.env.example`.

## How CoinGecko API is used

CoinGecko data drives every number except the live quote and the onchain contract reads.

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | One batched call (30 mints per request) prices every token in the wallet: USD price → mark value, total reserve → liquidity and CPMM model, 24h volume → days to exit, top pools, CoinGecko coin id, logo. Also the SOL price used to convert Jupiter's SOL output into USD. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Holder count and distribution (top-10 share), honeypot flag, GT score. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Deepest-pools table in the sizer (DEX, reserve, volume, age). |
| `GET /coins/{id}/market_chart?days=30&interval=daily` | 30-day realized volatility for listed coins, from CoinGecko's cross-venue price. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day?token={mint}` | Volatility fallback for long-tail tokens with no coin listing: daily OHLCV of their deepest Solana pool. |

The **exit haircut** is defined against the CoinGecko price: `1 − (Jupiter SOL out × CoinGecko SOL price) / (amount × CoinGecko token price)`. So it captures price impact, fees and any gap between CoinGecko's mark and what the market will actually pay. Data is attributed in the UI footer and on every report ("Data by CoinGecko API"), and token names link to their CoinGecko page.

## How Solana is used

- **Wallet holdings** come straight from Solana JSON-RPC: `getBalance` plus `getTokenAccountsByOwner` for both the SPL Token and Token-2022 programs, aggregated by mint.
- **Contract risk** is read from the mint accounts with `getMultipleAccounts` (jsonParsed): mint authority, freeze authority, and Token-2022 extensions such as `permanentDelegate` and `transferFeeConfig`.
- **Exit prices** are live quotes from **Jupiter**, Solana's DEX aggregator, routed across Solana DEXes (Meteora, Orca Whirlpool, Raydium and others); the route is shown for every quote.
- **Phantom**: the "Use Phantom address" button reads your public key from the Phantom provider. It never requests a signature.

## Method and limits

- **Days to exit** assumes you sell at most 10% of CoinGecko's 24h volume per day.
- **CPMM model**: impact of selling into a constant-product pool holding CoinGecko's reported reserve (`x / (R + x)` with `R` = half the reserve). It is a cross-check, not a replacement for the quote: concentrated-liquidity pools can be deeper or shallower near the price. It is hidden when the token had no 24h volume, because untraded reserves are often fake.
- **Volatility** needs at least 7 daily returns. **1-day VaR 95%** uses `mark × (1 − e^(−1.645σ))` and sums positions with no diversification credit, so it is conservative.
- **Grade** is a transparent points table (see `src/risk.js`): exit haircut, days to exit, live mint/freeze authority, Token-2022 permanent delegate or transfer fee, honeypot flag, top-10 concentration and volatility. Issuer-backed stablecoins (USDC, USDT, PYUSD, USD1) are not penalised for the authorities their issuers are expected to hold; the UI says so.
- **No route** positions are kept out of the haircut total and reported separately, rather than guessed. Tokens without a CoinGecko price (usually spam airdrops) are listed as left out. Positions under $1 or beyond the top 12 by value are carried at mark value.
- Quotes are a snapshot. Haircut is a risk tool, not financial advice.

## Project layout

```
server.js           zero-dependency HTTP server: static UI, /api/scan (SSE progress), /api/token
cli.js              command-line reports
src/coingecko.js    CoinGecko API client (Pro / Demo / keyless)
src/solana.js       Solana JSON-RPC: holdings, mint accounts
src/jupiter.js      Jupiter sell quotes
src/risk.js         pure risk math (unit tested)
src/analyze.js      wallet scan and token sizer orchestration
public/             UI (vanilla JS, no build step)
scripts/            screenshots and automated demo-video recorder (headless Chrome via CDP)
test/               unit and live tests
```

## License

MIT
