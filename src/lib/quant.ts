import type {
  ClmmRiskPlan,
  ClmmScenarioRow,
  DexPoolQuote,
  ExecutionAuditResult,
  OhlcvCandle,
  PoolExecutionEstimate,
  SlippageCurvePoint,
  SplMintSecurity,
  VolatilityMetrics,
  WalletHoldingAudit,
  WalletRiskSummary,
} from './types.ts';

/**
 * Estimates single-pool execution slippage in basis points (bps).
 * For constant-product AMMs (x*y=k), one-sided virtual depth is reserveUsd / 2,
 * giving price impact ΔP/P = tradeUsd / (effectiveDepth + tradeUsd).
 * For concentrated-liquidity pools (CLMM / DLMM), active tick liquidity around spot
 * provides tighter small-order execution (~1.45x near-spot depth) but degrades steeply
 * when order size exceeds 5% of total pool TVL.
 */
export function estimatePoolSlippageBps(
  tradeUsd: number,
  reserveUsd: number,
  feeBps: number,
  isConcentrated: boolean,
): { priceImpactBps: number; totalSlippageBps: number } {
  if (tradeUsd <= 0) {
    return { priceImpactBps: 0, totalSlippageBps: Math.max(0, feeBps) };
  }
  if (reserveUsd <= 0) {
    return { priceImpactBps: 10000, totalSlippageBps: 10000 };
  }

  const baseSideDepth = reserveUsd * 0.5;
  const tvlRatio = tradeUsd / reserveUsd;

  let effectiveDepth = baseSideDepth;
  if (isConcentrated) {
    // Near-spot concentrated depth is deeper for small trades, but thins out across ticks for large clips
    const concentrationMultiplier = tvlRatio <= 0.05 ? 1.45 : Math.max(0.55, 1.45 - (tvlRatio - 0.05) * 4.5);
    effectiveDepth = baseSideDepth * concentrationMultiplier;
  }

  const impactFraction = tradeUsd / (effectiveDepth + tradeUsd);
  const priceImpactBps = Math.min(9999, Math.round(impactFraction * 10000 * 100) / 100);
  const totalSlippageBps = Math.min(10000, Math.round((priceImpactBps + Math.max(0, feeBps)) * 100) / 100);

  return { priceImpactBps, totalSlippageBps };
}

/**
 * Computes multi-venue Solana DEX execution quality, cross-DEX dispersion,
 * optimal multi-pool split, TWAP chunking plan, and slippage curve.
 */
