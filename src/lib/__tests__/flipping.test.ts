import { describe, expect, it } from "vitest";
import {
  calculateGeTax,
  computeRiskScore,
  evaluateDatabaseFallback,
  evaluateMarketOpportunities,
  filterOpportunities,
  getBudgetAdjustedMetrics,
  MAX_GE_TAX,
  sortOpportunities,
  type WikiLatestEntry,
  type WikiMappingItem,
  type WikiWindowEntry,
} from "@/lib/flipping";

const NOW_MS = 1_750_000_000_000;
const NOW_SEC = Math.floor(NOW_MS / 1000);

describe("calculateGeTax", () => {
  it("applies 2% floored tax for standard items", () => {
    expect(calculateGeTax(100)).toBe(2);
    expect(calculateGeTax(1_000)).toBe(20);
    expect(calculateGeTax(149)).toBe(2); // 2.98 -> floor 2
    expect(calculateGeTax(2_435_000, 4151)).toBe(48_700);
  });

  it("returns 0 for items under 50 gp or invalid values", () => {
    expect(calculateGeTax(49)).toBe(0);
    expect(calculateGeTax(50)).toBe(1);
    expect(calculateGeTax(0)).toBe(0);
    expect(calculateGeTax(-500)).toBe(0);
    expect(calculateGeTax(Number.NaN)).toBe(0);
  });

  it("caps tax at 5,000,000 gp for high-value items (>= 250M gp)", () => {
    expect(calculateGeTax(250_000_000)).toBe(MAX_GE_TAX);
    expect(calculateGeTax(1_600_000_000)).toBe(MAX_GE_TAX);
  });

  it("exempts Old school bonds from GE tax", () => {
    expect(calculateGeTax(14_000_000, 13190)).toBe(0);
  });
});

