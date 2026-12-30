import { getMarketSnapshot } from "@/lib/osrs-api";
import { NextResponse } from "next/server";

export const GET = async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "1";

  const snapshot = await getMarketSnapshot({ forceRefresh });

  return NextResponse.json(snapshot, {
    headers: {
      "Cache-Control":
        forceRefresh || snapshot.source === "database"
          ? "no-store"
          : "public, s-maxage=60, stale-while-revalidate=30",
    },
  });
};
