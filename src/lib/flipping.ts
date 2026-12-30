export type RiskLevel = "low" | "medium" | "high";
export type SortOption = "profit" | "roi" | "volume" | "risk";
export type MembershipFilter = "all" | "members" | "f2p";
export type Timeframe = "6h" | "24h" | "7d";

export type WikiMappingItem = {
  id: number;
  name: string;
  members?: boolean;
  limit?: number;
  lowalch?: number;
  highalch?: number;
  value?: number;
  icon?: string;
};

export type WikiLatestEntry = {
  high: number | null;
  highTime: number | null;
  low: number | null;
  lowTime: number | null;
};

export type WikiWindowEntry = {
  avgHighPrice: number | null;
  highPriceVolume: number;
  avgLowPrice: number | null;
  lowPriceVolume: number;
};

export type PricePoint = {
  timestamp: number;
  avgHighPrice: number | null;
  avgLowPrice: number | null;
  highPriceVolume?: number;
  lowPriceVolume?: number;
};

export type FlipOpportunity = {
  id: number;
  name: string;
  members: boolean;
  buyPrice: number;
  sellPrice: number;
  tax: number;
  afterTaxSell: number;
  margin: number;
  roi: number;
  buyLimit: number;
  volume: number;
  hourlyVolume: number;
  est4hVolume: number;
  effectiveQuantity: number;
  est4hProfit: number;
  priceDeviation: number;
  lastTradeAgeMinutes: number;
  riskScore: number;
  riskLevel: RiskLevel;
  isStrictPass: boolean;
  flags: string[];
  updatedAt: string;
};

export type MarketResponse = {
  items: FlipOpportunity[];
  source: "live" | "database";
  fetchedAt: string;
  totalScanned: number;
};

export type DatabaseFallbackItem = {
  id: number;
  name: string;
  buyPrice: number;
  sellPrice: number;
  volume: number;
  buyLimit: number;
  members: boolean;
  updatedAt: Date;
};

export const GE_TAX_RATE = 0.02;
export const MAX_GE_TAX = 5_000_000;
export const TAX_EXEMPT_ITEM_IDS = new Set<number>([13190]); // Old school bond

export const STRICT_THRESHOLDS = {
  maxAgeMinutes: 60,
  minDailyVolume: 100,
  maxPriceDeviation: 0.2,
  minSideRatio: 0.05,
  minSideVolume: 5,
} as const;

export const RELAXED_THRESHOLDS = {
  maxAgeMinutes: 360,
  minDailyVolume: 10,
  maxPriceDeviation: 0.6,
} as const;

/**
 * Computes exact Old School RuneScape Grand Exchange tax per item:
 * 2% rounded down, capped at 5,000,000 gp per item, 0 gp under 50 gp or for exempt items.
 */
