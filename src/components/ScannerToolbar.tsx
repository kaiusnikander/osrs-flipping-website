"use client";

import type { RefObject } from "react";
import type { MembershipFilter, SortColumn, SortOption } from "@/lib/flipping";
import { parseBudgetInput } from "@/lib/format";

type ScannerToolbarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  sortBy: SortColumn;
  onSortChange: (value: SortOption) => void;
  membership: MembershipFilter;
  onMembershipChange: (value: MembershipFilter) => void;
  budgetInput: string;
  onBudgetInputChange: (value: string) => void;
  includeRisky: boolean;
  onIncludeRiskyChange: (value: boolean) => void;
  autoRefresh: boolean;
  onAutoRefreshChange: (value: boolean) => void;
  refreshing: boolean;
  onRefresh: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
};

const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "profit", label: "Best 4h profit" },
  { value: "roi", label: "Best ROI" },
  { value: "volume", label: "Highest volume" },
  { value: "risk", label: "Lowest risk" },
];

const BUDGET_PRESETS: Array<{ label: string; value: string }> = [
  { label: "Any", value: "" },
  { label: "1M", value: "1m" },
  { label: "10M", value: "10m" },
  { label: "50M", value: "50m" },
  { label: "250M", value: "250m" },
];

const focusRingClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982] focus-visible:ring-offset-1 focus-visible:ring-offset-[#111713]";

export const ScannerToolbar = ({
  query,
  onQueryChange,
  sortBy,
  onSortChange,
  membership,
  onMembershipChange,
  budgetInput,
  onBudgetInputChange,
  includeRisky,
  onIncludeRiskyChange,
  autoRefresh,
  onAutoRefreshChange,
  refreshing,
  onRefresh,
  hasActiveFilters,
  onResetFilters,
  searchInputRef,
}: ScannerToolbarProps) => {
  const isInvalidBudget = budgetInput.trim().length > 0 && parseBudgetInput(budgetInput) === null;

  return (
    <div className="font-ui space-y-2.5">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative flex min-h-[44px] w-full items-center border-b border-[#e8f0eb] text-[#9aa9a1] sm:min-h-[36px] sm:w-64 lg:w-72">
            <span className="mr-2 text-sm" aria-hidden="true">
              ⌕
            </span>
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search items..."
              aria-label="Search items"
              className={`w-full bg-transparent py-2 pr-8 text-[13px] text-[#e8f0eb] placeholder-[#9aa9a1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982]`}
            />
            {!query && (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-0 hidden border border-[#2e3b34] bg-[#17201b] px-1.5 py-0.5 text-[10px] text-[#9aa9a1] sm:inline-block"
              >
                /
              </kbd>
            )}
          </label>

          <div
            className="inline-flex border border-[#2e3b34]"
            role="group"
            aria-label="Membership filter"
          >
            {(
              [
                { value: "all", label: "All" },
                { value: "members", label: "Members" },
                { value: "f2p", label: "F2P" },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={membership === option.value}
                onClick={() => onMembershipChange(option.value)}
                className={`min-h-[44px] cursor-pointer px-3 text-xs transition-colors sm:min-h-[34px] ${focusRingClass} ${
                  membership === option.value
                    ? "bg-[#e8f0eb] font-semibold text-[#111713]"
                    : "text-[#9aa9a1] hover:text-[#e8f0eb]"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Sort opportunities"
        >
          {SORT_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={sortBy === option.value}
              onClick={() => onSortChange(option.value)}
              className={`min-h-[44px] cursor-pointer border px-3 text-xs transition-colors sm:min-h-[34px] ${focusRingClass} ${
                sortBy === option.value
                  ? "border-[#e8f0eb] bg-[#e8f0eb] font-semibold text-[#111713]"
                  : "border-[#2e3b34] text-[#9aa9a1] hover:border-[#9aa9a1] hover:text-[#e8f0eb]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 border-y border-[#2e3b34] py-2 text-xs text-[#9aa9a1]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 tracking-wider uppercase">Budget:</span>
          {BUDGET_PRESETS.map((preset) => {
            const active = budgetInput.trim().toLowerCase() === preset.value;
            return (
              <button
                key={preset.label}
                type="button"
                aria-pressed={active}
                onClick={() => onBudgetInputChange(preset.value)}
                className={`min-h-[44px] min-w-[44px] cursor-pointer border px-2.5 text-xs transition-colors sm:min-h-[34px] sm:min-w-0 ${focusRingClass} ${
                  active
                    ? "border-[#36d982] bg-[#193b2b] text-[#36d982]"
                    : "border-[#2e3b34] text-[#9aa9a1] hover:text-[#e8f0eb]"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          <input
            type="text"
            value={budgetInput}
            onChange={(event) => onBudgetInputChange(event.target.value)}
            placeholder="Custom (e.g. 25m)"
            aria-label="Custom cash budget in GP"
            aria-invalid={isInvalidBudget}
            aria-describedby={isInvalidBudget ? "budget-input-hint" : undefined}
            className={`min-h-[44px] w-36 border bg-[#17201b] px-2.5 text-xs text-[#e8f0eb] placeholder-[#6d7d75] sm:min-h-[34px] ${focusRingClass} ${
              isInvalidBudget
                ? "border-[#f06d6d]"
                : "border-[#2e3b34] focus:border-[#36d982]"
            }`}
          />
          {isInvalidBudget && (
            <span id="budget-input-hint" role="alert" className="text-[11px] text-[#f06d6d]">
              Use e.g. 5m, 500k, or 10000000
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <label
            className={`flex min-h-[44px] cursor-pointer items-center gap-2 px-1 select-none hover:text-[#e8f0eb] sm:min-h-[34px] ${focusRingClass}`}
          >
            <input
              type="checkbox"
              checked={includeRisky}
              onChange={(event) => onIncludeRiskyChange(event.target.checked)}
              className="h-4 w-4 accent-[#36d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982]"
            />
            <span>Risky flips</span>
          </label>

          <label
            className={`flex min-h-[44px] cursor-pointer items-center gap-2 px-1 select-none hover:text-[#e8f0eb] sm:min-h-[34px] ${focusRingClass}`}
          >
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(event) => onAutoRefreshChange(event.target.checked)}
              className="h-4 w-4 accent-[#36d982] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36d982]"
            />
            <span>Auto (60s)</span>
          </label>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className={`min-h-[44px] cursor-pointer border border-[#665022] bg-[#3a2f16]/50 px-3 text-[#f0b34c] transition-colors hover:border-[#f0b34c] hover:text-[#ffe1a6] sm:min-h-[34px] ${focusRingClass}`}
            >
              Reset filters
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className={`min-h-[44px] cursor-pointer border border-[#2e3b34] px-3 text-[#e8f0eb] transition-colors hover:border-[#36d982] hover:text-[#36d982] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[34px] ${focusRingClass}`}
          >
            {refreshing ? "Refreshing..." : "Refresh now"}
          </button>
        </div>
      </div>
    </div>
  );
};
