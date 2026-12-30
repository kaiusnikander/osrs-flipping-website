"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MetricsBar } from "@/components/MetricsBar";
import {
  OpportunitiesTable,
  type FilterRecoveryAction,
} from "@/components/OpportunitiesTable";
import { PriceChart } from "@/components/PriceChart";
import { ScannerToolbar } from "@/components/ScannerToolbar";
import {
  filterOpportunities,
  getDefaultSortDirection,
  sortOpportunities,
  type ExcludedItemDiagnosis,
  type FlipOpportunity,
  type MarketResponse,
  type MembershipFilter,
  type PricePoint,
  type SortColumn,
  type SortDirection,
  type SortOption,
  type Timeframe,
} from "@/lib/flipping";
import { formatCompactGp, formatNumber, parseBudgetInput } from "@/lib/format";

type DashboardProps = {
  initialData: MarketResponse;
};

const AUTO_REFRESH_INTERVAL_MS = 60_000;

export const Dashboard = ({ initialData }: DashboardProps) => {
  const [market, setMarket] = useState<MarketResponse>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortColumn>("profit");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [membership, setMembership] = useState<MembershipFilter>("all");
  const [budgetInput, setBudgetInput] = useState("");
  const [includeRisky, setIncludeRisky] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [selectedItemId, setSelectedItemId] = useState<number | null>(
    () =>
      initialData.items.find((item) => item.isStrictPass)?.id ??
      initialData.items[0]?.id ??
      null,
  );
  const [timeframe, setTimeframe] = useState<Timeframe>("6h");
  const [chartState, setChartState] = useState<{
    key: string | null;
    points: PricePoint[];
    error: string | null;
  }>({
    key: null,
    points: [],
    error: null,
  });

  const [lookupState, setLookupState] = useState<{
    query: string | null;
    matches: ExcludedItemDiagnosis[];
  }>({
    query: null,
    matches: [],
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const inspectorRef = useRef<HTMLDivElement | null>(null);

  const maxBudgetGp = useMemo(() => parseBudgetInput(budgetInput), [budgetInput]);

  const hasActiveFilters =
    query.trim().length > 0 ||
    membership !== "all" ||
    budgetInput.trim().length > 0 ||
    includeRisky ||
    sortBy !== "profit" ||
    sortDirection !== "desc";

  const resetFilters = useCallback(() => {
    setQuery("");
    setMembership("all");
    setBudgetInput("");
    setIncludeRisky(false);
    setSortBy("profit");
    setSortDirection("desc");
  }, []);

  const handlePresetSort = useCallback((nextSort: SortOption) => {
    setSortBy(nextSort);
    setSortDirection(getDefaultSortDirection(nextSort));
  }, []);

  const handleColumnSort = useCallback(
    (column: SortColumn) => {
      if (sortBy === column) {
        setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      } else {
        setSortBy(column);
        setSortDirection(getDefaultSortDirection(column));
      }
    },
    [sortBy],
  );

  const displayedItems = useMemo(() => {
    const filtered = filterOpportunities(market.items, {
      query,
      membership,
      maxBudgetGp,
      includeRisky,
    });
    return sortOpportunities(filtered, sortBy, maxBudgetGp, sortDirection);
  }, [market.items, query, membership, maxBudgetGp, includeRisky, sortBy, sortDirection]);

  const hiddenFilterReasons = useMemo<FilterRecoveryAction[]>(() => {
    if (displayedItems.length > 0) return [];

    const reasons: FilterRecoveryAction[] = [];

    if (maxBudgetGp !== null) {
      const withoutBudget = filterOpportunities(market.items, {
        query,
        membership,
        maxBudgetGp: null,
        includeRisky,
      });
      if (withoutBudget.length > 0) {
        reasons.push({
          label: `${formatNumber(withoutBudget.length)} match${withoutBudget.length === 1 ? "es" : ""} exceed your ${formatCompactGp(maxBudgetGp)} budget`,
          actionLabel: "Clear budget",
          onAction: () => setBudgetInput(""),
        });
      }
    }

    if (membership !== "all") {
      const allMemberships = filterOpportunities(market.items, {
        query,
        membership: "all",
        maxBudgetGp,
        includeRisky,
      });
      if (allMemberships.length > 0) {
        const otherLabel = membership === "f2p" ? "Members" : "F2P";
        reasons.push({
          label: `${formatNumber(allMemberships.length)} match${allMemberships.length === 1 ? "es" : ""} available in ${otherLabel}`,
          actionLabel: "Switch to All",
          onAction: () => setMembership("all"),
        });
      }
    }

    if (!includeRisky) {
      const withRisky = filterOpportunities(market.items, {
        query,
        membership,
        maxBudgetGp,
        includeRisky: true,
      });
      if (withRisky.length > 0) {
        reasons.push({
          label: `${formatNumber(withRisky.length)} match${withRisky.length === 1 ? "es" : ""} available under risky flips`,
          actionLabel: "Include risky flips",
          onAction: () => setIncludeRisky(true),
        });
      }
    }

    return reasons;
  }, [displayedItems.length, market.items, query, membership, maxBudgetGp, includeRisky]);

  const selectedItem = useMemo(() => {
    if (!displayedItems.length) return null;
    return displayedItems.find((item) => item.id === selectedItemId) ?? displayedItems[0];
  }, [displayedItems, selectedItemId]);

  const handleSelectItem = useCallback((item: FlipOpportunity) => {
    setSelectedItemId(item.id);

    if (typeof window !== "undefined" && window.innerWidth < 1024 && inspectorRef.current) {
      const rect = inspectorRef.current.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom < 80) {
        inspectorRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  }, []);

  const activeItemId = selectedItem?.id ?? null;
  const chartRequestKey = activeItemId !== null ? `${activeItemId}:${timeframe}` : null;
  const chartLoading = chartRequestKey !== null && chartState.key !== chartRequestKey;
  const pricePoints = chartState.key === chartRequestKey ? chartState.points : [];
  const chartError = chartState.key === chartRequestKey ? chartState.error : null;

  const trimmedQuery = query.trim();
  const lookupKey =
    displayedItems.length === 0 && trimmedQuery.length >= 2
      ? trimmedQuery.toLowerCase()
      : null;
  const lookupLoading = lookupKey !== null && lookupState.query !== lookupKey;
  const lookupMatches = lookupState.query === lookupKey ? lookupState.matches : [];

  const refreshMarket = useCallback(async (forceRefresh = false) => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const response = await fetch(forceRefresh ? "/api/items?refresh=1" : "/api/items");
      if (!response.ok) {
        throw new Error(`Refresh failed (${response.status})`);
      }
      const nextData = (await response.json()) as MarketResponse;
      setMarket(nextData);
    } catch {
      setRefreshError("Could not refresh live prices; keeping current market view.");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;

    const timer = window.setInterval(() => {
      void refreshMarket(false);
    }, AUTO_REFRESH_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [autoRefresh, refreshMarket]);

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    };

    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (activeItemId === null || chartRequestKey === null) {
      return;
    }

    const controller = new AbortController();

    fetch(`/api/items/${activeItemId}?range=${timeframe}`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Price history unavailable");
        }
        return response.json() as Promise<{ points?: PricePoint[] }>;
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        setChartState({
          key: chartRequestKey,
          points: result.points ?? [],
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setChartState({
          key: chartRequestKey,
          points: [],
          error: "Unable to load price history from RuneScape Wiki.",
        });
      });

    return () => controller.abort();
  }, [activeItemId, timeframe, chartRequestKey]);

  useEffect(() => {
    if (lookupKey === null) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/items/lookup?q=${encodeURIComponent(lookupKey)}`, {
        signal: controller.signal,
      })
        .then((response) => {
          if (!response.ok) {
            throw new Error("Lookup failed");
          }
          return response.json() as Promise<{ matches?: ExcludedItemDiagnosis[] }>;
        })
        .then((result) => {
          if (controller.signal.aborted) return;
          setLookupState({
            query: lookupKey,
            matches: result.matches ?? [],
          });
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          if (err instanceof DOMException && err.name === "AbortError") return;
          setLookupState({
            query: lookupKey,
            matches: [],
          });
        });
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [lookupKey]);

  const lastUpdatedLabel = useMemo(() => {
    const date = new Date(market.fetchedAt);
    if (Number.isNaN(date.getTime())) return "Just now";
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }, [market.fetchedAt]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 lg:px-6">
      <a
        href="#opportunities"
        className="font-ui sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:border focus:border-[#36d982] focus:bg-[#111713] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#36d982] focus:outline-none"
      >
        Skip to opportunities
      </a>

      {/* Compact workspace header bar so opportunities & inspector appear above the fold */}
      <header className="font-ui flex flex-wrap items-center justify-between gap-2 border-b border-[#2e3b34] py-3 text-xs tracking-[0.06em]">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2.5 font-extrabold tracking-[0.16em] text-[#e8f0eb]">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-[#e8f0eb] text-[10px] tracking-normal text-[#111713]">
              GE
            </span>
            <span>GE SCOUT</span>
          </div>
          <span className="hidden h-4 w-px bg-[#2e3b34] md:inline-block" />
          <p className="m-0 hidden truncate tracking-normal text-[#9aa9a1] md:block">
            Live OSRS Grand Exchange scanner across {formatNumber(market.totalScanned)} items ·
            exact 2% tax &amp; spike filtering
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-[11px] text-[#9aa9a1]">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              market.source === "live" ? "bg-[#36d982]" : "bg-[#f0b34c]"
            }`}
          />
          <span className="font-semibold tracking-[0.08em] text-[#e8f0eb]">
            {market.source === "live" ? "LIVE WIKI" : "SNAPSHOT"}
          </span>
          <span className="hidden h-3.5 w-px bg-[#2e3b34] min-[420px]:inline-block" />
          <span className="hidden min-[420px]:inline" suppressHydrationWarning>
            Updated {lastUpdatedLabel}
          </span>
        </div>
      </header>

      <main className="space-y-4 py-4">
        <MetricsBar
          items={displayedItems}
          totalScanned={market.totalScanned}
          maxBudgetGp={maxBudgetGp}
        />

        <section id="opportunities" aria-label="Flipping scanner workspace" className="space-y-3">
          {refreshError && (
            <p className="font-ui m-0 text-xs text-[#f0b34c]" role="status">
              {refreshError}
            </p>
          )}

          <ScannerToolbar
            query={query}
            onQueryChange={setQuery}
            sortBy={sortBy}
            onSortChange={handlePresetSort}
            membership={membership}
            onMembershipChange={setMembership}
            budgetInput={budgetInput}
            onBudgetInputChange={setBudgetInput}
            includeRisky={includeRisky}
            onIncludeRiskyChange={setIncludeRisky}
            autoRefresh={autoRefresh}
            onAutoRefreshChange={setAutoRefresh}
            refreshing={refreshing}
            onRefresh={() => void refreshMarket(true)}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={resetFilters}
            searchInputRef={searchInputRef}
          />

          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
            {selectedItem && (
              <div
                ref={inspectorRef}
                className="order-1 scroll-mt-3 lg:sticky lg:top-4 lg:order-2 lg:w-[400px] lg:shrink-0 xl:w-[440px]"
              >
                <PriceChart
                  item={selectedItem}
                  points={pricePoints}
                  timeframe={timeframe}
                  onTimeframeChange={setTimeframe}
                  loading={chartLoading}
                  error={chartError}
                  maxBudgetGp={maxBudgetGp}
                />
              </div>
            )}

            <div className="order-2 min-w-0 flex-1 lg:order-1">
              <OpportunitiesTable
                items={displayedItems}
                selectedItemId={selectedItem?.id ?? null}
                onSelectItem={handleSelectItem}
                maxBudgetGp={maxBudgetGp}
                sortBy={sortBy}
                sortDirection={sortDirection}
                onColumnSort={handleColumnSort}
                hasActiveFilters={hasActiveFilters}
                onResetFilters={resetFilters}
                hiddenFilterReasons={hiddenFilterReasons}
                lookupMatches={lookupMatches}
                lookupLoading={lookupLoading}
                query={query}
              />
            </div>
          </div>
        </section>
      </main>

      <footer className="font-ui mt-6 flex flex-col justify-between gap-2 border-t border-[#2e3b34] py-5 text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase sm:flex-row">
        <span>
          GE SCOUT <b className="ml-2 font-normal text-[#36d982]">v0.3.0</b>
        </span>
        <span>
          Built for the flipping community <i className="ml-2 text-[#d4ef61] not-italic">◆</i>
        </span>
      </footer>
    </div>
  );
};