export function computeExecutionAudit(
  pools: DexPoolQuote[],
  referencePriceUsd: number,
  tradeUsd: number,
  targetMaxSlippageBps = 50,
  mintSecurity?: SplMintSecurity | null,
): ExecutionAuditResult {
  const validPools = pools
    .filter((p) => p.reserveUsd > 0 && p.priceUsd > 0)
    .sort((a, b) => b.reserveUsd - a.reserveUsd);

  const refPrice =
    referencePriceUsd > 0
      ? referencePriceUsd
      : validPools.length > 0
        ? validPools[0].priceUsd
        : 0;

  // Measure cross-DEX dispersion across active liquid pools (TVL >= $10k, top 8) to avoid stale dust pools
  const dispersionPools = validPools.filter((p) => p.reserveUsd >= 10_000).slice(0, 8);
  const prices = (dispersionPools.length ? dispersionPools : validPools)
    .map((p) => p.priceUsd)
    .filter((p) => p > 0);
  const minPoolPrice = prices.length ? Math.min(...prices) : refPrice;
  const maxPoolPrice = prices.length ? Math.max(...prices) : refPrice;
  const venueDispersionBps =
    minPoolPrice > 0 ? Math.round(((maxPoolPrice - minPoolPrice) / minPoolPrice) * 10000 * 10) / 10 : 0;

  const poolEstimates: PoolExecutionEstimate[] = validPools.map((pool) => {
    const { priceImpactBps, totalSlippageBps } = estimatePoolSlippageBps(
      tradeUsd,
      pool.reserveUsd,
      pool.feeBps,
      pool.isConcentrated,
    );
    const deviationFromRefBps =
      refPrice > 0 ? Math.round(((pool.priceUsd - refPrice) / refPrice) * 10000 * 10) / 10 : 0;
    const effectivePriceUsd = pool.priceUsd * (1 + totalSlippageBps / 10000);
    const estimatedCostUsd = Math.round((tradeUsd * totalSlippageBps) / 10000 * 100) / 100;

    return {
      poolAddress: pool.poolAddress,
      dex: pool.dex,
      name: pool.name,
      priceUsd: pool.priceUsd,
      reserveUsd: pool.reserveUsd,
      volume24hUsd: pool.volume24hUsd,
      feeBps: pool.feeBps,
      priceImpactBps,
      totalSlippageBps,
      effectivePriceUsd,
      deviationFromRefBps,
      estimatedCostUsd,
    };
  });

  poolEstimates.sort((a, b) => a.totalSlippageBps - b.totalSlippageBps);
  const bestPool = poolEstimates[0] ?? null;

  // Smart multi-pool split across top 4 deepest pools proportional to effective depth
  const splitCandidates = validPools.slice(0, 4);
  const totalCandidateReserve = splitCandidates.reduce((acc, p) => acc + p.reserveUsd, 0);
  const allocations = splitCandidates.map((pool) => {
    const weight = totalCandidateReserve > 0 ? pool.reserveUsd / totalCandidateReserve : 0;
    const allocatedUsd = tradeUsd * weight;
    const { totalSlippageBps } = estimatePoolSlippageBps(
      allocatedUsd,
      pool.reserveUsd,
      pool.feeBps,
      pool.isConcentrated,
    );
    return {
      poolAddress: pool.poolAddress,
      dex: pool.dex,
      name: pool.name,
      weightPct: Math.round(weight * 1000) / 10,
      allocatedUsd: Math.round(allocatedUsd * 100) / 100,
      slippageBps: totalSlippageBps,
    };
  });

  const rawBlendedBps =
    tradeUsd > 0 && allocations.length > 0
      ? allocations.reduce((acc, a) => acc + (a.allocatedUsd / tradeUsd) * a.slippageBps, 0)
      : bestPool?.totalSlippageBps ?? 0;

  // Guarantee smart split never reports worse than best single pool
  const useSingle = !allocations.length || (bestPool !== null && bestPool.totalSlippageBps <= rawBlendedBps);
  const blendedSlippageBps = Math.round((useSingle && bestPool ? bestPool.totalSlippageBps : rawBlendedBps) * 100) / 100;
  const splitCostUsd = Math.round(((tradeUsd * blendedSlippageBps) / 10000) * 100) / 100;
  const savingsVsBestSingleUsd = bestPool
    ? Math.max(0, Math.round((bestPool.estimatedCostUsd - splitCostUsd) * 100) / 100)
    : 0;

  // Optimal TWAP clip calculation to stay within targetMaxSlippageBps
  const activeDepthReserve = Math.max(totalCandidateReserve, bestPool?.reserveUsd ?? 0);
  const baseFeeBps = bestPool?.feeBps ?? 25;
  const allowableImpactBps = Math.max(5, targetMaxSlippageBps - baseFeeBps);
  let recommendedClips = 1;
  if (activeDepthReserve > 0 && tradeUsd > 0) {
    // Solve per-clip impact <= allowableImpactBps
    while (recommendedClips < 48) {
      const clipSize = tradeUsd / recommendedClips;
      const { priceImpactBps } = estimatePoolSlippageBps(
        clipSize,
        activeDepthReserve,
        baseFeeBps,
        Boolean(bestPool?.name.toLowerCase().includes('clmm') || bestPool?.dex.toLowerCase().includes('whirlpool')),
      );
      if (priceImpactBps <= allowableImpactBps) break;
      recommendedClips += 1;
    }
  }
  const clipSizeUsd = Math.round((tradeUsd / recommendedClips) * 100) / 100;
  const perClipEst = estimatePoolSlippageBps(clipSizeUsd, activeDepthReserve, baseFeeBps, false);
  const suggestedIntervalMinutes = recommendedClips === 1 ? 0 : recommendedClips <= 4 ? 2 : recommendedClips <= 12 ? 5 : 10;

  const rationale =
    recommendedClips === 1
      ? `Single-clip execution stays within your ${targetMaxSlippageBps} bps target across available Solana DEX depth.`
      : `Splitting $${tradeUsd.toLocaleString()} into ${recommendedClips} clips of ~$${clipSizeUsd.toLocaleString()} every ${suggestedIntervalMinutes}m caps per-clip impact near ${perClipEst.totalSlippageBps.toFixed(1)} bps and reduces sandwich/MEV exposure.`;

  // Build slippage curve across standard institutional & retail ticket sizes
  const ticketSizes = [1000, 5000, 10000, 25000, 50000, 100000, 250000];
  const slippageCurve: SlippageCurvePoint[] = ticketSizes.map((sz) => {
    let bestSingle = 10000;
    for (const p of validPools) {
      const est = estimatePoolSlippageBps(sz, p.reserveUsd, p.feeBps, p.isConcentrated);
      if (est.totalSlippageBps < bestSingle) bestSingle = est.totalSlippageBps;
    }
    if (!validPools.length) bestSingle = 0;

    let splitBps = bestSingle;
    if (splitCandidates.length > 1 && totalCandidateReserve > 0) {
      const weighted = splitCandidates.reduce((acc, p) => {
        const w = p.reserveUsd / totalCandidateReserve;
        const est = estimatePoolSlippageBps(sz * w, p.reserveUsd, p.feeBps, p.isConcentrated);
        return acc + w * est.totalSlippageBps;
      }, 0);
      splitBps = Math.min(bestSingle, Math.round(weighted * 100) / 100);
    }

    return {
      tradeUsd: sz,
      bestSinglePoolBps: Math.round(bestSingle * 100) / 100,
      smartSplitBps: Math.round(splitBps * 100) / 100,
      costSingleUsd: Math.round(((sz * bestSingle) / 10000) * 100) / 100,
      costSplitUsd: Math.round(((sz * splitBps) / 10000) * 100) / 100,
    };
  });

  // Composite Execution Risk Score (0-100) & Risk Flags
  let riskScore = 10;
  const riskFlags: string[] = [];

  if (!bestPool) {
    riskScore = 95;
    riskFlags.push('No active Solana DEX liquidity pools found on CoinGecko Onchain API.');
  } else {
    if (blendedSlippageBps > 300) {
      riskScore += 45;
      riskFlags.push(`Severe price impact (${blendedSlippageBps.toFixed(0)} bps) — high sandwich/MEV vulnerability.`);
    } else if (blendedSlippageBps > 100) {
      riskScore += 28;
      riskFlags.push(`Elevated execution slippage (${blendedSlippageBps.toFixed(0)} bps) — TWAP splitting strongly recommended.`);
    } else if (blendedSlippageBps > 40) {
      riskScore += 14;
      riskFlags.push(`Moderate slippage (${blendedSlippageBps.toFixed(0)} bps) at $${tradeUsd.toLocaleString()} size.`);
    }

    if (bestPool.reserveUsd < 100_000) {
      riskScore += 25;
      riskFlags.push(`Thin primary pool TVL ($${Math.round(bestPool.reserveUsd).toLocaleString()}).`);
    } else if (bestPool.reserveUsd < 500_000) {
      riskScore += 10;
    }

    if (venueDispersionBps > 150) {
      riskScore += 15;
      riskFlags.push(`Wide cross-DEX price dispersion (${venueDispersionBps.toFixed(0)} bps) across Solana pools.`);
    }
  }

  if (mintSecurity?.mintAuthority) {
    riskScore += 15;
    riskFlags.push('SPL Mint Authority is active on-chain (supply can be inflated by authority).');
  }
  if (mintSecurity?.freezeAuthority) {
    riskScore += 15;
    riskFlags.push('SPL Freeze Authority is active on-chain (token accounts can be frozen).');
  }

  riskScore = Math.min(100, Math.max(0, Math.round(riskScore)));
  const riskLevel: ExecutionAuditResult['riskLevel'] =
    riskScore >= 75 ? 'CRITICAL' : riskScore >= 50 ? 'HIGH' : riskScore >= 25 ? 'MODERATE' : 'LOW';

  return {
    tradeUsd,
    targetMaxSlippageBps,
    referencePriceUsd: refPrice,
    venueDispersionBps,
    bestPool,
    poolEstimates,
    smartSplit: {
      blendedSlippageBps,
      estimatedCostUsd: splitCostUsd,
      savingsVsBestSingleUsd,
      allocations: useSingle && bestPool
        ? [
            {
              poolAddress: bestPool.poolAddress,
              dex: bestPool.dex,
              name: bestPool.name,
              weightPct: 100,
              allocatedUsd: tradeUsd,
              slippageBps: bestPool.totalSlippageBps,
            },
          ]
        : allocations,
    },
    twapPlan: {
      recommendedClips,
      clipSizeUsd,
      estimatedPerClipSlippageBps: perClipEst.totalSlippageBps,
      suggestedIntervalMinutes,
      rationale,
    },
    slippageCurve,
    riskScore,
    riskLevel,
    riskFlags,
  };
}

