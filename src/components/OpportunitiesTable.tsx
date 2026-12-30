"use client";

import { useState } from "react";
import {
  getBudgetAdjustedMetrics,
  getOsrsWikiIconUrl,
  type ExcludedItemDiagnosis,
  type FlipOpportunity,
  type RiskLevel,
  type SortColumn,
  type SortDirection,
} from "@/lib/flipping";
import {
  formatCompact,
  formatCompactGp,
  formatGp,
  formatNumber,
  formatPercent,
  formatSignedGp,
} from "@/lib/format";

export type FilterRecoveryAction = {
  label: string;
  actionLabel: string;
  onAction: () => void;
};

type OpportunitiesTableProps = {
  items: FlipOpportunity[];
  selectedItemId: number | null;
  onSelectItem: (item: FlipOpportunity) => void;
  maxBudgetGp: number | null;
  sortBy: SortColumn;
  sortDirection: SortDirection;
  onColumnSort: (column: SortColumn) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  hiddenFilterReasons: FilterRecoveryAction[];
  lookupMatches: ExcludedItemDiagnosis[];
  lookupLoading: boolean;
  query: string;
};

const INITIAL_VISIBLE_ROWS = 50;

const RISK_STYLES: Record<RiskLevel, { label: string; className: string }> = {
  low: { label: "Low", className: "bg-[#193b2b] text-[#36d982]" },
  medium: { label: "Med", className: "bg-[#3a2f16] text-[#f0b34c]" },
  high: { label: "High", className: "bg-[#3d1c1c] text-[#f06d6d]" },
};

const COLUMNS: Array<{ key: SortColumn; label: string; className?: string }> = [
  { key: "name", label: "Item", className: "sticky left-0 z-30 bg-[#111713]" },
  { key: "buyPrice", label: "Buy" },
  { key: "sellPrice", label: "Sell" },
  { key: "margin", label: "Margin" },
  { key: "profit", label: "Est. 4h Profit" },
  { key: "roi", label: "ROI" },
  { key: "risk", label: "Risk" },
  { key: "buyLimit", label: "Limit" },
  { key: "volume", label: "Vol / 24h" },
];

const RowSprite = ({ icon, size = 24 }: { icon?: string; size?: number }) => {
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
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  );
};

