import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearOsrsMarketCache } from "@/lib/osrs-api";

vi.mock("@/lib/db", () => ({
  db: {
    item: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    $transaction: vi.fn().mockResolvedValue([]),
  },
}));

import { db } from "@/lib/db";
import { GET as getItems } from "@/app/api/items/route";
import { GET as getItemHistory } from "@/app/api/items/[id]/route";

describe("GET /api/items", () => {
  beforeEach(() => {
    clearOsrsMarketCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("scans the live Wiki v1 market and returns ranked opportunities", async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const mockFetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/mapping")) {
        return new Response(
          JSON.stringify([{ id: 4151, name: "Abyssal whip", members: true, limit: 70 }]),
          { status: 200 },
        );
      }
      if (url.endsWith("/latest")) {
        return new Response(
          JSON.stringify({
            data: {
              "4151": {
                low: 2_000_000,
                lowTime: nowSec - 60,
                high: 2_100_000,
                highTime: nowSec - 60,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/1h")) {
        return new Response(
          JSON.stringify({
            data: {
              "4151": {
                avgHighPrice: 2_095_000,
                highPriceVolume: 40,
                avgLowPrice: 2_005_000,
                lowPriceVolume: 40,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/24h")) {
        return new Response(
          JSON.stringify({
            data: {
              "4151": {
                avgHighPrice: 2_090_000,
                highPriceVolume: 800,
                avgLowPrice: 2_000_000,
                lowPriceVolume: 800,
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("Not found", { status: 404 });
    });

    vi.stubGlobal("fetch", mockFetch);

    const response = await getItems(new Request("http://localhost:3000/api/items"));
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.source).toBe("live");
    expect(body.totalScanned).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe(4151);
    expect(body.items[0].margin).toBe(58_000);
    expect(body.items[0].buyLimit).toBe(70);
  });

  it("falls back to SQLite snapshot when the Wiki API fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Upstream unavailable")),
    );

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

    const body = await response.json();
    expect(body.source).toBe("database");
    expect(body.items).toHaveLength(1);
    expect(body.items[0].id).toBe(2363);
    expect(body.items[0].buyLimit).toBe(10_000);
    expect(body.items[0].members).toBe(false);
  });
});

describe("GET /api/items/[id]", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 400 for non-numeric item IDs", async () => {
    const response = await getItemHistory(
      new Request("http://localhost:3000/api/items/abc"),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(response.status).toBe(400);
  });

  it("queries v1 timeseries with timestep matching the requested range", async () => {
    const nowSec = 1_750_000_000;
    const mockFetch = vi.fn().mockResolvedValue(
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

    const response = await getItemHistory(
      new Request("http://localhost:3000/api/items/4151?range=7d"),
      { params: Promise.resolve({ id: "4151" }) },
    );
    expect(response.status).toBe(200);

    const calledUrl = String(mockFetch.mock.calls[0][0]);
    expect(calledUrl).toContain("/api/v1/osrs/timeseries?timestep=1h&id=4151");

    const body = await response.json();
    expect(body.timeframe).toBe("7d");
    // 8-day-old point should be trimmed by 7d lookback
    expect(body.points).toHaveLength(2);
  });
});
