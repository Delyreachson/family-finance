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
const LOAN_PERSON_NAME = "KEAN CHANRITHY";
const LOAN_PRINCIPAL = 11760;
const MAX_SEND_ATTEMPTS = 3;

function getCambodiaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function addDays(dateValue: string, days: number) {
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
function money(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(value);
}
function formatPaymentDate(value: string) {
  return new Intl.DateTimeFormat("km-KH", {
    dateStyle: "long", timeZone: TIME_ZONE,
  }).format(new Date(`${value}T12:00:00+07:00`));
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
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return json({ error: "Notification service is not configured." }, 503);
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const today = getCambodiaDate();
    const paymentDate = addDays(today, 1);

    // Resolve only the specifically requested car loan; other loans are not included.
    const { data: loan, error: loanError } = await supabase
      .from("debt_type_one_loans")
      .select("id,person_name,principal_amount,currency")
      .eq("person_name", LOAN_PERSON_NAME)
      .eq("principal_amount", LOAN_PRINCIPAL)
      .eq("currency", "USD")
      .maybeSingle();
    if (loanError) throw loanError;
    if (!loan) return json({ ok: true, reminderDate: today, paymentDate, dueCount: 0, reason: "Target car loan not found." });

    // The installment table is authoritative. Only unpaid rows due tomorrow are eligible.
    const { data: installments, error: installmentError } = await supabase
      .from("debt_type_one_installments")
      .select("id,installment_number,payment_date,total_due,payment_status")
      .eq("loan_id", loan.id)
      .eq("payment_date", paymentDate)
      .neq("payment_status", "success")
      .order("installment_number", { ascending: true });
    if (installmentError) throw installmentError;
    if (!installments?.length) {
      return json({ ok: true, reminderDate: today, paymentDate, dueCount: 0, sent: 0, reason: "No unpaid installment is due tomorrow." });
    }

    const installmentIds = installments.map((row) => row.id);
    const { data: previousHistory, error: previousError } = await supabase
      .from("car_loan_payment_reminder_history")
      .select("installment_id,payment_date")
      .in("installment_id", installmentIds)
      .eq("payment_date", paymentDate);
    if (previousError) throw previousError;
    const alreadySent = new Set((previousHistory ?? []).map((row) => row.installment_id));
    const pendingInstallments = installments.filter((row) => !alreadySent.has(row.id));
    if (!pendingInstallments.length) {
      return json({ ok: true, reminderDate: today, paymentDate, dueCount: installments.length, sent: 0, reason: "Reminder already recorded for this installment." });
    }

    const subscriptions = await getRegisteredPushSubscriptions(supabase);

    if (!subscriptions?.length) {
      const historyRows = pendingInstallments.map((row) => ({
        loan_id: loan.id, installment_id: row.id, installment_number: row.installment_number,
        reminder_date: today, payment_date: row.payment_date, amount_due: row.total_due,
        status: "no_devices", device_count: 0, sent_count: 0, failed_count: 0,
      }));
      const { error: historyError } = await supabase.from("car_loan_payment_reminder_history").insert(historyRows);
      if (historyError) throw historyError;
      return json({ ok: true, reminderDate: today, paymentDate, dueCount: pendingInstallments.length, totalDevices: 0, sent: 0 });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const allResults = [];
    for (const installment of pendingInstallments) {
      const amount = Number(installment.total_due) || 0;
      const payload = JSON.stringify({
        title: "រំលឹកការបង់ប្រាក់កម្ចីរថយន្ត",
        body: `${LOAN_PERSON_NAME} · ${money(amount)} · ថ្ងៃត្រូវបង់៖ ${formatPaymentDate(installment.payment_date)}`,
        tag: `family-finance-car-loan-${installment.id}-${paymentDate}`,
        loanName: LOAN_PERSON_NAME,
        installmentNumber: installment.installment_number,
        paymentDate: installment.payment_date,
        amount,
        currency: "USD",
      });

      const results = await Promise.all(subscriptions.map(async (row) => {
        const delivery = await sendWithRetry(row.subscription, payload);
        if (delivery.status === "expired") {
          const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
          return deleteError
            ? { deviceId: row.id, status: "failed", message: deleteError.message }
            : { deviceId: row.id, status: "expired" };
        }
        if (delivery.status === "failed") {
          return { deviceId: row.id, status: "failed", message: delivery.message, statusCode: delivery.statusCode };
        }
        return { deviceId: row.id, status: "sent" };
      }));

      const sent = results.filter((row) => row.status === "sent").length;
      const failed = results.filter((row) => row.status === "failed").length;
      const removed = results.filter((row) => row.status === "expired").length;
      const status = sent === 0 ? "failed" : (failed > 0 || removed > 0 ? "partial" : "sent");
      const { error: historyError } = await supabase.from("car_loan_payment_reminder_history").insert({
        loan_id: loan.id,
        installment_id: installment.id,
        installment_number: installment.installment_number,
        reminder_date: today,
        payment_date: installment.payment_date,
        amount_due: amount,
        status,
        device_count: subscriptions.length,
        sent_count: sent,
        failed_count: subscriptions.length - sent,
      });
      if (historyError) throw historyError;
      allResults.push({ installmentNumber: installment.installment_number, status, deviceCount: subscriptions.length, sent, failed, removed });
    }

    return json({
      ok: allResults.every((row) => row.status === "sent"),
      reminderDate: today,
      paymentDate,
      dueCount: pendingInstallments.length,
      totalDevices: subscriptions.length,
      results: allResults,
    });
  } catch (error) {
    console.error("Car loan payment reminder failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