describe("evaluateMarketOpportunities", () => {
  const mapping: WikiMappingItem[] = [
    { id: 4151, name: "Abyssal whip", members: true, limit: 70 },
    { id: 2363, name: "Runite bar", members: false, limit: 10000 },
    { id: 9991, name: "Stale sword", members: true, limit: 70 },
    { id: 9992, name: "Spike relic", members: true, limit: 10 },
    { id: 9993, name: "Low vol gem", members: true, limit: 500 },
    { id: 9994, name: "Loss item", members: true, limit: 70 },
    { id: 9995, name: "One sided ore", members: false, limit: 5000 },
  ];

  const latest: Record<string, WikiLatestEntry> = {
    // Healthy high-value members flip
    "4151": {
      low: 2_000_000,
      lowTime: NOW_SEC - 300,
      high: 2_100_000, // tax 42,000 -> afterTax 2,058,000 -> margin 58,000
      highTime: NOW_SEC - 240,
    },
    // Healthy F2P high-volume flip
    "2363": {
      low: 11_600,
      lowTime: NOW_SEC - 120,
      high: 12_100, // tax 242 -> afterTax 11,858 -> margin 258
      highTime: NOW_SEC - 60,
    },
    // Stale (2 hours old -> fails strict, allowed in risky)
    "9991": {
      low: 100_000,
      lowTime: NOW_SEC - 7200,
      high: 108_000,
      highTime: NOW_SEC - 300,
    },
    // Price spike (+40% above 1h avg -> fails strict, allowed in risky)
    "9992": {
      low: 1_000_000,
      lowTime: NOW_SEC - 180,
      high: 1_400_000,
      highTime: NOW_SEC - 180,
    },
    // Low daily volume (40/day -> fails strict, allowed in risky)
    "9993": {
      low: 50_000,
      lowTime: NOW_SEC - 300,
      high: 55_000,
      highTime: NOW_SEC - 300,
    },
    // Negative margin after 2% tax (excluded completely)
    "9994": {
      low: 100_000,
      lowTime: NOW_SEC - 120,
      high: 101_000, // tax 2,020 -> afterTax 98,980 -> loss
      highTime: NOW_SEC - 120,
    },
    // One-sided flow (daily high 500, low 1 -> fails strict)
    "9995": {
      low: 1_000,
      lowTime: NOW_SEC - 120,
      high: 1_100,
      highTime: NOW_SEC - 120,
    },
  };

  const oneHour: Record<string, WikiWindowEntry> = {
    "4151": { avgHighPrice: 2_095_000, highPriceVolume: 40, avgLowPrice: 2_005_000, lowPriceVolume: 35 },
    "2363": { avgHighPrice: 12_080, highPriceVolume: 600, avgLowPrice: 11_620, lowPriceVolume: 550 },
    "9991": { avgHighPrice: 108_000, highPriceVolume: 10, avgLowPrice: 100_000, lowPriceVolume: 10 },
    "9992": { avgHighPrice: 1_000_000, highPriceVolume: 15, avgLowPrice: 990_000, lowPriceVolume: 15 },
    "9993": { avgHighPrice: 54_800, highPriceVolume: 2, avgLowPrice: 50_100, lowPriceVolume: 2 },
    "9994": { avgHighPrice: 101_000, highPriceVolume: 50, avgLowPrice: 100_000, lowPriceVolume: 50 },
    "9995": { avgHighPrice: 1_090, highPriceVolume: 20, avgLowPrice: 1_000, lowPriceVolume: 1 },
  };

  const twentyFourHour: Record<string, WikiWindowEntry> = {
    "4151": { avgHighPrice: 2_090_000, highPriceVolume: 900, avgLowPrice: 2_000_000, lowPriceVolume: 840 },
    "2363": { avgHighPrice: 12_050, highPriceVolume: 15_000, avgLowPrice: 11_600, lowPriceVolume: 15_000 },
    "9991": { avgHighPrice: 107_000, highPriceVolume: 200, avgLowPrice: 100_000, lowPriceVolume: 200 },
    "9992": { avgHighPrice: 1_020_000, highPriceVolume: 200, avgLowPrice: 990_000, lowPriceVolume: 200 },
    "9993": { avgHighPrice: 54_500, highPriceVolume: 20, avgLowPrice: 50_000, lowPriceVolume: 20 },
    "9994": { avgHighPrice: 101_000, highPriceVolume: 1_000, avgLowPrice: 100_000, lowPriceVolume: 1_000 },
    "9995": { avgHighPrice: 1_090, highPriceVolume: 500, avgLowPrice: 1_000, lowPriceVolume: 1 },
  };

  it("excludes negative post-tax flips and flags stale, spiky, low-vol, and one-sided items", () => {
    const results = evaluateMarketOpportunities({
      mapping,
      latest,
      oneHour,
      twentyFourHour,
      nowMs: NOW_MS,
    });

    const byId = new Map(results.map((item) => [item.id, item]));

    // Negative post-tax margin excluded completely
    expect(byId.has(9994)).toBe(false);

    // Healthy items pass strict mode
    const whip = byId.get(4151)!;
    expect(whip.isStrictPass).toBe(true);
    expect(whip.tax).toBe(42_000);
    expect(whip.margin).toBe(58_000);
    // 24h volume = 1740 -> est4hVolume = 290; buyLimit = 70 -> effectiveQty = 70
    expect(whip.effectiveQuantity).toBe(70);
    expect(whip.est4hProfit).toBe(58_000 * 70);

    const bar = byId.get(2363)!;
    expect(bar.isStrictPass).toBe(true);
    expect(bar.members).toBe(false);
    // 24h volume = 30,000 -> est4hVolume = 5,000 < buyLimit 10,000 -> capped at 5,000
    expect(bar.effectiveQuantity).toBe(5_000);
    expect(bar.est4hProfit).toBe(258 * 5_000);

    // Risky items fail strict checks with explicit flags
    expect(byId.get(9991)?.isStrictPass).toBe(false);
    expect(byId.get(9991)?.flags).toContain("Stale trade");

    expect(byId.get(9992)?.isStrictPass).toBe(false);
    expect(byId.get(9992)?.flags).toContain("Price spike");

    expect(byId.get(9993)?.isStrictPass).toBe(false);
    expect(byId.get(9993)?.flags).toContain("Low volume");

    expect(byId.get(9995)?.isStrictPass).toBe(false);
    expect(byId.get(9995)?.flags).toContain("One-sided flow");
  });

  it("caps 4h profit realistically when a cash budget is set", () => {
    const results = evaluateMarketOpportunities({
      mapping,
      latest,
      oneHour,
      twentyFourHour,
      nowMs: NOW_MS,
    });
    const whip = results.find((item) => item.id === 4151)!;

    // 10M budget buys at most 5 whips at 2M each
    const capped = getBudgetAdjustedMetrics(whip, 10_000_000);
    expect(capped.quantity).toBe(5);
    expect(capped.profit).toBe(5 * 58_000);
    expect(capped.capitalRequired).toBe(10_000_000);
  });

  it("filters by membership, budget, search query, and strict toggle", () => {
    const results = evaluateMarketOpportunities({
      mapping,
      latest,
      oneHour,
      twentyFourHour,
      nowMs: NOW_MS,
    });

    const strictOnly = filterOpportunities(results, {
      query: "",
      membership: "all",
      maxBudgetGp: null,
      includeRisky: false,
    });
    expect(strictOnly.map((i) => i.id).sort()).toEqual([2363, 4151]);

    const f2pOnly = filterOpportunities(results, {
      query: "",
      membership: "f2p",
      maxBudgetGp: null,
      includeRisky: false,
    });
    expect(f2pOnly.map((i) => i.id)).toEqual([2363]);

    const budgetFiltered = filterOpportunities(results, {
      query: "",
      membership: "all",
      maxBudgetGp: 500_000,
      includeRisky: false,
    });
    expect(budgetFiltered.map((i) => i.id)).toEqual([2363]);

    const searched = filterOpportunities(results, {
      query: "whip",
      membership: "all",
      maxBudgetGp: null,
      includeRisky: false,
    });
    expect(searched.map((i) => i.id)).toEqual([4151]);
  });

  it("sorts accurately by profit, ROI, volume, and risk", () => {
    const results = evaluateMarketOpportunities({
      mapping,
      latest,
      oneHour,
      twentyFourHour,
      nowMs: NOW_MS,
    });
    const strict = results.filter((i) => i.isStrictPass);

    expect(sortOpportunities(strict, "profit", null)[0].id).toBe(4151);
    // With a 10M budget, Runite bar (~862 bars * 258 = 222k) vs Whip (5 * 58k = 290k) -> whip still leads
    // With a 3M budget, Runite bar (258 * 258 = 66.5k) vs Whip (1 * 58k = 58k) -> bar leads!
    expect(sortOpportunities(strict, "profit", 3_000_000)[0].id).toBe(2363);
    expect(sortOpportunities(strict, "volume", null)[0].id).toBe(2363);
    expect(sortOpportunities(strict, "roi", null)[0].id).toBe(4151);
    expect(sortOpportunities(strict, "risk", null)[0].id).toBe(2363);
  });
});

