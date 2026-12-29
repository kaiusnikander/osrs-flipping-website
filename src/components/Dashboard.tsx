"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { MetricsBar } from "@/components/MetricsBar";
import { OpportunitiesTable } from "@/components/OpportunitiesTable";
import { PriceChart } from "@/components/PriceChart";
import { ScannerToolbar } from "@/components/ScannerToolbar";
import {
  filterOpportunities,
  sortOpportunities,
  type MarketResponse,
  type MembershipFilter,
  type PricePoint,
  type SortOption,
  type Timeframe,
} from "@/lib/flipping";
import { formatNumber, parseBudgetInput } from "@/lib/format";

type DashboardProps = {
  initialData: MarketResponse;
};

const AUTO_REFRESH_INTERVAL_MS = 60_000;

export const Dashboard = ({ initialData }: DashboardProps) => {
  const [market, setMarket] = useState<MarketResponse>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("profit");
  const [membership, setMembership] = useState<MembershipFilter>("all");
  const [budgetInput, setBudgetInput] = useState("");
  const [includeRisky, setIncludeRisky] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [selectedItemId, setSelectedItemId] = useState<number | null>(
    () => initialData.items.find((item) => item.isStrictPass)?.id ?? initialData.items[0]?.id ?? null,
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

  const maxBudgetGp = useMemo(() => parseBudgetInput(budgetInput), [budgetInput]);

  const displayedItems = useMemo(() => {
    const filtered = filterOpportunities(market.items, {
      query,
      membership,
      maxBudgetGp,
      includeRisky,
    });
    return sortOpportunities(filtered, sortBy, maxBudgetGp);
  }, [market.items, query, membership, maxBudgetGp, includeRisky, sortBy]);

  const selectedItem = useMemo(() => {
    if (!displayedItems.length) return null;
    return (
      displayedItems.find((item) => item.id === selectedItemId) ??
      market.items.find((item) => item.id === selectedItemId) ??
      displayedItems[0]
    );
  }, [displayedItems, market.items, selectedItemId]);

  const activeItemId = selectedItem?.id ?? null;
  const chartRequestKey = activeItemId !== null ? `${activeItemId}:${timeframe}` : null;
  const chartLoading = chartRequestKey !== null && chartState.key !== chartRequestKey;
  const pricePoints = chartState.key === chartRequestKey ? chartState.points : [];
  const chartError = chartState.key === chartRequestKey ? chartState.error : null;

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

  const lastUpdatedLabel = useMemo(() => {
    const date = new Date(market.fetchedAt);
    if (Number.isNaN(date.getTime())) return "Just now";
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }, [market.fetchedAt]);

  return (
    <main className="mx-auto max-w-[1440px] px-[5vw]">
      <header className="font-ui flex h-20 items-center justify-between border-b border-[#2e3b34] text-xs tracking-[0.08em]">
        <div className="flex items-center gap-3 font-extrabold tracking-[0.16em] text-[#e8f0eb]">
          <span className="grid h-8.5 w-8.5 place-items-center rounded-full bg-[#e8f0eb] text-[10px] tracking-normal text-[#111713]">
            GE
          </span>
          GE SCOUT
        </div>

        <div className="flex items-center gap-3 text-[#9aa9a1]">
          <span
            className={`h-2 w-2 rounded-full ${
              market.source === "live" ? "bg-[#36d982]" : "bg-[#f0b34c]"
            }`}
          />
          <span>{market.source === "live" ? "LIVE WIKI DATA" : "DATABASE FALLBACK"}</span>
          <span className="hidden h-3.5 w-px bg-[#2e3b34] sm:inline-block" />
          <span className="hidden sm:inline">Updated {lastUpdatedLabel}</span>
        </div>
      </header>

      <section className="flex flex-col justify-between gap-8 py-16 md:flex-row md:items-end md:py-20">
        <div>
          <p className="font-ui mb-4 text-[11px] font-bold tracking-[0.16em] text-[#36d982] uppercase">
            Grand Exchange / Market Intelligence
          </p>
          <h1 className="m-0 text-[clamp(44px,6vw,84px)] leading-[0.96] font-normal tracking-[-0.045em] text-[#e8f0eb]">
            Find the spread.
            <br />
            <em className="text-[#36d982] italic">Make the flip.</em>
          </h1>
          <p className="font-ui mt-6 max-w-[480px] text-base leading-relaxed text-[#9aa9a1]">
            Live Grand Exchange scanner across {formatNumber(market.totalScanned)} OSRS items.
            Post-tax margins, realistic 4-hour profit caps, and spike filtering built in.
          </p>
        </div>

        <div className="font-ui min-w-[210px] border-l border-[#2e3b34] pl-6">
          <span className="block text-[11px] text-[#9aa9a1]">Price source</span>
          <strong className="my-2 block font-serif text-xl font-normal text-[#e8f0eb]">
            {market.source === "live" ? "OSRS Wiki API v1" : "SQLite Snapshot"}
          </strong>
          <small className="block text-[11px] text-[#9aa9a1]">
            Server cache 60s · Mapping 24h
          </small>
        </div>
      </section>

      <MetricsBar
        items={displayedItems}
        totalScanned={market.totalScanned}
        maxBudgetGp={maxBudgetGp}
      />

      <section className="py-16" id="opportunities">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-ui mb-2 text-[11px] font-bold tracking-[0.16em] text-[#36d982] uppercase">
              Scanner
            </p>
            <h2 className="m-0 text-4xl font-normal tracking-[-0.035em] text-[#e8f0eb]">
              Top opportunities
            </h2>
          </div>

          {refreshError && (
            <p className="font-ui m-0 text-xs text-[#f0b34c]" role="status">
              {refreshError}
            </p>
          )}
        </div>

        <ScannerToolbar
          query={query}
          onQueryChange={setQuery}
          sortBy={sortBy}
          onSortChange={setSortBy}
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
        />

        {selectedItem && (
          <PriceChart
            item={selectedItem}
            points={pricePoints}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
            loading={chartLoading}
            error={chartError}
          />
        )}

        <div className="mt-6">
          <OpportunitiesTable
            items={displayedItems}
            selectedItemId={selectedItem?.id ?? null}
            onSelectItem={(item) => setSelectedItemId(item.id)}
            maxBudgetGp={maxBudgetGp}
          />
        </div>
      </section>

      <footer className="font-ui flex flex-col justify-between gap-2 border-t border-[#2e3b34] py-7 text-[10px] tracking-[0.1em] text-[#9aa9a1] uppercase sm:flex-row">
        <span>
          GE SCOUT <b className="ml-2 font-normal text-[#36d982]">v0.2.0</b>
        </span>
        <span>
          Built for the flipping community <i className="ml-2 text-[#d4ef61] not-italic">◆</i>
        </span>
      </footer>
    </main>
  );
};
