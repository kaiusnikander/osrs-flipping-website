"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getBudgetAdjustedMetrics,
  getOsrsWikiIconUrl,
  type FlipOpportunity,
  type PricePoint,
  type RiskLevel,
  type Timeframe,
} from "@/lib/flipping";
import {
  formatAgeMinutes,
  formatAxisGp,
  formatCompactGp,
  formatGp,
  formatNumber,
  formatPercent,
  formatSignedGp,
} from "@/lib/format";

type PriceChartProps = {
  item: FlipOpportunity;
  points: PricePoint[];
  timeframe: Timeframe;
  onTimeframeChange: (timeframe: Timeframe) => void;
  loading: boolean;
  error: string | null;
  maxBudgetGp: number | null;
};

const DESKTOP_WIDTH = 640;
const DESKTOP_HEIGHT = 240;
const MOBILE_WIDTH = 360;
const MOBILE_HEIGHT = 220;
const PADDING_LEFT = 10;
const PADDING_RIGHT = 12;
const PADDING_Y = 20;

type Coord = { x: number; y: number };
type SeriesGeometry = {
  segments: string[];
  isolatedPoints: Coord[];
};

const buildSeriesGeometry = (coords: Array<Coord | null>): SeriesGeometry => {
  const segments: string[] = [];
  const isolatedPoints: Coord[] = [];
  let currentRun: Coord[] = [];

  const flushRun = () => {
    if (currentRun.length >= 2) {
      segments.push(
        currentRun.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" "),
      );
    } else if (currentRun.length === 1) {
      isolatedPoints.push(currentRun[0]);
    }
    currentRun = [];
  };

  for (const coord of coords) {
    if (coord) {
      currentRun.push(coord);
    } else {
      flushRun();
    }
  }
  flushRun();

  return { segments, isolatedPoints };
};

