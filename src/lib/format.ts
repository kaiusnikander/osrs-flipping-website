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

  return Math.floor(base * multiplier);
};
