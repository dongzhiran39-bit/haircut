# Superteam Earn submission draft: Long Tail · Trading & Financial Markets

Listing: https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data
Deadline: 15 Dec 2026, 23:59 UTC (6:59 PM ET)

| Field | Answer |
|---|---|
| Public GitHub repository | https://github.com/dongzhiran39-bit/haircut |
| Demo video (≤ 3 min) | Fallback (GitHub release asset, 2:35, narrated): https://github.com/dongzhiran39-bit/haircut/releases/download/v0.1.0/haircut-demo-voice.mp4 · *(preferred: same file as a YouTube unlisted / Loom / X link, to be uploaded)* |
| Project name and one-line pitch | **Haircut**: what your Solana bag is really worth if you had to sell it now. Live exit cost, liquidity and contract risk for any Solana wallet or token. |
| What role does Coingecko API play? | CoinGecko is the pricing and risk-data layer. One batched `/onchain/networks/solana/tokens/multi` call prices every position (mark value), and gives liquidity (reserve), 24h volume (days to exit) and top pools. `/tokens/{address}/info` supplies holder concentration and the honeypot flag; `/tokens/{address}/pools` the pool table; `/coins/{id}/market_chart` 30-day realized volatility and VaR, with pool OHLCV as the fallback for unlisted long-tail tokens. The headline metric, the exit haircut, is measured against the CoinGecko price: live Jupiter fill vs CoinGecko mark. |
| How does your project use Solana? | Reads wallet holdings directly from Solana RPC (SOL, SPL Token and Token-2022 accounts), reads mint accounts for mint/freeze authority and Token-2022 extensions (permanent delegate, transfer fee), quotes exits through Jupiter across Solana DEXes, and fills the address from a connected Phantom wallet (read-only, no signatures). |
| Live app / demo link | No hosted deployment; the repo runs locally with `npm start` (see README). Use the repo URL. |
| Team members' X handles | @JerryDOooooooo |
| Feedback on building with Coingecko API (optional) | The onchain `tokens/multi` endpoint with `include=top_pools` is the most useful call: one request covers a whole wallet. Token-level `total_reserve_in_usd` is notably more honest than pool-level `reserve_in_usd` for fake-liquidity pools (we saw a pool claiming ~$14M while the token-level reserve was near zero), which made spotting them easy. It would help to have holder distribution in the multi response too, to save one call per token. |
