import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearOsrsMarketCache, getMarketSnapshot } from "@/lib/osrs-api";

vi.mock("@/lib/db", () => ({
  db: {
    item: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn().mockResolvedValue([]),
  },
}));

import { db } from "@/lib/db";
import { GET as getItems } from "@/app/api/items/route";
import { GET as getItemHistory } from "@/app/api/items/[id]/route";
import { GET as lookupItems } from "@/app/api/items/lookup/route";

const buildHealthyMarketFetch = (
  mapping: Array<{ id: number; name: string; members: boolean; limit: number }>,
) => {
  const nowSec = Math.floor(Date.now() / 1000);
  const latest: Record<string, unknown> = {};
  const oneHour: Record<string, unknown> = {};
  const twentyFourHour: Record<string, unknown> = {};

  for (const item of mapping) {
    const key = String(item.id);
    latest[key] = {
      low: 2_000_000,
      lowTime: nowSec - 60,
      high: 2_100_000,
      highTime: nowSec - 60,
    };
    oneHour[key] = {
      avgHighPrice: 2_095_000,
      highPriceVolume: 40,
      avgLowPrice: 2_005_000,
      lowPriceVolume: 40,
    };
    twentyFourHour[key] = {
      avgHighPrice: 2_090_000,
      highPriceVolume: 800,
      avgLowPrice: 2_000_000,
      lowPriceVolume: 800,
    };
  }

  return vi.fn(async (input: string | URL, init?: RequestInit) => {
    void init;
    const url = String(input);
    if (url.endsWith("/mapping")) {
      return new Response(JSON.stringify(mapping), { status: 200 });
    }
    if (url.endsWith("/latest")) {
      return new Response(JSON.stringify({ data: latest }), { status: 200 });
    }
    if (url.endsWith("/1h")) {
      return new Response(JSON.stringify({ data: oneHour }), { status: 200 });
    }
    if (url.endsWith("/24h")) {
      return new Response(JSON.stringify({ data: twentyFourHour }), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  });
};

describe("GET /api/items", () => {
  beforeEach(() => {
    clearOsrsMarketCache();
    vi.clearAllMocks();
    vi.mocked(db.$transaction).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("scans the live Wiki v1 market and returns ranked opportunities with cacheable headers", async () => {
    const mockFetch = buildHealthyMarketFetch([
      { id: 4151, name: "Abyssal whip", members: true, limit: 70 },
    ]);
    vi.stubGlobal("fetch", mockFetch);

    const response = await getItems(new Request("http://localhost:3000/api/items"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=60");

    const body = await response.json();
    expect(body.source).toBe("live");
    expect(body.totalScanned).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe(4151);
    expect(body.items[0].margin).toBe(58_000);
    expect(body.items[0].buyLimit).toBe(70);
  });

  it("bypasses Next.js Data Cache with cache: no-store on ?refresh=1", async () => {
    const mockFetch = buildHealthyMarketFetch([
      { id: 4151, name: "Abyssal whip", members: true, limit: 70 },
    ]);
    vi.stubGlobal("fetch", mockFetch);

    const response = await getItems(new Request("http://localhost:3000/api/items?refresh=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    expect(mockFetch).toHaveBeenCalledTimes(4);
    for (const [, init] of mockFetch.mock.calls) {
      const fetchInit = init as RequestInit & { next?: unknown };
      expect(fetchInit.cache).toBe("no-store");
      expect(fetchInit.next).toBeUndefined();
    }
  });

  it("deduplicates concurrent in-flight getMarketSnapshot and mapping requests", async () => {
    const mockFetch = buildHealthyMarketFetch([
      { id: 4151, name: "Abyssal whip", members: true, limit: 70 },
    ]);
    vi.stubGlobal("fetch", mockFetch);

    const [a, b, c] = await Promise.all([
      getMarketSnapshot(),
      getMarketSnapshot(),
      getMarketSnapshot(),
    ]);

    expect(a.fetchedAt).toBe(b.fetchedAt);
    expect(b.fetchedAt).toBe(c.fetchedAt);
    // Only 1 /mapping + 1 /latest + 1 /1h + 1 /24h call total
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it("persists up to 80 Members + 20 F2P strict items and prunes stale rows in one transaction", async () => {
    const mapping = [
      ...Array.from({ length: 90 }, (_, idx) => ({
        id: 10_000 + idx,
        name: `Members item ${idx}`,
        members: true,
        limit: 70,
      })),
      ...Array.from({ length: 30 }, (_, idx) => ({
        id: 20_000 + idx,
        name: `F2P item ${idx}`,
        members: false,
        limit: 70,
      })),
    ];

    vi.stubGlobal("fetch", buildHealthyMarketFetch(mapping));

    await getMarketSnapshot();
    // Let fire-and-forget persistence settle
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(db.item.upsert).toHaveBeenCalledTimes(100);
    const upsertedArgs = vi.mocked(db.item.upsert).mock.calls.map((call) => call[0]);
    const membersCount = upsertedArgs.filter((arg) => arg.create.members).length;
    const f2pCount = upsertedArgs.filter((arg) => !arg.create.members).length;
    expect(membersCount).toBe(80);
    expect(f2pCount).toBe(20);

    expect(db.item.deleteMany).toHaveBeenCalledTimes(1);
    const deleteArg = vi.mocked(db.item.deleteMany).mock.calls[0][0];
    expect(deleteArg?.where?.id).toEqual({
      notIn: expect.arrayContaining([10_000, 20_000]),
    });
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("retries snapshot persistence after a transient DB error", async () => {
    vi.stubGlobal(
      "fetch",
      buildHealthyMarketFetch([{ id: 4151, name: "Abyssal whip", members: true, limit: 70 }]),
    );

    vi.mocked(db.$transaction)
      .mockRejectedValueOnce(new Error("SQLITE_BUSY"))
      .mockResolvedValueOnce([]);

    await getMarketSnapshot();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(db.$transaction).toHaveBeenCalledTimes(1);

    // Since the first transaction failed, lastSnapshotPersistedAt must not block the retry
    await getMarketSnapshot({ forceRefresh: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });

  it("prefers recent stale in-memory market cache over SQLite when live refresh fails", async () => {
    vi.stubGlobal(
      "fetch",
      buildHealthyMarketFetch([{ id: 4151, name: "Abyssal whip", members: true, limit: 70 }]),
    );

    const initial = await getMarketSnapshot();
    expect(initial.source).toBe("live");

    // Simulate upstream failure on a forced refresh
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Wiki 503")));
    const fallback = await getMarketSnapshot({ forceRefresh: true });

    expect(fallback.source).toBe("live");
    expect(fallback.fetchedAt).toBe(initial.fetchedAt);
    expect(db.item.findMany).not.toHaveBeenCalled();
  });

  it("falls back to SQLite ordered by updatedAt desc, volume desc with Cache-Control: no-store", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Upstream unavailable")));

    vi.mocked(db.item.findMany).mockResolvedValue([
      {
        id: 2363,
        name: "Runite bar",
        buyPrice: 11_600,
        sellPrice: 12_100,
        volume: 12_870,
        buyLimit: 10_000,
        members: false,
        updatedAt: new Date("2026-09-23T10:00:00.000Z"),
        createdAt: new Date("2026-09-23T10:00:00.000Z"),
      },
    ]);

    const response = await getItems(new Request("http://localhost:3000/api/items"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    expect(db.item.findMany).toHaveBeenCalledWith({
      orderBy: [{ updatedAt: "desc" }, { volume: "desc" }],
      take: 200,
    });

    const body = await response.json();
    expect(body.source).toBe("database");
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe(2363);
    expect(body.items[0].buyLimit).toBe(10_000);
    expect(body.items[0].members).toBe(false);
  });

  it("returns an empty database response instead of 500 if both Wiki and SQLite fail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Wiki down")));
    vi.mocked(db.item.findMany).mockRejectedValue(new Error("DB offline"));

    const response = await getItems(new Request("http://localhost:3000/api/items"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = await response.json();
    expect(body.source).toBe("database");
    expect(body.items).toEqual([]);
    expect(body.totalScanned).toBe(0);
  });
});

describe("GET /api/items/[id]", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 400 for non-numeric, zero, negative, or unsafe integer item IDs", async () => {
    for (const badId of ["abc", "0", "-5", "9007199254740992"]) {
      const response = await getItemHistory(
        new Request(`http://localhost:3000/api/items/${badId}`),
        { params: Promise.resolve({ id: badId }) },
      );
      expect(response.status).toBe(400);
    }
  });

  it("returns 502 when upstream price history fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Upstream failure")));

    const response = await getItemHistory(
      new Request("http://localhost:3000/api/items/4151?range=24h"),
      { params: Promise.resolve({ id: "4151" }) },
    );
    expect(response.status).toBe(502);
  });

  it("queries v1 timeseries with timestep matching the requested range and defaults to 6h", async () => {
    const nowSec = 1_750_000_000;
    const mockFetch = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          data: [
            { timestamp: nowSec - 8 * 24 * 3600, avgHighPrice: 100, avgLowPrice: 90 },
            { timestamp: nowSec - 2 * 3600, avgHighPrice: 110, avgLowPrice: 100 },
            { timestamp: nowSec, avgHighPrice: 115, avgLowPrice: 105 },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", mockFetch);

    const response7d = await getItemHistory(
      new Request("http://localhost:3000/api/items/4151?range=7d"),
      { params: Promise.resolve({ id: "4151" }) },
    );
    expect(response7d.status).toBe(200);
    expect(String(mockFetch.mock.calls[0][0])).toContain(
      "/api/v1/osrs/timeseries?timestep=1h&id=4151",
    );
    const body7d = await response7d.json();
    expect(body7d.timeframe).toBe("7d");
    expect(body7d.points).toHaveLength(2);

    const responseDefault = await getItemHistory(
      new Request("http://localhost:3000/api/items/4151"),
      { params: Promise.resolve({ id: "4151" }) },
    );
    expect(responseDefault.status).toBe(200);
    expect(String(mockFetch.mock.calls[1][0])).toContain(
      "/api/v1/osrs/timeseries?timestep=5m&id=4151",
    );
    const bodyDefault = await responseDefault.json();
    expect(bodyDefault.timeframe).toBe("6h");
    expect(bodyDefault.points).toHaveLength(2);
  });
});

describe("GET /api/items/lookup", () => {
  beforeEach(() => {
    clearOsrsMarketCache();
    vi.clearAllMocks();
    vi.mocked(db.$transaction).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns empty matches for queries shorter than 2 characters", async () => {
    const response = await lookupItems(new Request("http://localhost:3000/api/items/lookup?q=a"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.matches).toEqual([]);
  });

  it("diagnoses excluded items from the cached raw market payload", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/mapping")) {
        return new Response(
          JSON.stringify([
            { id: 20997, name: "Twisted bow", members: true, limit: 8, icon: "Twisted bow.png" },
          ]),
          { status: 200 },
        );
      }
      if (url.endsWith("/latest")) {
        return new Response(
          JSON.stringify({
            data: {
              "20997": {
                low: 1_600_000_000,
                lowTime: nowSec - 60,
                high: 1_602_000_000,
                highTime: nowSec - 60,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/1h") || url.endsWith("/24h")) {
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", mockFetch);

    // First lookup hydrates cache; second lookup reuses rawMarket with 0 extra fetches
    const first = await lookupItems(
      new Request("http://localhost:3000/api/items/lookup?q=twisted"),
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.matches).toHaveLength(1);
    expect(firstBody.matches[0].name).toBe("Twisted bow");
    expect(firstBody.matches[0].reason).toContain("Negative margin");

    const second = await lookupItems(
      new Request("http://localhost:3000/api/items/lookup?q=bow"),
    );
    expect(second.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });
});
