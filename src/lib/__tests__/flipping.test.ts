import { describe, expect, it } from "vitest";
import {
  calculateConversionFee,
  calculateGeTax,
  computeRiskScore,
  diagnoseExcludedItems,
  evaluateDatabaseFallback,
  evaluateMarketOpportunities,
  filterOpportunities,
  getBudgetAdjustedMetrics,
  getOsrsWikiIconUrl,
  MAX_GE_TAX,
  OLD_SCHOOL_BOND_ID,
  ROI_SORT_MIN_PROFIT_GP,
  sortOpportunities,
  STRICT_THRESHOLDS,
  UNKNOWN_LIMIT_CAP,
  type FlipOpportunity,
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
    expect(calculateGeTax(14_000_000, OLD_SCHOOL_BOND_ID)).toBe(0);
  });
});

describe("calculateConversionFee", () => {
  it("applies 10% floored conversion fee to Old school bonds only", () => {
    expect(calculateConversionFee(14_000_000, OLD_SCHOOL_BOND_ID)).toBe(1_400_000);
    expect(calculateConversionFee(14_000_009, OLD_SCHOOL_BOND_ID)).toBe(1_400_000);
    expect(calculateConversionFee(14_000_000, 4151)).toBe(0);
    expect(calculateConversionFee(14_000_000)).toBe(0);
    expect(calculateConversionFee(0, OLD_SCHOOL_BOND_ID)).toBe(0);
    expect(calculateConversionFee(-100, OLD_SCHOOL_BOND_ID)).toBe(0);
    expect(calculateConversionFee(Number.NaN, OLD_SCHOOL_BOND_ID)).toBe(0);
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
    // completedDailyFlips = min(900, 840) = 840 -> est4hVolume = 140; buyLimit = 70 -> effectiveQty = 70
    expect(whip.est4hVolume).toBe(140);
    expect(whip.effectiveQuantity).toBe(70);
    expect(whip.est4hProfit).toBe(58_000 * 70);

    const bar = byId.get(2363)!;
    expect(bar.isStrictPass).toBe(true);
    expect(bar.members).toBe(false);
    // 24h volume = 30,000; completedDailyFlips = min(15,000, 15,000) = 15,000 -> est4hVolume = 2,500
    expect(bar.volume).toBe(30_000);
    expect(bar.est4hVolume).toBe(2_500);
    expect(bar.effectiveQuantity).toBe(2_500);
    expect(bar.est4hProfit).toBe(258 * 2_500);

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

  it("caps unknown buyLimit items at UNKNOWN_LIMIT_CAP, penalizes risk, and fails strict mode", () => {
    const baseMeta: WikiMappingItem[] = [
      { id: 30750, name: "Oathplate helm", members: true },
      { id: 30751, name: "Known limit helm", members: true, limit: 70 },
    ];
    const sharedLatest: WikiLatestEntry = {
      low: 72_500_000,
      lowTime: NOW_SEC - 120,
      high: 74_700_000,
      highTime: NOW_SEC - 120,
    };
    const sharedWindow: WikiWindowEntry = {
      avgHighPrice: 74_650_000,
      highPriceVolume: 600,
      avgLowPrice: 72_550_000,
      lowPriceVolume: 600,
    };

    const results = evaluateMarketOpportunities({
      mapping: baseMeta,
      latest: { "30750": sharedLatest, "30751": sharedLatest },
      oneHour: { "30750": sharedWindow, "30751": sharedWindow },
      twentyFourHour: { "30750": sharedWindow, "30751": sharedWindow },
      nowMs: NOW_MS,
    });

    const unknown = results.find((item) => item.id === 30750)!;
    const known = results.find((item) => item.id === 30751)!;

    expect(unknown.buyLimit).toBe(0);
    expect(unknown.isStrictPass).toBe(false);
    expect(unknown.flags).toContain("Unknown limit");
    expect(unknown.est4hVolume).toBe(100);
    expect(unknown.effectiveQuantity).toBe(UNKNOWN_LIMIT_CAP);
    expect(unknown.est4hProfit).toBe(unknown.margin * UNKNOWN_LIMIT_CAP);
    expect(unknown.riskScore).toBe(known.riskScore + 12);
    expect(known.isStrictPass).toBe(true);
  });

  it("computes est4hVolume from completed two-sided flips rather than combined volume", () => {
    const results = evaluateMarketOpportunities({
      mapping: [
        { id: 5001, name: "Imbalanced daily item", members: true, limit: 1000 },
        { id: 5002, name: "Hourly-only item", members: true, limit: 1000 },
      ],
      latest: {
        "5001": { low: 10_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
        "5002": { low: 10_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
      },
      oneHour: {
        "5001": { avgHighPrice: 10_500, highPriceVolume: 50, avgLowPrice: 10_000, lowPriceVolume: 10 },
        "5002": { avgHighPrice: 10_500, highPriceVolume: 40, avgLowPrice: 10_000, lowPriceVolume: 10 },
      },
      twentyFourHour: {
        "5001": { avgHighPrice: 10_500, highPriceVolume: 1_200, avgLowPrice: 10_000, lowPriceVolume: 120 },
      },
      nowMs: NOW_MS,
    });

    const dailyItem = results.find((item) => item.id === 5001)!;
    expect(dailyItem.volume).toBe(1_320);
    // min(1200, 120) / 6 = 20 (NOT 1320 / 6 = 220)
    expect(dailyItem.est4hVolume).toBe(20);
    expect(dailyItem.effectiveQuantity).toBe(20);

    const hourlyItem = results.find((item) => item.id === 5002)!;
    expect(hourlyItem.volume).toBe(50 * 24);
    // min(40, 10) * 24 / 6 = 40
    expect(hourlyItem.est4hVolume).toBe(40);
    expect(hourlyItem.effectiveQuantity).toBe(40);
  });

  it("enforces strict 25% and relaxed 100% ROI caps for items >= 500 gp while exempting cheap items", () => {
    const results = evaluateMarketOpportunities({
      mapping: [
        { id: 11820, name: "Godsword shard 2", members: true, limit: 11_000 },
        { id: 21117, name: "Opal bracelet", members: true, limit: 10_000 },
        { id: 314, name: "Feather", members: false, limit: 30_000 },
      ],
      latest: {
        // 218.87% ROI at >= 500 gp -> rejected even in relaxed mode
        "11820": { low: 153_668, lowTime: NOW_SEC - 60, high: 500_000, highTime: NOW_SEC - 60 },
        // ~37.2% ROI at >= 500 gp -> fails strict with "Extreme spread", kept in relaxed
        "21117": { low: 1_000, lowTime: NOW_SEC - 60, high: 1_400, highTime: NOW_SEC - 60 },
        // 150% ROI at < 500 gp -> allowed in strict mode
        "314": { low: 20, lowTime: NOW_SEC - 60, high: 50, highTime: NOW_SEC - 60 },
      },
      oneHour: {
        "11820": { avgHighPrice: 495_000, highPriceVolume: 20, avgLowPrice: 155_000, lowPriceVolume: 20 },
        "21117": { avgHighPrice: 1_390, highPriceVolume: 40, avgLowPrice: 1_010, lowPriceVolume: 40 },
        "314": { avgHighPrice: 50, highPriceVolume: 500, avgLowPrice: 20, lowPriceVolume: 500 },
      },
      twentyFourHour: {
        "11820": { avgHighPrice: 490_000, highPriceVolume: 200, avgLowPrice: 155_000, lowPriceVolume: 200 },
        "21117": { avgHighPrice: 1_380, highPriceVolume: 500, avgLowPrice: 1_000, lowPriceVolume: 500 },
        "314": { avgHighPrice: 50, highPriceVolume: 5_000, avgLowPrice: 20, lowPriceVolume: 5_000 },
      },
      nowMs: NOW_MS,
    });

    expect(results.find((item) => item.id === 11820)).toBeUndefined();

    const extreme = results.find((item) => item.id === 21117)!;
    expect(extreme.roi).toBeGreaterThan(STRICT_THRESHOLDS.maxStrictRoi);
    expect(extreme.isStrictPass).toBe(false);
    expect(extreme.flags).toContain("Extreme spread");

    const cheap = results.find((item) => item.id === 314)!;
    expect(cheap.roi).toBeGreaterThan(100);
    expect(cheap.isStrictPass).toBe(true);
    expect(cheap.flags).not.toContain("Extreme spread");
  });

  it("checks both sides independently in computeDeviation and flags 24h fallback or missing baseline", () => {
    const results = evaluateMarketOpportunities({
      mapping: [
        { id: 6001, name: "Partial 1h with low spike", members: true, limit: 100 },
        { id: 6002, name: "Full 24h fallback only", members: true, limit: 100 },
        { id: 6003, name: "No baseline at all", members: true, limit: 100 },
      ],
      latest: {
        // High matches 1h avg; low is 40% below 24h avg (hourly avgLowPrice is null)
        "6001": { low: 6_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
        // Hourly missing completely, daily matches cleanly
        "6002": { low: 10_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
        // Neither hourly nor daily averages present
        "6003": { low: 10_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
      },
      oneHour: {
        "6001": { avgHighPrice: 10_500, highPriceVolume: 20, avgLowPrice: null, lowPriceVolume: 20 },
        "6003": { avgHighPrice: null, highPriceVolume: 20, avgLowPrice: null, lowPriceVolume: 20 },
      },
      twentyFourHour: {
        "6001": { avgHighPrice: 10_500, highPriceVolume: 200, avgLowPrice: 10_000, lowPriceVolume: 200 },
        "6002": { avgHighPrice: 10_450, highPriceVolume: 200, avgLowPrice: 10_050, lowPriceVolume: 200 },
        "6003": { avgHighPrice: null, highPriceVolume: 200, avgLowPrice: null, lowPriceVolume: 200 },
      },
      nowMs: NOW_MS,
    });

    const partial = results.find((item) => item.id === 6001)!;
    expect(partial.priceDeviation).toBeCloseTo(0.4, 5);
    expect(partial.isStrictPass).toBe(false);
    expect(partial.flags).toContain("24h baseline");
    expect(partial.flags).toContain("Price spike");

    const fallback24h = results.find((item) => item.id === 6002)!;
    expect(fallback24h.priceDeviation).toBeLessThan(0.05);
    expect(fallback24h.isStrictPass).toBe(false);
    expect(fallback24h.flags).toContain("24h baseline");

    const missing = results.find((item) => item.id === 6003)!;
    expect(missing.isStrictPass).toBe(false);
    expect(missing.flags).toContain("No 1h baseline");
  });

  it("handles Number.isFinite guards, consistent hourly/daily isOneSided checks, and Bond conversion fee", () => {
    const results = evaluateMarketOpportunities({
      mapping: [
        { id: 7001, name: "NaN price item", members: true, limit: 100 },
        { id: 7002, name: "Infinity time item", members: true, limit: 100 },
        { id: 7003, name: "Hourly one-sided item", members: true, limit: 100 },
        { id: 7004, name: "Zero daily active hourly", members: true, limit: 100 },
        { id: OLD_SCHOOL_BOND_ID, name: "Old school bond", members: false, limit: 100 },
      ],
      latest: {
        "7001": { low: Number.NaN, lowTime: NOW_SEC - 60, high: 10_000, highTime: NOW_SEC - 60 },
        "7002": { low: 10_000, lowTime: Number.POSITIVE_INFINITY, high: 10_500, highTime: NOW_SEC - 60 },
        "7003": { low: 10_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
        "7004": { low: 10_000, lowTime: NOW_SEC - 60, high: 10_500, highTime: NOW_SEC - 60 },
        // Normal 14M -> 14.2M spread is a -1.2M loss after 10% (1.4M) conversion fee
        "13190": { low: 14_000_000, lowTime: NOW_SEC - 60, high: 14_200_000, highTime: NOW_SEC - 60 },
      },
      oneHour: {
        "7001": { avgHighPrice: 10_000, highPriceVolume: 50, avgLowPrice: 9_000, lowPriceVolume: 50 },
        "7002": { avgHighPrice: 10_500, highPriceVolume: 50, avgLowPrice: 10_000, lowPriceVolume: 50 },
        "7003": { avgHighPrice: 10_500, highPriceVolume: 100, avgLowPrice: 10_000, lowPriceVolume: 1 },
        "7004": { avgHighPrice: 10_500, highPriceVolume: 10, avgLowPrice: 10_000, lowPriceVolume: 10 },
        "13190": { avgHighPrice: 14_190_000, highPriceVolume: 100, avgLowPrice: 14_010_000, lowPriceVolume: 100 },
      },
      twentyFourHour: {
        "7004": { avgHighPrice: 10_500, highPriceVolume: 0, avgLowPrice: 10_000, lowPriceVolume: 0 },
        "13190": { avgHighPrice: 14_180_000, highPriceVolume: 1_500, avgLowPrice: 14_000_000, lowPriceVolume: 1_500 },
      },
      nowMs: NOW_MS,
    });

    expect(results.find((item) => item.id === 7001)).toBeUndefined();
    expect(results.find((item) => item.id === 7002)).toBeUndefined();

    // 100:1 hourly ratio must be caught as one-sided when daily is missing
    const hourlyOneSided = results.find((item) => item.id === 7003)!;
    expect(hourlyOneSided.isStrictPass).toBe(false);
    expect(hourlyOneSided.flags).toContain("One-sided flow");

    // Zero daily volume with balanced hourly flow must NOT be marked one-sided
    const zeroDaily = results.find((item) => item.id === 7004)!;
    expect(zeroDaily.flags).not.toContain("One-sided flow");
    expect(zeroDaily.isStrictPass).toBe(true);

    // Bond with 14M -> 14.2M spread is excluded because 10% (1.4M) conversion fee exceeds spread
    expect(results.find((item) => item.id === OLD_SCHOOL_BOND_ID)).toBeUndefined();

    // Bond with >10% spread (14M -> 15.6M) pays 0 GE tax, 1.4M conversion fee, 200k net profit
    const profitableBondResults = evaluateMarketOpportunities({
      mapping: [{ id: OLD_SCHOOL_BOND_ID, name: "Old school bond", members: false, limit: 100 }],
      latest: {
        "13190": { low: 14_000_000, lowTime: NOW_SEC - 60, high: 15_600_000, highTime: NOW_SEC - 60 },
      },
      oneHour: {
        "13190": { avgHighPrice: 15_590_000, highPriceVolume: 100, avgLowPrice: 14_010_000, lowPriceVolume: 100 },
      },
      twentyFourHour: {
        "13190": { avgHighPrice: 15_580_000, highPriceVolume: 1_500, avgLowPrice: 14_000_000, lowPriceVolume: 1_500 },
      },
      nowMs: NOW_MS,
    });
    const bond = profitableBondResults.find((item) => item.id === OLD_SCHOOL_BOND_ID)!;
    expect(bond.tax).toBe(0);
    expect(bond.conversionFee).toBe(1_400_000);
    expect(bond.margin).toBe(200_000);
    expect(bond.roi).toBeCloseTo((200_000 / 15_400_000) * 100, 5);
    expect(bond.isStrictPass).toBe(true);

    // Capital and budget filter must include the upfront 10% bond conversion fee (15.4M/bond)
    const bondBudget = getBudgetAdjustedMetrics(bond, 20_000_000);
    expect(bondBudget.quantity).toBe(1);
    expect(bondBudget.capitalRequired).toBe(15_400_000);
    expect(
      filterOpportunities([bond], {
        query: "",
        membership: "all",
        maxBudgetGp: 15_000_000,
        includeRisky: false,
      }),
    ).toEqual([]);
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

  it("scores missingBaseline at full 35 stability risk (never safer than a 17% deviation) and adds +12 for unknownLimit", () => {
    const dev17 = computeRiskScore({
      dailyVolume: 10_000,
      priceDeviation: 0.17,
      lastTradeAgeMinutes: 5,
      roi: 2,
      isOneSided: false,
      missingBaseline: false,
    });
    const missing = computeRiskScore({
      dailyVolume: 10_000,
      priceDeviation: 0.17,
      lastTradeAgeMinutes: 5,
      roi: 2,
      isOneSided: false,
      missingBaseline: true,
    });
    expect(missing.riskScore).toBe(35);
    expect(missing.riskScore).toBeGreaterThan(dev17.riskScore);

    const withUnknownLimit = computeRiskScore({
      dailyVolume: 10_000,
      priceDeviation: 0.04,
      lastTradeAgeMinutes: 5,
      roi: 2,
      isOneSided: false,
      missingBaseline: false,
      unknownLimit: true,
    });
    const withKnownLimit = computeRiskScore({
      dailyVolume: 10_000,
      priceDeviation: 0.04,
      lastTradeAgeMinutes: 5,
      roi: 2,
      isOneSided: false,
      missingBaseline: false,
      unknownLimit: false,
    });
    expect(withUnknownLimit.riskScore).toBe(withKnownLimit.riskScore + 12);
  });
});

describe("evaluateDatabaseFallback", () => {
  it("computes consistent post-tax margins, two-sided 4h volume (/12), and real snapshot age", () => {
    const freshAgeMs = 10 * 60_000; // 10 min ago
    const staleAgeMs = 120 * 60_000; // 2 hours ago

    const fallback = evaluateDatabaseFallback(
      [
        {
          id: 2363,
          name: "Runite bar",
          buyPrice: 11_600,
          sellPrice: 12_100,
          volume: 12_870,
          buyLimit: 10_000,
          members: false,
          updatedAt: new Date(NOW_MS - freshAgeMs),
        },
        {
          id: 2364,
          name: "Stale Runite bar",
          buyPrice: 11_600,
          sellPrice: 12_100,
          volume: 12_870,
          buyLimit: 10_000,
          members: false,
          updatedAt: new Date(NOW_MS - staleAgeMs),
        },
        // Negative post-tax margin (must be filtered out)
        {
          id: 4151,
          name: "Loss whip",
          buyPrice: 2_400_000,
          sellPrice: 2_435_000,
          volume: 1_842,
          buyLimit: 70,
          members: true,
          updatedAt: new Date(NOW_MS),
        },
        // Inverted prices (must be filtered out)
        {
          id: 4152,
          name: "Inverted item",
          buyPrice: 50_000,
          sellPrice: 40_000,
          volume: 500,
          buyLimit: 70,
          members: true,
          updatedAt: new Date(NOW_MS),
        },
        // Unknown buy limit (capped at UNKNOWN_LIMIT_CAP and fails strict)
        {
          id: 4153,
          name: "Unknown limit fallback",
          buyPrice: 10_000,
          sellPrice: 10_600,
          volume: 1_200,
          buyLimit: 0,
          members: true,
          updatedAt: new Date(NOW_MS - freshAgeMs),
        },
        // Old school bond with <10% spread (filtered out as loss after conversion fee)
        {
          id: OLD_SCHOOL_BOND_ID,
          name: "Old school bond",
          buyPrice: 14_000_000,
          sellPrice: 14_200_000,
          volume: 3_000,
          buyLimit: 100,
          members: false,
          updatedAt: new Date(NOW_MS - freshAgeMs),
        },
      ],
      NOW_MS,
    );

    expect(fallback.map((item) => item.id).sort((a, b) => a - b)).toEqual([2363, 2364, 4153]);

    const fresh = fallback.find((item) => item.id === 2363)!;
    const stale = fallback.find((item) => item.id === 2364)!;
    const unknown = fallback.find((item) => item.id === 4153)!;

    expect(fresh.tax).toBe(242);
    expect(fresh.margin).toBe(258);
    expect(fresh.est4hVolume).toBe(Math.floor(12_870 / 12));
    expect(fresh.effectiveQuantity).toBe(Math.floor(12_870 / 12));
    expect(fresh.lastTradeAgeMinutes).toBe(10);
    expect(fresh.flags).toContain("Cached snapshot");
    expect(fresh.isStrictPass).toBe(true);

    expect(stale.lastTradeAgeMinutes).toBe(120);
    expect(stale.riskScore).toBeGreaterThan(fresh.riskScore);

    expect(unknown.effectiveQuantity).toBe(UNKNOWN_LIMIT_CAP);
    expect(unknown.isStrictPass).toBe(false);
    expect(unknown.flags).toContain("Unknown limit");
  });
});

describe("UX upgrades: icon URLs, smart sorting, and excluded-item diagnosis", () => {
  const makeOpportunity = (overrides: Partial<FlipOpportunity>): FlipOpportunity => ({
    id: 1,
    name: "Test item",
    members: true,
    buyPrice: 1_000,
    sellPrice: 1_100,
    conversionFee: 0,
    tax: 22,
    afterTaxSell: 1_078,
    margin: 78,
    roi: 7.8,
    buyLimit: 100,
    volume: 10_000,
    hourlyVolume: 400,
    est4hVolume: 500,
    effectiveQuantity: 100,
    est4hProfit: 7_800,
    priceDeviation: 0.01,
    lastTradeAgeMinutes: 2,
    riskScore: 10,
    riskLevel: "low",
    isStrictPass: true,
    flags: [],
    updatedAt: new Date(NOW_MS).toISOString(),
    ...overrides,
  });

  it("builds safe OSRS Wiki sprite URLs", () => {
    expect(getOsrsWikiIconUrl("Abyssal whip.png")).toBe(
      "https://oldschool.runescape.wiki/images/Abyssal_whip.png",
    );
    expect(getOsrsWikiIconUrl("  Dragon boots (g).png  ")).toBe(
      "https://oldschool.runescape.wiki/images/Dragon_boots_(g).png",
    );
    expect(getOsrsWikiIconUrl("")).toBeNull();
    expect(getOsrsWikiIconUrl(undefined)).toBeNull();
  });

  it("prioritizes meaningful flips over <10k dust in Best ROI and buckets Lowest risk by 5-pt tier", () => {
    const dustRobe = makeOpportunity({
      id: 10,
      name: "Desert robe",
      roi: 500,
      est4hProfit: ROI_SORT_MIN_PROFIT_GP - 1,
      buyPrice: 5,
      sellPrice: 260,
    });
    const realFlip = makeOpportunity({
      id: 11,
      name: "Solid flip",
      roi: 4.5,
      est4hProfit: 250_000,
      buyPrice: 50_000,
      sellPrice: 53_500,
    });
    expect(sortOpportunities([dustRobe, realFlip], "roi", null).map((i) => i.id)).toEqual([11, 10]);

    const lowProfitSafe = makeOpportunity({
      id: 20,
      name: "Hardleather body",
      riskScore: 0,
      est4hProfit: 250,
    });
    const highProfitSameBucket = makeOpportunity({
      id: 21,
      name: "Blood rune",
      riskScore: 4, // same 0-4 bucket
      est4hProfit: 75_000,
    });
    const riskierBucket = makeOpportunity({
      id: 22,
      name: "Volatile item",
      riskScore: 11, // bucket 2
      est4hProfit: 500_000,
    });
    expect(
      sortOpportunities([lowProfitSafe, riskierBucket, highProfitSameBucket], "risk", null).map(
        (i) => i.id,
      ),
    ).toEqual([21, 20, 22]);
  });

  it("supports sortable table columns with explicit asc/desc toggling", () => {
    const items = [
      makeOpportunity({ id: 1, name: "Zulrah's scales", buyPrice: 200, sellPrice: 210, margin: 6, buyLimit: 30_000 }),
      makeOpportunity({ id: 2, name: "Abyssal whip", buyPrice: 2_000_000, sellPrice: 2_100_000, margin: 58_000, buyLimit: 70 }),
    ];

    expect(sortOpportunities(items, "name", null, "asc").map((i) => i.id)).toEqual([2, 1]);
    expect(sortOpportunities(items, "name", null, "desc").map((i) => i.id)).toEqual([1, 2]);
    expect(sortOpportunities(items, "buyPrice", null, "asc").map((i) => i.id)).toEqual([1, 2]);
    expect(sortOpportunities(items, "buyPrice", null, "desc").map((i) => i.id)).toEqual([2, 1]);
    expect(sortOpportunities(items, "margin", null, "desc").map((i) => i.id)).toEqual([2, 1]);
    expect(sortOpportunities(items, "buyLimit", null, "desc").map((i) => i.id)).toEqual([1, 2]);
  });

  it("diagnoses why searched items did not qualify in the strict scanner", () => {
    const mapping: WikiMappingItem[] = [
      { id: 20997, name: "Twisted bow", members: true, limit: 8, icon: "Twisted bow.png" },
      { id: 536, name: "Dragon bones", members: true, limit: 7500 },
      { id: 9001, name: "Dragon spear", members: true, limit: 70 },
      { id: 9002, name: "Dragon dagger (p)", members: true, limit: 70 },
    ];
    const latest: Record<string, WikiLatestEntry> = {
      // Negative margin after 5M tax
      "20997": { low: 1_600_000_000, lowTime: NOW_SEC - 60, high: 1_602_000_000, highTime: NOW_SEC - 60 },
      // Inverted spread
      "536": { low: 2_500, lowTime: NOW_SEC - 60, high: 2_450, highTime: NOW_SEC - 60 },
      // Stale (> 6h)
      "9001": { low: 60_000, lowTime: NOW_SEC - 30_000, high: 64_000, highTime: NOW_SEC - 60 },
      // Missing live prices
      "9002": { low: null, lowTime: null, high: null, highTime: null },
    };

    const bowDiag = diagnoseExcludedItems({
      query: "twisted",
      mapping,
      latest,
      oneHour: {},
      twentyFourHour: {},
      nowMs: NOW_MS,
    });
    expect(bowDiag).toHaveLength(1);
    expect(bowDiag[0].name).toBe("Twisted bow");
    expect(bowDiag[0].status).toBe("excluded");
    expect(bowDiag[0].reason).toContain("Negative margin after 5,000,000 gp GE tax");

    const dragonDiag = diagnoseExcludedItems({
      query: "dragon",
      mapping,
      latest,
      oneHour: {},
      twentyFourHour: {},
      nowMs: NOW_MS,
    });
    expect(dragonDiag.find((d) => d.id === 536)?.reason).toBe("Inverted spread (buy >= sell)");
    expect(dragonDiag.find((d) => d.id === 9001)?.reason).toBe("No trade in the last 6 hours");
    expect(dragonDiag.find((d) => d.id === 9002)?.reason).toBe("No live Buy/Sell quotes");

    const bondDiag = diagnoseExcludedItems({
      query: "old school bond",
      mapping: [{ id: OLD_SCHOOL_BOND_ID, name: "Old school bond", members: false, limit: 100 }],
      latest: {
        "13190": {
          low: 14_000_000,
          lowTime: NOW_SEC - 60,
          high: 14_200_000,
          highTime: NOW_SEC - 60,
        },
      },
      oneHour: {},
      twentyFourHour: {},
      nowMs: NOW_MS,
    });
    expect(bondDiag).toHaveLength(1);
    expect(bondDiag[0].conversionFee).toBe(1_400_000);
    expect(bondDiag[0].tax).toBe(0);
    expect(bondDiag[0].margin).toBe(-1_200_000);
    expect(bondDiag[0].status).toBe("excluded");
    expect(bondDiag[0].reason).toBe(
      "Negative margin after 1,400,000 gp 10% bond conversion fee (-1,200,000 gp)",
    );
  });
});
