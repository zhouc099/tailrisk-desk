import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import {
  KNOWN_MINT_META,
  SOLANA_PRESETS,
  fetchCoinGeckoTokenPrices,
  fetchPoolDetails,
  fetchPoolHourlyOhlcv,
  fetchTokenPools,
  fetchTrendingSolanaPools,
  getCoinGeckoStatus,
} from './coingecko.ts';
import {
  fetchSolanaSlot,
  fetchSolanaWalletBalances,
  fetchSplMintSecurity,
  getSolanaRpcUrl,
} from './solana.ts';
import {
  computeClmmRiskPlan,
  computeExecutionAudit,
  computeVolatilityMetrics,
  computeWalletRiskMetrics,
  estimatePoolSlippageBps,
} from '../src/lib/quant.ts';
import type { WalletHoldingAudit } from '../src/lib/types.ts';

const app = express();
app.use(cors());
app.use(express.json());

const WSOL_MINT = 'So11111111111111111111111111111111111111112';
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

app.get('/api/health', async (_req, res) => {
  try {
    const slot = await fetchSolanaSlot().catch(() => null);
    res.json({
      ok: true,
      coingecko: getCoinGeckoStatus(),
      solana: {
        rpcUrl: getSolanaRpcUrl(),
        slot,
      },
      presets: SOLANA_PRESETS,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Health error' });
  }
});

app.get('/api/trending', async (_req, res) => {
  try {
    const pools = await fetchTrendingSolanaPools();
    res.json({
      pools: pools.slice(0, 16),
      attribution: 'Data provided by CoinGecko',
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load trending Solana pools' });
  }
});

app.get('/api/audit/token', async (req, res) => {
  try {
    const mint = String(req.query.mint || WSOL_MINT).trim();
    if (!BASE58_RE.test(mint)) {
      res.status(400).json({ error: 'Invalid Solana SPL mint address (expected Base58, 32-44 chars).' });
      return;
    }

    const tradeUsd = Math.max(100, Math.min(10_000_000, Number(req.query.tradeUsd || 25_000)));
    const targetBps = Math.max(10, Math.min(1000, Number(req.query.targetBps || 50)));

    const [pools, pricesMap, mintSecurity] = await Promise.all([
      fetchTokenPools(mint),
      fetchCoinGeckoTokenPrices([mint]),
      fetchSplMintSecurity(mint),
    ]);

    const priceEntry = pricesMap[mint];
    const presetMeta = KNOWN_MINT_META[mint];
    const primaryPool = pools[0];
    const refPrice = priceEntry?.usd || primaryPool?.priceUsd || 0;

    const audit = computeExecutionAudit(pools, refPrice, tradeUsd, targetBps, mintSecurity);

    res.json({
      token: {
        mint,
        symbol: priceEntry?.symbol || presetMeta?.symbol || primaryPool?.baseSymbol || 'SPL',
        name: priceEntry?.name || presetMeta?.name || primaryPool?.name || mint.slice(0, 8),
        referencePriceUsd: refPrice,
        change24hPct: priceEntry?.change24h ?? primaryPool?.priceChange24hPct ?? 0,
      },
      mintSecurity,
      audit,
      pools: pools.slice(0, 12),
      attribution: 'Data provided by CoinGecko',
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Execution audit failed' });
  }
});

app.get('/api/pool/clmm', async (req, res) => {
  try {
    let poolAddress = String(req.query.poolAddress || '').trim();
    if (!poolAddress) {
      const trending = await fetchTrendingSolanaPools();
      poolAddress = trending[0]?.poolAddress || '';
    }
    if (!BASE58_RE.test(poolAddress)) {
      res.status(400).json({ error: 'Invalid Solana pool address.' });
      return;
    }

    const depositUsd = Math.max(100, Math.min(10_000_000, Number(req.query.depositUsd || 10_000)));
    const rangePct = Math.max(2, Math.min(80, Number(req.query.rangePct || 20)));

    const [pool, candles] = await Promise.all([
      fetchPoolDetails(poolAddress),
      fetchPoolHourlyOhlcv(poolAddress, 168).catch(() => []),
    ]);

    if (!pool) {
      res.status(404).json({ error: 'Solana DEX pool not found on CoinGecko Onchain API.' });
      return;
    }

    const volatility = computeVolatilityMetrics(candles);
    const spotPrice = pool.priceUsd || candles[candles.length - 1]?.close || 1;
    const customMin = Number(req.query.minPrice || 0);
    const customMax = Number(req.query.maxPrice || 0);

    const minPrice = customMin > 0 ? customMin : spotPrice * (1 - rangePct / 100);
    const maxPrice = customMax > 0 ? customMax : spotPrice * (1 + rangePct / 100);

    const plan = computeClmmRiskPlan({
      depositUsd,
      spotPrice,
      minPrice,
      maxPrice,
      poolReserveUsd: pool.reserveUsd,
      poolVolume24hUsd: pool.volume24hUsd,
      feeRateBps: pool.feeBps,
      annualizedVolPct: volatility.annualizedVolPct,
    });

    res.json({
      pool,
      volatility,
      plan,
      candles: candles.slice(-72), // Last 72 hours for sparkline/chart
      attribution: 'Data provided by CoinGecko',
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'CLMM risk simulation failed' });
  }
});

app.get('/api/wallet/scan', async (req, res) => {
  try {
    const address = String(req.query.address || '').trim();
    if (!BASE58_RE.test(address)) {
      res.status(400).json({ error: 'Invalid Solana wallet address (expected Base58, 32-44 chars).' });
      return;
    }

    const { solBalance, tokens } = await fetchSolanaWalletBalances(address);
    const allMints = [WSOL_MINT, ...tokens.map((t) => t.mint)].slice(0, 26);
    const pricesMap = await fetchCoinGeckoTokenPrices(allMints);

    const rawHoldings: Array<{
      mint: string;
      symbol: string;
      name: string;
      balance: number;
      priceUsd: number;
      valueUsd: number;
      change24h: number;
    }> = [];

    const solPrice = pricesMap[WSOL_MINT]?.usd || 0;
    if (solBalance > 0 && solPrice > 0) {
      rawHoldings.push({
        mint: 'native-sol',
        symbol: 'SOL',
        name: 'Solana (Native)',
        balance: solBalance,
        priceUsd: solPrice,
        valueUsd: solBalance * solPrice,
        change24h: pricesMap[WSOL_MINT]?.change24h ?? 0,
      });
    }

    for (const tok of tokens) {
      const p = pricesMap[tok.mint];
      if (!p || p.usd <= 0) continue;
      const val = tok.uiAmount * p.usd;
      if (val < 1) continue; // Ignore dust < $1
      const known = KNOWN_MINT_META[tok.mint];
      const isWsol = tok.mint === WSOL_MINT;
      rawHoldings.push({
        mint: tok.mint,
        symbol: isWsol ? 'wSOL' : p.symbol || known?.symbol || tok.mint.slice(0, 5),
        name: isWsol ? 'Wrapped SOL' : p.name || known?.name || 'SPL Token',
        balance: tok.uiAmount,
        priceUsd: p.usd,
        valueUsd: val,
        change24h: p.change24h,
      });
    }

    rawHoldings.sort((a, b) => b.valueUsd - a.valueUsd);
    const topHoldings = rawHoldings.slice(0, 10);
    const STABLES = new Set(['USDC', 'USDT', 'PYUSD', 'USDS', 'USD1']);

    // Enrich top holdings in parallel with live CoinGecko Onchain pool depth & Solana RPC mint security
    const audited: WalletHoldingAudit[] = await Promise.all(
      topHoldings.map(async (h, idx) => {
        const lookupMint = h.mint === 'native-sol' ? WSOL_MINT : h.mint;
        if (STABLES.has(h.symbol.toUpperCase())) {
          return {
            mint: h.mint,
            symbol: h.symbol,
            name: h.name,
            balance: h.balance,
            priceUsd: h.priceUsd,
            valueUsd: Math.round(h.valueUsd * 100) / 100,
            weightPct: 0,
            priceChange24hPct: h.change24h,
            topPoolReserveUsd: 50_000_000,
            exitSlippageBps: 5,
            exitCostUsd: Math.round(h.valueUsd * 0.0005 * 100) / 100,
            mintAuthorityActive: false,
            freezeAuthorityActive: false,
            riskTag: 'SAFE',
          };
        }

        let topReserve: number | null = null;
        let feeBps = 25;
        let isConcentrated = true;
        let mintAuth = false;
        let freezeAuth = false;

        if (idx < 6) {
          const [pools, sec] = await Promise.all([
            fetchTokenPools(lookupMint).catch(() => []),
            fetchSplMintSecurity(lookupMint).catch(() => null),
          ]);
          if (pools.length > 0) {
            topReserve = pools[0].reserveUsd;
            feeBps = pools[0].feeBps;
            isConcentrated = pools[0].isConcentrated;
          }
          mintAuth = Boolean(sec?.mintAuthority);
          freezeAuth = Boolean(sec?.freezeAuthority);
        }

        const est =
          topReserve !== null
            ? estimatePoolSlippageBps(h.valueUsd, topReserve, feeBps, isConcentrated)
            : { priceImpactBps: 50, totalSlippageBps: 75 };
        const exitCostUsd = Math.round(((h.valueUsd * est.totalSlippageBps) / 10000) * 100) / 100;

        let riskTag: WalletHoldingAudit['riskTag'] = 'SAFE';
        if (mintAuth || freezeAuth) riskTag = 'AUTHORITY_RISK';
        else if (est.totalSlippageBps >= 200) riskTag = 'ILLIQUID';
        else if (est.totalSlippageBps >= 60) riskTag = 'WATCH';

        return {
          mint: h.mint,
          symbol: h.symbol,
          name: h.name,
          balance: h.balance,
          priceUsd: h.priceUsd,
          valueUsd: Math.round(h.valueUsd * 100) / 100,
          weightPct: 0,
          priceChange24hPct: h.change24h,
          topPoolReserveUsd: topReserve,
          exitSlippageBps: est.totalSlippageBps,
          exitCostUsd,
          mintAuthorityActive: mintAuth,
          freezeAuthorityActive: freezeAuth,
          riskTag,
        };
      }),
    );

    const summary = computeWalletRiskMetrics(address, solBalance, audited);
    res.json({
      summary,
      attribution: 'Data provided by CoinGecko',
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Wallet scan failed' });
  }
});

// Serve static production build if dist/ exists
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 8787);
app.listen(PORT, '127.0.0.1', () => {
  console.log(`TailRisk Desk API running at http://127.0.0.1:${PORT}`);
});