/**
 * Exact Concentrated Liquidity (Uniswap v3 / Raydium CLMM / Orca Whirlpool)
 * valuation and Impermanent Loss engine.
 */
export function computeClmmPositionValue(
  liquidityL: number,
  price: number,
  minPrice: number,
  maxPrice: number,
): { valueUsd: number; baseAmount: number; quoteAmount: number; inRange: boolean } {
  const sqrtPa = Math.sqrt(minPrice);
  const sqrtPb = Math.sqrt(maxPrice);

  if (price <= minPrice) {
    // 100% converted into base asset
    const baseAmount = liquidityL * (1 / sqrtPa - 1 / sqrtPb);
    return {
      valueUsd: baseAmount * price,
      baseAmount,
      quoteAmount: 0,
      inRange: false,
    };
  }
  if (price >= maxPrice) {
    // 100% converted into quote asset (USDC)
    const quoteAmount = liquidityL * (sqrtPb - sqrtPa);
    return {
      valueUsd: quoteAmount,
      baseAmount: 0,
      quoteAmount,
      inRange: false,
    };
  }

  const sqrtP = Math.sqrt(price);
  const baseAmount = liquidityL * (1 / sqrtP - 1 / sqrtPb);
  const quoteAmount = liquidityL * (sqrtP - sqrtPa);
  return {
    valueUsd: baseAmount * price + quoteAmount,
    baseAmount,
    quoteAmount,
    inRange: true,
  };
}

