"use client";

import { useMemo, useState } from "react";
import type { FlipOpportunity, PricePoint, RiskLevel, Timeframe } from "@/lib/flipping";
import {
  formatAgeMinutes,
  formatCompactGp,
  formatGp,
  formatPercent,
} from "@/lib/format";

type PriceChartProps = {
  item: FlipOpportunity;
  points: PricePoint[];
  timeframe: Timeframe;
  onTimeframeChange: (timeframe: Timeframe) => void;
  loading: boolean;
  error: string | null;
};

const SVG_WIDTH = 820;
const HEIGHT = 260;
const PADDING_LEFT = 12;
const PADDING_RIGHT = 16;
const PADDING_Y = 22;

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

export const PriceChart = ({
  item,
  points,
  timeframe,
  onTimeframeChange,
  loading,
  error,
}: PriceChartProps) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const geometry = useMemo(() => {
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
    const range = domainMax - domainMin || 1;
    const plotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
    const plotHeight = HEIGHT - PADDING_Y * 2;
    const divisor = Math.max(points.length - 1, 1);

    const toX = (index: number) =>
      points.length === 1
        ? PADDING_LEFT + plotWidth / 2
        : PADDING_LEFT + (index / divisor) * plotWidth;

    const toCoord = (value: number, index: number): Coord => ({
      x: toX(index),
      y: HEIGHT - PADDING_Y - ((value - domainMin) / range) * plotHeight,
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

    const yTicks = [0, 1, 2, 3, 4].map((step) => {
      const ratio = step / 4;
      return {
        y: PADDING_Y + ratio * plotHeight,
        price: domainMax - ratio * (domainMax - domainMin),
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
  }, [points]);

  const activeIndex =
    hoveredIndex !== null && geometry && hoveredIndex < geometry.chartPoints.length
      ? hoveredIndex
      : null;
  const hoveredPoint = activeIndex !== null && geometry ? geometry.chartPoints[activeIndex] : null;

  const updateHoverFromClientX = (clientX: number, svg: SVGSVGElement) => {
    if (!geometry || !geometry.chartPoints.length) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const pointerX = ((clientX - rect.left) / rect.width) * SVG_WIDTH;
    const plotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
    const clampedRatio = Math.min(Math.max((pointerX - PADDING_LEFT) / plotWidth, 0), 1);
    const nearestIndex = Math.round(clampedRatio * (geometry.chartPoints.length - 1));
    setHoveredIndex(nearestIndex);
  };

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    updateHoverFromClientX(event.clientX, event.currentTarget);
  };

  const handleTouch = (event: React.TouchEvent<SVGSVGElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    updateHoverFromClientX(touch.clientX, event.currentTarget);
  };

  const hoveredAnchorY = hoveredPoint
    ? hoveredPoint.high?.y ?? hoveredPoint.low?.y ?? PADDING_Y
    : PADDING_Y;
  const flipTooltipBelow = hoveredAnchorY < HEIGHT * 0.45;

  return (
    <section
      aria-label={`${item.name} price history`}
      className="my-6 border border-[#2e3b34] bg-[#17201b] p-5"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="m-0 text-xl font-normal text-[#e8f0eb]">{item.name}</h3>
            <span className="font-ui border border-[#2e3b34] px-2 py-0.5 text-[10px] tracking-wider text-[#9aa9a1] uppercase">
              {item.members ? "Members" : "F2P"}
            </span>
            <span
              className={`font-ui border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${RISK_BADGE_STYLES[item.riskLevel]}`}
            >
              {item.riskLevel} risk ({item.riskScore})
            </span>
          </div>

          <div className="font-ui flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#9aa9a1]">
            <span>
              After tax: <strong className="text-[#e8f0eb]">{formatGp(item.afterTaxSell)}</strong>{" "}
              (tax {formatGp(item.tax)})
            </span>
            <span>
              1h deviation:{" "}
              <strong className="text-[#e8f0eb]">{formatPercent(item.priceDeviation * 100, 1)}</strong>
            </span>
            <span>
              Last trade: <strong className="text-[#e8f0eb]">{formatAgeMinutes(item.lastTradeAgeMinutes)}</strong>
            </span>
            {item.flags.length > 0 && (
              <span className="text-[#f0b34c]">Flags: {item.flags.join(" · ")}</span>
            )}
          </div>
        </div>

        <div className="font-ui flex items-center gap-3">
          <div className="flex items-center gap-4 text-xs text-[#9aa9a1]">
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-0.5 w-3 bg-[#35d66a]" /> Instant buy
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-0.5 w-3 bg-[#ed812c]" /> Instant sell
            </span>
          </div>

          <div className="inline-flex border border-[#2e3b34]" role="group" aria-label="Chart timeframe">
            {TIMEFRAMES.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={timeframe === option.value}
                onClick={() => onTimeframeChange(option.value)}
                className={`cursor-pointer px-2.5 py-1 text-xs transition-colors ${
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
      </div>

      {loading ? (
        <div className="font-ui flex h-[220px] items-center justify-center border border-[#24302a] bg-[#131a16] text-xs text-[#9aa9a1]">
          Loading {timeframe} price history for {item.name}...
        </div>
      ) : error ? (
        <div className="font-ui flex h-[220px] items-center justify-center border border-[#4a2626] bg-[#1e1515] text-xs text-[#f06d6d]">
          {error}
        </div>
      ) : !geometry ? (
        <div className="font-ui flex h-[220px] items-center justify-center border border-[#24302a] bg-[#131a16] text-xs text-[#9aa9a1]">
          No historical trade points available for this timeframe.
        </div>
      ) : (
        <>
          <div className="bg-[#131a16]">
            {/* Mobile inline readout strip so hover/touch never covers header or legend */}
            <div className="font-ui flex min-h-[34px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#24302a] px-3 py-1.5 text-[11px] sm:hidden">
              {hoveredPoint ? (
                <>
                  <span className="text-[#9aa9a1]">
                    {formatTooltipTime(hoveredPoint.timestamp, timeframe)}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="text-[#35d66a]">
                      Instant buy:{" "}
                      {hoveredPoint.highPrice !== null ? formatGp(hoveredPoint.highPrice) : "—"}
                    </span>
                    <span className="text-[#ed812c]">
                      Instant sell:{" "}
                      {hoveredPoint.lowPrice !== null ? formatGp(hoveredPoint.lowPrice) : "—"}
                    </span>
                  </div>
                </>
              ) : (
                <span className="text-[#6d7d75]">Touch or drag chart to inspect prices</span>
              )}
            </div>

            <div className="flex items-stretch pt-2">
              {/* Crisp HTML Y-axis column aligned with SVG horizontal gridlines */}
              <div
                aria-hidden="true"
                className="font-ui relative w-[74px] shrink-0 select-none sm:w-[82px]"
              >
                {geometry.yTicks.map((tick, idx) => (
                  <span
                    key={idx}
                    className="absolute right-2 -translate-y-1/2 text-[11px] leading-none whitespace-nowrap text-[#87988f]"
                    style={{ top: `${(tick.y / HEIGHT) * 100}%` }}
                  >
                    {formatCompactGp(tick.price)}
                  </span>
                ))}
              </div>

              <div className="relative min-w-0 flex-1">
                <svg
                  viewBox={`0 0 ${SVG_WIDTH} ${HEIGHT}`}
                  role="img"
                  aria-label={`${timeframe} instant buy and sell price chart for ${item.name}`}
                  className="block h-auto w-full touch-pan-y select-none"
                  onMouseMove={handleMouseMove}
                  onMouseLeave={() => setHoveredIndex(null)}
                  onTouchStart={handleTouch}
                  onTouchMove={handleTouch}
                >
                  {geometry.yTicks.map((tick, idx) => (
                    <line
                      key={idx}
                      x1={PADDING_LEFT}
                      x2={SVG_WIDTH - PADDING_RIGHT}
                      y1={tick.y}
                      y2={tick.y}
                      stroke="#28352e"
                      strokeWidth={1}
                    />
                  ))}

                  {hoveredPoint && (
                    <line
                      x1={hoveredPoint.x}
                      x2={hoveredPoint.x}
                      y1={PADDING_Y}
                      y2={HEIGHT - PADDING_Y}
                      stroke="#536b5f"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                  )}

                  {geometry.highSeries.segments.map((pointsAttr, idx) => (
                    <polyline
                      key={`high-seg-${idx}`}
                      points={pointsAttr}
                      fill="none"
                      stroke="#35d66a"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}

                  {geometry.highSeries.isolatedPoints.map((pt, idx) => (
                    <circle
                      key={`high-dot-${idx}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={2.5}
                      fill="#35d66a"
                    />
                  ))}

                  {geometry.lowSeries.segments.map((pointsAttr, idx) => (
                    <polyline
                      key={`low-seg-${idx}`}
                      points={pointsAttr}
                      fill="none"
                      stroke="#ed812c"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ))}

                  {geometry.lowSeries.isolatedPoints.map((pt, idx) => (
                    <circle
                      key={`low-dot-${idx}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={2.5}
                      fill="#ed812c"
                    />
                  ))}

                  {hoveredPoint?.high && (
                    <circle
                      cx={hoveredPoint.high.x}
                      cy={hoveredPoint.high.y}
                      r={5}
                      fill="#35d66a"
                      stroke="#111713"
                      strokeWidth={1.5}
                    />
                  )}

                  {hoveredPoint?.low && (
                    <circle
                      cx={hoveredPoint.low.x}
                      cy={hoveredPoint.low.y}
                      r={5}
                      fill="#ed812c"
                      stroke="#111713"
                      strokeWidth={1.5}
                    />
                  )}
                </svg>

                {hoveredPoint && (
                  <div
                    className={`font-ui pointer-events-none absolute hidden -translate-x-1/2 rounded border border-[#3a5547] bg-[#0e1914]/95 px-3 py-2 text-xs whitespace-nowrap text-[#e8f0eb] shadow-xl sm:block ${
                      flipTooltipBelow ? "translate-y-0" : "-translate-y-full"
                    }`}
                    style={{
                      left: `${Math.min(Math.max((hoveredPoint.x / SVG_WIDTH) * 100, 16), 84)}%`,
                      top: flipTooltipBelow
                        ? `${Math.min((hoveredAnchorY / HEIGHT) * 100 + 6, 62)}%`
                        : `${Math.max((hoveredAnchorY / HEIGHT) * 100 - 6, 28)}%`,
                    }}
                  >
                    <div className="mb-1 text-[11px] text-[#9aa9a1]">
                      {formatTooltipTime(hoveredPoint.timestamp, timeframe)}
                    </div>
                    <div className="text-[#35d66a]">
                      Instant buy:{" "}
                      {hoveredPoint.highPrice !== null ? formatGp(hoveredPoint.highPrice) : "—"}
                    </div>
                    <div className="text-[#ed812c]">
                      Instant sell:{" "}
                      {hoveredPoint.lowPrice !== null ? formatGp(hoveredPoint.lowPrice) : "—"}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="font-ui mt-2 flex justify-between pr-1 pl-[74px] text-[11px] text-[#9aa9a1] sm:pl-[82px]">
            <span>{formatAxisTime(geometry.firstTimestamp, timeframe)}</span>
            <span className="uppercase">{timeframe} window</span>
            <span>{formatAxisTime(geometry.lastTimestamp, timeframe)}</span>
          </div>
        </>
      )}
    </section>
  );
};
