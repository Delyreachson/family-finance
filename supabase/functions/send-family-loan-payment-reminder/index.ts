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
const LOAN_PRINCIPALS = [3956000, 4000000, 2000000];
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
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value) + "៛";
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
    const reminderDate = getCambodiaDate();
    const paymentDate = addDays(reminderDate, 1);

    const { data: loans, error: loanError } = await supabase
      .from("family_loans")
      .select("id,person_name,principal_amount,currency")
      .eq("person_name", LOAN_PERSON_NAME)
      .eq("currency", "KHR")
      .in("principal_amount", LOAN_PRINCIPALS);
    if (loanError) throw loanError;
    if (!loans?.length) {
      return json({ ok: true, reminderDate, paymentDate, dueCount: 0, reason: "Target family loans not found." });
    }

    // Match exactly one database record for each of the three requested principal amounts.
    // If a duplicate or missing target is found, stop rather than reminding an unintended loan.
    const matchedLoans = LOAN_PRINCIPALS.map((principal) =>
      loans.filter((loan) => Number(loan.principal_amount) === principal)
    );
    if (matchedLoans.some((matches) => matches.length !== 1)) {
      return json({ ok: false, reminderDate, paymentDate, dueCount: 0, reason: "The three target family loans could not be matched uniquely." }, 409);
    }
    const targetLoans = matchedLoans.map((matches) => matches[0]);
    const loanIds = targetLoans.map((loan) => loan.id);
    const { data: installments, error: installmentError } = await supabase
      .from("family_loan_installments")
      .select("id,loan_id,installment_number,payment_date,principal_due,interest_due,payment_status")
      .in("loan_id", loanIds)
      .eq("payment_date", paymentDate)
      .neq("payment_status", "success")
      .order("installment_number", { ascending: true });
    if (installmentError) throw installmentError;
    if (!installments?.length) {
      return json({ ok: true, reminderDate, paymentDate, dueCount: 0, sent: 0, reason: "No unpaid family loan installment is due tomorrow." });
    }

    const installmentIds = installments.map((row) => row.id);
    const { data: previousHistory, error: previousError } = await supabase
      .from("family_loan_payment_reminder_history")
      .select("installment_id,payment_date")
      .in("installment_id", installmentIds)
      .eq("payment_date", paymentDate);
    if (previousError) throw previousError;
    const alreadyRecorded = new Set((previousHistory ?? []).map((row) => row.installment_id));
    const pendingInstallments = installments.filter((row) => !alreadyRecorded.has(row.id));
    if (!pendingInstallments.length) {
      return json({ ok: true, reminderDate, paymentDate, dueCount: installments.length, sent: 0, reason: "Reminder already recorded for these installments." });
    }

    const loansById = new Map(targetLoans.map((loan) => [loan.id, loan]));
    const reminderItems = pendingInstallments.map((row) => {
      const loan = loansById.get(row.loan_id);
      return {
        ...row,
        loanPrincipal: Number(loan?.principal_amount) || 0,
        amountDue: (Number(row.principal_due) || 0) + (Number(row.interest_due) || 0),
      };
    });
    const subscriptions = await getRegisteredPushSubscriptions(supabase);

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const payloadBody = reminderItems.map((item, index) =>
      `${index + 1}. ${LOAN_PERSON_NAME} · កម្ចី ${money(item.loanPrincipal)} · ${formatPaymentDate(item.payment_date)} · ត្រូវបង់ ${money(item.amountDue)}`
    ).join("\n");
    const payload = JSON.stringify({
      title: "រំលឹកការបង់ប្រាក់ FAMILY LOAN",
      body: payloadBody,
      tag: `family-finance-family-loan-${paymentDate}`,
      paymentDate,
      currency: "KHR",
      loans: reminderItems.map((item) => ({
        personName: LOAN_PERSON_NAME,
        loanPrincipal: item.loanPrincipal,
        paymentDate: item.payment_date,
        amountDue: item.amountDue,
      })),
    });

    let deviceCount = subscriptions?.length || 0;
    let sentCount = 0;
    let failedCount = 0;
    if (deviceCount > 0) {
      const results = await Promise.all(subscriptions.map(async (row) => {
        const delivery = await sendWithRetry(row.subscription, payload);
        if (delivery.status === "expired") {
          const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
          return deleteError ? "failed" : "expired";
        }
        return delivery.status;
      }));
      sentCount = results.filter((status) => status === "sent").length;
      failedCount = results.filter((status) => status === "failed").length;
      const expiredCount = results.filter((status) => status === "expired").length;
      failedCount += expiredCount;
    }
    const status = deviceCount === 0 ? "no_devices" : sentCount === 0 ? "failed" :
      failedCount > 0 ? "partial" : "sent";

    const historyRows = reminderItems.map((item) => ({
      loan_id: item.loan_id,
      installment_id: item.id,
      loan_principal: item.loanPrincipal,
      installment_number: item.installment_number,
      reminder_date: reminderDate,
      payment_date: item.payment_date,
      amount_due: item.amountDue,
      status,
      device_count: deviceCount,
      sent_count: sentCount,
      failed_count: failedCount,
    }));
    const { error: historyError } = await supabase
      .from("family_loan_payment_reminder_history")
      .insert(historyRows);
    if (historyError) throw historyError;

    return json({
      ok: status === "sent",
      reminderDate,
      paymentDate,
      dueCount: reminderItems.length,
      totalDevices: deviceCount,
      sent: sentCount,
      failed: failedCount,
      status,
      items: reminderItems.map((item) => ({
        loanPrincipal: item.loanPrincipal,
        paymentDate: item.payment_date,
        amountDue: item.amountDue,
      })),
    });
  } catch (error) {
    console.error("Family loan payment reminder failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
