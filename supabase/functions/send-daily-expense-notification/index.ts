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
      .select("amount,category")
      .eq("transaction_type", "expense")
      .eq("transaction_date", today);
    if (expenseError) throw expenseError;

    const categoryTotals = new Map<string, number>();
    let total = 0;
    for (const item of expenses ?? []) {
      const amount = Number(item.amount) || 0;
      total += amount;
      const category = String(item.category || "មិនបានកំណត់");
      categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + amount);
    }
    const topCategory = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1])[0];
    const count = expenses?.length ?? 0;
    const body = count
      ? `ចំណាយសរុប៖ ${money(total)} · ${count} ប្រតិបត្តិការ · ច្រើនជាងគេ៖ ${topCategory?.[0] ?? "—"} (${money(topCategory?.[1] ?? 0)})`
      : "ថ្ងៃនេះមិនទាន់មានប្រតិបត្តិការចំណាយទេ។";

    const { data: subscriptions, error: subscriptionsError } = await supabase
      .from("push_subscriptions")
      .select("id,endpoint,subscription");
    if (subscriptionsError) throw subscriptionsError;
    if (!subscriptions?.length) {
      return json({ ok: true, sent: 0, date: today, reason: "No registered devices." });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const payload = JSON.stringify({
      title: "សង្ខេបចំណាយប្រចាំថ្ងៃ",
      body,
      tag: `family-finance-expense-${today}`,
      date: today,
      total,
      count,
      currency: "KHR",
    });

    let sent = 0;
    let removed = 0;
    const failures: string[] = [];
    await Promise.all(subscriptions.map(async (row) => {
      try {
        await webpush.sendNotification(row.subscription, payload, { TTL: 3600 });
        sent++;
      } catch (error) {
        const statusCode = Number((error as { statusCode?: number })?.statusCode);
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
          if (!deleteError) removed++;
          else failures.push(deleteError.message);
        } else {
          failures.push(error instanceof Error ? error.message : String(error));
        }
      }
    }));

    return json({ ok: true, date: today, sent, removed, failed: failures.length, failures: failures.slice(0, 5) });
  } catch (error) {
    console.error("Daily expense push failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
