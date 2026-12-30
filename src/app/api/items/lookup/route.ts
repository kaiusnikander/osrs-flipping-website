import { lookupExcludedItems } from "@/lib/osrs-api";
import { NextResponse } from "next/server";

export const GET = async (request: Request) => {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();

  if (query.length < 2) {
    return NextResponse.json({ matches: [] });
  }

  const matches = await lookupExcludedItems(query, 5);

  return NextResponse.json(
    { matches },
    {
      headers: {
        "Cache-Control": "public, s-maxage=30, stale-while-revalidate=30",
      },
    },
  );
};
