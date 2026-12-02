import type { SplMintSecurity } from '../src/lib/types.ts';

const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const WSOL_MINT = 'So11111111111111111111111111111111111111112';

const rpcCache = new Map<string, { expiresAt: number; data: unknown }>();

export function getSolanaRpcUrl(): string {
  return (process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com').trim();
}

async function solanaRpcCall<T>(method: string, params: unknown[], ttlMs = 30_000): Promise<T> {
  const key = `${method}:${JSON.stringify(params)}`;
  const now = Date.now();
  const hit = rpcCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.data as T;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(getSolanaRpcUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Solana RPC HTTP ${res.status}`);
    }
    const json = (await res.json()) as { result?: T; error?: { message?: string } };
    if (json.error) {
      throw new Error(json.error.message || 'Solana RPC error');
    }
    rpcCache.set(key, { expiresAt: now + ttlMs, data: json.result });
    return json.result as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSolanaSlot(): Promise<number> {
  return solanaRpcCall<number>('getSlot', [], 15_000);
}

/**
 * Inspects an SPL token mint account on Solana mainnet to check decimals,
 * supply, and whether Mint Authority or Freeze Authority remain active.
 */
export async function fetchSplMintSecurity(mint: string): Promise<SplMintSecurity> {
  if (mint === WSOL_MINT) {
    return {
      mint,
      exists: true,
      decimals: 9,
      supplyFormatted: null,
      mintAuthority: null,
      freezeAuthority: null,
      tokenProgram: 'spl-token (Native SOL Wrapper)',
      riskFlags: [],
    };
  }

  try {
    const result = await solanaRpcCall<{ value: any }>(
      'getAccountInfo',
      [mint, { encoding: 'jsonParsed' }],
      120_000,
    );
    const val = result?.value;
    if (!val) {
      return {
        mint,
        exists: false,
        decimals: null,
        supplyFormatted: null,
        mintAuthority: null,
        freezeAuthority: null,
        tokenProgram: null,
        riskFlags: ['Mint account not found on Solana mainnet.'],
      };
    }

    const parsedInfo = val.data?.parsed?.info;
    const decimals = typeof parsedInfo?.decimals === 'number' ? parsedInfo.decimals : null;
    const rawSupply = parsedInfo?.supply ? Number(parsedInfo.supply) : null;
    const supplyFormatted =
      rawSupply !== null && decimals !== null ? rawSupply / 10 ** decimals : null;
    const mintAuthority: string | null = parsedInfo?.mintAuthority || null;
    const freezeAuthority: string | null = parsedInfo?.freezeAuthority || null;
    const tokenProgram: string | null = val.data?.program || val.owner || null;

    const riskFlags: string[] = [];
    if (mintAuthority) {
      riskFlags.push(`Active Mint Authority (${mintAuthority.slice(0, 6)}…${mintAuthority.slice(-4)})`);
    }
    if (freezeAuthority) {
      riskFlags.push(`Active Freeze Authority (${freezeAuthority.slice(0, 6)}…${freezeAuthority.slice(-4)})`);
    }

    return {
      mint,
      exists: true,
      decimals,
      supplyFormatted,
      mintAuthority,
      freezeAuthority,
      tokenProgram,
      riskFlags,
    };
  } catch (err) {
    return {
      mint,
      exists: false,
      decimals: null,
      supplyFormatted: null,
      mintAuthority: null,
      freezeAuthority: null,
      tokenProgram: null,
      riskFlags: [],
      rpcError: err instanceof Error ? err.message : 'RPC lookup failed',
    };
  }
}

export interface RawWalletTokenBalance {
  mint: string;
  uiAmount: number;
  decimals: number;
}

/**
 * Reads native SOL balance plus all non-zero SPL Token & Token-2022 balances
 * directly from Solana Mainnet RPC.
 */
export async function fetchSolanaWalletBalances(address: string): Promise<{
  solBalance: number;
  tokens: RawWalletTokenBalance[];
}> {
  const [balRes, splRes, spl22Res] = await Promise.all([
    solanaRpcCall<{ value: number }>('getBalance', [address], 25_000),
    solanaRpcCall<{ value: any[] }>(
      'getTokenAccountsByOwner',
      [address, { programId: TOKEN_PROGRAM_ID }, { encoding: 'jsonParsed' }],
      25_000,
    ),
    solanaRpcCall<{ value: any[] }>(
      'getTokenAccountsByOwner',
      [address, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: 'jsonParsed' }],
      25_000,
    ).catch(() => ({ value: [] })),
  ]);

  const solBalance = (balRes?.value ?? 0) / 1e9;
  const byMint = new Map<string, RawWalletTokenBalance>();

  for (const acc of [...(splRes?.value || []), ...(spl22Res?.value || [])]) {
    const info = acc?.account?.data?.parsed?.info;
    const mint: string | undefined = info?.mint;
    const tokenAmount = info?.tokenAmount;
    const uiAmount = Number(tokenAmount?.uiAmount || 0);
    const decimals = Number(tokenAmount?.decimals || 0);
    // Skip zero balances and NFTs (decimals === 0 && uiAmount === 1)
    if (!mint || uiAmount <= 0 || (decimals === 0 && uiAmount === 1)) continue;

    const existing = byMint.get(mint);
    if (existing) {
      existing.uiAmount += uiAmount;
    } else {
      byMint.set(mint, { mint, uiAmount, decimals });
    }
  }

  return {
    solBalance,
    tokens: [...byMint.values()],
  };
}