export const OpportunitiesTable = ({
  items,
  selectedItemId,
  onSelectItem,
  maxBudgetGp,
  sortBy,
  sortDirection,
  onColumnSort,
  hasActiveFilters,
  onResetFilters,
  hiddenFilterReasons,
  lookupMatches,
  lookupLoading,
  query,
}: OpportunitiesTableProps) => {
  const [showAll, setShowAll] = useState(false);

  const visibleItems = showAll ? items : items.slice(0, INITIAL_VISIBLE_ROWS);
  const hasMore = items.length > INITIAL_VISIBLE_ROWS;
  const trimmedQuery = query.trim();

  if (!items.length) {
    return (
      <div className="font-ui space-y-4 border border-[#2e3b34] bg-[#17201b] p-5 text-sm text-[#9aa9a1]">
        <div className="space-y-2 text-center">
          <p className="m-0 text-base text-[#e8f0eb]">
            No qualifying flips match your current filters.
          </p>
          {hiddenFilterReasons.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {hiddenFilterReasons.map((reason) => (
                <div
                  key={reason.label}
                  className="inline-flex items-center gap-2 border border-[#2e3b34] bg-[#131a16] px-3 py-1.5 text-xs"
                >
                  <span>{reason.label}</span>
                  <button
                    type="button"
                    onClick={reason.onAction}
                    className="min-h-[32px] cursor-pointer border border-[#36d982]/60 px-2 text-[#36d982] transition-colors hover:bg-[#193b2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982]"
                  >
                    {reason.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
          {hasActiveFilters && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] cursor-pointer border border-[#e8f0eb] bg-[#e8f0eb] px-4 text-xs font-semibold text-[#111713] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:min-h-[34px]"
              >
                Reset all filters
              </button>
            </div>
          )}
        </div>

        {trimmedQuery.length >= 2 && (
          <div className="border-t border-[#2e3b34] pt-4">
            <h3 className="m-0 mb-2.5 text-xs font-semibold tracking-wider text-[#e8f0eb] uppercase">
              Why these items didn&apos;t qualify
            </h3>
            {lookupLoading ? (
              <p className="m-0 text-xs text-[#9aa9a1]">
                Checking live market status for &ldquo;{trimmedQuery}&rdquo;...
              </p>
            ) : lookupMatches.length > 0 ? (
              <ul className="m-0 list-none space-y-2 p-0">
                {lookupMatches.map((match) => (
                  <li
                    key={match.id}
                    className="flex flex-col justify-between gap-2 border border-[#2e3b34] bg-[#131a16] px-3 py-2.5 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <RowSprite key={match.icon ?? String(match.id)} icon={match.icon} size={24} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-[#e8f0eb]">{match.name}</strong>
                          {!match.members && (
                            <span className="border border-[#2e3b34] px-1 py-0.5 text-[9px] text-[#9aa9a1]">
                              F2P
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#9aa9a1]">
                          Buy: {match.buyPrice !== null ? formatGp(match.buyPrice) : "—"} · Sell:{" "}
                          {match.sellPrice !== null ? formatGp(match.sellPrice) : "—"} · Net:{" "}
                          <span
                            className={
                              match.margin !== null && match.margin > 0
                                ? "text-[#36d982]"
                                : match.margin !== null && match.margin < 0
                                  ? "text-[#f06d6d]"
                                  : "text-[#9aa9a1]"
                            }
                          >
                            {match.margin !== null ? formatSignedGp(match.margin) : "—"}
                          </span>
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 self-start border px-2 py-1 text-[11px] sm:self-center ${
                        match.status === "risky"
                          ? "border-[#665022] bg-[#3a2f16] text-[#f0b34c]"
                          : "border-[#6b2d2d] bg-[#3d1c1c] text-[#f06d6d]"
                      }`}
                    >
                      {match.reason}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-xs text-[#9aa9a1]">
                No tradeable OSRS item found matching &ldquo;{trimmedQuery}&rdquo;.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="font-ui">
      {/* Mobile Flip Card view (< 640px) — zero horizontal scrolling needed */}
      <div className="space-y-2.5 sm:hidden" role="list" aria-label="Flipping opportunities">
        {visibleItems.map((item) => {
          const isSelected = item.id === selectedItemId;
          const budgetMetrics = getBudgetAdjustedMetrics(item, maxBudgetGp);
          const riskMeta = RISK_STYLES[item.riskLevel];
          const isPositiveMargin = item.margin > 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectItem(item)}
              aria-current={isSelected ? "true" : undefined}
              data-selected={isSelected ? "true" : undefined}
              className={`block w-full cursor-pointer border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] ${
                isSelected
                  ? "border-[#36d982] bg-[#192820]"
                  : "border-[#2e3b34] bg-[#17201b] hover:border-[#4b6155]"
              }`}
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <RowSprite key={item.icon ?? String(item.id)} icon={item.icon} size={26} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#e8f0eb]">{item.name}</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      {!item.members && (
                        <span className="border border-[#2e3b34] px-1 py-0.5 text-[9px] text-[#9aa9a1]">
                          F2P
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-medium ${
                          isPositiveMargin
                            ? "bg-[#193b2b] text-[#36d982]"
                            : "bg-[#3d1c1c] text-[#f06d6d]"
                        }`}
                      >
                        {formatPercent(item.roi)} ROI
                      </span>
                    </div>
                  </div>
                </div>
                <span className={`shrink-0 px-2 py-1 text-[11px] font-semibold ${riskMeta.className}`}>
                  {riskMeta.label}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-y border-[#24302a] py-2 text-xs">
                <div>
                  <span className="block text-[10px] text-[#9aa9a1] uppercase">Buy Offer</span>
                  <strong className="whitespace-nowrap text-[#e8f0eb]">
                    {formatGp(item.buyPrice)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] text-[#9aa9a1] uppercase">Sell Offer</span>
                  <strong className="whitespace-nowrap text-[#e8f0eb]">
                    {formatGp(item.sellPrice)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] text-[#9aa9a1] uppercase">Margin (Net)</span>
                  <strong
                    className={`whitespace-nowrap ${
                      isPositiveMargin ? "text-[#36d982]" : "text-[#f06d6d]"
                    }`}
                  >
                    {formatSignedGp(item.margin)}
                  </strong>
                </div>
                <div>
                  <span className="block text-[10px] text-[#9aa9a1] uppercase">Est. 4h Profit</span>
                  <strong className="whitespace-nowrap text-[#d4ef61]">
                    {formatCompactGp(budgetMetrics.profit)}
                  </strong>{" "}
                  <span className="text-[10px] text-[#9aa9a1]">
                    ×{formatNumber(budgetMetrics.quantity)}
                  </span>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9aa9a1]">
                <span>Cap: {formatCompactGp(budgetMetrics.capitalRequired)}</span>
                <span>Limit: {item.buyLimit > 0 ? formatNumber(item.buyLimit) : "—"}</span>
                <span>Vol: {formatCompact(item.volume)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Tablet / Desktop Table view (>= 640px) */}
      <div
        tabIndex={0}
        aria-label="Opportunities table scroll area"
        className="hidden overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:block xl:overflow-x-visible"
      >
        <table className="w-full min-w-[780px] border-collapse text-[13px] xl:min-w-0">
          <thead className="sticky top-0 z-20 bg-[#111713]">
            <tr className="border-y border-[#2e3b34] text-left text-[10px] tracking-[0.08em] text-[#9aa9a1] uppercase">
              {COLUMNS.map((col) => {
                const isActive = sortBy === col.key;
                const ariaSort = isActive
                  ? sortDirection === "asc"
                    ? "ascending"
                    : "descending"
                  : "none";
                return (
                  <th
                    key={col.key}
                    aria-sort={ariaSort}
                    className={`px-2.5 py-2.5 font-normal whitespace-nowrap ${col.className ?? ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => onColumnSort(col.key)}
                      className={`inline-flex cursor-pointer items-center gap-1 uppercase transition-colors hover:text-[#e8f0eb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] ${
                        isActive ? "font-semibold text-[#36d982]" : "text-[#9aa9a1]"
                      }`}
                    >
                      <span>{col.label}</span>
                      <span aria-hidden="true" className="text-[10px]">
                        {isActive ? (sortDirection === "asc" ? "↑" : "↓") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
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
                  className={`group cursor-pointer border-b border-[#2e3b34] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#36d982] ${
                    isSelected ? "bg-[#192820]" : "bg-[#111713] hover:bg-[#17211c]"
                  }`}
                >
                  <td
                    className={`sticky left-0 z-10 px-2.5 py-2.5 transition-colors ${
                      isSelected
                        ? "bg-[#192820]"
                        : "bg-[#111713] group-hover:bg-[#17211c]"
                    }`}
                  >
                    <div className="flex min-w-[160px] items-center gap-2">
                      <span
                        className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                          isSelected ? "bg-[#36d982]" : "bg-transparent"
                        }`}
                      />
                      <RowSprite key={item.icon ?? String(item.id)} icon={item.icon} size={24} />
                      <div className="min-w-0">
                        <strong className="font-semibold text-[#e8f0eb]">{item.name}</strong>
                        {!item.members && (
                          <span className="ml-1.5 border border-[#2e3b34] px-1 py-0.5 text-[9px] text-[#9aa9a1]">
                            F2P
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5 whitespace-nowrap text-[#e8f0eb]">
                    {formatGp(item.buyPrice)}
                  </td>

                  <td className="px-2.5 py-2.5 whitespace-nowrap text-[#e8f0eb]">
                    {formatGp(item.sellPrice)}
                  </td>

                  <td
                    className={`px-2.5 py-2.5 font-bold whitespace-nowrap ${
                      isPositiveMargin ? "text-[#36d982]" : "text-[#f06d6d]"
                    }`}
                    title={
                      item.conversionFee > 0
                        ? `After-tax sell: ${formatGp(item.afterTaxSell)} (10% bond fee: ${formatGp(item.conversionFee)})`
                        : `After-tax sell: ${formatGp(item.afterTaxSell)} (GE tax: ${formatGp(item.tax)})`
                    }
                  >
                    {formatSignedGp(item.margin)}
                  </td>

                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <div
                      className="font-semibold text-[#d4ef61]"
                      title={`Capital required: ${formatGp(budgetMetrics.capitalRequired)}`}
                    >
                      {formatCompactGp(budgetMetrics.profit)}
                    </div>
                    <div className="text-[11px] text-[#9aa9a1]">
                      × {formatNumber(budgetMetrics.quantity)}{" "}
                      {maxBudgetGp ? "in budget" : "est. 4h"}
                    </div>
                  </td>

                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <span
                      className={`inline-block px-2 py-0.5 text-xs font-medium ${
                        isPositiveMargin
                          ? "bg-[#193b2b] text-[#36d982]"
                          : "bg-[#3d1c1c] text-[#f06d6d]"
                      }`}
                    >
                      {formatPercent(item.roi)}
                    </span>
                  </td>

                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <span
                      title={riskTitle}
                      className={`inline-block px-2 py-0.5 text-[11px] font-semibold ${riskMeta.className}`}
                    >
                      {riskMeta.label}
                    </span>
                  </td>

                  <td className="px-2.5 py-2.5 whitespace-nowrap text-[#e8f0eb]">
                    {item.buyLimit > 0 ? formatNumber(item.buyLimit) : "—"}
                  </td>

                  <td
                    className="px-2.5 py-2.5 whitespace-nowrap text-[#9aa9a1]"
                    title={`${formatNumber(item.volume)} traded in 24h`}
                  >
                    {formatCompact(item.volume)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {hasMore && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9aa9a1]">
          <span>
            Showing {visibleItems.length} of {formatNumber(items.length)} matching items
          </span>
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="min-h-[44px] cursor-pointer border border-[#2e3b34] px-4 text-[#e8f0eb] transition-colors hover:border-[#36d982] hover:text-[#36d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] sm:min-h-[34px]"
          >
            {showAll
              ? `Show top ${INITIAL_VISIBLE_ROWS}`
              : `Show all ${formatNumber(items.length)} items`}
          </button>
        </div>
      )}
    </div>
  );
};
