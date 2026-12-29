import { db } from "@/lib/db";
import {
  evaluateDatabaseFallback,
  evaluateMarketOpportunities,
  type FlipOpportunity,
  type MarketResponse,
  type PricePoint,
  type Timeframe,
  type WikiLatestEntry,
  type WikiMappingItem,
  type WikiWindowEntry,
} from "@/lib/flipping";

export const OSRS_PRICES_API = "https://prices.runescape.wiki/api/v1/osrs";

const MAPPING_TTL_MS = 24 * 60 * 60 * 1000;
const MARKET_TTL_MS = 60 * 1000;
const SNAPSHOT_PERSIST_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_STORED_SNAPSHOT_ITEMS = 100;
const MAX_RISKY_ITEMS_IN_RESPONSE = 250;

export const getWikiUserAgent = (): string =>
  process.env.RS_WIKI_USER_AGENT?.trim() || "GE Scout - OSRS flipping dashboard";

type ServerCacheState = {
  mapping?: { data: WikiMappingItem[]; expiresAt: number };
  market?: { data: MarketResponse; expiresAt: number };
  lastSnapshotPersistedAt?: number;
};

const globalForOsrsCache = globalThis as unknown as { __osrsMarketCache?: ServerCacheState };
const cache: ServerCacheState = globalForOsrsCache.__osrsMarketCache ?? {};
if (!globalForOsrsCache.__osrsMarketCache) {
  globalForOsrsCache.__osrsMarketCache = cache;
}

export const clearOsrsMarketCache = (): void => {
  delete cache.mapping;
  delete cache.market;
  delete cache.lastSnapshotPersistedAt;
};

const fetchWikiJson = async <T>(path: string, revalidateSeconds: number): Promise<T> => {
  const response = await fetch(`${OSRS_PRICES_API}${path}`, {
    headers: {
      "User-Agent": getWikiUserAgent(),
      Accept: "application/json",
    },
    next: { revalidate: revalidateSeconds },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`OSRS Wiki API error (${response.status}) for ${path}`);
  }

  return (await response.json()) as T;
};

const getItemMapping = async (): Promise<WikiMappingItem[]> => {
  const now = Date.now();
  if (cache.mapping && cache.mapping.expiresAt > now) {
    return cache.mapping.data;
  }

  const mapping = await fetchWikiJson<WikiMappingItem[]>("/mapping", 86_400);
  cache.mapping = { data: mapping, expiresAt: now + MAPPING_TTL_MS };
  return mapping;
};

const persistFallbackSnapshot = async (opportunities: FlipOpportunity[]): Promise<void> => {
  const now = Date.now();
  if (
    cache.lastSnapshotPersistedAt &&
    now - cache.lastSnapshotPersistedAt < SNAPSHOT_PERSIST_TTL_MS
  ) {
    return;
  }

  const topItems = opportunities
    .filter((item) => item.isStrictPass)
    .slice(0, MAX_STORED_SNAPSHOT_ITEMS);

  if (!topItems.length) {
    return;
  }

  cache.lastSnapshotPersistedAt = now;

  try {
    await db.$transaction(
      topItems.map((item) =>
        db.item.upsert({
          where: { id: item.id },
          update: {
            name: item.name,
            buyPrice: Math.round(item.buyPrice),
            sellPrice: Math.round(item.sellPrice),
            volume: Math.round(item.volume),
            buyLimit: Math.round(item.buyLimit),
            members: item.members,
          },
          create: {
            id: item.id,
            name: item.name,
            buyPrice: Math.round(item.buyPrice),
            sellPrice: Math.round(item.sellPrice),
            volume: Math.round(item.volume),
            buyLimit: Math.round(item.buyLimit),
            members: item.members,
          },
        }),
      ),
    );
  } catch {
    // Never let SQLite snapshot persistence break live market responses
  }
};

export const getMarketSnapshot = async (options?: {
  forceRefresh?: boolean;
}): Promise<MarketResponse> => {
  const now = Date.now();

  if (!options?.forceRefresh && cache.market && cache.market.expiresAt > now) {
    return cache.market.data;
  }

  try {
    const [mapping, latestRes, oneHourRes, twentyFourHourRes] = await Promise.all([
      getItemMapping(),
      fetchWikiJson<{ data: Record<string, WikiLatestEntry> }>("/latest", 60),
      fetchWikiJson<{ data: Record<string, WikiWindowEntry> }>("/1h", 60),
      fetchWikiJson<{ data: Record<string, WikiWindowEntry> }>("/24h", 300),
    ]);

    const evaluated = evaluateMarketOpportunities({
      mapping,
      latest: latestRes.data ?? {},
      oneHour: oneHourRes.data ?? {},
      twentyFourHour: twentyFourHourRes.data ?? {},
      nowMs: now,
    });

    const strictItems = evaluated.filter((item) => item.isStrictPass);
    const riskyItems = evaluated
      .filter((item) => !item.isStrictPass)
      .slice(0, MAX_RISKY_ITEMS_IN_RESPONSE);

    const response: MarketResponse = {
      items: [...strictItems, ...riskyItems],
      source: "live",
      fetchedAt: new Date(now).toISOString(),
      totalScanned: mapping.length,
    };

    cache.market = { data: response, expiresAt: now + MARKET_TTL_MS };
    void persistFallbackSnapshot(strictItems);

    return response;
  } catch {
    const rows = await db.item.findMany({
      orderBy: { volume: "desc" },
      take: 200,
    });

    return {
      items: evaluateDatabaseFallback(rows),
      source: "database",
      fetchedAt: new Date(now).toISOString(),
      totalScanned: rows.length,
    };
  }
};

const TIMEFRAME_CONFIG: Record<
  Timeframe,
  { timestep: "5m" | "1h"; lookbackSeconds: number; revalidateSeconds: number }
> = {
  "6h": { timestep: "5m", lookbackSeconds: 6 * 3600, revalidateSeconds: 60 },
  "24h": { timestep: "5m", lookbackSeconds: 24 * 3600, revalidateSeconds: 120 },
  "7d": { timestep: "1h", lookbackSeconds: 7 * 24 * 3600, revalidateSeconds: 300 },
};

export const parseTimeframe = (value: string | null): Timeframe => {
  if (value === "24h" || value === "7d") {
    return value;
  }
  return "6h";
};

export const getItemPriceHistory = async (
  itemId: number,
  timeframe: Timeframe,
): Promise<PricePoint[]> => {
  const config = TIMEFRAME_CONFIG[timeframe];
  const result = await fetchWikiJson<{ data?: PricePoint[] }>(
    `/timeseries?timestep=${config.timestep}&id=${itemId}`,
    config.revalidateSeconds,
  );

  const points = result.data ?? [];
  if (!points.length) {
    return [];
  }

  const latestTimestamp = points[points.length - 1].timestamp;
  const cutoff = latestTimestamp - config.lookbackSeconds;
  const filtered = points.filter((point) => point.timestamp >= cutoff);

  return filtered.length ? filtered : points;
};
