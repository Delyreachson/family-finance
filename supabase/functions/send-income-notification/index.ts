import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SECRET_KEYS_RAW = Deno.env.get("SUPABASE_SECRET_KEYS") ?? "";
let SUPABASE_SECRET_KEY = "";
try {
  SUPABASE_SECRET_KEY = JSON.parse(SUPABASE_SECRET_KEYS_RAW)?.default ?? "";
} catch {
  console.error("SUPABASE_SECRET_KEYS is not valid JSON.");
}
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const VAPID_PUBLIC_KEY = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
const VAPID_PRIVATE_KEY = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "https://delyreachson.github.io/family-finance/";

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET || request.headers.get("x-cron-secret") !== CRON_SECRET) {
    return json({ error: "Unauthorized" }, 401);
  }
  const missing = [
    !SUPABASE_URL && "SUPABASE_URL",
    !SUPABASE_SECRET_KEY && "SUPABASE_SECRET_KEYS.default",
    !VAPID_PUBLIC_KEY && "VAPID_PUBLIC_KEY",
    !VAPID_PRIVATE_KEY && "VAPID_PRIVATE_KEY",
  ].filter(Boolean);
  if (missing.length) return json({ error: "Notification service is not configured.", missing }, 503);

  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: due, error: claimError } = await supabase.rpc("claim_due_income_notifications", { batch_size: 50 });
    if (claimError) throw claimError;
    if (!due?.length) return json({ ok: true, claimed: 0, sent: 0 });

    const { data: subscriptions, error: subscriptionError } = await supabase
      .from("push_subscriptions").select("id,subscription");
    if (subscriptionError) throw subscriptionError;

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    let sentRecords = 0;
    let failedRecords = 0;

    for (const item of due) {
      if (!subscriptions?.length) {
        await supabase.from("pending_income_notifications")
          .update({ status: "failed", last_error: "No registered push devices.", processed_at: new Date().toISOString() })
          .eq("id", item.id);
        failedRecords++;
        continue;
      }

      const payload = JSON.stringify({
        title: "Family Finance · ចំណូលថ្មី",
        body: "បានបញ្ចូលចំណូល " + new Intl.NumberFormat("km-KH", { maximumFractionDigits: 0 }).format(Number(item.amount) || 0) +
          " ៛ · ប្រភេទ៖ " + String(item.category || "មិនបានកំណត់"),
        tag: "family-finance-income-" + item.id,
        url: "./#transactionsView",
      });

      let sent = 0;
      const failures: string[] = [];
      await Promise.all(subscriptions.map(async (row) => {
        try {
          await webpush.sendNotification(row.subscription, payload, { TTL: 86400 });
          sent++;
        } catch (error) {
          const statusCode = Number((error as { statusCode?: number })?.statusCode);
          if (statusCode === 404 || statusCode === 410) {
            const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
            if (deleteError) failures.push(deleteError.message);
          } else {
            failures.push(error instanceof Error ? error.message : String(error));
          }
        }
      }));

      const status = sent > 0 ? "sent" : "failed";
      const update = await supabase.from("pending_income_notifications").update({
        status,
        last_error: failures.length ? failures.slice(0, 3).join("; ").slice(0, 1000) : null,
        processed_at: new Date().toISOString(),
      }).eq("id", item.id);
      if (update.error) throw update.error;
      if (sent > 0) sentRecords++;
      else failedRecords++;
    }

    return json({ ok: true, claimed: due.length, sent: sentRecords, failed: failedRecords });
  } catch (error) {
    console.error("Income push notification failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
