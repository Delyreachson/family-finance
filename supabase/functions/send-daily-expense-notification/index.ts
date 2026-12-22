import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "https://delyreachson.github.io/family-finance/";

const SETTINGS_KEY = "daily_expense_notification";
const TIME_ZONE = "Asia/Phnom_Penh";
const MAX_SEND_ATTEMPTS = 3;

function getCambodiaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function money(value: number) {
  return new Intl.NumberFormat("km-KH", { maximumFractionDigits: 0 }).format(value) + " ៛";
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
      await webpush.sendNotification(subscription as Parameters<typeof webpush.sendNotification>[0], payload, { TTL: 3600 });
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
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.error("Daily expense push is missing required environment variables.");
    return json({ error: "Notification service is not configured." }, 503);
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: setting, error: settingsError } = await supabase
      .from("app_settings")
      .select("setting_value")
      .eq("setting_key", SETTINGS_KEY)
      .maybeSingle();
    if (settingsError) throw settingsError;
    if (!setting?.setting_value?.enabled) {
      return json({ ok: true, skipped: true, reason: "Notifications are disabled." });
    }

    const today = getCambodiaDate();
    const { data: expenses, error: expenseError } = await supabase
      .from("transactions")
      .select("amount")
      .eq("transaction_type", "expense")
      .eq("transaction_date", today);
    if (expenseError) throw expenseError;

    const count = expenses?.length ?? 0;
    const total = (expenses ?? []).reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    // Daily push intentionally includes only the total expense amount.
    // Keep transaction counts and largest-expense details out of this notification payload.
    const body = count > 0
      ? `ចំណាយសរុប៖ ${money(total)}`
      : "ថ្ងៃនេះមិនទាន់មានប្រតិបត្តិការចំណាយទេ។";

    const subscriptions = await getRegisteredPushSubscriptions(supabase);
    if (!subscriptions?.length) {
      const { error: historyError } = await supabase.from("notification_delivery_history").insert({
        notification_type: "expense",
        notification_date: today,
        status: "no_devices",
        device_count: 0,
        sent_count: 0,
        failed_count: 0,
        expense_total: total,
        expense_count: count,
      });
      if (historyError) throw historyError;
      return json({ ok: true, date: today, totalDevices: 0, sent: 0, failed: 0, removed: 0, reason: "No registered devices." });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const payload = JSON.stringify({
      title: "សង្ខេបចំណាយប្រចាំថ្ងៃ",
      body,
      tag: `family-finance-expense-${today}`,
      date: today,
      total,
      currency: "KHR",
    });

    // Each device is handled independently. A failed device never stops the others.
    const results = await Promise.all(subscriptions.map(async (row) => {
      const delivery = await sendWithRetry(row.subscription, payload);
      if (delivery.status === "expired") {
        const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
        if (deleteError) {
          return { deviceId: row.id, status: "failed", attempts: delivery.attempts, error: `Expired subscription cleanup failed: ${deleteError.message}` };
        }
        return { deviceId: row.id, status: "expired", attempts: delivery.attempts, statusCode: delivery.statusCode };
      }
      if (delivery.status === "failed") {
        return { deviceId: row.id, status: "failed", attempts: delivery.attempts, statusCode: delivery.statusCode, error: delivery.message };
      }
      return { deviceId: row.id, status: "sent", attempts: delivery.attempts };
    }));

    const sent = results.filter((item) => item.status === "sent").length;
    const removed = results.filter((item) => item.status === "expired").length;
    const failedResults = results.filter((item) => item.status === "failed");
    const historyStatus = sent === 0
      ? "failed"
      : (failedResults.length > 0 || removed > 0 ? "partial" : "sent");
    const { error: historyError } = await supabase.from("notification_delivery_history").insert({
      notification_type: "expense",
      notification_date: today,
      status: historyStatus,
      device_count: subscriptions.length,
      sent_count: sent,
      failed_count: subscriptions.length - sent,
      expense_total: total,
      expense_count: count,
    });
    if (historyError) throw historyError;
    return json({
      ok: failedResults.length === 0,
      date: today,
      totalDevices: subscriptions.length,
      sent,
      removed,
      failed: failedResults.length,
      results,
    });
  } catch (error) {
    console.error("Daily expense push failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
