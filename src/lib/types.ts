export interface DexPoolQuote {
  poolAddress: string;
  name: string;
  dex: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseMint: string;
  quoteMint: string;
  priceUsd: number;
  reserveUsd: number;
  volume24hUsd: number;
  priceChange24hPct: number;
  feeBps: number;
  isConcentrated: boolean;
  txns24h: number;
}

export interface SplMintSecurity {
  mint: string;
  exists: boolean;
  decimals: number | null;
  supplyFormatted: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  tokenProgram: string | null;
  riskFlags: string[];
  rpcError?: string;
}

export interface PoolExecutionEstimate {
  poolAddress: string;
  dex: string;
  name: string;
  priceUsd: number;
  reserveUsd: number;
  volume24hUsd: number;
  feeBps: number;
  priceImpactBps: number;
  totalSlippageBps: number;
  effectivePriceUsd: number;
  deviationFromRefBps: number;
  estimatedCostUsd: number;
}

export interface SlippageCurvePoint {
  tradeUsd: number;
  bestSinglePoolBps: number;
  smartSplitBps: number;
  costSingleUsd: number;
  costSplitUsd: number;
}

export interface ExecutionAuditResult {
  tradeUsd: number;
  targetMaxSlippageBps: number;
  referencePriceUsd: number;
  venueDispersionBps: number;
  bestPool: PoolExecutionEstimate | null;
  poolEstimates: PoolExecutionEstimate[];
  smartSplit: {
    blendedSlippageBps: number;
    estimatedCostUsd: number;
    savingsVsBestSingleUsd: number;
    allocations: Array<{
      poolAddress: string;
      dex: string;
      name: string;
      weightPct: number;
      allocatedUsd: number;
      slippageBps: number;
    }>;
  };
  twapPlan: {
    recommendedClips: number;
    clipSizeUsd: number;
    estimatedPerClipSlippageBps: number;
    suggestedIntervalMinutes: number;
    rationale: string;
  };
  slippageCurve: SlippageCurvePoint[];
  riskScore: number; // 0 (safest) to 100 (highest risk)
  riskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  riskFlags: string[];
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface VolatilityMetrics {
  candlesCount: number;
  annualizedVolPct: number;
  dailyVolPct: number;
  var95DailyPct: number;
  maxDrawdownPct: number;
  periodHigh: number;
  periodLow: number;
}

export interface ClmmScenarioRow {
  priceMovePct: number;
  futurePrice: number;
  inRange: boolean;
  lpValueUsd: number;
  hodlValueUsd: number;
  impermanentLossPct: number;
  impermanentLossUsd: number;
  netPnl30dWithFeesUsd: number;
  netPnl30dWithFeesPct: number;
}

export interface ClmmRiskPlan {
  depositUsd: number;
  spotPrice: number;
  minPrice: number;
  maxPrice: number;
  inRangeNow: boolean;
  capitalEfficiency: number;
  initialBaseTokens: number;
  initialQuoteUsd: number;
  initialBaseWeightPct: number;
  initialQuoteWeightPct: number;
  estimatedBasePoolAprPct: number;
  concentratedFeeAprPct: number;
  dailyFeeEstimateUsd: number;
  breakevenDaysAt20PctMove: number | null;
  rangeWidthPct: number;
  probStayInRange7dPct: number;
  scenarios: ClmmScenarioRow[];
  curvePoints: Array<{
    price: number;
    movePct: number;
    lpValueUsd: number;
    hodlValueUsd: number;
    ilPct: number;
  }>;
  riskWarnings: string[];
}

export interface WalletHoldingAudit {
  mint: string;
  symbol: string;
  name: string;
  balance: number;
  priceUsd: number;
  valueUsd: number;
  weightPct: number;
  priceChange24hPct: number;
  topPoolReserveUsd: number | null;
  exitSlippageBps: number;
  exitCostUsd: number;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  riskTag: 'SAFE' | 'WATCH' | 'ILLIQUID' | 'AUTHORITY_RISK';
}

export interface WalletRiskSummary {
  address: string;
  solBalance: number;
  totalValueUsd: number;
  holdingsCount: number;
  hhiIndex: number; // 0 - 10,000
  concentrationTier: 'DIVERSIFIED' | 'MODERATE' | 'CONCENTRATED';
  estimatedVar95DailyUsd: number;
  estimatedVar95DailyPct: number;
  totalExitSlippageUsd: number;
  weightedExitSlippageBps: number;
  authorityRiskHoldings: number;
  illiquidHoldings: number;
  holdings: WalletHoldingAudit[];
  warnings: string[];
}
