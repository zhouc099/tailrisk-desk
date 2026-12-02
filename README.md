# TailRisk Desk — Solana Execution-Quality, CLMM LP Risk & Wallet Exit-Liquidity Terminal

> Built for the **Long Tail Solana / CoinGecko Hackathon** — **Track 4: Trading & Financial Markets with CoinGecko Data**.
> *"Are the numbers right, and is the risk handled?"*

**TailRisk Desk** is an institutional-grade quantitative trading and risk terminal for Solana DEX traders, concentrated liquidity providers (Raydium CLMM, Orca Whirlpool, Meteora DLMM), and on-chain treasuries. It combines **live CoinGecko & CoinGecko Onchain DEX market data** with **live Solana Mainnet RPC verification** to answer three critical financial questions before capital is put at risk:

1. **Swap Execution & Slippage Auditor** — How many basis points of price impact & fee slippage will a `$10k–$250k` Solana swap actually incur across Raydium, Orca, and Meteora vs. CoinGecko's spot reference price? How much does multi-pool splitting save, how many **TWAP clips** keep impact under your bps cap, and are **SPL Mint/Freeze authorities** still active on-chain?
2. **Concentrated LP (CLMM) Risk & Impermanent Loss Planner** — Given any live Solana DEX pool and custom `[P_min, P_max]` range, what is your exact concentrated liquidity (`L`), capital efficiency multiplier, **Impermanent Loss %** vs. HODL across `-50%` to `+100%` shocks, fee-APR breakeven horizon, and **7-day in-range probability** calibrated to live CoinGecko hourly OHLCV realized volatility?
3. **Solana Wallet Exit-Liquidity & Tail-Risk Scanner** — For any Solana mainnet wallet (via paste or Phantom/Solflare connect), what is the real portfolio concentration (**HHI**), 1-day **95% parametric VaR**, SPL mint/freeze authority exposure, and **true liquidation exit slippage** (in bps & USD) against live Solana DEX pool depth?

---

## Screenshots

### 1. Swap Execution & Slippage Auditor (Cross-DEX Depth, TWAP & SPL Mint Audit)
![Swap Execution & Slippage Auditor](docs/screenshots/01-execution-auditor.png)

### 2. Concentrated LP (CLMM) Risk Planner (Exact IL Payoff Curve & Realized Volatility)
![CLMM LP Risk Planner](docs/screenshots/02-clmm-risk-planner.png)

### 3. Live Solana Wallet Exit-Liquidity & Tail-Risk Scanner
![Solana Wallet Exit-Liquidity Scanner](docs/screenshots/03-wallet-risk-scanner.png)

---

## Quick Start (Runs Out of the Box)

### Prerequisites
- **Node.js 20+** (`node --version`)
- **npm 10+**

### 1. Install & Configure
```bash
git clone <your-repo-url>
cd tailrisk-desk
npm install
cp .env.example .env
```

> **Zero-friction judging:** TailRisk Desk works **immediately without an API key** using CoinGecko's public API + CoinGecko Onchain DEX API + Solana public Mainnet RPC. To unlock 500 RPM / 500k calls with a CoinGecko Analyst / Lite / Pro key, add `COINGECKO_API_KEY` and set `COINGECKO_API_TIER=pro` in `.env`.

### 2. Run Unit Tests (Quantitative Math Verification)
```bash
npm test
```
Runs the Vitest suite (`src/lib/quant.test.ts`) verifying constant-product & CLMM slippage, venue dispersion, exact `0%` IL at spot, out-of-range 100% asset conversion, OHLCV max drawdown / realized volatility, and HHI concentration invariants.

### 3. Launch Development Server (Frontend + Local API)
```bash
npm run dev
```
Open **http://localhost:5173** (API runs at `http://127.0.0.1:8787`).

### 4. Production Build & Start
```bash
npm run build
npm start
```
Open **http://127.0.0.1:8787**.

---

## Environment Variables (`.env.example`)
```env
# Optional — leave blank to use CoinGecko Public + Onchain API out of the box
COINGECKO_API_KEY=
# Options: public | demo | pro (use "pro" for CoinGecko Analyst / Lite / Pro keys)
COINGECKO_API_TIER=public

# Solana Mainnet RPC Endpoint (defaults to official mainnet-beta RPC)
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com

# Local API Server Port
PORT=8787
```

