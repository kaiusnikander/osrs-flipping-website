# GE Scout

An OSRS Grand Exchange flipping analytics dashboard that scans the live RuneScape Wiki market, filters out stale or manipulated spreads, and ranks opportunities by realistic 4-hour post-tax profit, ROI, volume, and risk.

## Tech stack

- Next.js 16 with the App Router (SSR initial load + cached API routes)
- React 19 and TypeScript
- Tailwind CSS v4 through the PostCSS plugin
- Prisma ORM with SQLite (offline fallback snapshots)
- RuneScape Wiki Real-time Prices API (`v1/osrs`)
- Vitest for calculation and API route unit tests

## Flipping calculation model

- **Full-market live scan**: Pulls `/mapping` (cached 24h), `/latest`, `/1h`, and `/24h` (cached 60s) from `https://prices.runescape.wiki/api/v1/osrs`.
- **Exact OSRS GE tax & bond fee**: 2% floored per item, capped at 5,000,000 gp (`>= 250M`), `0 gp` under 50 gp. Old school bonds (`#13190`) are exempt from the 2% GE sale tax, but include the mandatory **10% conversion fee** required to make GE-bought bonds tradeable again.
- **Anti-manipulation defaults**: Requires positive post-tax margin, both buy and sell trades within 60 minutes, `>= 100` daily volume with balanced two-sided flow, and latest prices within 20% of the 1h average (with an optional UI toggle to inspect riskier flips).
- **Realistic 4h profit**: `postTaxMargin * min(buyLimit, est4hVolume, budgetAffordableUnits)` where `est4hVolume = floor(dailyVolume / 6)`.
- **Risk tier (`Low` / `Med` / `High`)**: Weighted score across 24h liquidity, latest-vs-1h price deviation, trade freshness, and spread/flow balance.

## Getting Started

Install and initialize the local database:

```bash
npm install
copy .env.example .env
npm run db:migrate
npm run db:seed
npm run dev
```

Set `RS_WIKI_USER_AGENT` in `.env` with a descriptive project/contact identifier per the RuneScape Wiki API policy.

When the Prisma schema changes, create a named migration with:

```bash
npm run db:migrate -- --name describe-your-change
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

### Scripts

- `npm run dev`: Start local dev server
- `npm test`: Run Vitest calculation and API route unit tests
- `npm run lint`: Run ESLint
- `npm run build`: Production build

### API endpoints

- `GET /api/items` (`?refresh=1` to bypass 60s server cache): Live market opportunities with SQLite fallback snapshot
- `GET /api/items/:id?range=6h|24h|7d`: Historical instant buy/sell price series

## Run with Docker

Install and start Docker Desktop, then run:

```bash
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). The container creates the SQLite database, applies the Prisma schema, and seeds the fallback items on startup. Stop it with `Ctrl+C`, or run `docker compose down` from another terminal.

The database is stored in the `osrs_data` Docker volume. To delete the database and seed it from scratch:

```bash
docker compose down -v
```

## Project map

- `src/app/page.tsx`: SSR dashboard entry point
- `src/components/Dashboard.tsx`: Client state, filtering, auto-refresh, and chart fetching
- `src/components/MetricsBar.tsx`: Post-tax market summary KPIs
- `src/components/ScannerToolbar.tsx`: Search, membership, budget, sort, and refresh controls
- `src/components/PriceChart.tsx`: Memoized SVG price history chart (`6h` / `24h` / `7d`)
- `src/components/OpportunitiesTable.tsx`: Clickable opportunities table with 4h profit and risk pills
- `src/lib/flipping.ts`: Pure GE tax, anti-manipulation, 4h profit, risk, and sorting engine
- `src/lib/osrs-api.ts`: OSRS Wiki v1 client, tiered server cache, and SQLite fallback snapshots
- `src/lib/format.ts`: GP, percentage, age, and shorthand budget formatters
- `src/app/api/items/route.ts`: Market scanner API endpoint
- `src/app/api/items/[id]/route.ts`: Item price history API endpoint
- `prisma/schema.prisma`: SQLite fallback snapshot schema
