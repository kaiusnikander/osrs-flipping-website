"use client";

import { useState } from "react";
import {
  getBudgetAdjustedMetrics,
  type FlipOpportunity,
  type RiskLevel,
} from "@/lib/flipping";
import {
  formatCompactGp,
  formatGp,
  formatNumber,
  formatPercent,
  formatSignedGp,
} from "@/lib/format";

type OpportunitiesTableProps = {
  items: FlipOpportunity[];
  selectedItemId: number | null;
  onSelectItem: (item: FlipOpportunity) => void;
  maxBudgetGp: number | null;
};

const INITIAL_VISIBLE_ROWS = 50;

const RISK_STYLES: Record<RiskLevel, { label: string; className: string }> = {
  low: { label: "Low", className: "bg-[#193b2b] text-[#36d982]" },
  medium: { label: "Med", className: "bg-[#3a2f16] text-[#f0b34c]" },
  high: { label: "High", className: "bg-[#3d1c1c] text-[#f06d6d]" },
};

export const OpportunitiesTable = ({
  items,
  selectedItemId,
  onSelectItem,
  maxBudgetGp,
}: OpportunitiesTableProps) => {
  const [showAll, setShowAll] = useState(false);

  const visibleItems = showAll ? items : items.slice(0, INITIAL_VISIBLE_ROWS);
  const hasMore = items.length > INITIAL_VISIBLE_ROWS;

  if (!items.length) {
    return (
      <div className="font-ui border border-[#2e3b34] bg-[#17201b] px-6 py-12 text-center text-sm text-[#9aa9a1]">
        No items match your current filters. Try raising your budget, clearing search, or enabling
        risky flips.
      </div>
    );
  }

  return (
    <div className="font-ui">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] border-collapse text-[13px]">
          <thead>
            <tr className="border-y border-[#2e3b34] text-left text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase">
              <th className="px-3 py-3.5 font-normal">Item</th>
              <th className="px-3 py-3.5 font-normal">Buy Price</th>
              <th className="px-3 py-3.5 font-normal">Sell Price</th>
              <th className="px-3 py-3.5 font-normal">Margin (Net)</th>
              <th className="px-3 py-3.5 font-normal">Est. 4h Profit</th>
              <th className="px-3 py-3.5 font-normal">ROI</th>
              <th className="px-3 py-3.5 font-normal">Risk</th>
              <th className="px-3 py-3.5 font-normal">Buy Limit</th>
              <th className="px-3 py-3.5 font-normal">Volume / 24h</th>
            </tr>
          </thead>
          <tbody>
            {visibleItems.map((item) => {
              const isSelected = item.id === selectedItemId;
              const budgetMetrics = getBudgetAdjustedMetrics(item, maxBudgetGp);
              const riskMeta = RISK_STYLES[item.riskLevel];
              const isPositiveMargin = item.margin > 0;
              const riskTitle = [
                `Risk score: ${item.riskScore}/100`,
                `1h deviation: ${formatPercent(item.priceDeviation * 100, 1)}`,
                item.flags.length ? `Flags: ${item.flags.join(", ")}` : null,
              ]
                .filter(Boolean)
                .join(" | ");

              return (
                <tr
                  key={item.id}
                  tabIndex={0}
                  onClick={() => onSelectItem(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelectItem(item);
                    }
                  }}
                  aria-current={isSelected ? "true" : undefined}
                  data-selected={isSelected ? "true" : undefined}
                  className={`cursor-pointer border-b border-[#2e3b34] transition-colors outline-none focus-visible:bg-[#1f3027] ${
                    isSelected ? "bg-[#192820]" : "hover:bg-[#17211c]"
                  }`}
                >
                  <td className="px-3 py-4">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                          isSelected ? "bg-[#36d982]" : "bg-transparent"
                        }`}
                      />
                      <div>
                        <strong className="font-semibold text-[#e8f0eb]">{item.name}</strong>
                        {!item.members && (
                          <span className="ml-2 border border-[#2e3b34] px-1.5 py-0.5 text-[10px] text-[#9aa9a1]">
                            F2P
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="px-3 py-4 text-[#e8f0eb]">{formatGp(item.buyPrice)}</td>

                  <td className="px-3 py-4 text-[#e8f0eb]">{formatGp(item.sellPrice)}</td>

                  <td
                    className={`px-3 py-4 font-bold ${
                      isPositiveMargin ? "text-[#36d982]" : "text-[#f06d6d]"
                    }`}
                    title={`After-tax sell: ${formatGp(item.afterTaxSell)} (GE tax: ${formatGp(item.tax)})`}
                  >
                    {formatSignedGp(item.margin)}
                  </td>

                  <td className="px-3 py-4">
                    <div className="font-semibold text-[#d4ef61]">
                      {formatCompactGp(budgetMetrics.profit)}
                    </div>
                    <div className="text-[11px] text-[#9aa9a1]">
                      × {formatNumber(budgetMetrics.quantity)}{" "}
                      {maxBudgetGp ? "in budget" : "est. 4h"}
                    </div>
                  </td>

                  <td className="px-3 py-4">
                    <span
                      className={`inline-block px-2 py-1 text-xs font-medium ${
                        isPositiveMargin
                          ? "bg-[#193b2b] text-[#36d982]"
                          : "bg-[#3d1c1c] text-[#f06d6d]"
                      }`}
                    >
                      {formatPercent(item.roi)}
                    </span>
                  </td>

                  <td className="px-3 py-4">
                    <span
                      title={riskTitle}
                      className={`inline-block px-2 py-1 text-[11px] font-semibold ${riskMeta.className}`}
                    >
                      {riskMeta.label}
                    </span>
                  </td>

                  <td className="px-3 py-4 text-[#e8f0eb]">
                    {item.buyLimit > 0 ? formatNumber(item.buyLimit) : "—"}
                  </td>

                  <td className="px-3 py-4 text-[#9aa9a1]">{formatNumber(item.volume)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {hasMore && (
        <div className="mt-4 flex items-center justify-between text-xs text-[#9aa9a1]">
          <span>
            Showing {visibleItems.length} of {formatNumber(items.length)} matching items
          </span>
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="cursor-pointer border border-[#2e3b34] px-4 py-2 text-[#e8f0eb] transition-colors hover:border-[#36d982] hover:text-[#36d982]"
          >
            {showAll ? `Show top ${INITIAL_VISIBLE_ROWS}` : `Show all ${formatNumber(items.length)} items`}
          </button>
        </div>
      )}
    </div>
  );
};
