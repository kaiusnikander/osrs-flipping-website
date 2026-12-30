const integerFormat = new Intl.NumberFormat("en-US");
const compactFormat = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export const formatNumber = (value: number): string =>
  integerFormat.format(Math.round(value));

export const formatGp = (value: number): string =>
  `${integerFormat.format(Math.round(value))} gp`;

export const formatSignedGp = (value: number): string => {
  const rounded = Math.round(value);
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${integerFormat.format(Math.abs(rounded))} gp`;
};

export const formatCompact = (value: number): string =>
  compactFormat.format(value);

export const formatCompactGp = (value: number): string =>
  `${compactFormat.format(value)} gp`;

const formatScaledGp = (
  value: number,
  unit: number,
  suffix: string,
  decimals: number,
): string => {
  const scaled = (value / unit).toFixed(decimals).replace(/\.?0+$/, "");
  return `${scaled}${suffix} gp`;
};

/**
 * Formats chart Y-axis GP ticks with span-aware precision so tight ranges at
 * billion/million scale never repeat identical labels and cheap items (<100 gp)
 * never display impossible fractional GP.
 */
export const formatAxisGp = (value: number, span: number): string => {
  if (!Number.isFinite(value)) return "—";
  const absSpan = Number.isFinite(span) ? Math.abs(span) : 0;
  const absValue = Math.abs(value);

  if (absValue < 100 && absSpan < 100) {
    return `${integerFormat.format(Math.round(value))} gp`;
  }

  const pickDecimals = (ratio: number): number => {
    if (ratio < 0.05) return 3;
    if (ratio < 0.5) return 2;
    if (ratio < 5) return 1;
    return 1;
  };

  if (absValue >= 1_000_000_000) {
    return formatScaledGp(value, 1_000_000_000, "B", pickDecimals(absSpan / 1_000_000_000));
  }
  if (absValue >= 1_000_000) {
    return formatScaledGp(value, 1_000_000, "M", pickDecimals(absSpan / 1_000_000));
  }
  if (absValue >= 1_000) {
    return formatScaledGp(value, 1_000, "K", pickDecimals(absSpan / 1_000));
  }

  return formatGp(value);
};

export const formatPercent = (value: number, digits = 2): string =>
  `${value.toFixed(digits)}%`;

export const formatAgeMinutes = (minutes: number): string => {
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}h ${rem}m ago` : `${hours}h ago`;
};

/**
 * Parses budget strings such as "10m", "2.5M", "500k", or "15000000" into GP.
 */
export const parseBudgetInput = (raw: string): number | null => {
  const cleaned = raw.trim().toLowerCase().replace(/[,\s_]/g, "");
  if (!cleaned) return null;

  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!match) return null;

  const base = Number.parseFloat(match[1]);
  if (!Number.isFinite(base) || base <= 0) return null;

  const suffix = match[2];
  const multiplier =
    suffix === "b" ? 1_000_000_000 : suffix === "m" ? 1_000_000 : suffix === "k" ? 1_000 : 1;

  const scaled = Math.floor(base * multiplier);
  if (!Number.isFinite(scaled) || scaled < 1) return null;

  return scaled;
};
