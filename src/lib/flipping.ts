export type RiskLevel = "low" | "medium" | "high";
export type SortOption = "profit" | "roi" | "volume" | "risk";
export type SortDirection = "asc" | "desc";
export type SortColumn =
  | SortOption
  | "buyPrice"
  | "sellPrice"
  | "margin"
  | "buyLimit"
  | "name";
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
  icon?: string;
  buyPrice: number;
  sellPrice: number;
  conversionFee: number;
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

export type ExcludedItemDiagnosis = {
  id: number;
  name: string;
  members: boolean;
  icon?: string;
  buyPrice: number | null;
  sellPrice: number | null;
  conversionFee: number;
  tax: number;
  margin: number | null;
  volume: number;
  buyLimit: number;
  reason: string;
  status: "risky" | "excluded";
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
export const OLD_SCHOOL_BOND_ID = 13190;
export const BOND_CONVERSION_FEE_RATE = 0.1;
export const TAX_EXEMPT_ITEM_IDS = new Set<number>([OLD_SCHOOL_BOND_ID]);
export const UNKNOWN_LIMIT_CAP = 8;
export const ROI_CAP_MIN_BUY_PRICE = 500;
export const ROI_SORT_MIN_PROFIT_GP = 10_000;
export const RISK_BUCKET_SIZE = 5;

export const getOsrsWikiIconUrl = (icon?: string): string | null => {
  if (!icon) return null;
  const trimmed = icon.trim();
  if (!trimmed) return null;
  return `https://oldschool.runescape.wiki/images/${encodeURIComponent(trimmed.replace(/ /g, "_"))}`;
};

export const STRICT_THRESHOLDS = {
  maxAgeMinutes: 60,
  minDailyVolume: 100,
  maxPriceDeviation: 0.2,
  maxStrictRoi: 25,
  minSideRatio: 0.05,
  minSideVolume: 5,
} as const;

export const RELAXED_THRESHOLDS = {
  maxAgeMinutes: 360,
  minDailyVolume: 10,
  maxPriceDeviation: 0.6,
  maxRoi: 100,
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

/**
 * Computes the 10% conversion fee required to make a GE-bought Old school bond
 * tradeable again before reselling it on the Grand Exchange.
 */
export const calculateConversionFee = (buyPrice: number, itemId?: number): number => {
  if (itemId !== OLD_SCHOOL_BOND_ID || !Number.isFinite(buyPrice) || buyPrice <= 0) {
    return 0;
  }

  return Math.floor(buyPrice * BOND_CONVERSION_FEE_RATE);
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

const isPositiveFinite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

type SideBaselineSource = "1h" | "24h" | "none";

const computeSideDeviation = (
  latestPrice: number,
  hourlyAvg: number | null | undefined,
  dailyAvg: number | null | undefined,
): { deviation: number | null; source: SideBaselineSource } => {
  if (isPositiveFinite(hourlyAvg)) {
    return {
      deviation: Math.abs(latestPrice - hourlyAvg) / hourlyAvg,
      source: "1h",
    };
  }

  if (isPositiveFinite(dailyAvg)) {
    return {
      deviation: Math.abs(latestPrice - dailyAvg) / dailyAvg,
      source: "24h",
    };
  }

  return { deviation: null, source: "none" };
};

const computeDeviation = (
  latestHigh: number,
  latestLow: number,
  hourly?: WikiWindowEntry,
  daily?: WikiWindowEntry,
): {
  deviation: number | null;
  usedDailyFallback: boolean;
  missingBaseline: boolean;
} => {
  const highSide = computeSideDeviation(latestHigh, hourly?.avgHighPrice, daily?.avgHighPrice);
  const lowSide = computeSideDeviation(latestLow, hourly?.avgLowPrice, daily?.avgLowPrice);

  const deviations: number[] = [];
  if (highSide.deviation !== null) {
    deviations.push(highSide.deviation);
  }
  if (lowSide.deviation !== null) {
    deviations.push(lowSide.deviation);
  }

  const missingBaseline = highSide.source === "none" || lowSide.source === "none";
  const usedDailyFallback = highSide.source === "24h" || lowSide.source === "24h";

  return {
    deviation: deviations.length ? Math.max(...deviations) : null,
    usedDailyFallback,
    missingBaseline,
  };
};

export const computeRiskScore = (params: {
  dailyVolume: number;
  priceDeviation: number;
  lastTradeAgeMinutes: number;
  roi: number;
  isOneSided: boolean;
  missingBaseline: boolean;
  unknownLimit?: boolean;
}): { riskScore: number; riskLevel: RiskLevel } => {
  const {
    dailyVolume,
    priceDeviation,
    lastTradeAgeMinutes,
    roi,
    isOneSided,
    missingBaseline,
    unknownLimit = false,
  } = params;

  // 1. Liquidity score (0-40): 10,000+ daily volume -> 0 risk; <= 10 -> ~30-40 risk
  const logVol = Math.log10(Math.max(dailyVolume, 1));
  const liquidityRisk = clamp(((4 - logVol) / 3) * 40, 0, 40);

  // 2. Price stability score (0-35): 0% deviation -> 0 risk; 20%+ or missing baseline -> 35 risk
  const stabilityRisk = missingBaseline
    ? 35
    : clamp((priceDeviation / 0.2) * 35, 0, 35);

  // 3. Trade freshness score (0-15): <= 5m -> 0 risk; >= 60m -> 15 risk
  const ageRisk = clamp(((lastTradeAgeMinutes - 5) / 55) * 15, 0, 15);

  // 4. Spread / balance / unknown-limit penalties
  const roiPenalty = roi > 12 ? clamp(((roi - 12) / 18) * 6, 0, 6) : 0;
  const sidePenalty = isOneSided ? 4 : 0;
  const unknownLimitPenalty = unknownLimit ? 12 : 0;

  const riskScore = Math.round(
    clamp(
      liquidityRisk +
        stabilityRisk +
        ageRisk +
        roiPenalty +
        sidePenalty +
        unknownLimitPenalty,
      0,
      100,
    ),
  );

  const riskLevel: RiskLevel =
    riskScore <= 30 ? "low" : riskScore <= 60 ? "medium" : "high";

  return { riskScore, riskLevel };
};

export const getBudgetAdjustedMetrics = (
  item: Pick<FlipOpportunity, "buyPrice" | "margin" | "effectiveQuantity" | "est4hProfit"> & {
    conversionFee?: number;
  },
  maxBudgetGp: number | null,
): { quantity: number; profit: number; capitalRequired: number } => {
  const unitCost = item.buyPrice + (item.conversionFee ?? 0);

  if (!maxBudgetGp || maxBudgetGp <= 0) {
    return {
      quantity: item.effectiveQuantity,
      profit: item.est4hProfit,
      capitalRequired: unitCost * item.effectiveQuantity,
    };
  }

  const affordableUnits = unitCost > 0 ? Math.floor(maxBudgetGp / unitCost) : 0;
  const quantity = Math.min(item.effectiveQuantity, affordableUnits);
  return {
    quantity,
    profit: item.margin * quantity,
    capitalRequired: unitCost * quantity,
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
    if (
      !live ||
      typeof live.high !== "number" ||
      typeof live.low !== "number" ||
      !Number.isFinite(live.high) ||
      !Number.isFinite(live.low)
    ) {
      continue;
    }

    const buyPrice = live.low;
    const sellPrice = live.high;
    if (buyPrice <= 0 || sellPrice <= buyPrice) {
      continue;
    }

    const conversionFee = calculateConversionFee(buyPrice, meta.id);
    const unitCost = buyPrice + conversionFee;
    const tax = calculateGeTax(sellPrice, meta.id);
    const afterTaxSell = sellPrice - tax;
    const margin = afterTaxSell - unitCost;
    if (margin <= 0) {
      continue;
    }

    const roi = (margin / unitCost) * 100;
    if (buyPrice >= ROI_CAP_MIN_BUY_PRICE && roi > RELAXED_THRESHOLDS.maxRoi) {
      continue;
    }

    const highTime = live.highTime;
    const lowTime = live.lowTime;
    if (
      typeof highTime !== "number" ||
      typeof lowTime !== "number" ||
      !Number.isFinite(highTime) ||
      !Number.isFinite(lowTime) ||
      highTime <= 0 ||
      lowTime <= 0
    ) {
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

    const hourlyHighVol = isPositiveFinite(hourly?.highPriceVolume) ? hourly.highPriceVolume : 0;
    const hourlyLowVol = isPositiveFinite(hourly?.lowPriceVolume) ? hourly.lowPriceVolume : 0;
    const hourlyVolume = hourlyHighVol + hourlyLowVol;

    const dailyHighVol = isPositiveFinite(daily?.highPriceVolume) ? daily.highPriceVolume : 0;
    const dailyLowVol = isPositiveFinite(daily?.lowPriceVolume) ? daily.lowPriceVolume : 0;
    const dailyTotal = dailyHighVol + dailyLowVol;
    const volume = dailyTotal > 0 ? dailyTotal : hourlyVolume * 24;

    if (volume < RELAXED_THRESHOLDS.minDailyVolume) {
      continue;
    }

    const {
      deviation: rawDeviation,
      usedDailyFallback,
      missingBaseline,
    } = computeDeviation(sellPrice, buyPrice, hourly, daily);
    const priceDeviation = rawDeviation ?? 0.35;

    if (priceDeviation > RELAXED_THRESHOLDS.maxPriceDeviation) {
      continue;
    }

    const windowHighVol = dailyTotal > 0 ? dailyHighVol : hourlyHighVol;
    const windowLowVol = dailyTotal > 0 ? dailyLowVol : hourlyLowVol;
    const windowTotal = dailyTotal > 0 ? dailyTotal : hourlyVolume;
    const minRequiredSide =
      dailyTotal > 0
        ? Math.max(
            STRICT_THRESHOLDS.minSideVolume,
            Math.floor(windowTotal * STRICT_THRESHOLDS.minSideRatio),
          )
        : Math.max(1, Math.ceil(windowTotal * STRICT_THRESHOLDS.minSideRatio));
    const isOneSided = Math.min(windowHighVol, windowLowVol) < minRequiredSide;

    const buyLimit = isPositiveFinite(meta.limit) ? meta.limit : 0;
    const completedDailyFlips =
      dailyTotal > 0
        ? Math.min(dailyHighVol, dailyLowVol)
        : Math.min(hourlyHighVol, hourlyLowVol) * 24;
    const est4hVolume = Math.max(1, Math.floor(completedDailyFlips / 6));
    const effectiveQuantity =
      buyLimit > 0
        ? Math.min(buyLimit, est4hVolume)
        : Math.min(est4hVolume, UNKNOWN_LIMIT_CAP);
    const est4hProfit = margin * effectiveQuantity;
    const isExtremeSpread =
      buyPrice >= ROI_CAP_MIN_BUY_PRICE && roi > STRICT_THRESHOLDS.maxStrictRoi;

    const flags: string[] = [];
    if (lastTradeAgeMinutes > STRICT_THRESHOLDS.maxAgeMinutes) {
      flags.push("Stale trade");
    }
    if (volume < STRICT_THRESHOLDS.minDailyVolume) {
      flags.push("Low volume");
    }
    if (missingBaseline) {
      flags.push("No 1h baseline");
    } else if (usedDailyFallback) {
      flags.push("24h baseline");
    }
    if (rawDeviation !== null && rawDeviation > STRICT_THRESHOLDS.maxPriceDeviation) {
      flags.push("Price spike");
    }
    if (isExtremeSpread) {
      flags.push("Extreme spread");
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
      !usedDailyFallback &&
      priceDeviation <= STRICT_THRESHOLDS.maxPriceDeviation &&
      !isExtremeSpread &&
      !isOneSided &&
      buyLimit > 0;

    const { riskScore, riskLevel } = computeRiskScore({
      dailyVolume: volume,
      priceDeviation,
      lastTradeAgeMinutes,
      roi,
      isOneSided,
      missingBaseline,
      unknownLimit: buyLimit === 0,
    });

    opportunities.push({
      id: meta.id,
      name: meta.name,
      members: meta.members ?? true,
      icon: meta.icon,
      buyPrice,
      sellPrice,
      conversionFee,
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
  nowMs: number = Date.now(),
): FlipOpportunity[] => {
  const opportunities: FlipOpportunity[] = [];

  for (const row of rows) {
    if (
      typeof row.buyPrice !== "number" ||
      typeof row.sellPrice !== "number" ||
      !Number.isFinite(row.buyPrice) ||
      !Number.isFinite(row.sellPrice) ||
      row.buyPrice <= 0 ||
      row.sellPrice <= row.buyPrice
    ) {
      continue;
    }

    const conversionFee = calculateConversionFee(row.buyPrice, row.id);
    const unitCost = row.buyPrice + conversionFee;
    const tax = calculateGeTax(row.sellPrice, row.id);
    const afterTaxSell = row.sellPrice - tax;
    const margin = afterTaxSell - unitCost;
    if (margin <= 0) {
      continue;
    }

    const roi = (margin / unitCost) * 100;
    const volume = isPositiveFinite(row.volume) ? row.volume : 0;
    const buyLimit = isPositiveFinite(row.buyLimit) ? row.buyLimit : 0;
    const est4hVolume = Math.max(1, Math.floor(volume / 12));
    const effectiveQuantity =
      buyLimit > 0
        ? Math.min(buyLimit, est4hVolume)
        : Math.min(est4hVolume, UNKNOWN_LIMIT_CAP);
    const est4hProfit = margin * effectiveQuantity;

    const updatedAtMs = row.updatedAt.getTime();
    const lastTradeAgeMinutes = Number.isFinite(updatedAtMs)
      ? Math.max(0, Math.round((nowMs - updatedAtMs) / 60_000))
      : STRICT_THRESHOLDS.maxAgeMinutes;

    const { riskScore, riskLevel } = computeRiskScore({
      dailyVolume: volume,
      priceDeviation: 0.05,
      lastTradeAgeMinutes,
      roi,
      isOneSided: false,
      missingBaseline: false,
      unknownLimit: buyLimit === 0,
    });

    const flags = ["Cached snapshot"];
    if (buyLimit === 0) {
      flags.push("Unknown limit");
    }

    opportunities.push({
      id: row.id,
      name: row.name,
      members: row.members,
      buyPrice: row.buyPrice,
      sellPrice: row.sellPrice,
      conversionFee,
      tax,
      afterTaxSell,
      margin,
      roi,
      buyLimit,
      volume,
      hourlyVolume: Math.round(volume / 24),
      est4hVolume,
      effectiveQuantity,
      est4hProfit,
      priceDeviation: 0,
      lastTradeAgeMinutes,
      riskScore,
      riskLevel,
      isStrictPass: buyLimit > 0,
      flags,
      updatedAt: row.updatedAt.toISOString(),
    });
  }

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

    if (
      options.maxBudgetGp &&
      options.maxBudgetGp > 0 &&
      item.buyPrice + (item.conversionFee ?? 0) > options.maxBudgetGp
    ) {
      return false;
    }

    if (normalizedQuery && !item.name.toLowerCase().includes(normalizedQuery)) {
      return false;
    }

    return true;
  });
};

export const getDefaultSortDirection = (sortBy: SortColumn): SortDirection =>
  sortBy === "risk" || sortBy === "name" ? "asc" : "desc";

export const sortOpportunities = (
  items: FlipOpportunity[],
  sortBy: SortColumn,
  maxBudgetGp: number | null,
  direction?: SortDirection,
): FlipOpportunity[] => {
  const effectiveDirection = direction ?? getDefaultSortDirection(sortBy);
  const multiplier = effectiveDirection === "asc" ? 1 : -1;

  return [...items].sort((a, b) => {
    const aProfit = getBudgetAdjustedMetrics(a, maxBudgetGp).profit;
    const bProfit = getBudgetAdjustedMetrics(b, maxBudgetGp).profit;

    switch (sortBy) {
      case "roi": {
        if (effectiveDirection === "desc") {
          const aMeetsFloor = aProfit >= ROI_SORT_MIN_PROFIT_GP ? 1 : 0;
          const bMeetsFloor = bProfit >= ROI_SORT_MIN_PROFIT_GP ? 1 : 0;
          if (aMeetsFloor !== bMeetsFloor) {
            return bMeetsFloor - aMeetsFloor;
          }
        }
        return (a.roi - b.roi) * multiplier || bProfit - aProfit;
      }
      case "volume":
        return (a.volume - b.volume) * multiplier || bProfit - aProfit;
      case "risk": {
        const aBucket = Math.floor(a.riskScore / RISK_BUCKET_SIZE);
        const bBucket = Math.floor(b.riskScore / RISK_BUCKET_SIZE);
        if (aBucket !== bBucket) {
          return (aBucket - bBucket) * multiplier;
        }
        return bProfit - aProfit || a.riskScore - b.riskScore;
      }
      case "buyPrice":
        return (a.buyPrice - b.buyPrice) * multiplier || bProfit - aProfit;
      case "sellPrice":
        return (a.sellPrice - b.sellPrice) * multiplier || bProfit - aProfit;
      case "margin":
        return (a.margin - b.margin) * multiplier || bProfit - aProfit;
      case "buyLimit":
        return (a.buyLimit - b.buyLimit) * multiplier || bProfit - aProfit;
      case "name":
        return a.name.localeCompare(b.name) * multiplier || bProfit - aProfit;
      case "profit":
      default:
        return (aProfit - bProfit) * multiplier || a.riskScore - b.riskScore || b.volume - a.volume;
    }
  });
};

const diagnosisNumberFmt = new Intl.NumberFormat("en-US");

const formatDiagnosisGp = (value: number): string =>
  `${diagnosisNumberFmt.format(Math.round(value))} gp`;

/**
 * Searches the full Wiki mapping for items matching `query` and explains why
 * each item did not appear in the strict opportunities view.
 */
export const diagnoseExcludedItems = (input: {
  query: string;
  mapping: WikiMappingItem[];
  latest: Record<string, WikiLatestEntry>;
  oneHour: Record<string, WikiWindowEntry>;
  twentyFourHour: Record<string, WikiWindowEntry>;
  nowMs?: number;
  limit?: number;
}): ExcludedItemDiagnosis[] => {
  const normalizedQuery = input.query.trim().toLowerCase();
  if (normalizedQuery.length < 2) {
    return [];
  }

  const maxResults = input.limit ?? 5;
  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);

  const candidates = input.mapping
    .filter((meta) => meta.name.toLowerCase().includes(normalizedQuery))
    .sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aExact = aName === normalizedQuery ? 0 : 1;
      const bExact = bName === normalizedQuery ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      const aPrefix = aName.startsWith(normalizedQuery) ? 0 : 1;
      const bPrefix = bName.startsWith(normalizedQuery) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return aName.length - bName.length || aName.localeCompare(bName);
    })
    .slice(0, maxResults);

  return candidates.map((meta) => {
    const key = String(meta.id);
    const live = input.latest[key];
    const hourly = input.oneHour[key];
    const daily = input.twentyFourHour[key];

    const hourlyHighVol = isPositiveFinite(hourly?.highPriceVolume) ? hourly.highPriceVolume : 0;
    const hourlyLowVol = isPositiveFinite(hourly?.lowPriceVolume) ? hourly.lowPriceVolume : 0;
    const dailyHighVol = isPositiveFinite(daily?.highPriceVolume) ? daily.highPriceVolume : 0;
    const dailyLowVol = isPositiveFinite(daily?.lowPriceVolume) ? daily.lowPriceVolume : 0;
    const dailyTotal = dailyHighVol + dailyLowVol;
    const volume = dailyTotal > 0 ? dailyTotal : (hourlyHighVol + hourlyLowVol) * 24;
    const buyLimit = isPositiveFinite(meta.limit) ? meta.limit : 0;
    const members = meta.members ?? true;

    const base: Omit<
      ExcludedItemDiagnosis,
      "buyPrice" | "sellPrice" | "conversionFee" | "tax" | "margin" | "reason" | "status"
    > = {
      id: meta.id,
      name: meta.name,
      members,
      icon: meta.icon,
      volume,
      buyLimit,
    };

    if (
      !live ||
      typeof live.high !== "number" ||
      typeof live.low !== "number" ||
      !Number.isFinite(live.high) ||
      !Number.isFinite(live.low) ||
      live.high <= 0 ||
      live.low <= 0
    ) {
      return {
        ...base,
        buyPrice: null,
        sellPrice: null,
        conversionFee: 0,
        tax: 0,
        margin: null,
        reason: "No live Buy/Sell quotes",
        status: "excluded",
      };
    }

    const buyPrice = live.low;
    const sellPrice = live.high;
    const conversionFee = calculateConversionFee(buyPrice, meta.id);
    const unitCost = buyPrice + conversionFee;
    const tax = calculateGeTax(sellPrice, meta.id);
    const afterTaxSell = sellPrice - tax;
    const margin = afterTaxSell - unitCost;

    if (sellPrice <= buyPrice) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: "Inverted spread (buy >= sell)",
        status: "excluded",
      };
    }

    if (margin <= 0) {
      const sign = margin < 0 ? "-" : "";
      const feeReason =
        conversionFee > 0 && tax === 0
          ? `Negative margin after ${formatDiagnosisGp(conversionFee)} 10% bond conversion fee (${sign}${formatDiagnosisGp(Math.abs(margin))})`
          : `Negative margin after ${formatDiagnosisGp(tax)} GE tax (${sign}${formatDiagnosisGp(Math.abs(margin))})`;
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: feeReason,
        status: "excluded",
      };
    }

    const highTime = live.highTime;
    const lowTime = live.lowTime;
    if (
      typeof highTime !== "number" ||
      typeof lowTime !== "number" ||
      !Number.isFinite(highTime) ||
      !Number.isFinite(lowTime) ||
      highTime <= 0 ||
      lowTime <= 0
    ) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: "No recent trade timestamps",
        status: "excluded",
      };
    }

    const lastTradeAgeMinutes = Math.max(0, Math.round((nowSec - Math.min(highTime, lowTime)) / 60));
    if (lastTradeAgeMinutes > RELAXED_THRESHOLDS.maxAgeMinutes) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: "No trade in the last 6 hours",
        status: "excluded",
      };
    }

    if (volume < RELAXED_THRESHOLDS.minDailyVolume) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: `Very low 24h volume (${diagnosisNumberFmt.format(volume)})`,
        status: "excluded",
      };
    }

    const roi = (margin / unitCost) * 100;
    if (buyPrice >= ROI_CAP_MIN_BUY_PRICE && roi > RELAXED_THRESHOLDS.maxRoi) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: "Extreme >100% spread spike rejected",
        status: "excluded",
      };
    }

    const { deviation: rawDeviation, usedDailyFallback, missingBaseline } = computeDeviation(
      sellPrice,
      buyPrice,
      hourly,
      daily,
    );
    const priceDeviation = rawDeviation ?? 0.35;
    if (priceDeviation > RELAXED_THRESHOLDS.maxPriceDeviation) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: `Sharp price spike vs recent average (${Math.round(priceDeviation * 100)}%)`,
        status: "excluded",
      };
    }

    const windowHighVol = dailyTotal > 0 ? dailyHighVol : hourlyHighVol;
    const windowLowVol = dailyTotal > 0 ? dailyLowVol : hourlyLowVol;
    const windowTotal = dailyTotal > 0 ? dailyTotal : hourlyHighVol + hourlyLowVol;
    const minRequiredSide =
      dailyTotal > 0
        ? Math.max(
            STRICT_THRESHOLDS.minSideVolume,
            Math.floor(windowTotal * STRICT_THRESHOLDS.minSideRatio),
          )
        : Math.max(1, Math.ceil(windowTotal * STRICT_THRESHOLDS.minSideRatio));
    const isOneSided = Math.min(windowHighVol, windowLowVol) < minRequiredSide;
    const isExtremeSpread = buyPrice >= ROI_CAP_MIN_BUY_PRICE && roi > STRICT_THRESHOLDS.maxStrictRoi;

    const flags: string[] = [];
    if (lastTradeAgeMinutes > STRICT_THRESHOLDS.maxAgeMinutes) flags.push("Stale trade");
    if (volume < STRICT_THRESHOLDS.minDailyVolume) flags.push("Low volume");
    if (missingBaseline) flags.push("No 1h baseline");
    else if (usedDailyFallback) flags.push("24h baseline");
    if (rawDeviation !== null && rawDeviation > STRICT_THRESHOLDS.maxPriceDeviation) flags.push("Price spike");
    if (isExtremeSpread) flags.push("Extreme spread");
    if (isOneSided) flags.push("One-sided flow");
    if (buyLimit === 0) flags.push("Unknown limit");

    if (flags.length > 0) {
      return {
        ...base,
        buyPrice,
        sellPrice,
        conversionFee,
        tax,
        margin,
        reason: `Available under risky flips (${flags.join(", ")})`,
        status: "risky",
      };
    }

    return {
      ...base,
      buyPrice,
      sellPrice,
      conversionFee,
      tax,
      margin,
      reason: "Hidden by active budget or membership filter",
      status: "risky",
    };
  });
};
