import { NextRequest, NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { supabase } from "@/lib/supabase";
import { metricsPubSub } from "@/lib/pubsub";
import Stripe from "stripe";

export const runtime = "nodejs";

const RELEVANT_EVENTS = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
]);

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

async function recalculateMetrics() {
  let activeSubs = 0;
  let mrrCents = 0;

  // Page through all active subscriptions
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

  const now = new Date().toISOString();
  const { error } = await supabase
    .from("metrics")
    .update({
      mrr_cents: mrrCents,
      active_subs: activeSubs,
      updated_at: now,
    })
    .eq("id", 1);

  if (error) {
    console.error("Supabase update failed:", error);
    throw error;
  }

  metricsPubSub.broadcast({
    activeSubs,
    mrrCents,
    updatedAt: now,
  });

  return { activeSubs, mrrCents };
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  const signature = req.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (!RELEVANT_EVENTS.has(event.type)) {
    return NextResponse.json({ received: true });
  }

  try {
    const metrics = await recalculateMetrics();
    console.log(
      `[webhook] ${event.type} → subs=${metrics.activeSubs} mrr=$${(metrics.mrrCents / 100).toFixed(2)}`,
    );
    return NextResponse.json({ received: true, ...metrics });
  } catch (err) {
    console.error("Recalculate failed:", err);
    return NextResponse.json(
      { error: "Failed to recalculate" },
      { status: 500 },
    );
  }
}
