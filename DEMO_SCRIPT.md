# TailRisk Desk — ≤ 2.5-Minute Demo Video Script (Long Tail Hackathon Track 4)

Use Loom, OBS, or QuickTime to record your screen at 1080p while running `npm run dev` (or your deployed URL). Keep it crisp, factual, and under 2 minutes 30 seconds!

---

## [0:00 – 0:20] Hook & Problem
- **Screen:** Show TailRisk Desk header (live Solana slot + "Powered by CoinGecko" badge) on Tab 1 (`Swap Execution & Slippage Auditor`).
- **Voiceover:**
  > "Most Solana traders only look at a single swap quote—they miss cross-DEX dispersion, hidden SPL mint/freeze risks, and how much concentrated LP impermanent loss wipes out their fee APR. I built **TailRisk Desk** using CoinGecko's API and live Solana Mainnet RPC to solve all three before capital is put at risk."

## [0:20 – 0:55] Tab 1 — Swap Execution & Slippage Auditor
- **Screen:** Select `BONK` or `WIF`, set order size to `$50,000`, target cap `50 bps`, click **Run Execution Audit**. Point to the **Slippage Curve Chart**, the **TWAP Clips card**, and the **Solana Mainnet Mint Audit** alert.
- **Voiceover:**
  > "First, enter any Solana SPL mint and ticket size. TailRisk Desk pulls CoinGecko's spot reference price, live Raydium, Orca, and Meteora pool depth from CoinGecko Onchain, and inspects the SPL mint account directly on Solana Mainnet RPC. It immediately calculates multi-pool split savings, generates an exact TWAP clip schedule to keep slippage under our 50 bps cap, and verifies whether Mint or Freeze authorities are revoked."

## [0:55 – 1:40] Tab 2 — Concentrated LP (CLMM) Risk Planner
- **Screen:** Click **LP Planner →** on any pool row (or switch to Tab 2). Show the **CLMM Payoff vs HODL Curve**, the **72h CoinGecko OHLCV Sparkline**, and the **Impermanent Loss Stress Matrix**. Adjust range from `±20%` to `±10%` and click **Run CLMM Risk Model**.
- **Voiceover:**
  > "Next, click any pool to launch the Concentrated LP Risk Planner. It fetches 7 days of hourly OHLCV candles from CoinGecko to compute real annualized volatility and max drawdown, then runs exact Uniswap v3 / CLMM math for your chosen range. You can immediately see your exact Impermanent Loss curve vs HODL, your 7-day probability of staying in range, and how many days of fee APR are needed to break even on a 20% move."

## [1:40 – 2:15] Tab 3 — Live Solana Wallet Exit-Liquidity Scanner
- **Screen:** Switch to Tab 3 (`Solana Wallet Exit-Liquidity Scanner`), click a sample mainnet wallet (or **Connect Phantom / Solflare**), and show the live KPIs: **Portfolio Value**, **Immediate Exit Slippage (bps & USD)**, **HHI Concentration**, and **1-Day 95% VaR**.
- **Voiceover:**
  > "Finally, paste any Solana wallet or connect Phantom or Solflare. TailRisk Desk queries Solana Mainnet RPC for native SOL and all SPL / Token-2022 balances, prices every asset live via CoinGecko, and calculates portfolio concentration (HHI), 1-day 95% Value-at-Risk, active authority flags, and the exact exit slippage cost to liquidate the portfolio right now."

## [2:15 – 2:30] Verification & Wrap-Up
- **Screen:** Briefly flash `npm test` passing in terminal (10/10 quant unit tests) and the GitHub repo README.
- **Voiceover:**
  > "Every quantitative formula is backed by automated Vitest unit tests, works out of the box with `.env.example`, and upgrades seamlessly to a CoinGecko Analyst/Pro API key. Thanks for watching!"