/**
 * Builds a complete CLMM LP Risk Plan including exact IL curve,
 * fee-APR breakeven horizon, range probability under realized volatility, and stress table.
 */
export function computeClmmRiskPlan(params: {
  depositUsd: number;
  spotPrice: number;
  minPrice: number;
  maxPrice: number;
  poolReserveUsd: number;
  poolVolume24hUsd: number;
  feeRateBps: number;
  annualizedVolPct: number;
}): ClmmRiskPlan {
  const {
    depositUsd,
    spotPrice,
    poolReserveUsd,
    poolVolume24hUsd,
    feeRateBps,
    annualizedVolPct,
  } = params;

  const minPrice = Math.min(params.minPrice, params.maxPrice * 0.99);
  const maxPrice = Math.max(params.maxPrice, minPrice * 1.01);
  const clampedSpot = Math.max(1e-12, spotPrice);

  const sqrtPa = Math.sqrt(minPrice);
  const sqrtPb = Math.sqrt(maxPrice);
  const sqrtP = Math.sqrt(clampedSpot);

  let liquidityL = 0;
  if (clampedSpot <= minPrice) {
    const unitBaseVal = (1 / sqrtPa - 1 / sqrtPb) * clampedSpot;
    liquidityL = unitBaseVal > 0 ? depositUsd / unitBaseVal : 0;
  } else if (clampedSpot >= maxPrice) {
    const unitQuoteVal = sqrtPb - sqrtPa;
    liquidityL = unitQuoteVal > 0 ? depositUsd / unitQuoteVal : 0;
  } else {
    const unitVal = (1 / sqrtP - 1 / sqrtPb) * clampedSpot + (sqrtP - sqrtPa);
    liquidityL = unitVal > 0 ? depositUsd / unitVal : 0;
  }

  const initial = computeClmmPositionValue(liquidityL, clampedSpot, minPrice, maxPrice);
  const initialBaseWeightPct = depositUsd > 0 ? Math.round(((initial.baseAmount * clampedSpot) / depositUsd) * 1000) / 10 : 0;
  const initialQuoteWeightPct = Math.round((100 - initialBaseWeightPct) * 10) / 10;

  // Capital efficiency relative to full-range Uniswap v2
  const ratio = Math.sqrt(minPrice / maxPrice);
  const capitalEfficiency = Math.min(40, Math.round((1 / Math.max(0.025, 1 - ratio)) * 100) / 100);

  // Pool base fee APR from CoinGecko 24h volume & TVL
  const feeFraction = feeRateBps / 10000;
  const rawDailyPoolFees = poolVolume24hUsd * feeFraction;
  const estimatedBasePoolAprPct =
    poolReserveUsd > 0 ? Math.min(500, Math.round(((rawDailyPoolFees * 365) / poolReserveUsd) * 1000) / 10) : 0;

  // Concentrated effective APR assumes active liquidity shares fees proportionally (dampened by typical active TVL share 0.45)
  const effectiveMultiplier = initial.inRange ? Math.min(12, Math.max(1, capitalEfficiency * 0.45)) : 0;
  const concentratedFeeAprPct = Math.min(800, Math.round(estimatedBasePoolAprPct * effectiveMultiplier * 10) / 10);
  const dailyFeeEstimateUsd = Math.round(((depositUsd * (concentratedFeeAprPct / 100)) / 365) * 100) / 100;

  const evalScenario = (movePct: number): ClmmScenarioRow => {
    const futurePrice = clampedSpot * (1 + movePct / 100);
    const pos = computeClmmPositionValue(liquidityL, futurePrice, minPrice, maxPrice);
    // HODL of the exact same initial deposit composition
    const hodlValueUsd = initial.baseAmount * futurePrice + initial.quoteAmount;
    const impermanentLossUsd = pos.valueUsd - hodlValueUsd;
    const impermanentLossPct = hodlValueUsd > 0 ? (impermanentLossUsd / hodlValueUsd) * 100 : 0;
    // Estimate 30d fee accrual scaled by whether endpoint stays in range (100% if in range, 45% partial credit if drifted out)
    const fees30d = dailyFeeEstimateUsd * 30 * (pos.inRange ? 1 : 0.45);
    const netPnl30dWithFeesUsd = pos.valueUsd + fees30d - depositUsd;
    const netPnl30dWithFeesPct = depositUsd > 0 ? (netPnl30dWithFeesUsd / depositUsd) * 100 : 0;

    return {
      priceMovePct: movePct,
      futurePrice,
      inRange: pos.inRange,
      lpValueUsd: Math.round(pos.valueUsd * 100) / 100,
      hodlValueUsd: Math.round(hodlValueUsd * 100) / 100,
      impermanentLossPct: Math.round(impermanentLossPct * 100) / 100,
      impermanentLossUsd: Math.round(impermanentLossUsd * 100) / 100,
      netPnl30dWithFeesUsd: Math.round(netPnl30dWithFeesUsd * 100) / 100,
      netPnl30dWithFeesPct: Math.round(netPnl30dWithFeesPct * 100) / 100,
    };
  };

  const scenarioMoves = [-50, -35, -20, -10, 0, 10, 20, 35, 50, 100];
  const scenarios = scenarioMoves.map(evalScenario);

  // Breakeven days to offset IL from a +20% or -20% move (whichever is worse)
  const scDown20 = scenarios.find((s) => s.priceMovePct === -20)!;
  const scUp20 = scenarios.find((s) => s.priceMovePct === 20)!;
  const worst20IlUsd = Math.abs(Math.min(scDown20.impermanentLossUsd, scUp20.impermanentLossUsd));
  const breakevenDaysAt20PctMove =
    dailyFeeEstimateUsd > 0.001 ? Math.round((worst20IlUsd / dailyFeeEstimateUsd) * 10) / 10 : null;

  // 41-point continuous payoff curve (-60% to +100%)
  const curvePoints = [];
  for (let i = 0; i <= 40; i++) {
    const movePct = -60 + i * 4;
    const sc = evalScenario(movePct);
    curvePoints.push({
      price: sc.futurePrice,
      movePct,
      lpValueUsd: sc.lpValueUsd,
      hodlValueUsd: sc.hodlValueUsd,
      ilPct: sc.impermanentLossPct,
    });
  }

  // Approximate probability of staying within [minPrice, maxPrice] over 7 days under lognormal diffusion
  const rangeWidthPct = Math.round(((maxPrice - minPrice) / clampedSpot) * 1000) / 10;
  const sigma7d = (Math.max(15, annualizedVolPct) / 100) * Math.sqrt(7 / 365);
  const zDown = Math.abs(Math.log(minPrice / clampedSpot)) / sigma7d;
  const zUp = Math.abs(Math.log(maxPrice / clampedSpot)) / sigma7d;
  const minZ = Math.min(zDown, zUp);
  // Standard normal approximation erf(z / sqrt(2))
  const erfApprox = (x: number) => {
    const sign = x >= 0 ? 1 : -1;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * ax);
    const y =
      1 -
      (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t) *
        Math.exp(-ax * ax);
    return sign * y;
  };
  const probStayInRange7dPct = initial.inRange
    ? Math.max(1, Math.min(99, Math.round(erfApprox(minZ / Math.SQRT2) * 1000) / 10))
    : 0;

  const riskWarnings: string[] = [];
  if (!initial.inRange) {
    riskWarnings.push('Current spot price is OUTSIDE your selected range — position will earn 0% fees until price re-enters.');
  }
  if (rangeWidthPct < 15 && annualizedVolPct > 70) {
    riskWarnings.push(`Tight range (${rangeWidthPct}% width) vs ${annualizedVolPct.toFixed(0)}% realized vol — very high out-of-range & IL risk.`);
  }
  if (breakevenDaysAt20PctMove !== null && breakevenDaysAt20PctMove > 45) {
    riskWarnings.push(`Fee APR needs ~${breakevenDaysAt20PctMove} days to offset a 20% price move's Impermanent Loss.`);
  }
  if (poolReserveUsd < 250_000) {
    riskWarnings.push('Pool TVL is under $250k — fee APR estimates can swing sharply with volume spikes.');
  }

  return {
    depositUsd,
    spotPrice: clampedSpot,
    minPrice,
    maxPrice,
    inRangeNow: initial.inRange,
    capitalEfficiency,
    initialBaseTokens: initial.baseAmount,
    initialQuoteUsd: Math.round(initial.quoteAmount * 100) / 100,
    initialBaseWeightPct,
    initialQuoteWeightPct,
    estimatedBasePoolAprPct,
    concentratedFeeAprPct,
    dailyFeeEstimateUsd,
    breakevenDaysAt20PctMove,
    rangeWidthPct,
    probStayInRange7dPct,
    scenarios,
    curvePoints,
    riskWarnings,
  };
}