---

## How CoinGecko API Is Used

All market pricing, DEX liquidity depth, and historical volatility metrics are powered directly by **CoinGecko API** (`server/coingecko.ts`) with in-memory TTL caching and seamless tier switching (`public` / `demo` / `pro`):

| Feature | CoinGecko Endpoint Used | Purpose in TailRisk Desk |
| :--- | :--- | :--- |
| **Spot Reference Pricing** | `/simple/token_price/solana` & `/simple/price` | Computes live USD mid-price benchmarks and 24h changes for SPL tokens and native SOL; measures venue deviation in bps. |
| **Trending Solana Pools** | `/onchain/networks/solana/trending_pools` (Pro) / GeckoTerminal v2 | Populates live high-volume Solana DEX pools (Raydium, Orca, Meteora) for instant LP risk modeling. |
| **Per-Token DEX Venue Depth** | `/onchain/networks/solana/tokens/{mint}/pools` | Retrieves pool-level TVL, 24h volume, live pool price, and fee tiers to compute single-pool vs. multi-pool split slippage and TWAP schedules. |
| **Historical Pool Volatility** | `/onchain/networks/solana/pools/{pool}/ohlcv/hour` | Pulls up to 168 hourly OHLCV candles to calculate realized annualized volatility, 1-day 95% VaR, max drawdown, and 7-day in-range probability for CLMM LPs. |
| **Multi-Token Wallet Pricing** | `/onchain/networks/solana/tokens/multi/{mints}` | Enriches arbitrary on-chain SPL tokens discovered in a Solana wallet with live symbols and USD prices. |

*Data attribution: Market and on-chain DEX data is **Powered by CoinGecko** (linked in both the application header and footer).*

---

## How Solana Is Used

TailRisk Desk integrates directly with **Solana Mainnet** (`server/solana.ts` & `src/App.tsx`):

1. **Live Slot Telemetry (`getSlot`)**: Confirms real-time Solana mainnet connectivity in the terminal header.
2. **On-Chain SPL Mint Security Audit (`getAccountInfo` with `jsonParsed`)**: Reads raw SPL Mint accounts on mainnet to verify token decimals, total supply, and whether **Mint Authority** (inflation risk) or **Freeze Authority** (account freeze risk) remain unrevoked. Active authorities automatically elevate the Execution Risk Score and flag holdings.
3. **Live Solana Wallet Balance & SPL Token Discovery (`getBalance` + `getTokenAccountsByOwner`)**: Scans native SOL plus both legacy **SPL Token Program** (`TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`) and **Token-2022 Program** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) accounts for any Base58 wallet address.
4. **Native Browser Wallet Connect**: Supports one-click connection to **Phantom / Solflare** via `window.solana` so traders can audit their own live wallet in one click.

---

## Quantitative & Risk Methodology (`src/lib/quant.ts`)

- **AMM / CLMM Price Impact**: Constant-product one-sided depth `d = TVL / 2` gives `ΔP/P = Δx / (d + Δx)`, adjusted for near-spot concentrated liquidity depth (`1.45×` under 5% TVL, degrading steeply above 5% TVL) plus explicit pool fee tiers.
- **Exact Concentrated Liquidity Valuation**: Computes exact virtual liquidity `L` from `[P_min, P_max]` and spot price `P`, evaluating `amount0 = L(1/√P - 1/√P_b)` and `amount1 = L(√P - √P_a)` inside range, 100% base below `P_min`, and 100% quote above `P_max`. Impermanent Loss is benchmarked strictly against holding the exact initial deposit composition.
- **Realized Volatility & Range Probability**: Annualized log-return volatility `σ_ann = √8760 · std(ln(C_t / C_{t-1}))` from live CoinGecko hourly candles, driving 7-day in-range probability via lognormal diffusion `erf(z / √2)`.
- **Portfolio Risk**: Computes Herfindahl-Hirschman Index (`HHI = Σ w_i²`, 0–10,000), parametric 1-day 95% VaR (`1.645 · σ_daily`), and weighted immediate exit slippage against live pool reserves.

---

## License
MIT