export const calculateGeTax = (sellPrice: number, itemId?: number): number => {
  if (!Number.isFinite(sellPrice) || sellPrice < 50) {
    return 0;
  }

  if (itemId !== undefined && TAX_EXEMPT_ITEM_IDS.has(itemId)) {
    return 0;
  }

  return Math.min(Math.floor(sellPrice * GE_TAX_RATE), MAX_GE_TAX);
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

const computeDeviation = (
  latestHigh: number,
  latestLow: number,
  reference?: WikiWindowEntry,
): number | null => {
  if (!reference) {
    return null;
  }

  const deviations: number[] = [];

  if (reference.avgHighPrice && reference.avgHighPrice > 0) {
    deviations.push(Math.abs(latestHigh - reference.avgHighPrice) / reference.avgHighPrice);
  }

  if (reference.avgLowPrice && reference.avgLowPrice > 0) {
    deviations.push(Math.abs(latestLow - reference.avgLowPrice) / reference.avgLowPrice);
  }

  if (!deviations.length) {
    return null;
  }

  return Math.max(...deviations);
};

export const computeRiskScore = (params: {
  dailyVolume: number;
  priceDeviation: number;
  lastTradeAgeMinutes: number;
  roi: number;
  isOneSided: boolean;
  missingBaseline: boolean;
}): { riskScore: number; riskLevel: RiskLevel } => {
  const {
    dailyVolume,
    priceDeviation,
    lastTradeAgeMinutes,
    roi,
    isOneSided,
    missingBaseline,
  } = params;

  // 1. Liquidity score (0-40): 10,000+ daily volume -> 0 risk; <= 10 -> ~30-40 risk
  const logVol = Math.log10(Math.max(dailyVolume, 1));
  const liquidityRisk = clamp(((4 - logVol) / 3) * 40, 0, 40);

  // 2. Price stability score (0-35): 0% deviation -> 0 risk; 20%+ -> 35 risk
  const stabilityRisk = missingBaseline
    ? 28
    : clamp((priceDeviation / 0.2) * 35, 0, 35);

  // 3. Trade freshness score (0-15): <= 5m -> 0 risk; >= 60m -> 15 risk
  const ageRisk = clamp(((lastTradeAgeMinutes - 5) / 55) * 15, 0, 15);

  // 4. Spread / balance penalty (0-10)
  const roiPenalty = roi > 12 ? clamp(((roi - 12) / 18) * 6, 0, 6) : 0;
  const sidePenalty = isOneSided ? 4 : 0;

  const riskScore = Math.round(
    clamp(liquidityRisk + stabilityRisk + ageRisk + roiPenalty + sidePenalty, 0, 100),
  );

  const riskLevel: RiskLevel =
    riskScore <= 30 ? "low" : riskScore <= 60 ? "medium" : "high";

  return { riskScore, riskLevel };
};

export const getBudgetAdjustedMetrics = (
  item: Pick<FlipOpportunity, "buyPrice" | "margin" | "effectiveQuantity" | "est4hProfit">,
  maxBudgetGp: number | null,
): { quantity: number; profit: number; capitalRequired: number } => {
  if (!maxBudgetGp || maxBudgetGp <= 0) {
    return {
      quantity: item.effectiveQuantity,
      profit: item.est4hProfit,
      capitalRequired: item.buyPrice * item.effectiveQuantity,
    };
  }

  const affordableUnits = item.buyPrice > 0 ? Math.floor(maxBudgetGp / item.buyPrice) : 0;
  const quantity = Math.min(item.effectiveQuantity, affordableUnits);
  return {
    quantity,
    profit: item.margin * quantity,
    capitalRequired: item.buyPrice * quantity,
  };
};

export const evaluateMarketOpportunities = (input: {
  mapping: WikiMappingItem[];
  latest: Record<string, WikiLatestEntry>;
  oneHour: Record<string, WikiWindowEntry>;
  twentyFourHour: Record<string, WikiWindowEntry>;
  nowMs?: number;
}): FlipOpportunity[] => {
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const opportunities: FlipOpportunity[] = [];

  for (const meta of input.mapping) {
    const key = String(meta.id);
    const live = input.latest[key];
    if (!live || live.high === null || live.low === null) {
      continue;
    }

    const buyPrice = live.low;
    const sellPrice = live.high;
    if (buyPrice <= 0 || sellPrice <= buyPrice) {
      continue;
    }

    const tax = calculateGeTax(sellPrice, meta.id);
    const afterTaxSell = sellPrice - tax;
    const margin = afterTaxSell - buyPrice;
    if (margin <= 0) {
      continue;
    }

    const highTime = live.highTime ?? 0;
    const lowTime = live.lowTime ?? 0;
    if (highTime <= 0 || lowTime <= 0) {
      continue;
    }

    const oldestTradeSec = Math.min(highTime, lowTime);
    const newestTradeSec = Math.max(highTime, lowTime);
    const lastTradeAgeMinutes = Math.max(0, Math.round((nowSec - oldestTradeSec) / 60));

    if (lastTradeAgeMinutes > RELAXED_THRESHOLDS.maxAgeMinutes) {
      continue;
    }

    const hourly = input.oneHour[key];
    const daily = input.twentyFourHour[key];

    const hourlyHighVol = hourly?.highPriceVolume ?? 0;
    const hourlyLowVol = hourly?.lowPriceVolume ?? 0;
    const hourlyVolume = hourlyHighVol + hourlyLowVol;

    const dailyHighVol = daily?.highPriceVolume ?? 0;
    const dailyLowVol = daily?.lowPriceVolume ?? 0;
    const volume = dailyHighVol + dailyLowVol || hourlyVolume * 24;

    if (volume < RELAXED_THRESHOLDS.minDailyVolume) {
      continue;
    }

    const hourlyDeviation = computeDeviation(sellPrice, buyPrice, hourly);
    const dailyDeviation = computeDeviation(sellPrice, buyPrice, daily);
    const rawDeviation = hourlyDeviation ?? dailyDeviation;
    const missingBaseline = rawDeviation === null;
    const priceDeviation = rawDeviation ?? 0.35;

    if (priceDeviation > RELAXED_THRESHOLDS.maxPriceDeviation) {
      continue;
    }

    const minRequiredSide = Math.max(
      STRICT_THRESHOLDS.minSideVolume,
      Math.floor(volume * STRICT_THRESHOLDS.minSideRatio),
    );
    const isOneSided =
      daily !== undefined
        ? Math.min(dailyHighVol, dailyLowVol) < minRequiredSide
        : Math.min(hourlyHighVol, hourlyLowVol) < 1;

    const buyLimit = meta.limit && meta.limit > 0 ? meta.limit : 0;
    const est4hVolume = Math.max(1, Math.floor(volume / 6));
    const effectiveQuantity = buyLimit > 0 ? Math.min(buyLimit, est4hVolume) : est4hVolume;
    const est4hProfit = margin * effectiveQuantity;
    const roi = (margin / buyPrice) * 100;

    const flags: string[] = [];
    if (lastTradeAgeMinutes > STRICT_THRESHOLDS.maxAgeMinutes) {
      flags.push("Stale trade");
    }
    if (volume < STRICT_THRESHOLDS.minDailyVolume) {
      flags.push("Low volume");
    }
    if (missingBaseline) {
      flags.push("No 1h baseline");
    } else if (priceDeviation > STRICT_THRESHOLDS.maxPriceDeviation) {
      flags.push("Price spike");
    }
    if (isOneSided) {
      flags.push("One-sided flow");
    }
    if (buyLimit === 0) {
      flags.push("Unknown limit");
    }

    const isStrictPass =
      lastTradeAgeMinutes <= STRICT_THRESHOLDS.maxAgeMinutes &&
      volume >= STRICT_THRESHOLDS.minDailyVolume &&
      !missingBaseline &&
      priceDeviation <= STRICT_THRESHOLDS.maxPriceDeviation &&
      !isOneSided;

    const { riskScore, riskLevel } = computeRiskScore({
      dailyVolume: volume,
      priceDeviation,
      lastTradeAgeMinutes,
      roi,
      isOneSided,
      missingBaseline,
    });

    opportunities.push({
      id: meta.id,
      name: meta.name,
      members: meta.members ?? true,
      buyPrice,
      sellPrice,
      tax,
      afterTaxSell,
      margin,
      roi,
      buyLimit,
      volume,
      hourlyVolume,
      est4hVolume,
      effectiveQuantity,
      est4hProfit,
      priceDeviation,
      lastTradeAgeMinutes,
      riskScore,
      riskLevel,
      isStrictPass,
      flags,
      updatedAt: new Date(newestTradeSec * 1000).toISOString(),
    });
  }

  return sortOpportunities(opportunities, "profit", null);
};

export const evaluateDatabaseFallback = (
  rows: DatabaseFallbackItem[],
): FlipOpportunity[] => {
  const opportunities = rows.map((row) => {
    const tax = calculateGeTax(row.sellPrice, row.id);
    const afterTaxSell = row.sellPrice - tax;
    const margin = afterTaxSell - row.buyPrice;
    const roi = row.buyPrice > 0 ? (margin / row.buyPrice) * 100 : 0;
    const buyLimit = row.buyLimit > 0 ? row.buyLimit : 0;
    const est4hVolume = Math.max(1, Math.floor(row.volume / 6));
    const effectiveQuantity = buyLimit > 0 ? Math.min(buyLimit, est4hVolume) : est4hVolume;
    const est4hProfit = margin * effectiveQuantity;

    const { riskScore, riskLevel } = computeRiskScore({
      dailyVolume: row.volume,
      priceDeviation: 0.05,
      lastTradeAgeMinutes: 60,
      roi: Math.max(0, roi),
      isOneSided: false,
      missingBaseline: false,
    });

    return {
      id: row.id,
      name: row.name,
      members: row.members,
      buyPrice: row.buyPrice,
      sellPrice: row.sellPrice,
      tax,
      afterTaxSell,
      margin,
      roi,
      buyLimit,
      volume: row.volume,
      hourlyVolume: Math.round(row.volume / 24),
      est4hVolume,
      effectiveQuantity,
      est4hProfit,
      priceDeviation: 0,
      lastTradeAgeMinutes: 0,
      riskScore,
      riskLevel,
      isStrictPass: margin > 0,
      flags: ["Cached snapshot"],
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  return sortOpportunities(opportunities, "profit", null);
};

export const filterOpportunities = (
  items: FlipOpportunity[],
  options: {
    query: string;
    membership: MembershipFilter;
    maxBudgetGp: number | null;
    includeRisky: boolean;
  },
): FlipOpportunity[] => {
  const normalizedQuery = options.query.trim().toLowerCase();

  return items.filter((item) => {
    if (!options.includeRisky && !item.isStrictPass) {
      return false;
    }

    if (options.membership === "members" && !item.members) {
      return false;
    }

    if (options.membership === "f2p" && item.members) {
      return false;
    }

    if (options.maxBudgetGp && options.maxBudgetGp > 0 && item.buyPrice > options.maxBudgetGp) {
      return false;
    }

    if (normalizedQuery && !item.name.toLowerCase().includes(normalizedQuery)) {
      return false;
    }

    return true;
  });
};

export const sortOpportunities = (
  items: FlipOpportunity[],
  sortBy: SortOption,
  maxBudgetGp: number | null,
): FlipOpportunity[] => {
  return [...items].sort((a, b) => {
    const aProfit = getBudgetAdjustedMetrics(a, maxBudgetGp).profit;
    const bProfit = getBudgetAdjustedMetrics(b, maxBudgetGp).profit;

    switch (sortBy) {
      case "roi":
        return b.roi - a.roi || bProfit - aProfit;
      case "volume":
        return b.volume - a.volume || bProfit - aProfit;
      case "risk":
        return a.riskScore - b.riskScore || bProfit - aProfit;
      case "profit":
      default:
        return bProfit - aProfit || a.riskScore - b.riskScore || b.volume - a.volume;
    }
  });
};