/**
 * Computes annualized realized volatility, daily 95% VaR, and max drawdown
 * from CoinGecko Onchain hourly OHLCV candles.
 */
export function computeVolatilityMetrics(candles: OhlcvCandle[]): VolatilityMetrics {
  const sorted = [...candles].filter((c) => c.close > 0).sort((a, b) => a.timestamp - b.timestamp);
  if (sorted.length < 3) {
    return {
      candlesCount: sorted.length,
      annualizedVolPct: 85,
      dailyVolPct: 4.45,
      var95DailyPct: 7.32,
      maxDrawdownPct: 0,
      periodHigh: sorted[0]?.high ?? 0,
      periodLow: sorted[0]?.low ?? 0,
    };
  }

  const logReturns: number[] = [];
  let peak = sorted[0].close;
  let maxDd = 0;
  let periodHigh = sorted[0].high;
  let periodLow = sorted[0].low;

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    if (c.high > periodHigh) periodHigh = c.high;
    if (c.low < periodLow) periodLow = c.low;
    if (c.close > peak) peak = c.close;
    const dd = peak > 0 ? ((peak - c.close) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
    if (i > 0) {
      logReturns.push(Math.log(c.close / sorted[i - 1].close));
    }
  }

  const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
  const variance =
    logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, logReturns.length - 1);
  const hourlyStd = Math.sqrt(variance);
  const dailyVolPct = Math.round(hourlyStd * Math.sqrt(24) * 100 * 100) / 100;
  const annualizedVolPct = Math.round(hourlyStd * Math.sqrt(8760) * 100 * 10) / 10;
  const var95DailyPct = Math.round(dailyVolPct * 1.645 * 100) / 100;

  return {
    candlesCount: sorted.length,
    annualizedVolPct,
    dailyVolPct,
    var95DailyPct,
    maxDrawdownPct: Math.round(maxDd * 100) / 100,
    periodHigh,
    periodLow,
  };
}

