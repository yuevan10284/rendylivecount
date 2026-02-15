import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

export interface Metrics {
  id: number;
  mrr_cents: number;
  active_subs: number;
  updated_at: string;
  last_milestone_subs: number;
  last_milestone_mrr: number;
}
