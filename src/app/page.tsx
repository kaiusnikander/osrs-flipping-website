import { Dashboard } from "@/components/Dashboard";
import { getMarketSnapshot } from "@/lib/osrs-api";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialData = await getMarketSnapshot();

  return <Dashboard initialData={initialData} />;
}