const buildChartGeometry = (points: PricePoint[], width: number, height: number) => {
  if (!points.length) {
    return null;
  }

  const values = points
    .flatMap((point) => [point.avgHighPrice, point.avgLowPrice])
    .filter((value): value is number => value !== null && Number.isFinite(value));

  if (!values.length) {
    return null;
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const flatPad = rawMax === rawMin ? Math.max(Math.round(rawMax * 0.01), 1) : 0;
  const domainMin = Math.max(0, rawMin - flatPad);
  const domainMax = rawMax + flatPad;
  const span = domainMax - domainMin;
  const range = span || 1;
  const plotWidth = width - PADDING_LEFT - PADDING_RIGHT;
  const plotHeight = height - PADDING_Y * 2;
  const divisor = Math.max(points.length - 1, 1);

  const toX = (index: number) =>
    points.length === 1
      ? PADDING_LEFT + plotWidth / 2
      : PADDING_LEFT + (index / divisor) * plotWidth;

  const toCoord = (value: number, index: number): Coord => ({
    x: toX(index),
    y: height - PADDING_Y - ((value - domainMin) / range) * plotHeight,
  });

  const chartPoints = points.map((point, index) => {
    const x = toX(index);
    const validHigh =
      point.avgHighPrice !== null && Number.isFinite(point.avgHighPrice)
        ? point.avgHighPrice
        : null;
    const validLow =
      point.avgLowPrice !== null && Number.isFinite(point.avgLowPrice)
        ? point.avgLowPrice
        : null;

    return {
      timestamp: point.timestamp,
      x,
      high: validHigh !== null ? toCoord(validHigh, index) : null,
      low: validLow !== null ? toCoord(validLow, index) : null,
      highPrice: validHigh,
      lowPrice: validLow,
    };
  });

  const highSeries = buildSeriesGeometry(chartPoints.map((point) => point.high));
  const lowSeries = buildSeriesGeometry(chartPoints.map((point) => point.low));

  const seenIntegerLabels = new Set<string>();
  const yTicks = [0, 1, 2, 3, 4].map((step) => {
    const ratio = step / 4;
    const price = domainMax - ratio * span;
    let label = formatAxisGp(price, span);
    if (domainMax < 100 && span < 4) {
      if (seenIntegerLabels.has(label)) {
        label = "";
      } else {
        seenIntegerLabels.add(label);
      }
    }
    return {
      y: PADDING_Y + ratio * plotHeight,
      price,
      label,
    };
  });

  return {
    chartPoints,
    highSeries,
    lowSeries,
    yTicks,
    firstTimestamp: points[0].timestamp,
    lastTimestamp: points[points.length - 1].timestamp,
  };
};

const TIMEFRAMES: Array<{ value: Timeframe; label: string }> = [
  { value: "6h", label: "6H" },
  { value: "24h", label: "24H" },
  { value: "7d", label: "7D" },
];

const RISK_BADGE_STYLES: Record<RiskLevel, string> = {
  low: "bg-[#193b2b] text-[#36d982] border-[#275c43]",
  medium: "bg-[#3a2f16] text-[#f0b34c] border-[#665022]",
  high: "bg-[#3d1c1c] text-[#f06d6d] border-[#6b2d2d]",
};

const formatAxisTime = (timestampSec: number, timeframe: Timeframe): string => {
  const date = new Date(timestampSec * 1000);
  if (timeframe === "7d") {
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

const formatTooltipTime = (timestampSec: number, timeframe: Timeframe): string => {
  const date = new Date(timestampSec * 1000);
  if (timeframe === "7d") {
    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

const ItemSprite = ({ icon }: { icon?: string }) => {
  const [failed, setFailed] = useState(false);
  const url = getOsrsWikiIconUrl(icon);

  if (!url || failed) {
    return null;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      width={28}
      height={28}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-7 w-7 shrink-0 object-contain"
    />
  );
};

export const PriceChart = ({
  item,
  points,
  timeframe,
  onTimeframeChange,
  loading,
  error,
  maxBudgetGp,
}: PriceChartProps) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<"buy" | "sell" | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(async (key: "buy" | "sell", value: number) => {
    try {
      await navigator.clipboard.writeText(String(Math.round(value)));
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }, []);

  const desktopGeometry = useMemo(
    () => buildChartGeometry(points, DESKTOP_WIDTH, DESKTOP_HEIGHT),
    [points],
  );
  const mobileGeometry = useMemo(
    () => buildChartGeometry(points, MOBILE_WIDTH, MOBILE_HEIGHT),
    [points],
  );

  const budgetMetrics = useMemo(
    () => getBudgetAdjustedMetrics(item, maxBudgetGp),
    [item, maxBudgetGp],
  );

  const pointCount = desktopGeometry?.chartPoints.length ?? 0;
  const activeIndex = hoveredIndex !== null && hoveredIndex < pointCount ? hoveredIndex : null;
  const desktopHovered =
    activeIndex !== null && desktopGeometry ? desktopGeometry.chartPoints[activeIndex] : null;
  const mobileHovered =
    activeIndex !== null && mobileGeometry ? mobileGeometry.chartPoints[activeIndex] : null;

  const updateHoverFromClientX = (clientX: number, svg: SVGSVGElement, svgWidth: number) => {
    if (!pointCount) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const pointerX = ((clientX - rect.left) / rect.width) * svgWidth;
    const plotWidth = svgWidth - PADDING_LEFT - PADDING_RIGHT;
    const clampedRatio = Math.min(Math.max((pointerX - PADDING_LEFT) / plotWidth, 0), 1);
    const nearestIndex = Math.round(clampedRatio * (pointCount - 1));
    setHoveredIndex(nearestIndex);
  };

  const handleKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (!pointCount) return;

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        setHoveredIndex((prev) => (prev === null ? 0 : Math.min(prev + 1, pointCount - 1)));
        break;
      case "ArrowLeft":
        event.preventDefault();
        setHoveredIndex((prev) =>
          prev === null ? pointCount - 1 : Math.max(prev - 1, 0),
        );
        break;
      case "Home":
        event.preventDefault();
        setHoveredIndex(0);
        break;
      case "End":
        event.preventDefault();
        setHoveredIndex(pointCount - 1);
        break;
      case "Escape":
        setHoveredIndex(null);
        break;
      default:
        break;
    }
  };

  const hoveredAnchorY = desktopHovered
    ? desktopHovered.high?.y ?? desktopHovered.low?.y ?? PADDING_Y
    : PADDING_Y;
  const flipTooltipBelow = hoveredAnchorY < DESKTOP_HEIGHT * 0.45;
  const isPositiveMargin = item.margin > 0;

  return (
    <section
      aria-label={`${item.name} order inspector and price history`}
      className="border border-[#2e3b34] bg-[#17201b] p-4"
    >
      {/* GE Order Card header */}
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <ItemSprite key={item.icon ?? String(item.id)} icon={item.icon} />
          <div className="min-w-0">
            <h3 className="m-0 truncate text-lg font-normal text-[#e8f0eb]" title={item.name}>
              {item.name}
            </h3>
            <div className="font-ui mt-0.5 flex flex-wrap items-center gap-1.5">
              <span className="border border-[#2e3b34] px-1.5 py-0.5 text-[10px] tracking-wider text-[#9aa9a1] uppercase">
                {item.members ? "Members" : "F2P"}
              </span>
              <span
                className={`border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${RISK_BADGE_STYLES[item.riskLevel]}`}
              >
                {item.riskLevel} ({item.riskScore})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4-cell GE Order Action Grid */}
      <div className="font-ui mb-2.5 grid grid-cols-2 gap-2">
        <div className="border border-[#2e3b34] bg-[#131a16] p-2.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-semibold tracking-wider text-[#ed812c] uppercase">
              1. Buy Offer
            </span>
            <button
              type="button"
              onClick={() => void handleCopy("buy", item.buyPrice)}
              aria-label={`Copy buy offer price ${formatGp(item.buyPrice)}`}
              className="min-h-[30px] cursor-pointer border border-[#2e3b34] px-2 text-[10px] text-[#9aa9a1] transition-colors hover:border-[#36d982] hover:text-[#e8f0eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:min-h-[22px] sm:px-1.5"
            >
              {copiedKey === "buy" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="mt-1 text-sm font-semibold whitespace-nowrap text-[#e8f0eb]">
            {formatGp(item.buyPrice)}
          </div>
          <div className="text-[10px] text-[#9aa9a1]">
            {item.conversionFee > 0 ? "at Instant-sell (+10% bond fee)" : "at Instant-sell"}
          </div>
        </div>

        <div className="border border-[#2e3b34] bg-[#131a16] p-2.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-semibold tracking-wider text-[#35d66a] uppercase">
              2. Sell Offer
            </span>
            <button
              type="button"
              onClick={() => void handleCopy("sell", item.sellPrice)}
              aria-label={`Copy sell offer price ${formatGp(item.sellPrice)}`}
              className="min-h-[30px] cursor-pointer border border-[#2e3b34] px-2 text-[10px] text-[#9aa9a1] transition-colors hover:border-[#36d982] hover:text-[#e8f0eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:min-h-[22px] sm:px-1.5"
            >
              {copiedKey === "sell" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="mt-1 text-sm font-semibold whitespace-nowrap text-[#e8f0eb]">
            {formatGp(item.sellPrice)}
          </div>
          <div className="text-[10px] text-[#9aa9a1]">at Instant-buy</div>
        </div>

        <div className="border border-[#2e3b34] bg-[#131a16] p-2.5">
          <span className="block text-[10px] tracking-wider text-[#9aa9a1] uppercase">
            Qty &amp; Capital
          </span>
          <div
            className="mt-1 text-sm font-semibold whitespace-nowrap text-[#e8f0eb]"
            title={`Total capital required: ${formatGp(budgetMetrics.capitalRequired)}`}
          >
            {formatCompactGp(budgetMetrics.capitalRequired)}
          </div>
          <div className="text-[10px] text-[#9aa9a1]">
            × {formatNumber(budgetMetrics.quantity)} {maxBudgetGp ? "in budget" : "est. 4h"}
          </div>
        </div>

        <div className="border border-[#2e3b34] bg-[#131a16] p-2.5">
          <span className="block text-[10px] tracking-wider text-[#9aa9a1] uppercase">
            Est. 4h Net Profit
          </span>
          <div
            className={`mt-1 text-sm font-semibold whitespace-nowrap ${
              budgetMetrics.profit > 0 ? "text-[#d4ef61]" : "text-[#f06d6d]"
            }`}
          >
            {formatCompactGp(budgetMetrics.profit)}
          </div>
          <div
            className={`text-[10px] ${
              isPositiveMargin ? "text-[#36d982]" : "text-[#f06d6d]"
            }`}
            title={`After-tax sell: ${formatGp(item.afterTaxSell)}`}
          >
            {formatSignedGp(item.margin)}/ea ·{" "}
            {item.conversionFee > 0 && item.tax === 0
              ? `${formatGp(item.conversionFee)} bond fee`
              : `${formatGp(item.tax)} tax`}
          </div>
        </div>
      </div>

      <p className="font-ui m-0 mb-2 text-[11px] text-[#9aa9a1]">
        Buy at <span className="text-[#ed812c]">Instant-sell (orange)</span>, sell at{" "}
        <span className="text-[#35d66a]">Instant-buy (green)</span>.
      </p>

      <div className="font-ui mb-3 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#9aa9a1]">
        <span>
          Last trade: <strong className="text-[#e8f0eb]">{formatAgeMinutes(item.lastTradeAgeMinutes)}</strong>
        </span>
        <span>
          1h dev: <strong className="text-[#e8f0eb]">{formatPercent(item.priceDeviation * 100, 1)}</strong>
        </span>
        {item.flags.length > 0 && (
          <span className="text-[#f0b34c]">{item.flags.join(" · ")}</span>
        )}
      </div>

      {/* Chart controls */}
      <div className="font-ui mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-[11px] text-[#9aa9a1]">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-0.5 w-3 bg-[#35d66a]" /> Instant buy
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-0.5 w-3 bg-[#ed812c]" /> Instant sell
          </span>
        </div>

        <div
          className="inline-flex border border-[#2e3b34]"
          role="group"
          aria-label="Chart timeframe"
        >
          {TIMEFRAMES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={timeframe === option.value}
              onClick={() => onTimeframeChange(option.value)}
              className={`min-h-[44px] min-w-[44px] cursor-pointer px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:min-h-[30px] sm:min-w-0 ${
                timeframe === option.value
                  ? "bg-[#e8f0eb] font-semibold text-[#111713]"
                  : "text-[#9aa9a1] hover:text-[#e8f0eb]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="font-ui flex h-[220px] items-center justify-center border border-[#24302a] bg-[#131a16] text-xs text-[#9aa9a1]">
          Loading {timeframe} price history for {item.name}...
        </div>
      ) : error ? (
        <div className="font-ui flex h-[220px] items-center justify-center border border-[#4a2626] bg-[#1e1515] px-4 text-center text-xs text-[#f06d6d]">
          {error}
        </div>
      ) : !desktopGeometry || !mobileGeometry ? (
        <div className="font-ui flex h-[220px] items-center justify-center border border-[#24302a] bg-[#131a16] text-xs text-[#9aa9a1]">
          No historical trade points available for this timeframe.
        </div>
      ) : (
        <>
          <div className="bg-[#131a16]">
            {/* Pointer-neutral inline readout bar for mobile, split-screen, and keyboard scrubbing */}
            <div
              aria-live="polite"
              className="font-ui flex min-h-[34px] flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5 border-b border-[#24302a] px-3 py-1.5 text-[11px]"
            >
              {desktopHovered ? (
                <>
                  <span className="text-[#9aa9a1]">
                    {formatTooltipTime(desktopHovered.timestamp, timeframe)}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3">
                    <span className="text-[#35d66a]">
                      Instant buy:{" "}
                      {desktopHovered.highPrice !== null
                        ? formatGp(desktopHovered.highPrice)
                        : "—"}
                    </span>
                    <span className="text-[#ed812c]">
                      Instant sell:{" "}
                      {desktopHovered.lowPrice !== null
                        ? formatGp(desktopHovered.lowPrice)
                        : "—"}
                    </span>
                  </div>
                </>
              ) : (
                <span className="text-[#6d7d75]">
                  Hover, touch, or use ←/→ keys to inspect
                </span>
              )}
            </div>

            <div className="flex items-stretch pt-1.5">
              {/* Crisp HTML Y-axis column with span-aware precision */}
              <div
                aria-hidden="true"
                className="font-ui relative w-[76px] shrink-0 select-none"
              >
                {desktopGeometry.yTicks.map((tick, idx) =>
                  tick.label ? (
                    <span
                      key={idx}
                      className="absolute right-2 -translate-y-1/2 text-[11px] leading-none whitespace-nowrap text-[#87988f]"
                      style={{ top: `${(tick.y / DESKTOP_HEIGHT) * 100}%` }}
                    >
                      {tick.label}
                    </span>
                  ) : null,
                )}
              </div>

              <div className="relative min-w-0 flex-1">
                {/* Mobile SVG with taller aspect ratio for >=180px plot height */}
                <svg
                  viewBox={`0 0 ${MOBILE_WIDTH} ${MOBILE_HEIGHT}`}
                  role="img"
                  tabIndex={0}
                  aria-label={`${timeframe} instant buy and sell price chart for ${item.name}. Use left and right arrow keys to inspect data points.`}
                  className="block h-auto w-full touch-pan-y select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:hidden"
                  onMouseMove={(e) =>
                    updateHoverFromClientX(e.clientX, e.currentTarget, MOBILE_WIDTH)
                  }
                  onMouseLeave={() => setHoveredIndex(null)}
                  onTouchStart={(e) => {
                    const touch = e.touches[0];
                    if (touch) {
                      updateHoverFromClientX(touch.clientX, e.currentTarget, MOBILE_WIDTH);
                    }
                  }}
                  onTouchMove={(e) => {
                    const touch = e.touches[0];
                    if (touch) {
                      updateHoverFromClientX(touch.clientX, e.currentTarget, MOBILE_WIDTH);
                    }
                  }}
                  onKeyDown={handleKeyDown}
                >
                  {mobileGeometry.yTicks.map((tick, idx) => (
                    <line
                      key={idx}
                      x1={PADDING_LEFT}
                      x2={MOBILE_WIDTH - PADDING_RIGHT}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="#28352e"
                      strokeWidth={1}
                    />
                  ))}

                  {mobileHovered && (
                    <line
                      x1={mobileHovered.x}
                      x2={mobileHovered.x}
                      y1={PADDING_Y}
                      y2={MOBILE_HEIGHT - PADDING_Y}
                      stroke="#536b5f"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                  )}

                  {mobileGeometry.highSeries.segments.map((pointsAttr, idx) => (
                    <polyline
                      key={`m-high-seg-${idx}`}
                      points={pointsAttr}
                      fill="none"
                      stroke="#35d66a"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {mobileGeometry.highSeries.isolatedPoints.map((pt, idx) => (
                    <circle key={`m-high-dot-${idx}`} cx={pt.x} cy={pt.y} r={2.5} fill="#35d66a" />
                  ))}
                  {mobileGeometry.lowSeries.segments.map((pointsAttr, idx) => (
                    <polyline
                      key={`m-low-seg-${idx}`}
                      points={pointsAttr}
                      fill="none"
                      stroke="#ed812c"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {mobileGeometry.lowSeries.isolatedPoints.map((pt, idx) => (
                    <circle key={`m-low-dot-${idx}`} cx={pt.x} cy={pt.y} r={2.5} fill="#ed812c" />
                  ))}

                  {mobileHovered?.high && (
                    <circle
                      cx={mobileHovered.high.x}
                      cy={mobileHovered.high.y}
                      r={5}
                      fill="#35d66a"
                      stroke="#111713"
                      strokeWidth={1.5}
                    />
                  )}
                  {mobileHovered?.low && (
                    <circle
                      cx={mobileHovered.low.x}
                      cy={mobileHovered.low.y}
                      r={5}
                      fill="#ed812c"
                      stroke="#111713"
                      strokeWidth={1.5}
                    />
                  )}
                </svg>

                {/* Desktop/tablet SVG sized for the sticky right pane */}
                <svg
                  viewBox={`0 0 ${DESKTOP_WIDTH} ${DESKTOP_HEIGHT}`}
                  role="img"
                  tabIndex={0}
                  aria-label={`${timeframe} instant buy and sell price chart for ${item.name}. Use left and right arrow keys to inspect data points.`}
                  className="hidden h-auto w-full select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:block"
                  onMouseMove={(e) =>
                    updateHoverFromClientX(e.clientX, e.currentTarget, DESKTOP_WIDTH)
                  }
                  onMouseLeave={() => setHoveredIndex(null)}
                  onKeyDown={handleKeyDown}
                >
                  {desktopGeometry.yTicks.map((tick, idx) => (
                    <line
                      key={idx}
                      x1={PADDING_LEFT}
                      x2={DESKTOP_WIDTH - PADDING_RIGHT}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="#28352e"
                      strokeWidth={1}
                    />
                  ))}

                  {desktopHovered && (
                    <line
                      x1={desktopHovered.x}
                      x2={desktopHovered.x}
                      y1={PADDING_Y}
                      y2={DESKTOP_HEIGHT - PADDING_Y}
                      stroke="#536b5f"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                  )}

                  {desktopGeometry.highSeries.segments.map((pointsAttr, idx) => (
                    <polyline
                      key={`d-high-seg-${idx}`}
                      points={pointsAttr}
                      fill="none"
                      stroke="#35d66a"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {desktopGeometry.highSeries.isolatedPoints.map((pt, idx) => (
                    <circle key={`d-high-dot-${idx}`} cx={pt.x} cy={pt.y} r={2.5} fill="#35d66a" />
                  ))}
                  {desktopGeometry.lowSeries.segments.map((pointsAttr, idx) => (
                    <polyline
                      key={`d-low-seg-${idx}`}
                      points={pointsAttr}
                      fill="none"
                      stroke="#ed812c"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}
                  {desktopGeometry.lowSeries.isolatedPoints.map((pt, idx) => (
                    <circle key={`d-low-dot-${idx}`} cx={pt.x} cy={pt.y} r={2.5} fill="#ed812c" />
                  ))}

                  {desktopHovered?.high && (
                    <circle
                      cx={desktopHovered.high.x}
                      cy={desktopHovered.high.y}
                      r={5}
                      fill="#35d66a"
                      stroke="#111713"
                      strokeWidth={1.5}
                    />
                  )}
                  {desktopHovered?.low && (
                    <circle
                      cx={desktopHovered.low.x}
                      cy={desktopHovered.low.y}
                      r={5}
                      fill="#ed812c"
                      stroke="#111713"
                      strokeWidth={1.5}
                    />
                  )}
                </svg>

                {desktopHovered && (
                  <div
                    className={`font-ui pointer-events-none absolute hidden -translate-x-1/2 rounded border border-[#3a5547] bg-[#0e1914]/95 px-2.5 py-1.5 text-[11px] whitespace-nowrap text-[#e8f0eb] shadow-xl [@media(hover:hover)]:sm:block ${
                      flipTooltipBelow ? "translate-y-0" : "-translate-y-full"
                    }`}
                    style={{
                      left: `${Math.min(Math.max((desktopHovered.x / DESKTOP_WIDTH) * 100, 22), 78)}%`,
                      top: flipTooltipBelow
                        ? `${Math.min((hoveredAnchorY / DESKTOP_HEIGHT) * 100 + 6, 60)}%`
                        : `${Math.max((hoveredAnchorY / DESKTOP_HEIGHT) * 100 - 6, 30)}%`,
                    }}
                  >
                    <div className="mb-0.5 text-[10px] text-[#9aa9a1]">
                      {formatTooltipTime(desktopHovered.timestamp, timeframe)}
                    </div>
                    <div className="text-[#35d66a]">
                      Instant buy:{" "}
                      {desktopHovered.highPrice !== null
                        ? formatGp(desktopHovered.highPrice)
                        : "—"}
                    </div>
                    <div className="text-[#ed812c]">
                      Instant sell:{" "}
                      {desktopHovered.lowPrice !== null
                        ? formatGp(desktopHovered.lowPrice)
                        : "—"}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="font-ui mt-2 flex justify-between pr-1 pl-[76px] text-[11px] text-[#9aa9a1]">
            <span>{formatAxisTime(desktopGeometry.firstTimestamp, timeframe)}</span>
            <span className="uppercase">{timeframe} window</span>
            <span>{formatAxisTime(desktopGeometry.lastTimestamp, timeframe)}</span>
          </div>
        </>
      )}
    </section>
  );
};
