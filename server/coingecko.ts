import type { DexPoolQuote, OhlcvCandle } from '../src/lib/types.ts';

export interface TokenPreset {
  symbol: string;
  name: string;
  mint: string;
  coingeckoId?: string;
}

export const SOLANA_PRESETS: TokenPreset[] = [
  { symbol: 'SOL', name: 'Wrapped SOL', mint: 'So11111111111111111111111111111111111111112', coingeckoId: 'solana' },
  { symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', coingeckoId: 'jupiter-exchange-solana' },
  { symbol: 'BONK', name: 'Bonk', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', coingeckoId: 'bonk' },
  { symbol: 'WIF', name: 'dogwifhat', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', coingeckoId: 'dogwifcoin' },
  { symbol: 'RAY', name: 'Raydium', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', coingeckoId: 'raydium' },
  { symbol: 'PYTH', name: 'Pyth Network', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', coingeckoId: 'pyth-network' },
  { symbol: 'JTO', name: 'Jito', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', coingeckoId: 'jito-governance-token' },
  { symbol: 'POPCAT', name: 'Popcat', mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', coingeckoId: 'popcat' },
];

export const KNOWN_MINT_META: Record<string, { symbol: string; name: string }> = {
  So11111111111111111111111111111111111111112: { symbol: 'SOL', name: 'Solana' },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk' },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: { symbol: 'WIF', name: 'dogwifhat' },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': { symbol: 'RAY', name: 'Raydium' },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: { symbol: 'PYTH', name: 'Pyth Network' },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: { symbol: 'JTO', name: 'Jito' },
  '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr': { symbol: 'POPCAT', name: 'Popcat' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade Staked SOL' },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'JitoSOL', name: 'Jito Staked SOL' },
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo': { symbol: 'PYUSD', name: 'PayPal USD' },
};

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const cache = new Map<string, CacheEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function getApiConfig() {
  const key = (process.env.COINGECKO_API_KEY || '').trim();
  const tier = (process.env.COINGECKO_API_TIER || (key ? 'pro' : 'public')).toLowerCase();
  const isPro = Boolean(key) && tier === 'pro';
  const isDemo = Boolean(key) && tier === 'demo';

  const cgBase = isPro ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
  const onchainBase = isPro
    ? 'https://pro-api.coingecko.com/api/v3/onchain'
    : 'https://api.geckoterminal.com/api/v2';

  const cgHeaders: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'TailRiskDesk/1.0 (LongTailHackathon)',
  };
  if (isPro) cgHeaders['x-cg-pro-api-key'] = key;
  if (isDemo) cgHeaders['x-cg-demo-api-key'] = key;

  const onchainHeaders: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'TailRiskDesk/1.0 (LongTailHackathon)',
  };
  if (isPro) onchainHeaders['x-cg-pro-api-key'] = key;

  return { tier: isPro ? 'pro' : isDemo ? 'demo' : 'public', cgBase, onchainBase, cgHeaders, onchainHeaders };
}

async function cachedJsonFetch<T>(url: string, headers: Record<string, string>, ttlMs = 45_000): Promise<T> {
  const now = Date.now();
  const hit = cache.get(url);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }

  const pending = inFlight.get(url);
  if (pending) {
    return pending as Promise<T>;
  }

  const exec = (async (): Promise<T> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(url, { headers, signal: controller.signal });
        if (res.status === 429 && attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status} from ${url}: ${body.slice(0, 180)}`);
        }
        const json = (await res.json()) as T;
        cache.set(url, { expiresAt: Date.now() + ttlMs, data: json });
        return json;
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(`Rate limited from ${url}`);
  })();

  inFlight.set(url, exec);
  try {
    return await exec;
  } finally {
    inFlight.delete(url);
  }
}

export function getCoinGeckoStatus() {
  const cfg = getApiConfig();
  return {
    tier: cfg.tier,
    cgBase: cfg.cgBase,
    onchainBase: cfg.onchainBase,
    hasApiKey: Boolean((process.env.COINGECKO_API_KEY || '').trim()),
  };
}

function parseFeeAndConcentration(dexId: string, poolName: string): { feeBps: number; isConcentrated: boolean } {
  const d = dexId.toLowerCase();
  const n = poolName.toLowerCase();

  // Check explicit fee percentage in pool name like "SOL / USDC 0.05%" or "0.25%"
  const pctMatch = n.match(/(\d+(?:\.\d+)?)\s*%/);
  let feeBps = 25;
  if (pctMatch) {
    const parsed = parseFloat(pctMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 5) {
      feeBps = Math.round(parsed * 100);
    }
  } else if (d.includes('orca') || d.includes('whirlpool')) {
    feeBps = 20;
  } else if (d.includes('meteora')) {
    feeBps = 20;
  } else if (d.includes('raydium-clmm')) {
    feeBps = 25;
  } else if (d.includes('raydium')) {
    feeBps = 25;
  } else if (d.includes('pump')) {
    feeBps = 30;
  }

  const isConcentrated =
    d.includes('clmm') || d.includes('whirlpool') || d.includes('orca') || d.includes('meteora') || n.includes('clmm');
  return { feeBps, isConcentrated };
}

function prettyDexName(dexId: string): string {
  const map: Record<string, string> = {
    'raydium-clmm': 'Raydium CLMM',
    raydium: 'Raydium AMM',
    orca: 'Orca Whirlpool',
    'orca-whirlpool': 'Orca Whirlpool',
    meteora: 'Meteora DLMM',
    'meteora-damm-v2': 'Meteora DAMM v2',
    pumpswap: 'PumpSwap',
    'pump-fun': 'Pump.fun',
  };
  return map[dexId.toLowerCase()] || dexId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizePoolRecord(raw: any, targetMint?: string): DexPoolQuote | null {
  const attr = raw?.attributes;
  if (!attr) return null;
  const address = attr.address || raw.id?.split('_')[1] || '';
  const name: string = attr.name || 'UNKNOWN / UNKNOWN';
  const dexId: string = raw?.relationships?.dex?.data?.id || 'solana-dex';
  const baseId: string = raw?.relationships?.base_token?.data?.id || '';
  const quoteId: string = raw?.relationships?.quote_token?.data?.id || '';
  const baseMint = baseId.includes('_') ? baseId.split('_')[1] : baseId;
  const quoteMint = quoteId.includes('_') ? quoteId.split('_')[1] : quoteId;

  const [rawBase, rawQuote] = name.split('/').map((s: string) => s.trim().split(' ')[0]);
  // Orient priceUsd to targetMint when queried token appears on the quote side of a pair
  const rawPrice =
    targetMint && quoteMint === targetMint && baseMint !== targetMint
      ? attr.quote_token_price_usd
      : attr.base_token_price_usd;
  const priceUsd = parseFloat(rawPrice || '0');
  const reserveUsd = parseFloat(attr.reserve_in_usd || '0');
  const volume24hUsd = parseFloat(attr.volume_usd?.h24 || '0');
  const priceChange24hPct = parseFloat(attr.price_change_percentage?.h24 || '0');
  const h24Tx = attr.transactions?.h24;
  const txns24h = (Number(h24Tx?.buys || 0) + Number(h24Tx?.sells || 0)) || 0;

  if (!address || !Number.isFinite(reserveUsd) || reserveUsd <= 0) return null;
  const { feeBps, isConcentrated } = parseFeeAndConcentration(dexId, name);

  return {
    poolAddress: address,
    name,
    dex: prettyDexName(dexId),
    baseSymbol: rawBase || 'TOKEN',
    quoteSymbol: rawQuote || 'USDC',
    baseMint,
    quoteMint,
    priceUsd: Number.isFinite(priceUsd) ? priceUsd : 0,
    reserveUsd,
    volume24hUsd: Number.isFinite(volume24hUsd) ? volume24hUsd : 0,
    priceChange24hPct: Number.isFinite(priceChange24hPct) ? priceChange24hPct : 0,
    feeBps,
    isConcentrated,
    txns24h,
  };
}

export async function fetchTrendingSolanaPools(): Promise<DexPoolQuote[]> {
  const cfg = getApiConfig();
  const url = `${cfg.onchainBase}/networks/solana/trending_pools?page=1`;
  const payload = await cachedJsonFetch<{ data?: any[] }>(url, cfg.onchainHeaders, 60_000);
  return (payload.data || [])
    .map((r) => normalizePoolRecord(r))
    .filter((p): p is DexPoolQuote => p !== null)
    .sort((a, b) => b.reserveUsd - a.reserveUsd);
}

export async function fetchTokenPools(mint: string): Promise<DexPoolQuote[]> {
  const cfg = getApiConfig();
  const url = `${cfg.onchainBase}/networks/solana/tokens/${encodeURIComponent(mint)}/pools?page=1`;
  const payload = await cachedJsonFetch<{ data?: any[] }>(url, cfg.onchainHeaders, 45_000);
  const pools = (payload.data || [])
    .map((r) => normalizePoolRecord(r, mint))
    .filter((p): p is DexPoolQuote => p !== null);

  return pools.sort((a, b) => b.reserveUsd - a.reserveUsd);
}

export async function fetchPoolDetails(poolAddress: string): Promise<DexPoolQuote | null> {
  const cfg = getApiConfig();
  const url = `${cfg.onchainBase}/networks/solana/pools/${encodeURIComponent(poolAddress)}`;
  const payload = await cachedJsonFetch<{ data?: any }>(url, cfg.onchainHeaders, 45_000);
  return normalizePoolRecord(payload.data);
}

export async function fetchPoolHourlyOhlcv(poolAddress: string, limit = 168): Promise<OhlcvCandle[]> {
  const cfg = getApiConfig();
  const url = `${cfg.onchainBase}/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?aggregate=1&limit=${limit}`;
  const payload = await cachedJsonFetch<{
    data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
  }>(url, cfg.onchainHeaders, 120_000);

  const list = payload.data?.attributes?.ohlcv_list || [];
  return list.map(([ts, o, h, l, c, v]) => ({
    timestamp: Number(ts),
    open: Number(o),
    high: Number(h),
    low: Number(l),
    close: Number(c),
    volume: Number(v),
  }));
}

export async function fetchCoinGeckoTokenPrices(
  mints: string[],
): Promise<Record<string, { usd: number; change24h: number; symbol?: string; name?: string }>> {
  const unique = [...new Set(mints.filter(Boolean))];
  if (!unique.length) return {};

  const cfg = getApiConfig();
  const result: Record<string, { usd: number; change24h: number; symbol?: string; name?: string }> = {};

  // 1. Try CoinGecko /simple/token_price/solana (works for SPL contracts)
  try {
    const joined = unique.slice(0, 30).join(',');
    const url = `${cfg.cgBase}/simple/token_price/solana?contract_addresses=${encodeURIComponent(joined)}&vs_currencies=usd&include_24hr_change=true`;
    const data = await cachedJsonFetch<Record<string, { usd?: number; usd_24h_change?: number }>>(
      url,
      cfg.cgHeaders,
      45_000,
    );
    for (const mint of unique) {
      const entry = data[mint] || data[mint.toLowerCase()];
      if (entry && typeof entry.usd === 'number' && entry.usd > 0) {
        result[mint] = {
          usd: entry.usd,
          change24h: typeof entry.usd_24h_change === 'number' ? entry.usd_24h_change : 0,
        };
      }
    }
  } catch {
    // Fallback handled below via Onchain multi-token endpoint
  }

  // 2. Ensure wrapped SOL price via /simple/price?ids=solana if missing
  const WSOL = 'So11111111111111111111111111111111111111112';
  if (unique.includes(WSOL) && !result[WSOL]) {
    try {
      const url = `${cfg.cgBase}/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`;
      const data = await cachedJsonFetch<{ solana?: { usd?: number; usd_24h_change?: number } }>(
        url,
        cfg.cgHeaders,
        45_000,
      );
      if (data.solana?.usd) {
        result[WSOL] = {
          usd: data.solana.usd,
          change24h: data.solana.usd_24h_change ?? 0,
          symbol: 'SOL',
          name: 'Solana',
        };
      }
    } catch {
      // Fallback below
    }
  }

  // 3. Fill any remaining unpriced SPL tokens + symbols via CoinGecko Onchain multi-token endpoint
  const missing = unique.filter((m) => !result[m] || !result[m].symbol);
  if (missing.length > 0) {
    try {
      const chunk = missing.slice(0, 25).join(',');
      const url = `${cfg.onchainBase}/networks/solana/tokens/multi/${encodeURIComponent(chunk)}`;
      const payload = await cachedJsonFetch<{ data?: any[] }>(url, cfg.onchainHeaders, 60_000);
      for (const item of payload.data || []) {
        const attr = item?.attributes;
        if (!attr?.address) continue;
        const mint = attr.address as string;
        const price = parseFloat(attr.price_usd || '0');
        const existing = result[mint];
        if (existing) {
          existing.symbol = attr.symbol || existing.symbol;
          existing.name = attr.name || existing.name;
        } else if (Number.isFinite(price) && price > 0) {
          result[mint] = {
            usd: price,
            change24h: 0,
            symbol: attr.symbol || undefined,
            name: attr.name || undefined,
          };
        }
      }
    } catch {
      // Ignore partial onchain lookup failures
    }
  }

  return result;
}
