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
      className="grid grid-cols-2 border-y border-[#2e3b34] py-3.5 md:grid-cols-4"
    >
      <div className="border-r border-[#2e3b34] pr-3">
        <span className="font-ui block text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase">
          Qualifying flips
        </span>
        <strong className="my-0.5 block text-2xl font-normal text-[#e8f0eb]">
          {items.length ? formatNumber(items.length) : "0"}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          Of {formatNumber(totalScanned)} scanned
        </small>
      </div>

      <div className="pl-3 md:border-r md:border-[#2e3b34] md:px-5">
        <span className="font-ui block text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase">
          Avg. post-tax ROI
        </span>
        <strong className="my-0.5 block text-2xl font-normal text-[#e8f0eb]">
          {items.length ? formatPercent(avgRoi) : "—"}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          After 2% tax (5M cap)
        </small>
      </div>

      <div className="mt-3 border-r border-[#2e3b34] pr-3 md:mt-0 md:px-5">
        <span className="font-ui block text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase">
          Top est. 4h profit
        </span>
        <strong className="my-0.5 block text-2xl font-normal text-[#e8f0eb]">
          {topProfit > 0 ? formatCompactGp(topProfit) : "—"}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          {maxBudgetGp ? `Within ${formatCompactGp(maxBudgetGp)}` : "Limit & liquidity capped"}
        </small>
      </div>

      <div className="mt-3 pl-3 md:mt-0 md:pl-5">
        <span className="font-ui block text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase">
          Low-risk flips
        </span>
        <strong className="my-0.5 block text-2xl font-normal text-[#e8f0eb]">
          {formatNumber(lowRiskCount)}
        </strong>
        <small className="font-ui block text-[11px] text-[#36d982]">
          Liquid &amp; stable vs. 1h
        </small>
      </div>
    </section>
  );
};
