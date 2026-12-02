# Demo video script (target 2:00–2:30, hard limit 3:00)

An automated, captioned screen recording is produced by `node scripts/record-demo.mjs` (server running) and written to `docs/demo/haircut-demo.mp4`. It has no voice-over. If you record your own with narration, follow this script. Numbers in brackets come from the live screen; read what you see, don't read these.

**0:00 – 0:15 · Hook**
"Your wallet says your Solana bag is worth X. But for long-tail tokens, that's a mark price, not a price you can get. Haircut tells you what you'd actually walk away with if you sold right now."

**0:15 – 0:35 · Input**
Paste a wallet address (or click *Use Phantom address*). "It's read-only. Any address works, nothing is signed."
Click *Check exit cost*. While the progress bar runs: "Holdings come from Solana RPC. Every token is priced with CoinGecko's onchain API in one batched call. Then for each position Haircut asks Jupiter for a live quote to sell the whole thing."

**0:35 – 1:10 · Result**
Point at the headline and cards. "Marked at [$18.5k], but selling everything returns about [$4.5k]. [$14k] has no live sell route at all."
Point at the table: "Per position: exit haircut for selling all and for selling 25%, days to exit at 10% of daily volume, 30-day volatility from CoinGecko, top-10 holder share, and contract flags."

**1:10 – 1:40 · Why**
Click the worst-graded row. "Every grade point has a reason. This token's pool claims [$14M] of liquidity, but CoinGecko's token-level liquidity is near zero, it hasn't traded in 24 hours, mint and freeze authority are still live, read straight from the mint account on Solana, and Jupiter can't route it. It's a wallet balance that looks like money and isn't."

**1:40 – 2:15 · Pre-trade sizer**
Click *Size a trade* or open the *Pre-trade sizer* tab, paste a token mint, click *Size it*. "Before you buy: live sell quotes at five sizes, measured against the CoinGecko price. The green line is the real quote; the purple dashed line is a constant-product model on CoinGecko's reserve as a cross-check. Here you can exit about [$50k] for under 1%. Below: the quote ladder with the actual route, and the deepest pools from CoinGecko."

**2:15 – 2:30 · Close**
Open *How it works*. "Every number has a source, and when data is missing Haircut says 'no route' or 'n/a' instead of guessing. Data by CoinGecko API, quotes by Jupiter, built on Solana. It's open source; run it with one command."
