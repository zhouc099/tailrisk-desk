import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { ClmmPayoffChart, OhlcvSparkline, SlippageCurveChart } from './components/Charts.tsx';
import type {
  ClmmRiskPlan,
  DexPoolQuote,
  ExecutionAuditResult,
  OhlcvCandle,
  SplMintSecurity,
  VolatilityMetrics,
  WalletRiskSummary,
} from './lib/types.ts';

type TabKey = 'execution' | 'clmm' | 'wallet';

interface TokenPreset {
  symbol: string;
  name: string;
  mint: string;
}

const DEFAULT_PRESETS: TokenPreset[] = [
  { symbol: 'SOL', name: 'Wrapped SOL', mint: 'So11111111111111111111111111111111111111112' },
  { symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { symbol: 'BONK', name: 'Bonk', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { symbol: 'WIF', name: 'dogwifhat', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
  { symbol: 'RAY', name: 'Raydium', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R' },
  { symbol: 'PYTH', name: 'Pyth Network', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3' },
  { symbol: 'JTO', name: 'Jito', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL' },
  { symbol: 'POPCAT', name: 'Popcat', mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr' },
];

// Verified public Solana Mainnet active addresses for 1-click judge testing
const SAMPLE_WALLETS = [
  { label: 'Active Treasury ($4M+)', address: 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ' },
  { label: 'Solana Foundation Vault', address: 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg' },
];

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return '$0.00';
  if (Math.abs(v) >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 1_000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `$${v.toFixed(2)}`;
}

function fmtPrice(v: number): string {
  if (!Number.isFinite(v) || v === 0) return '$0.00';
  if (v >= 100) return `$${v.toFixed(2)}`;
  if (v >= 1) return `$${v.toFixed(4)}`;
  if (v >= 0.001) return `$${v.toFixed(6)}`;
  return `$${v.toExponential(3)}`;
}

export default function App() {
  const initialTab = (() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    return t === 'clmm' || t === 'wallet' ? t : 'execution';
  })() as TabKey;
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [health, setHealth] = useState<{
    ok: boolean;
    coingecko: { tier: string; hasApiKey: boolean };
    solana: { slot: number | null };
  } | null>(null);
  const [trendingPools, setTrendingPools] = useState<DexPoolQuote[]>([]);

  // Tab 1: Execution Audit state
  const [mintInput, setMintInput] = useState(DEFAULT_PRESETS[2].mint); // BONK default — great cross-DEX showcase
  const [tradeUsd, setTradeUsd] = useState(50000);
  const [targetBps, setTargetBps] = useState(50);
  const [execLoading, setExecLoading] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [execData, setExecData] = useState<{
    token: { mint: string; symbol: string; name: string; referencePriceUsd: number; change24hPct: number };
    mintSecurity: SplMintSecurity;
    audit: ExecutionAuditResult;
    pools: DexPoolQuote[];
  } | null>(null);

  // Tab 2: CLMM Planner state
  const [selectedPoolAddress, setSelectedPoolAddress] = useState('');
  const [depositUsd, setDepositUsd] = useState(10000);
  const [rangePct, setRangePct] = useState(20);
  const [clmmLoading, setClmmLoading] = useState(false);
  const [clmmError, setClmmError] = useState<string | null>(null);
  const [clmmData, setClmmData] = useState<{
    pool: DexPoolQuote;
    volatility: VolatilityMetrics;
    plan: ClmmRiskPlan;
    candles: OhlcvCandle[];
  } | null>(null);

  // Tab 3: Wallet Scanner state
  const [walletInput, setWalletInput] = useState(SAMPLE_WALLETS[0].address);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletData, setWalletData] = useState<WalletRiskSummary | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});

    fetch('/api/trending')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.pools) && d.pools.length > 0) {
          setTrendingPools(d.pools);
          setSelectedPoolAddress(d.pools[0].poolAddress);
        }
      })
      .catch(() => {});
  }, []);

  const runExecutionAudit = async (overrideMint?: string) => {
    const targetMint = (overrideMint ?? mintInput).trim();
    setExecLoading(true);
    setExecError(null);
    try {
      const r = await fetch(
        `/api/audit/token?mint=${encodeURIComponent(targetMint)}&tradeUsd=${tradeUsd}&targetBps=${targetBps}`,
      );
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Audit failed');
      setExecData(data);
    } catch (e) {
      setExecError(e instanceof Error ? e.message : 'Failed to audit token');
    } finally {
      setExecLoading(false);
    }
  };

  const runClmmPlan = async (overridePool?: string) => {
    const poolAddr = (overridePool ?? selectedPoolAddress).trim();
    setClmmLoading(true);
    setClmmError(null);
    try {
      const q = new URLSearchParams({
        depositUsd: String(depositUsd),
        rangePct: String(rangePct),
      });
      if (poolAddr) q.set('poolAddress', poolAddr);
      const r = await fetch(`/api/pool/clmm?${q.toString()}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'CLMM simulation failed');
      setClmmData(data);
      if (!poolAddr && data.pool?.poolAddress) {
        setSelectedPoolAddress(data.pool.poolAddress);
      }
    } catch (e) {
      setClmmError(e instanceof Error ? e.message : 'Failed to run CLMM simulation');
    } finally {
      setClmmLoading(false);
    }
  };

  const runWalletScan = async (overrideAddress?: string) => {
    const addr = (overrideAddress ?? walletInput).trim();
    setWalletLoading(true);
    setWalletError(null);
    try {
      const r = await fetch(`/api/wallet/scan?address=${encodeURIComponent(addr)}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Wallet scan failed');
      setWalletData(data.summary);
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : 'Failed to scan Solana wallet');
    } finally {
      setWalletLoading(false);
    }
  };

  const connectBrowserWallet = async () => {
    const provider = (window as any).solana || (window as any).phantom?.solana;
    if (!provider) {
      setWalletError('No browser Solana wallet (Phantom/Solflare) detected. Paste any Solana address above instead.');
      return;
    }
    try {
      const resp = await provider.connect();
      const pubkey = resp?.publicKey?.toString?.();
      if (pubkey) {
        setWalletInput(pubkey);
        runWalletScan(pubkey);
      }
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : 'Wallet connection rejected');
    }
  };

  // Auto-load initial data per tab
  useEffect(() => {
    if (tab === 'execution' && !execData && !execLoading) {
      runExecutionAudit();
    } else if (tab === 'clmm' && !clmmData && !clmmLoading) {
      runClmmPlan();
    } else if (tab === 'wallet' && !walletData && !walletLoading) {
      runWalletScan();
    }
  }, [tab]);

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">TR</div>
          <div>
            <h1>TailRisk Desk</h1>
            <p>Solana DEX Execution-Quality, Concentrated LP &amp; On-Chain Exit-Risk Terminal</p>
          </div>
        </div>
        <div className="telemetry-row">
          <div className="pill live">
            <span className="dot" />
            Solana Mainnet {health?.solana.slot ? `· Slot ${health.solana.slot.toLocaleString()}` : '· Live RPC'}
          </div>
          <a
            className="pill cg"
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noreferrer"
          >
            <Activity size={13} />
            Powered by CoinGecko ({health?.coingecko.tier?.toUpperCase() || 'LIVE'})
          </a>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="tabs">
        <button className={`tab-btn ${tab === 'execution' ? 'active' : ''}`} onClick={() => setTab('execution')}>
          <ArrowRightLeft size={20} color={tab === 'execution' ? '#14f195' : '#93a4c3'} />
          <span>
            <span className="tab-title">1. Swap Execution &amp; Slippage Auditor</span>
            <span className="tab-sub">Cross-DEX depth, TWAP clips &amp; SPL mint/freeze checks</span>
          </span>
        </button>

        <button className={`tab-btn ${tab === 'clmm' ? 'active' : ''}`} onClick={() => setTab('clmm')}>
          <Layers size={20} color={tab === 'clmm' ? '#14f195' : '#93a4c3'} />
          <span>
            <span className="tab-title">2. Concentrated LP (CLMM) Risk Planner</span>
            <span className="tab-sub">Raydium/Orca/Meteora exact IL, Fee APR &amp; realized vol</span>
          </span>
        </button>

        <button className={`tab-btn ${tab === 'wallet' ? 'active' : ''}`} onClick={() => setTab('wallet')}>
          <Wallet size={20} color={tab === 'wallet' ? '#14f195' : '#93a4c3'} />
          <span>
            <span className="tab-title">3. Solana Wallet Exit-Liquidity Scanner</span>
            <span className="tab-sub">Live RPC holdings, HHI concentration, 95% VaR &amp; unwind bps</span>
          </span>
        </button>
      </nav>

      {/* ==================== TAB 1: SWAP EXECUTION AUDITOR ==================== */}
      {tab === 'execution' && (
        <section>
          <div className="control-bar">
            <div className="field wide">
              <label>Solana SPL Mint Address</label>
              <input
                className="input"
                value={mintInput}
                onChange={(e) => setMintInput(e.target.value)}
                placeholder="Paste any Solana SPL mint address..."
              />
            </div>
            <div className="field">
              <label>Order Size (USD)</label>
              <input
                className="input"
                type="number"
                min={100}
                step={1000}
                value={tradeUsd}
                onChange={(e) => setTradeUsd(Math.max(100, Number(e.target.value) || 1000))}
              />
            </div>
            <div className="field">
              <label>Target Slippage Cap (bps)</label>
              <input
                className="input"
                type="number"
                min={10}
                max={500}
                step={5}
                value={targetBps}
                onChange={(e) => setTargetBps(Math.max(10, Number(e.target.value) || 50))}
              />
            </div>
            <button className="btn" onClick={() => runExecutionAudit()} disabled={execLoading}>
              <RefreshCw size={15} />
              {execLoading ? 'Auditing...' : 'Run Execution Audit'}
            </button>

            <div className="preset-row">
              {DEFAULT_PRESETS.map((p) => (
                <button
                  key={p.mint}
                  className={`chip ${mintInput === p.mint ? 'active' : ''}`}
                  onClick={() => {
                    setMintInput(p.mint);
                    runExecutionAudit(p.mint);
                  }}
                >
                  {p.symbol}
                </button>
              ))}
            </div>
          </div>

          {execError && <div className="error-banner">{execError}</div>}

          {execData && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">CoinGecko Ref Price ({execData.token.symbol})</div>
                  <div className="kpi-value">{fmtPrice(execData.token.referencePriceUsd)}</div>
                  <div className={`kpi-sub ${execData.token.change24hPct >= 0 ? 'pos' : 'neg'}`}>
                    24h: {execData.token.change24hPct >= 0 ? '+' : ''}
                    {execData.token.change24hPct.toFixed(2)}% · {execData.pools.length} Solana pools
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Smart Split Slippage ({fmtUsd(execData.audit.tradeUsd)})</div>
                  <div className="kpi-value" style={{ color: execData.audit.smartSplit.blendedSlippageBps > 100 ? '#f43f5e' : '#14f195' }}>
                    {execData.audit.smartSplit.blendedSlippageBps.toFixed(1)} bps
                  </div>
                  <div className="kpi-sub">
                    Est. cost: {fmtUsd(execData.audit.smartSplit.estimatedCostUsd)} (saves{' '}
                    {fmtUsd(execData.audit.smartSplit.savingsVsBestSingleUsd)} vs single pool)
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Cross-DEX Dispersion</div>
                  <div className="kpi-value">{execData.audit.venueDispersionBps.toFixed(1)} bps</div>
                  <div className="kpi-sub">
                    Best venue: {execData.audit.bestPool?.dex || 'N/A'} ({fmtUsd(execData.audit.bestPool?.reserveUsd || 0)} TVL)
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Execution &amp; Mint Risk Score</div>
                  <div className="kpi-value">
                    {execData.audit.riskScore} / 100{' '}
                    <span className={`badge ${execData.audit.riskLevel.toLowerCase()}`}>{execData.audit.riskLevel}</span>
                  </div>
                  <div className="kpi-sub">
                    Mint Auth: {execData.mintSecurity.mintAuthority ? 'ACTIVE' : 'Revoked'} · Freeze:{' '}
                    {execData.mintSecurity.freezeAuthority ? 'ACTIVE' : 'Revoked'}
                  </div>
                </div>
              </div>

              <div className="grid-2">
                <div className="card">
                  <div className="card-head">
                    <div className="card-title">Slippage Curve: Single Venue vs Smart Multi-Pool Split</div>
                    <span className="badge info">Live CoinGecko Onchain Depth</span>
                  </div>
                  <SlippageCurveChart
                    points={execData.audit.slippageCurve}
                    targetBps={execData.audit.targetMaxSlippageBps}
                    selectedTradeUsd={execData.audit.tradeUsd}
                  />
                </div>

                <div className="card">
                  <div className="card-head">
                    <div className="card-title">TWAP Execution Plan &amp; On-Chain Risk Audit</div>
                    <span className="badge purple">Solana RPC Verified</span>
                  </div>

                  <div className="twap-box">
                    <div className="twap-grid">
                      <div className="twap-stat">
                        <strong>{execData.audit.twapPlan.recommendedClips}×</strong>
                        <span>Recommended Clips</span>
                      </div>
                      <div className="twap-stat">
                        <strong>{fmtUsd(execData.audit.twapPlan.clipSizeUsd)}</strong>
                        <span>Per-Clip Size</span>
                      </div>
                      <div className="twap-stat">
                        <strong>{execData.audit.twapPlan.estimatedPerClipSlippageBps.toFixed(1)} bps</strong>
                        <span>Est. Clip Impact</span>
                      </div>
                    </div>
                    <div style={{ fontSize: 12.5, color: '#cbd5e1', lineHeight: 1.45 }}>
                      {execData.audit.twapPlan.rationale}
                    </div>
                  </div>

                  <div className="alert-list">
                    <div className={`alert-item ${execData.mintSecurity.mintAuthority || execData.mintSecurity.freezeAuthority ? 'danger' : 'safe'}`}>
                      {execData.mintSecurity.mintAuthority || execData.mintSecurity.freezeAuthority ? (
                        <ShieldAlert size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
                      ) : (
                        <ShieldCheck size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
                      )}
                      <strong>Solana Mainnet Mint Audit:</strong> Decimals {execData.mintSecurity.decimals ?? '—'} ·{' '}
                      {execData.mintSecurity.mintAuthority ? 'Mint Authority ACTIVE' : 'Mint Authority Revoked'} ·{' '}
                      {execData.mintSecurity.freezeAuthority ? 'Freeze Authority ACTIVE' : 'Freeze Authority Revoked'}
                    </div>
                    {execData.audit.riskFlags.length === 0 ? (
                      <div className="alert-item safe">
                        <CheckCircle2 size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
                        No critical slippage or authority risk flags triggered at {fmtUsd(execData.audit.tradeUsd)}.
                      </div>
                    ) : (
                      execData.audit.riskFlags.map((flag, i) => (
                        <div key={i} className="alert-item">
                          <AlertTriangle size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
                          {flag}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div className="card-title">Live Solana DEX Venue Comparison ({execData.token.symbol})</div>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Click any pool to stress-test Concentrated LP (CLMM) risk →
                  </span>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>DEX / Pool</th>
                        <th>Live Price</th>
                        <th>vs Ref (bps)</th>
                        <th>Pool TVL</th>
                        <th>24h Volume</th>
                        <th>Fee</th>
                        <th>Impact + Fee</th>
                        <th>Est. Cost</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {execData.audit.poolEstimates.slice(0, 8).map((p) => (
                        <tr key={p.poolAddress}>
                          <td className="sans">
                            <strong>{p.dex}</strong> <span className="muted">· {p.name}</span>
                          </td>
                          <td>{fmtPrice(p.priceUsd)}</td>
                          <td className={Math.abs(p.deviationFromRefBps) > 50 ? 'warn' : 'muted'}>
                            {p.deviationFromRefBps >= 0 ? '+' : ''}
                            {p.deviationFromRefBps.toFixed(1)}
                          </td>
                          <td>{fmtUsd(p.reserveUsd)}</td>
                          <td>{fmtUsd(p.volume24hUsd)}</td>
                          <td>{p.feeBps} bps</td>
                          <td className={p.totalSlippageBps > targetBps ? 'neg' : 'pos'}>
                            {p.totalSlippageBps.toFixed(1)} bps
                          </td>
                          <td>{fmtUsd(p.estimatedCostUsd)}</td>
                          <td>
                            <button
                              className="chip"
                              onClick={() => {
                                setSelectedPoolAddress(p.poolAddress);
                                setTab('clmm');
                                runClmmPlan(p.poolAddress);
                              }}
                            >
                              LP Planner →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* ==================== TAB 2: CLMM LP RISK PLANNER ==================== */}
      {tab === 'clmm' && (
        <section>
          <div className="control-bar">
            <div className="field wide">
              <label>Solana DEX Pool (Live Trending or Paste Pool Address)</label>
              <select
                className="select"
                value={selectedPoolAddress}
                onChange={(e) => {
                  setSelectedPoolAddress(e.target.value);
                  runClmmPlan(e.target.value);
                }}
              >
                {trendingPools.map((p) => (
                  <option key={p.poolAddress} value={p.poolAddress}>
                    {p.dex} — {p.name} (TVL {fmtUsd(p.reserveUsd)} · 24h Vol {fmtUsd(p.volume24hUsd)})
                  </option>
                ))}
                {selectedPoolAddress && !trendingPools.some((p) => p.poolAddress === selectedPoolAddress) && (
                  <option value={selectedPoolAddress}>Custom Pool: {selectedPoolAddress.slice(0, 18)}…</option>
                )}
              </select>
            </div>
            <div className="field">
              <label>LP Deposit (USD)</label>
              <input
                className="input"
                type="number"
                min={100}
                step={1000}
                value={depositUsd}
                onChange={(e) => setDepositUsd(Math.max(100, Number(e.target.value) || 1000))}
              />
            </div>
            <div className="field">
              <label>Symmetric Range (±%)</label>
              <input
                className="input"
                type="number"
                min={2}
                max={80}
                step={2}
                value={rangePct}
                onChange={(e) => setRangePct(Math.max(2, Math.min(80, Number(e.target.value) || 20)))}
              />
            </div>
            <button className="btn" onClick={() => runClmmPlan()} disabled={clmmLoading}>
              <RefreshCw size={15} />
              {clmmLoading ? 'Simulating...' : 'Run CLMM Risk Model'}
            </button>
          </div>

          {clmmError && <div className="error-banner">{clmmError}</div>}

          {clmmData && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">Concentrated Fee APR (Est.)</div>
                  <div className="kpi-value pos">{clmmData.plan.concentratedFeeAprPct.toFixed(1)}%</div>
                  <div className="kpi-sub">
                    ~{fmtUsd(clmmData.plan.dailyFeeEstimateUsd)}/day · {clmmData.plan.capitalEfficiency}× capital efficiency
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">7d Realized Vol (CoinGecko OHLCV)</div>
                  <div className="kpi-value">{clmmData.volatility.annualizedVolPct.toFixed(1)}%</div>
                  <div className="kpi-sub">
                    Daily 95% VaR: -{clmmData.volatility.var95DailyPct.toFixed(2)}% · Max DD: -
                    {clmmData.volatility.maxDrawdownPct.toFixed(2)}%
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">7-Day In-Range Probability</div>
                  <div className="kpi-value" style={{ color: clmmData.plan.probStayInRange7dPct < 45 ? '#f59e0b' : '#38bdf8' }}>
                    {clmmData.plan.probStayInRange7dPct.toFixed(1)}%
                  </div>
                  <div className="kpi-sub">
                    Range: {fmtPrice(clmmData.plan.minPrice)} – {fmtPrice(clmmData.plan.maxPrice)} (±{rangePct}%)
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">IL Breakeven (±20% Move)</div>
                  <div className="kpi-value">
                    {clmmData.plan.breakevenDaysAt20PctMove !== null
                      ? `${clmmData.plan.breakevenDaysAt20PctMove} d`
                      : 'N/A'}
                  </div>
                  <div className="kpi-sub">
                    Initial mix: {clmmData.plan.initialBaseWeightPct}% {clmmData.pool.baseSymbol} /{' '}
                    {clmmData.plan.initialQuoteWeightPct}% {clmmData.pool.quoteSymbol}
                  </div>
                </div>
              </div>

              <div className="grid-2">
                <div className="card">
                  <div className="card-head">
                    <div className="card-title">Exact CLMM Value vs HODL Payoff Curve</div>
                    <span className="badge safe">Spot: {fmtPrice(clmmData.plan.spotPrice)}</span>
                  </div>
                  <ClmmPayoffChart plan={clmmData.plan} />
                </div>

                <div className="card">
                  <div className="card-head">
                    <div className="card-title">72h Live Pool Price vs Your Active Range</div>
                    <span className="badge info">{clmmData.pool.dex}</span>
                  </div>
                  <OhlcvSparkline
                    candles={clmmData.candles}
                    minPrice={clmmData.plan.minPrice}
                    maxPrice={clmmData.plan.maxPrice}
                  />
                  <div className="alert-list" style={{ marginTop: 14 }}>
                    {clmmData.plan.riskWarnings.length === 0 ? (
                      <div className="alert-item safe">
                        Range width is well-calibrated against current 7-day CoinGecko realized volatility.
                      </div>
                    ) : (
                      clmmData.plan.riskWarnings.map((w, i) => (
                        <div key={i} className="alert-item">
                          <AlertTriangle size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
                          {w}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="card">
                <div className="card-head">
                  <div className="card-title">Impermanent Loss &amp; 30-Day Net P&amp;L Stress Matrix</div>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Pool TVL: {fmtUsd(clmmData.pool.reserveUsd)} · 24h Vol: {fmtUsd(clmmData.pool.volume24hUsd)} · Fee:{' '}
                    {clmmData.pool.feeBps} bps
                  </span>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Price Move</th>
                        <th>Future Price</th>
                        <th>Status</th>
                        <th>LP Position</th>
                        <th>HODL Value</th>
                        <th>Impermanent Loss</th>
                        <th>IL ($)</th>
                        <th>Est. 30d Net P&amp;L (w/ Fees)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clmmData.plan.scenarios.map((s) => (
                        <tr key={s.priceMovePct}>
                          <td className={s.priceMovePct >= 0 ? 'pos' : 'neg'}>
                            {s.priceMovePct > 0 ? `+${s.priceMovePct}%` : `${s.priceMovePct}%`}
                          </td>
                          <td>{fmtPrice(s.futurePrice)}</td>
                          <td>
                            <span className={`badge ${s.inRange ? 'safe' : 'watch'}`}>
                              {s.inRange ? 'IN RANGE' : 'OUT'}
                            </span>
                          </td>
                          <td>{fmtUsd(s.lpValueUsd)}</td>
                          <td>{fmtUsd(s.hodlValueUsd)}</td>
                          <td className={s.impermanentLossPct < -3 ? 'neg' : 'muted'}>
                            {s.impermanentLossPct.toFixed(2)}%
                          </td>
                          <td className={s.impermanentLossUsd < 0 ? 'neg' : 'muted'}>
                            {fmtUsd(s.impermanentLossUsd)}
                          </td>
                          <td className={s.netPnl30dWithFeesUsd >= 0 ? 'pos' : 'neg'}>
                            {s.netPnl30dWithFeesUsd >= 0 ? '+' : ''}
                            {fmtUsd(s.netPnl30dWithFeesUsd)} ({s.netPnl30dWithFeesPct.toFixed(1)}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* ==================== TAB 3: WALLET EXIT-LIQUIDITY SCANNER ==================== */}
      {tab === 'wallet' && (
        <section>
          <div className="control-bar">
            <div className="field wide">
              <label>Solana Mainnet Wallet Address</label>
              <input
                className="input"
                value={walletInput}
                onChange={(e) => setWalletInput(e.target.value)}
                placeholder="Enter any Solana Base58 wallet address..."
              />
            </div>
            <button className="btn" onClick={() => runWalletScan()} disabled={walletLoading}>
              <RefreshCw size={15} />
              {walletLoading ? 'Scanning RPC...' : 'Scan Wallet Risk'}
            </button>
            <button className="btn secondary" onClick={connectBrowserWallet}>
              <Wallet size={15} />
              Connect Phantom / Solflare
            </button>

            <div className="preset-row">
              {SAMPLE_WALLETS.map((w) => (
                <button
                  key={w.address}
                  className={`chip ${walletInput === w.address ? 'active' : ''}`}
                  onClick={() => {
                    setWalletInput(w.address);
                    runWalletScan(w.address);
                  }}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          {walletError && <div className="error-banner">{walletError}</div>}

          {walletData && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">Priced Portfolio Value</div>
                  <div className="kpi-value">{fmtUsd(walletData.totalValueUsd)}</div>
                  <div className="kpi-sub">
                    Native SOL: {walletData.solBalance.toFixed(2)} SOL · {walletData.holdingsCount} priced assets
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Immediate Exit Slippage</div>
                  <div className="kpi-value" style={{ color: walletData.weightedExitSlippageBps > 100 ? '#f43f5e' : '#14f195' }}>
                    {walletData.weightedExitSlippageBps.toFixed(1)} bps
                  </div>
                  <div className="kpi-sub">Est. unwind cost: {fmtUsd(walletData.totalExitSlippageUsd)} across live pools</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Concentration (HHI Index)</div>
                  <div className="kpi-value">
                    {walletData.hhiIndex.toLocaleString()}{' '}
                    <span className={`badge ${walletData.concentrationTier === 'CONCENTRATED' ? 'high' : 'safe'}`}>
                      {walletData.concentrationTier}
                    </span>
                  </div>
                  <div className="kpi-sub">Scale: 0 (diversified) to 10,000 (single asset)</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">1-Day 95% Parametric VaR</div>
                  <div className="kpi-value neg">-{fmtUsd(walletData.estimatedVar95DailyUsd)}</div>
                  <div className="kpi-sub">
                    -{walletData.estimatedVar95DailyPct.toFixed(2)}% daily tail risk · {walletData.authorityRiskHoldings} authority flags
                  </div>
                </div>
              </div>

              {walletData.warnings.length > 0 && (
                <div className="card" style={{ marginBottom: 18 }}>
                  <div className="card-head">
                    <div className="card-title">Portfolio Risk Alerts</div>
                    <span className="badge watch">{walletData.warnings.length} Active Flags</span>
                  </div>
                  <div className="alert-list">
                    {walletData.warnings.map((w, i) => (
                      <div key={i} className="alert-item">
                        <AlertTriangle size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
                        {w}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-head">
                  <div className="card-title">On-Chain Holdings, Pool Depth &amp; Exit-Slippage Audit</div>
                  <span className="badge info">Solana RPC + CoinGecko Pricing</span>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Asset</th>
                        <th>Balance</th>
                        <th>Price</th>
                        <th>Value (USD)</th>
                        <th>Weight</th>
                        <th>Top Pool TVL</th>
                        <th>Exit Slippage</th>
                        <th>Exit Cost</th>
                        <th>On-Chain Risk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {walletData.holdings.map((h) => (
                        <tr key={h.mint}>
                          <td className="sans">
                            <strong>{h.symbol}</strong> <span className="muted">· {h.name}</span>
                          </td>
                          <td>{h.balance.toLocaleString(undefined, { maximumFractionDigits: 3 })}</td>
                          <td>{fmtPrice(h.priceUsd)}</td>
                          <td>{fmtUsd(h.valueUsd)}</td>
                          <td>{h.weightPct.toFixed(1)}%</td>
                          <td>{h.topPoolReserveUsd ? fmtUsd(h.topPoolReserveUsd) : '—'}</td>
                          <td className={h.exitSlippageBps >= 200 ? 'neg' : h.exitSlippageBps >= 60 ? 'warn' : 'pos'}>
                            {h.exitSlippageBps.toFixed(1)} bps
                          </td>
                          <td>{fmtUsd(h.exitCostUsd)}</td>
                          <td>
                            <span
                              className={`badge ${
                                h.riskTag === 'SAFE'
                                  ? 'safe'
                                  : h.riskTag === 'WATCH'
                                    ? 'watch'
                                    : 'danger'
                              }`}
                            >
                              {h.riskTag}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* Attribution Footer (Required by CoinGecko & Long Tail Hackathon Rules) */}
      <footer className="footer">
        <div>
          <strong>TailRisk Desk</strong> · Built for the Long Tail Solana / CoinGecko Hackathon (Track 4: Trading &amp; Financial Markets)
        </div>
        <div>
          Market &amp; Onchain DEX data{' '}
          <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
            Powered by CoinGecko
          </a>{' '}
          · On-chain SPL balances &amp; authorities read live from Solana Mainnet RPC
        </div>
      </footer>
    </div>
  );
}
