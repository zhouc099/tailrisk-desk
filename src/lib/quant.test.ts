import { describe, expect, it } from 'vitest';
import {
  computeClmmPositionValue,
  computeClmmRiskPlan,
  computeExecutionAudit,
  computeVolatilityMetrics,
  computeWalletRiskMetrics,
  estimatePoolSlippageBps,
} from './quant.ts';
import type { DexPoolQuote, OhlcvCandle, WalletHoldingAudit } from './types.ts';

const MOCK_POOLS: DexPoolQuote[] = [
  {
    poolAddress: 'pool-raydium-1',
    name: 'SOL / USDC',
    dex: 'Raydium CLMM',
    baseSymbol: 'SOL',
    quoteSymbol: 'USDC',
    baseMint: 'So11111111111111111111111111111111111111112',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    priceUsd: 180.0,
    reserveUsd: 10_000_000,
    volume24hUsd: 25_000_000,
    priceChange24hPct: 4.2,
    feeBps: 25,
    isConcentrated: true,
    txns24h: 18500,
  },
  {
    poolAddress: 'pool-orca-2',
    name: 'SOL / USDC',
    dex: 'Orca Whirlpool',
    baseSymbol: 'SOL',
    quoteSymbol: 'USDC',
    baseMint: 'So11111111111111111111111111111111111111112',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    priceUsd: 180.45,
    reserveUsd: 6_000_000,
    volume24hUsd: 14_000_000,
    priceChange24hPct: 4.1,
    feeBps: 20,
    isConcentrated: true,
    txns24h: 11200,
  },
];

describe('estimatePoolSlippageBps', () => {
  it('returns only LP fee when trade size is zero', () => {
    const res = estimatePoolSlippageBps(0, 1_000_000, 25, false);
    expect(res.priceImpactBps).toBe(0);
    expect(res.totalSlippageBps).toBe(25);
  });

  it('matches exact constant-product price impact formula ΔP/P = Δx / (x + Δx)', () => {
    // Reserve = $1,000,000 => one side = $500,000; trade = $50,000 => 50k / 550k = 9.0909% = 909.09 bps
    const res = estimatePoolSlippageBps(50_000, 1_000_000, 30, false);
    expect(res.priceImpactBps).toBeCloseTo(909.09, 1);
    expect(res.totalSlippageBps).toBeCloseTo(939.09, 1);
  });

  it('increases monotonically with trade size', () => {
    const small = estimatePoolSlippageBps(5_000, 2_000_000, 25, true);
    const medium = estimatePoolSlippageBps(50_000, 2_000_000, 25, true);
    const large = estimatePoolSlippageBps(300_000, 2_000_000, 25, true);
    expect(small.totalSlippageBps).toBeLessThan(medium.totalSlippageBps);
    expect(medium.totalSlippageBps).toBeLessThan(large.totalSlippageBps);
  });
});

describe('computeExecutionAudit', () => {
  it('computes cross-DEX dispersion and smart-split savings accurately', () => {
    const audit = computeExecutionAudit(MOCK_POOLS, 180.1, 250_000, 50);
    // Dispersion between 180.0 and 180.45 is 25 bps
    expect(audit.venueDispersionBps).toBeCloseTo(25, 1);
    expect(audit.bestPool).not.toBeNull();
    expect(audit.smartSplit.blendedSlippageBps).toBeLessThanOrEqual(audit.bestPool!.totalSlippageBps);
    expect(audit.twapPlan.recommendedClips).toBeGreaterThan(1);
    expect(audit.slippageCurve).toHaveLength(7);
  });

  it('flags active SPL mint and freeze authorities in risk score and warnings', () => {
    const audit = computeExecutionAudit(MOCK_POOLS, 180, 10_000, 50, {
      mint: 'test-mint',
      exists: true,
      decimals: 6,
      supplyFormatted: 1_000_000,
      mintAuthority: 'SomeDevAuthority1111111111111111111111111',
      freezeAuthority: 'SomeFreezeAuthority1111111111111111111111',
      tokenProgram: 'spl-token',
      riskFlags: [],
    });
    expect(audit.riskScore).toBeGreaterThanOrEqual(40);
    expect(audit.riskFlags.some((f) => f.includes('Mint Authority'))).toBe(true);
    expect(audit.riskFlags.some((f) => f.includes('Freeze Authority'))).toBe(true);
  });
});