/**
 * Computes portfolio concentration (HHI), 1-day 95% parametric VaR,
 * and aggregate exit-liquidity slippage for a live Solana wallet.
 */
export function computeWalletRiskMetrics(
  address: string,
  solBalance: number,
  holdings: WalletHoldingAudit[],
): WalletRiskSummary {
  const sorted = [...holdings].sort((a, b) => b.valueUsd - a.valueUsd);
  const totalValueUsd = Math.round(sorted.reduce((acc, h) => acc + h.valueUsd, 0) * 100) / 100;

  const normalized = sorted.map((h) => ({
    ...h,
    weightPct: totalValueUsd > 0 ? Math.round((h.valueUsd / totalValueUsd) * 1000) / 10 : 0,
  }));

  // Herfindahl-Hirschman Index: sum of squared percentage weights (0 to 10,000)
  const hhiIndex = Math.round(
    normalized.reduce((acc, h) => acc + (totalValueUsd > 0 ? ((h.valueUsd / totalValueUsd) * 100) ** 2 : 0), 0),
  );
  const concentrationTier: WalletRiskSummary['concentrationTier'] =
    hhiIndex >= 4000 ? 'CONCENTRATED' : hhiIndex >= 2000 ? 'MODERATE' : 'DIVERSIFIED';

  // Estimate daily 95% VaR using stablecoin vs blue-chip vs long-tail volatility buckets
  const STABLES = new Set(['USDC', 'USDT', 'PYUSD', 'USDS', 'USD1', 'DAI', 'UXD']);
  let weightedDailyVol = 0;
  for (const h of normalized) {
    const w = totalValueUsd > 0 ? h.valueUsd / totalValueUsd : 0;
    const isStable = STABLES.has(h.symbol.toUpperCase());
    const dailyVol = isStable
      ? 0.002
      : Math.max(0.035, Math.min(0.18, Math.abs(h.priceChange24hPct) / 100 * 0.75 + 0.03));
    weightedDailyVol += w * dailyVol;
  }
  const estimatedVar95DailyPct = Math.round(weightedDailyVol * 1.645 * 100 * 100) / 100;
  const estimatedVar95DailyUsd = Math.round(totalValueUsd * (estimatedVar95DailyPct / 100) * 100) / 100;

  const totalExitSlippageUsd = Math.round(normalized.reduce((acc, h) => acc + h.exitCostUsd, 0) * 100) / 100;
  const weightedExitSlippageBps =
    totalValueUsd > 0 ? Math.round((totalExitSlippageUsd / totalValueUsd) * 10000 * 10) / 10 : 0;

  const authorityRiskHoldings = normalized.filter(
    (h) => (h.mintAuthorityActive || h.freezeAuthorityActive) && !STABLES.has(h.symbol.toUpperCase()),
  ).length;
  const illiquidHoldings = normalized.filter((h) => h.exitSlippageBps >= 200).length;

  const warnings: string[] = [];
  if (hhiIndex >= 5000 && normalized.length > 0) {
    warnings.push(`High single-asset concentration (HHI ${hhiIndex.toLocaleString()} / 10,000) led by ${normalized[0].symbol} (${normalized[0].weightPct}%).`);
  }
  if (weightedExitSlippageBps >= 100) {
    warnings.push(`Immediate full liquidation would incur ~${weightedExitSlippageBps.toFixed(0)} bps ($${totalExitSlippageUsd.toLocaleString()}) in Solana DEX slippage.`);
  }
  if (authorityRiskHoldings > 0) {
    warnings.push(`${authorityRiskHoldings} non-stable SPL holding(s) have active on-chain Mint or Freeze authority.`);
  }
  if (illiquidHoldings > 0) {
    warnings.push(`${illiquidHoldings} holding(s) face ≥200 bps exit slippage due to thin Solana DEX pool depth.`);
  }

  return {
    address,
    solBalance,
    totalValueUsd,
    holdingsCount: normalized.length,
    hhiIndex,
    concentrationTier,
    estimatedVar95DailyUsd,
    estimatedVar95DailyPct,
    totalExitSlippageUsd,
    weightedExitSlippageBps,
    authorityRiskHoldings,
    illiquidHoldings,
    holdings: normalized,
    warnings,
  };
}
