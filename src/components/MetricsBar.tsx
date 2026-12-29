import { getBudgetAdjustedMetrics, type FlipOpportunity } from "@/lib/flipping";
import { formatCompactGp, formatNumber, formatPercent } from "@/lib/format";

type MetricsBarProps = {
  items: FlipOpportunity[];
  totalScanned: number;
  maxBudgetGp: number | null;
};

export const MetricsBar = ({ items, totalScanned, maxBudgetGp }: MetricsBarProps) => {
  const avgRoi = items.length
    ? items.reduce((sum, item) => sum + item.roi, 0) / items.length
    : 0;

  const topProfit = items.reduce((best, item) => {
    const { profit } = getBudgetAdjustedMetrics(item, maxBudgetGp);
    return Math.max(best, profit);
  }, 0);

  const lowRiskCount = items.filter((item) => item.riskLevel === "low").length;

  return (
    <section
      aria-label="Market summary metrics"
      className="grid grid-cols-2 border-t border-b border-t-[#e8f0eb] border-b-[#2e3b34] py-7 md:grid-cols-4"
    >
      <div className="border-r border-[#2e3b34] pr-4">
        <span className="font-ui block text-[10px] tracking-[0.11em] text-[#9aa9a1] uppercase">
          Qualifying flips
        </span>
        <strong className="my-2 block text-3xl font-normal text-[#e8f0eb]">
          {items.length ? formatNumber(items.length) : "0"}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          Of {formatNumber(totalScanned)} scanned items
        </small>
      </div>

      <div className="pl-4 md:border-r md:border-[#2e3b34] md:px-6">
        <span className="font-ui block text-[10px] tracking-[0.11em] text-[#9aa9a1] uppercase">
          Avg. post-tax ROI
        </span>
        <strong className="my-2 block text-3xl font-normal text-[#e8f0eb]">
          {items.length ? formatPercent(avgRoi) : "—"}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          After 2% GE tax (5M cap)
        </small>
      </div>

      <div className="mt-6 border-r border-[#2e3b34] pr-4 md:mt-0 md:px-6">
        <span className="font-ui block text-[10px] tracking-[0.11em] text-[#9aa9a1] uppercase">
          Top est. 4h profit
        </span>
        <strong className="my-2 block text-3xl font-normal text-[#e8f0eb]">
          {topProfit > 0 ? formatCompactGp(topProfit) : "—"}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          {maxBudgetGp ? `Within ${formatCompactGp(maxBudgetGp)} budget` : "Capped by limit & liquidity"}
        </small>
      </div>

      <div className="mt-6 pl-4 md:mt-0 md:pl-6">
        <span className="font-ui block text-[10px] tracking-[0.11em] text-[#9aa9a1] uppercase">
          Low-risk flips
        </span>
        <strong className="my-2 block text-3xl font-normal text-[#e8f0eb]">
          {formatNumber(lowRiskCount)}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          Liquid & stable vs. 1h avg
        </small>
      </div>
    </section>
  );
};
