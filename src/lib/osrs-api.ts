import { db } from "@/lib/db";
import {
  diagnoseExcludedItems,
  evaluateDatabaseFallback,
  evaluateMarketOpportunities,
  type ExcludedItemDiagnosis,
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
const STALE_MARKET_MAX_AGE_MS = 30 * 60 * 1000;
const SNAPSHOT_PERSIST_TTL_MS = 10 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_STORED_MEMBERS_SNAPSHOT_ITEMS = 80;
const MAX_STORED_F2P_SNAPSHOT_ITEMS = 20;
const MAX_RISKY_ITEMS_IN_RESPONSE = 250;

export const getWikiUserAgent = (): string =>
  process.env.RS_WIKI_USER_AGENT?.trim() || "GE Scout - OSRS flipping dashboard";

type RawMarketState = {
  mapping: WikiMappingItem[];
  latest: Record<string, WikiLatestEntry>;
  oneHour: Record<string, WikiWindowEntry>;
  twentyFourHour: Record<string, WikiWindowEntry>;
  fetchedAtMs: number;
};

type ServerCacheState = {
  mapping?: { data: WikiMappingItem[]; expiresAt: number };
  market?: { data: MarketResponse; expiresAt: number; fetchedAtMs: number };
  rawMarket?: RawMarketState;
  lastSnapshotPersistedAt?: number;
  inFlightMapping?: Promise<WikiMappingItem[]>;
  inFlightMarket?: Promise<MarketResponse>;
  inFlightForceMarket?: Promise<MarketResponse>;
  inFlightPersist?: Promise<void>;
};

const globalForOsrsCache = globalThis as unknown as { __osrsMarketCache?: ServerCacheState };
const cache: ServerCacheState = globalForOsrsCache.__osrsMarketCache ?? {};
if (!globalForOsrsCache.__osrsMarketCache) {
  globalForOsrsCache.__osrsMarketCache = cache;
}

export const clearOsrsMarketCache = (): void => {
  delete cache.mapping;
  delete cache.market;
  delete cache.rawMarket;
  delete cache.lastSnapshotPersistedAt;
  delete cache.inFlightMapping;
  delete cache.inFlightMarket;
  delete cache.inFlightForceMarket;
  delete cache.inFlightPersist;
};

const fetchWikiJson = async <T>(
  path: string,
  revalidateSeconds: number,
  options?: { forceRefresh?: boolean },
): Promise<T> => {
  const fetchOptions: RequestInit & { next?: { revalidate: number } } = {
    headers: {
      "User-Agent": getWikiUserAgent(),
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  };

  if (options?.forceRefresh) {
    fetchOptions.cache = "no-store";
  } else {
    fetchOptions.next = { revalidate: revalidateSeconds };
  }

  const response = await fetch(`${OSRS_PRICES_API}${path}`, fetchOptions);

  if (!response.ok) {
    throw new Error(`OSRS Wiki API error (${response.status}) for ${path}`);
  }

  return (await response.json()) as T;
};

const getItemMapping = async (forceRefresh = false): Promise<WikiMappingItem[]> => {
  const now = Date.now();
  if (cache.mapping && cache.mapping.expiresAt > now) {
    return cache.mapping.data;
  }

  if (cache.inFlightMapping) {
    return cache.inFlightMapping;
  }

  const promise = fetchWikiJson<WikiMappingItem[]>("/mapping", 86_400, { forceRefresh })
    .then((mapping) => {
      cache.mapping = { data: mapping, expiresAt: Date.now() + MAPPING_TTL_MS };
      return mapping;
    })
    .finally(() => {
      if (cache.inFlightMapping === promise) {
        delete cache.inFlightMapping;
      }
    });

  cache.inFlightMapping = promise;
  return promise;
};

const persistFallbackSnapshot = async (opportunities: FlipOpportunity[]): Promise<void> => {
  const now = Date.now();
  if (
    cache.lastSnapshotPersistedAt &&
    now - cache.lastSnapshotPersistedAt < SNAPSHOT_PERSIST_TTL_MS
  ) {
    return;
  }

  if (cache.inFlightPersist) {
    return cache.inFlightPersist;
  }

  const strictItems = opportunities.filter((item) => item.isStrictPass);
  const topMembers = strictItems
    .filter((item) => item.members)
    .slice(0, MAX_STORED_MEMBERS_SNAPSHOT_ITEMS);
  const topF2p = strictItems
    .filter((item) => !item.members)
    .slice(0, MAX_STORED_F2P_SNAPSHOT_ITEMS);
  const topItems = [...topMembers, ...topF2p];

  if (!topItems.length) {
    return;
  }

  const persistedIds = topItems.map((item) => item.id);

  const persistPromise = (async () => {
    try {
      await db.$transaction([
        ...topItems.map((item) =>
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
        db.item.deleteMany({
          where: { id: { notIn: persistedIds } },
        }),
      ]);
      cache.lastSnapshotPersistedAt = Date.now();
    } catch {
      // Never let SQLite snapshot persistence break live market responses;
      // leave lastSnapshotPersistedAt unchanged so the next fetch can retry.
    }
  })().finally(() => {
    if (cache.inFlightPersist === persistPromise) {
      delete cache.inFlightPersist;
    }
  });

  cache.inFlightPersist = persistPromise;
  return persistPromise;
};

export const getMarketSnapshot = async (options?: {
  forceRefresh?: boolean;
}): Promise<MarketResponse> => {
  const forceRefresh = Boolean(options?.forceRefresh);
  const now = Date.now();

  if (!forceRefresh && cache.market && cache.market.expiresAt > now) {
    return cache.market.data;
  }

  if (!forceRefresh && cache.inFlightMarket) {
    return cache.inFlightMarket;
  }

  if (forceRefresh && cache.inFlightForceMarket) {
    return cache.inFlightForceMarket;
  }

  const fetchPromise = (async (): Promise<MarketResponse> => {
    try {
      const [mapping, latestRes, oneHourRes, twentyFourHourRes] = await Promise.all([
        getItemMapping(forceRefresh),
        fetchWikiJson<{ data: Record<string, WikiLatestEntry> }>("/latest", 60, {
          forceRefresh,
        }),
        fetchWikiJson<{ data: Record<string, WikiWindowEntry> }>("/1h", 60, {
          forceRefresh,
        }),
        fetchWikiJson<{ data: Record<string, WikiWindowEntry> }>("/24h", 300, {
          forceRefresh,
        }),
      ]);

      const fetchedAtMs = Date.now();
      const latestData = latestRes.data ?? {};
      const oneHourData = oneHourRes.data ?? {};
      const twentyFourHourData = twentyFourHourRes.data ?? {};

      cache.rawMarket = {
        mapping,
        latest: latestData,
        oneHour: oneHourData,
        twentyFourHour: twentyFourHourData,
        fetchedAtMs,
      };

      const evaluated = evaluateMarketOpportunities({
        mapping,
        latest: latestData,
        oneHour: oneHourData,
        twentyFourHour: twentyFourHourData,
        nowMs: fetchedAtMs,
      });

      const strictItems = evaluated.filter((item) => item.isStrictPass);
      const riskyItems = evaluated
        .filter((item) => !item.isStrictPass)
        .slice(0, MAX_RISKY_ITEMS_IN_RESPONSE);

      const response: MarketResponse = {
        items: [...strictItems, ...riskyItems],
        source: "live",
        fetchedAt: new Date(fetchedAtMs).toISOString(),
        totalScanned: mapping.length,
      };

      cache.market = {
        data: response,
        expiresAt: fetchedAtMs + MARKET_TTL_MS,
        fetchedAtMs,
      };
      void persistFallbackSnapshot(strictItems);

      return response;
    } catch {
      const fallbackNow = Date.now();
      if (cache.market && fallbackNow - cache.market.fetchedAtMs <= STALE_MARKET_MAX_AGE_MS) {
        return cache.market.data;
      }

      try {
        const rows = await db.item.findMany({
          orderBy: [{ updatedAt: "desc" }, { volume: "desc" }],
          take: 200,
        });

        return {
          items: evaluateDatabaseFallback(rows, fallbackNow),
          source: "database",
          fetchedAt: new Date(fallbackNow).toISOString(),
          totalScanned: rows.length,
        };
      } catch {
        return {
          items: [],
          source: "database",
          fetchedAt: new Date(fallbackNow).toISOString(),
          totalScanned: 0,
        };
      }
    }
  })().finally(() => {
    if (cache.inFlightMarket === fetchPromise) {
      delete cache.inFlightMarket;
    }
    if (cache.inFlightForceMarket === fetchPromise) {
      delete cache.inFlightForceMarket;
    }
  });

  if (forceRefresh) {
    cache.inFlightForceMarket = fetchPromise;
    if (!cache.inFlightMarket) {
      cache.inFlightMarket = fetchPromise;
    }
  } else {
    cache.inFlightMarket = fetchPromise;
  }

  return fetchPromise;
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

export const lookupExcludedItems = async (
  query: string,
  limit = 5,
): Promise<ExcludedItemDiagnosis[]> => {
  if (query.trim().length < 2) {
    return [];
  }

  if (!cache.rawMarket) {
    await getMarketSnapshot();
  }

  if (!cache.rawMarket) {
    return [];
  }

  return diagnoseExcludedItems({
    query,
    mapping: cache.rawMarket.mapping,
    latest: cache.rawMarket.latest,
    oneHour: cache.rawMarket.oneHour,
    twentyFourHour: cache.rawMarket.twentyFourHour,
    nowMs: Date.now(),
    limit,
  });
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
