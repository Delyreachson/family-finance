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
const MAX_SEND_ATTEMPTS = 3;

function getCambodiaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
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
      await webpush.sendNotification(subscription as Parameters<typeof webpush.sendNotification>[0], payload, { TTL: 86400 });
      return { status: "sent" as const, attempts: attempt };
    } catch (error) {
      const detail = getPushError(error);
      if (detail.statusCode === 404 || detail.statusCode === 410) {
        return { status: "expired" as const, attempts: attempt, ...detail };
      }
      if (!isRetryable(detail.statusCode) || attempt === MAX_SEND_ATTEMPTS) {
        return { status: "failed" as const, attempts: attempt, ...detail };
      }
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
    if (!due?.length) return json({ ok: true, claimed: 0, sent: 0, failed: 0 });

    const subscriptions = await getRegisteredPushSubscriptions(supabase);

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    let sentRecords = 0;
    let failedRecords = 0;
    let totalDeviceDeliveries = 0;
    let successfulDeviceDeliveries = 0;
    let failedDeviceDeliveries = 0;
    const expiredSubscriptionIds = new Set<string>();

    for (const item of due) {
      const activeSubscriptions = (subscriptions ?? []).filter((row) => !expiredSubscriptionIds.has(row.id));
      if (!activeSubscriptions.length) {
        const update = await supabase.from("pending_income_notifications")
          .update({
            status: "failed",
            last_error: "No active registered push devices.",
            processed_at: new Date().toISOString(),
          })
          .eq("id", item.id);
        if (update.error) throw update.error;
        const { error: historyError } = await supabase.from("notification_delivery_history").insert({
          notification_type: "income",
          notification_date: getCambodiaDate(),
          status: "no_devices",
          device_count: 0,
          sent_count: 0,
          failed_count: 0,
          income_total: Number(item.amount) || 0,
          income_count: 1,
        });
        if (historyError) throw historyError;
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

      // Device-level failures are isolated; transient failures get up to three attempts.
      const results = await Promise.all(activeSubscriptions.map(async (row) => {
        const delivery = await sendWithRetry(row.subscription, payload);
        if (delivery.status === "expired") {
          expiredSubscriptionIds.add(row.id);
          const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
          return deleteError
            ? { deviceId: row.id, status: "failed", attempts: delivery.attempts, error: `Expired subscription cleanup failed: ${deleteError.message}` }
            : { deviceId: row.id, status: "expired", attempts: delivery.attempts, statusCode: delivery.statusCode };
        }
        if (delivery.status === "failed") {
          return { deviceId: row.id, status: "failed", attempts: delivery.attempts, statusCode: delivery.statusCode, error: delivery.message };
        }
        return { deviceId: row.id, status: "sent", attempts: delivery.attempts };
      }));

      totalDeviceDeliveries += results.length;
      successfulDeviceDeliveries += results.filter((result) => result.status === "sent").length;
      const failed = results.filter((result) => result.status === "failed");
      failedDeviceDeliveries += failed.length;
      const sent = results.some((result) => result.status === "sent");
      const status = sent ? "sent" : "failed";
      const update = await supabase.from("pending_income_notifications").update({
        status,
        last_error: failed.length
          ? failed.map((result) => `Device ${result.deviceId}: ${result.error ?? "Delivery failed"}`).join("; ").slice(0, 1000)
          : null,
        processed_at: new Date().toISOString(),
      }).eq("id", item.id);
      if (update.error) throw update.error;
      const deliveredCount = results.filter((result) => result.status === "sent").length;
      const historyStatus = deliveredCount === 0
        ? "failed"
        : (deliveredCount < results.length ? "partial" : "sent");
      const { error: historyError } = await supabase.from("notification_delivery_history").insert({
        notification_type: "income",
        notification_date: getCambodiaDate(),
        status: historyStatus,
        device_count: results.length,
        sent_count: deliveredCount,
        failed_count: results.length - deliveredCount,
        income_total: Number(item.amount) || 0,
        income_count: 1,
      });
      if (historyError) throw historyError;
      if (sent) sentRecords++;
      else failedRecords++;
    }

    return json({
      ok: failedDeviceDeliveries === 0,
      claimed: due.length,
      sent: sentRecords,
      failed: failedRecords,
      totalDeviceDeliveries,
      successfulDeviceDeliveries,
      failedDeviceDeliveries,
      removedExpiredSubscriptions: expiredSubscriptionIds.size,
    });
  } catch (error) {
    console.error("Income push notification failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
