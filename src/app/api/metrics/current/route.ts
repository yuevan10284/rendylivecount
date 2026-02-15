import { NextResponse } from "next/server";
import { supabase, type Metrics } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const { data, error } = await supabase
    .from("metrics")
    .select("*")
    .eq("id", 1)
    .single<Metrics>();

  if (error || !data) {
    return NextResponse.json(
      { error: "Failed to fetch metrics" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    activeSubs: data.active_subs,
    mrrCents: data.mrr_cents,
    updatedAt: data.updated_at,
    lastMilestoneSubs: data.last_milestone_subs,
    lastMilestoneMrr: data.last_milestone_mrr,
  });
}
