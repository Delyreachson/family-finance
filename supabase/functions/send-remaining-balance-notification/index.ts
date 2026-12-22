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
const TIME_ZONE = "Asia/Phnom_Penh";
const MAX_SEND_ATTEMPTS = 3;

function getCambodiaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function money(value: number) {
  return new Intl.NumberFormat("km-KH", { maximumFractionDigits: 0 }).format(value) + " ៛";
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function getPushError(error: unknown) {
  const statusCode = Number((error as { statusCode?: number })?.statusCode) || null;
  const message = error instanceof Error ? error.message : String(error);
  return { statusCode, message: message.slice(0, 500) };
}
function isRetryable(statusCode: number | null) {
  return statusCode === null || statusCode === 408 || statusCode === 425 ||
    statusCode === 429 || (statusCode >= 500 && statusCode <= 599);
}
async function sendWithRetry(subscription: unknown, payload: string) {
  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
    try {
      await webpush.sendNotification(subscription as Parameters<typeof webpush.sendNotification>[0], payload, { TTL: 3600 });
      return { status: "sent" as const, attempts: attempt };
    } catch (error) {
      const detail = getPushError(error);
      if (detail.statusCode === 404 || detail.statusCode === 410) return { status: "expired" as const, attempts: attempt, ...detail };
      if (!isRetryable(detail.statusCode) || attempt === MAX_SEND_ATTEMPTS) return { status: "failed" as const, attempts: attempt, ...detail };
      await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** (attempt - 1))));
    }
  }
  return { status: "failed" as const, attempts: MAX_SEND_ATTEMPTS, statusCode: null, message: "Push delivery attempts exhausted." };
}

async function getRegisteredPushSubscriptions(supabase: any) {
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id,device_id,endpoint,subscription,updated_at")
    .not("device_id", "is", null)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const latestByDevice = new Map<string, any>();
  for (const row of data ?? []) {
    if (row.device_id && !latestByDevice.has(row.device_id)) {
      latestByDevice.set(row.device_id, row);
    }
  }
  return [...latestByDevice.values()];
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!CRON_SECRET || request.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "Unauthorized" }, 401);
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return json({ error: "Notification service is not configured." }, 503);
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const today = getCambodiaDate();
    const monthStart = today.slice(0, 7) + "-01";
    const { data: transactions, error: transactionError } = await supabase
      .from("transactions")
      .select("amount,transaction_type")
      .in("transaction_type", ["income", "expense"])
      .gte("transaction_date", monthStart)
      .lte("transaction_date", today);
    if (transactionError) throw transactionError;

    const balance = (transactions ?? []).reduce((total, row) => {
      const amount = Number(row.amount) || 0;
      return total + (row.transaction_type === "income" ? amount : -amount);
    }, 0);

    const subscriptions = await getRegisteredPushSubscriptions(supabase);

    if (!subscriptions?.length) {
      const { error: historyError } = await supabase.from("notification_delivery_history").insert({
        notification_type: "balance", notification_date: today, status: "no_devices",
        device_count: 0, sent_count: 0, failed_count: 0, balance_total: balance,
      });
      if (historyError) throw historyError;
      return json({ ok: true, date: today, balance, totalDevices: 0, sent: 0, failed: 0 });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const payload = JSON.stringify({
      title: "ទឹកប្រាក់នៅសល់ក្នុងខែនេះ",
      body: money(balance),
      tag: `family-finance-balance-${today}`,
      date: today,
      balance,
      currency: "KHR",
    });

    const results = await Promise.all(subscriptions.map(async (row) => {
      const delivery = await sendWithRetry(row.subscription, payload);
      if (delivery.status === "expired") {
        const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
        return deleteError
          ? { deviceId: row.id, status: "failed", attempts: delivery.attempts, error: `Expired subscription cleanup failed: ${deleteError.message}` }
          : { deviceId: row.id, status: "expired", attempts: delivery.attempts };
      }
      if (delivery.status === "failed") {
        return { deviceId: row.id, status: "failed", attempts: delivery.attempts, error: delivery.message, statusCode: delivery.statusCode };
      }
      return { deviceId: row.id, status: "sent", attempts: delivery.attempts };
    }));

    const sent = results.filter((row) => row.status === "sent").length;
    const failed = results.filter((row) => row.status === "failed").length;
    const removed = results.filter((row) => row.status === "expired").length;
    const status = sent === 0 ? "failed" : (failed > 0 || removed > 0 ? "partial" : "sent");
    const { error: historyError } = await supabase.from("notification_delivery_history").insert({
      notification_type: "balance", notification_date: today, status,
      device_count: subscriptions.length, sent_count: sent,
      failed_count: subscriptions.length - sent, balance_total: balance,
    });
    if (historyError) throw historyError;

    return json({ ok: failed === 0, date: today, balance, totalDevices: subscriptions.length, sent, failed, removed, results });
  } catch (error) {
    console.error("Remaining balance push notification failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