describe("computeRiskScore", () => {
  it("assigns low risk to liquid, stable, fresh items and high risk to volatile thin items", () => {
    const safe = computeRiskScore({
      dailyVolume: 25_000,
      priceDeviation: 0.01,
      lastTradeAgeMinutes: 2,
      roi: 1.5,
      isOneSided: false,
      missingBaseline: false,
    });
    expect(safe.riskLevel).toBe("low");
    expect(safe.riskScore).toBeLessThanOrEqual(20);

    const risky = computeRiskScore({
      dailyVolume: 25,
      priceDeviation: 0.25,
      lastTradeAgeMinutes: 90,
      roi: 25,
      isOneSided: true,
      missingBaseline: false,
    });
    expect(risky.riskLevel).toBe("high");
    expect(risky.riskScore).toBeGreaterThan(70);
  });
});

describe("evaluateDatabaseFallback", () => {
  it("computes consistent post-tax margins and 4h profit from SQLite rows", () => {
    const fallback = evaluateDatabaseFallback([
      {
        id: 2363,
        name: "Runite bar",
        buyPrice: 11_600,
        sellPrice: 12_100,
        volume: 12_870,
        buyLimit: 10_000,
        members: false,
        updatedAt: new Date(NOW_MS),
      },
    ]);

    expect(fallback).toHaveLength(1);
    expect(fallback[0].tax).toBe(242);
    expect(fallback[0].margin).toBe(258);
    expect(fallback[0].buyLimit).toBe(10_000);
    expect(fallback[0].members).toBe(false);
    expect(fallback[0].flags).toContain("Cached snapshot");
  });
});