describe('computeClmmRiskPlan', () => {
  it('has strictly 0% Impermanent Loss at 0% price move', () => {
    const plan = computeClmmRiskPlan({
      depositUsd: 10_000,
      spotPrice: 100,
      minPrice: 80,
      maxPrice: 125,
      poolReserveUsd: 5_000_000,
      poolVolume24hUsd: 8_000_000,
      feeRateBps: 25,
      annualizedVolPct: 75,
    });
    const zeroMove = plan.scenarios.find((s) => s.priceMovePct === 0)!;
    expect(zeroMove.impermanentLossPct).toBeCloseTo(0, 4);
    expect(zeroMove.lpValueUsd).toBeCloseTo(10_000, 0);
    expect(plan.inRangeNow).toBe(true);
    expect(plan.capitalEfficiency).toBeGreaterThan(1);
  });

  it('converts 100% into quote asset above maxPrice and 100% into base below minPrice', () => {
    const below = computeClmmPositionValue(1000, 70, 80, 120);
    expect(below.inRange).toBe(false);
    expect(below.quoteAmount).toBe(0);
    expect(below.baseAmount).toBeGreaterThan(0);

    const above = computeClmmPositionValue(1000, 150, 80, 120);
    expect(above.inRange).toBe(false);
    expect(above.baseAmount).toBe(0);
    expect(above.quoteAmount).toBeGreaterThan(0);
  });

  it('produces strictly negative Impermanent Loss on large directional moves', () => {
    const plan = computeClmmRiskPlan({
      depositUsd: 10_000,
      spotPrice: 100,
      minPrice: 75,
      maxPrice: 135,
      poolReserveUsd: 4_000_000,
      poolVolume24hUsd: 6_000_000,
      feeRateBps: 30,
      annualizedVolPct: 80,
    });
    const down35 = plan.scenarios.find((s) => s.priceMovePct === -35)!;
    const up50 = plan.scenarios.find((s) => s.priceMovePct === 50)!;
    expect(down35.impermanentLossPct).toBeLessThan(0);
    expect(up50.impermanentLossPct).toBeLessThan(0);
  });
});

describe('computeVolatilityMetrics', () => {
  it('computes realized volatility and max drawdown from OHLCV candles', () => {
    const candles: OhlcvCandle[] = [
      { timestamp: 1, open: 100, high: 102, low: 99, close: 100, volume: 1000 },
      { timestamp: 2, open: 100, high: 112, low: 100, close: 110, volume: 1500 },
      { timestamp: 3, open: 110, high: 110, low: 88, close: 88, volume: 2000 },
      { timestamp: 4, open: 88, high: 98, low: 87, close: 96, volume: 1200 },
    ];
    const metrics = computeVolatilityMetrics(candles);
    // Peak 110 -> trough 88 => exactly 20% drawdown
    expect(metrics.maxDrawdownPct).toBeCloseTo(20, 1);
    expect(metrics.annualizedVolPct).toBeGreaterThan(0);
    expect(metrics.var95DailyPct).toBeGreaterThan(0);
  });
});

describe('computeWalletRiskMetrics', () => {
  it('computes exact HHI=2500 for 4 equal-weighted holdings and HHI=10000 for 1 holding', () => {
    const makeHolding = (sym: string, val: number): WalletHoldingAudit => ({
      mint: sym,
      symbol: sym,
      name: sym,
      balance: val,
      priceUsd: 1,
      valueUsd: val,
      weightPct: 0,
      priceChange24hPct: 2,
      topPoolReserveUsd: 10_000_000,
      exitSlippageBps: 25,
      exitCostUsd: val * 0.0025,
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      riskTag: 'SAFE',
    });

    const equal4 = computeWalletRiskMetrics('wallet-1', 10, [
      makeHolding('SOL', 2500),
      makeHolding('USDC', 2500),
      makeHolding('JUP', 2500),
      makeHolding('BONK', 2500),
    ]);
    expect(equal4.hhiIndex).toBe(2500);
    expect(equal4.concentrationTier).toBe('MODERATE');

    const single = computeWalletRiskMetrics('wallet-2', 10, [makeHolding('SOL', 10_000)]);
    expect(single.hhiIndex).toBe(10000);
    expect(single.concentrationTier).toBe('CONCENTRATED');
  });
});
