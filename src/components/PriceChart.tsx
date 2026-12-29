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

const WIDTH = 900;
const HEIGHT = 260;
const PADDING_LEFT = 76;
const PADDING_RIGHT = 20;
const PADDING_Y = 22;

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

    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || Math.max(max * 0.02, 1);
    const plotWidth = WIDTH - PADDING_LEFT - PADDING_RIGHT;
    const plotHeight = HEIGHT - PADDING_Y * 2;
    const divisor = Math.max(points.length - 1, 1);

    const toCoord = (value: number, index: number) => ({
      x: PADDING_LEFT + (index / divisor) * plotWidth,
      y: HEIGHT - PADDING_Y - ((value - min) / range) * plotHeight,
    });

    const chartPoints = points.map((point, index) => {
      const x = PADDING_LEFT + (index / divisor) * plotWidth;
      return {
        timestamp: point.timestamp,
        x,
        high: point.avgHighPrice !== null ? toCoord(point.avgHighPrice, index) : null,
        low: point.avgLowPrice !== null ? toCoord(point.avgLowPrice, index) : null,
        highPrice: point.avgHighPrice,
        lowPrice: point.avgLowPrice,
      };
    });

    const highPolyline = chartPoints
      .map((point) => (point.high ? `${point.high.x.toFixed(1)},${point.high.y.toFixed(1)}` : null))
      .filter(Boolean)
      .join(" ");

    const lowPolyline = chartPoints
      .map((point) => (point.low ? `${point.low.x.toFixed(1)},${point.low.y.toFixed(1)}` : null))
      .filter(Boolean)
      .join(" ");

    const yTicks = [0, 1, 2, 3, 4].map((step) => {
      const ratio = step / 4;
      return {
        y: PADDING_Y + ratio * plotHeight,
        price: max - ratio * (max - min),
      };
    });

    return {
      chartPoints,
      highPolyline,
      lowPolyline,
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

  const handleMouseMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!geometry || !geometry.chartPoints.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;

    const pointerX = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const plotWidth = WIDTH - PADDING_LEFT - PADDING_RIGHT;
    const clampedRatio = Math.min(Math.max((pointerX - PADDING_LEFT) / plotWidth, 0), 1);
    const nearestIndex = Math.round(clampedRatio * (geometry.chartPoints.length - 1));
    setHoveredIndex(nearestIndex);
  };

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
          <div className="relative bg-[#131a16] pt-2">
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              role="img"
              aria-label={`${timeframe} instant buy and sell price chart for ${item.name}`}
              className="block h-auto w-full select-none"
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {geometry.yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={PADDING_LEFT}
                    x2={WIDTH - PADDING_RIGHT}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#28352e"
                    strokeWidth={1}
                  />
                  <text
                    x={PADDING_LEFT - 10}
                    y={tick.y + 4}
                    textAnchor="end"
                    fill="#87988f"
                    fontSize={11}
                    fontFamily="ui-sans-serif, system-ui, sans-serif"
                  >
                    {formatCompactGp(tick.price)}
                  </text>
                </g>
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

              {geometry.highPolyline && (
                <polyline
                  points={geometry.highPolyline}
                  fill="none"
                  stroke="#35d66a"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {geometry.lowPolyline && (
                <polyline
                  points={geometry.lowPolyline}
                  fill="none"
                  stroke="#ed812c"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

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
                className="font-ui pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded border border-[#3a5547] bg-[#0e1914]/95 px-3 py-2 text-xs whitespace-nowrap text-[#e8f0eb] shadow-xl"
                style={{
                  left: `${Math.min(Math.max((hoveredPoint.x / WIDTH) * 100, 14), 86)}%`,
                  top: `${Math.max(
                    ((hoveredPoint.high?.y ?? hoveredPoint.low?.y ?? PADDING_Y) / HEIGHT) * 100 - 4,
                    12,
                  )}%`,
                }}
              >
                <div className="mb-1 text-[11px] text-[#9aa9a1]">
                  {formatTooltipTime(hoveredPoint.timestamp, timeframe)}
                </div>
                <div className="text-[#35d66a]">
                  Buy: {hoveredPoint.highPrice !== null ? formatGp(hoveredPoint.highPrice) : "—"}
                </div>
                <div className="text-[#ed812c]">
                  Sell: {hoveredPoint.lowPrice !== null ? formatGp(hoveredPoint.lowPrice) : "—"}
                </div>
              </div>
            )}
          </div>

          <div className="font-ui mt-2 flex justify-between px-1 text-[11px] text-[#9aa9a1]">
            <span>{formatAxisTime(geometry.firstTimestamp, timeframe)}</span>
            <span className="uppercase">{timeframe} window</span>
            <span>{formatAxisTime(geometry.lastTimestamp, timeframe)}</span>
          </div>
        </>
      )}
    </section>
  );
};
