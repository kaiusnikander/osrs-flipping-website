import { getItemPriceHistory, parseTimeframe } from "@/lib/osrs-api";
import { NextResponse } from "next/server";

export const GET = async (
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id } = await params;

  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid item id" }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const timeframe = parseTimeframe(searchParams.get("range"));

  try {
    const points = await getItemPriceHistory(Number(id), timeframe);
    return NextResponse.json(
      { points, timeframe },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=60",
        },
      },
    );
  } catch {
    return NextResponse.json({ error: "Price history unavailable" }, { status: 502 });
  }
};
