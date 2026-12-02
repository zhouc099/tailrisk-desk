# TailRisk Desk — Long Tail Hackathon Submission Guide (Track 4: $3,000 / $2,000 / $1,250 USDC)

- **Track URL:** https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data
- **Hackathon Hub:** https://superteam.fun/earn/hackathon/long-tail
- **Deadline:** **December 15, 2026** (Submission costs **0 Superteam credits**!)
- **Free Analyst API Key (Optional Upgrade, claim by Dec 12):** https://tally.so/r/4arjxO

## 4-Step Submission Checklist (~10 Minutes Total)

### Step 1: Push to a Public GitHub Repository
```bash
cd C:\Users\neal\.gemini\antigravity\scratch\tailrisk-desk
git init
git add .
git commit -m "Initial release: TailRisk Desk for Long Tail Hackathon Track 4"
# Create a public GitHub repo (e.g. tailrisk-desk) and push:
git remote add origin https://github.com/<your-github-username>/tailrisk-desk.git
git branch -M main
git push -u origin main
```
*(Double-check `.env` is NOT committed — `.gitignore` already excludes it, while `.env.example` IS included.)*

### Step 2: Optional Free Live Hosting (Render / Railway / Fly.io)
- Connect your new `tailrisk-desk` GitHub repo on Render/Railway (`Build Command: npm install && npm run build`, `Start Command: npm start`).
- Or submit your public GitHub repo + Loom demo video directly (README runs out of the box with `npm install && npm run dev` with zero API key required).

### Step 3: Record a ≤ 2.5-Minute Demo Video
- Start locally with `npm run dev` (or `npm start` at `http://127.0.0.1:8787`).
- Follow the scene-by-scene script in `DEMO_SCRIPT.md` and upload to YouTube (Unlisted/Public) or Loom (viewable by anyone with the link).

### Step 4: Submit on Superteam Earn
Paste the following ready-to-use **Project Description**:

> **TailRisk Desk** is an institutional-grade quantitative trading and risk terminal for Solana DEX traders, concentrated liquidity providers (Raydium CLMM, Orca Whirlpool, Meteora DLMM), and on-chain treasuries—combining live **CoinGecko API + CoinGecko Onchain DEX data** with live **Solana Mainnet RPC** verification.
>
> **3 Integrated Modules:**
> 1. **Swap Execution & Slippage Auditor:** Audits cross-DEX depth across Raydium, Orca, and Meteora against CoinGecko's spot reference price, calculates multi-pool smart-split slippage savings, generates optimal TWAP clip schedules to cap price impact, and inspects live SPL Mint/Freeze authorities directly on Solana Mainnet RPC.
> 2. **Concentrated LP (CLMM) Risk Planner:** Fetches 7 days of hourly OHLCV candles from CoinGecko to compute real annualized volatility and max drawdown, then models exact Uniswap v3/CLMM liquidity (`L`), Impermanent Loss curves vs. HODL, fee-APR breakeven days, and 7-day in-range probability across custom price ranges.
> 3. **Solana Wallet Exit-Liquidity Scanner:** Scans any Solana mainnet wallet (via address or Phantom/Solflare connect) via Solana RPC (`getBalance` + `getTokenAccountsByOwner` for SPL & Token-2022), prices every holding via CoinGecko, and computes HHI concentration, 1-day 95% VaR, authority risks, and true immediate exit-liquidation slippage in bps & USD.
>
> Works out of the box with zero API key setup (`npm install && npm run dev`), upgrades seamlessly to CoinGecko Analyst/Lite/Pro keys via `.env`, and includes automated Vitest unit tests (`npm test`) verifying all quantitative finance formulas.
