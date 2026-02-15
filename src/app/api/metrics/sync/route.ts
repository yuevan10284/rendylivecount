import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function normalizeToMonthly(amount: number, interval: string): number {
  switch (interval) {
    case "month":
      return amount;
    case "year":
      return amount / 12;
    case "week":
      return (amount * 52) / 12;
    case "day":
      return (amount * 365) / 12;
    default:
      return amount;
  }
}

export async function POST() {
  let activeSubs = 0;
  let mrrCents = 0;

  for await (const subscription of stripe.subscriptions.list({
    status: "active",
    limit: 100,
    expand: ["data.items.data.price", "data.discounts"],
  })) {
    activeSubs++;
    let subTotal = 0;
    for (const item of subscription.items.data) {
      const price = item.price;
      const unitAmount = price.unit_amount ?? 0;
      const quantity = item.quantity ?? 1;
      const interval = price.recurring?.interval ?? "month";
      subTotal += normalizeToMonthly(unitAmount * quantity, interval);
    }

    // Apply discounts if present
    for (const discount of subscription.discounts ?? []) {
      if (typeof discount === "string") continue;
      const coupon = discount.source?.coupon;
      if (!coupon || typeof coupon === "string") continue;
      if (coupon.percent_off) {
        subTotal = subTotal * (1 - coupon.percent_off / 100);
      } else if (coupon.amount_off) {
        subTotal = Math.max(0, subTotal - coupon.amount_off);
      }
    }

    mrrCents += subTotal;
  }

  mrrCents = Math.round(mrrCents);

  const { error } = await supabase
    .from("metrics")
    .update({
      mrr_cents: mrrCents,
      active_subs: activeSubs,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ activeSubs, mrrCents });
}
