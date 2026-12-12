export const BUILD_TOKEN_TON_ADDRESS = 'EQBYnUrIlwBrWqp_rl-VxeSBvTR2VmTfC4ManQ657n_BUILD';

export interface BuildTokenMarketData {
  priceUsd: number;
  priceChange24h: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  dexName: string;
  chartUrl: string;
  updatedAt: number;
}

const STORAGE_KEY_BUILD_PRICE_CACHE = 'build_mining_live_price_v1';

export function loadCachedBuildPrice(): BuildTokenMarketData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BUILD_PRICE_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.priceUsd === 'number' &&
      Number.isFinite(parsed.priceUsd) &&
      parsed.priceUsd > 0
    ) {
      return {
        priceUsd: parsed.priceUsd,
        priceChange24h:
          typeof parsed.priceChange24h === 'number' && Number.isFinite(parsed.priceChange24h)
            ? parsed.priceChange24h
            : null,
        volume24hUsd:
          typeof parsed.volume24hUsd === 'number' && Number.isFinite(parsed.volume24hUsd)
            ? parsed.volume24hUsd
            : null,
        liquidityUsd:
          typeof parsed.liquidityUsd === 'number' && Number.isFinite(parsed.liquidityUsd)
            ? parsed.liquidityUsd
            : null,
        dexName: typeof parsed.dexName === 'string' && parsed.dexName ? parsed.dexName : 'TON DEX',
        chartUrl:
          typeof parsed.chartUrl === 'string' && parsed.chartUrl
            ? parsed.chartUrl
            : `https://dexscreener.com/ton/${BUILD_TOKEN_TON_ADDRESS}`,
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveCachedBuildPrice(data: BuildTokenMarketData): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_BUILD_PRICE_CACHE, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

function formatDexLabel(dexId: string | undefined): string {
  if (!dexId) return 'TON DEX';
  const normalized = dexId.toLowerCase();
  if (normalized.includes('ston')) return 'STON.fi';
  if (normalized.includes('dedust')) return 'DeDust';
  return dexId.toUpperCase();
}

async function fetchFromDexScreener(signal?: AbortSignal): Promise<BuildTokenMarketData | null> {
  const res = await fetch(
    `https://api.dexscreener.com/latest/dex/tokens/${BUILD_TOKEN_TON_ADDRESS}`,
    { signal }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    pairs?: Array<{
      chainId?: string;
      dexId?: string;
      url?: string;
      priceUsd?: string;
      priceChange?: { h24?: number };
      volume?: { h24?: number };
      liquidity?: { usd?: number };
    }>;
  };

  const pairs = Array.isArray(json.pairs) ? json.pairs : [];
  const tonPairs = pairs
    .filter((p) => p.chainId === 'ton' && p.priceUsd && Number(p.priceUsd) > 0)
    .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));

  const best = tonPairs[0];
  if (!best?.priceUsd) return null;

  const priceUsd = Number(best.priceUsd);
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;

  return {
    priceUsd,
    priceChange24h:
      typeof best.priceChange?.h24 === 'number' && Number.isFinite(best.priceChange.h24)
        ? best.priceChange.h24
        : null,
    volume24hUsd:
      typeof best.volume?.h24 === 'number' && Number.isFinite(best.volume.h24)
        ? best.volume.h24
        : null,
    liquidityUsd:
      typeof best.liquidity?.usd === 'number' && Number.isFinite(best.liquidity.usd)
        ? best.liquidity.usd
        : null,
    dexName: formatDexLabel(best.dexId),
    chartUrl: best.url || `https://dexscreener.com/ton/${BUILD_TOKEN_TON_ADDRESS}`,
    updatedAt: Date.now(),
  };
}

async function fetchFromGeckoTerminal(signal?: AbortSignal): Promise<BuildTokenMarketData | null> {
  const res = await fetch(
    `https://api.geckoterminal.com/api/v2/networks/ton/tokens/${BUILD_TOKEN_TON_ADDRESS}`,
    { signal }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    data?: {
      attributes?: {
        price_usd?: string;
        total_reserve_in_usd?: string;
        volume_usd?: { h24?: string };
      };
    };
  };

  const attrs = json.data?.attributes;
  const priceUsd = attrs?.price_usd ? Number(attrs.price_usd) : NaN;
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;

  const liquidityUsd = attrs?.total_reserve_in_usd ? Number(attrs.total_reserve_in_usd) : null;
  const volume24hUsd = attrs?.volume_usd?.h24 ? Number(attrs.volume_usd.h24) : null;

  return {
    priceUsd,
    priceChange24h: null,
    volume24hUsd: volume24hUsd !== null && Number.isFinite(volume24hUsd) ? volume24hUsd : null,
    liquidityUsd: liquidityUsd !== null && Number.isFinite(liquidityUsd) ? liquidityUsd : null,
    dexName: 'TON Network',
    chartUrl: `https://www.geckoterminal.com/ton/tokens/${BUILD_TOKEN_TON_ADDRESS}`,
    updatedAt: Date.now(),
  };
}

async function fetchFromStonFi(signal?: AbortSignal): Promise<BuildTokenMarketData | null> {
  const res = await fetch(`https://api.ston.fi/v1/assets/${BUILD_TOKEN_TON_ADDRESS}`, { signal });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    asset?: {
      dex_price_usd?: string;
      dex_usd_price?: string;
    };
  };

  const rawPrice = json.asset?.dex_price_usd || json.asset?.dex_usd_price;
  const priceUsd = rawPrice ? Number(rawPrice) : NaN;
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;

  return {
    priceUsd,
    priceChange24h: null,
    volume24hUsd: null,
    liquidityUsd: null,
    dexName: 'STON.fi',
    chartUrl: `https://app.ston.fi/swap?ft=TON&tt=${BUILD_TOKEN_TON_ADDRESS}`,
    updatedAt: Date.now(),
  };
}

export async function fetchLiveBuildTokenPrice(
  signal?: AbortSignal
): Promise<BuildTokenMarketData | null> {
  const sources = [fetchFromDexScreener, fetchFromGeckoTerminal, fetchFromStonFi];

  for (const source of sources) {
    try {
      const data = await source(signal);
      if (data) {
        saveCachedBuildPrice(data);
        return data;
      }
    } catch (error) {
      if (signal?.aborted) return null;
      void error;
    }
  }

  return null;
}

export function formatTokenUsdPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.0000';
  if (price >= 1) return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  if (price >= 0.0001) return `$${price.toFixed(6)}`;
  return `$${price.toFixed(8)}`;
}
