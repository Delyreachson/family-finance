import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SECRET_KEYS_RAW = Deno.env.get("SUPABASE_SECRET_KEYS") ?? "";
let SERVICE_KEY = "";
try { SERVICE_KEY = JSON.parse(SECRET_KEYS_RAW)?.default ?? ""; } catch {}
const VAPID_PUBLIC_KEY = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
const VAPID_PRIVATE_KEY = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "https://delyreachson.github.io/family-finance/";
const FAMILY_OWNER_ID = "4362d855-55f8-4ad8-b23a-7029f4579d97";
const MAX_SEND_ATTEMPTS = 3;
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://delyreachson.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function money(value: number, currency: "USD" | "KHR") {
  if (currency === "USD") return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(value);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value) + "៛";
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat("km-KH", { dateStyle: "long", timeZone: "Asia/Phnom_Penh" })
    .format(new Date(value + "T12:00:00+07:00"));
}
function pushError(error: unknown) {
  const statusCode = Number((error as { statusCode?: number })?.statusCode) || null;
  return { statusCode, message: (error instanceof Error ? error.message : String(error)).slice(0, 500) };
}
async function sendWithRetry(subscription: unknown, payload: string) {
  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
    try {
      await webpush.sendNotification(subscription as Parameters<typeof webpush.sendNotification>[0], payload, { TTL: 3600 });
      return { status: "sent" as const };
    } catch (error) {
      const detail = pushError(error);
      if (detail.statusCode === 404 || detail.statusCode === 410) return { status: "expired" as const, ...detail };
      const retryable = detail.statusCode === null || detail.statusCode === 408 || detail.statusCode === 425 ||
        detail.statusCode === 429 || (detail.statusCode >= 500 && detail.statusCode <= 599);
      if (!retryable || attempt === MAX_SEND_ATTEMPTS) return { status: "failed" as const, ...detail };
      await new Promise((resolve) => setTimeout(resolve, 500 * (2 ** (attempt - 1))));
    }
  }
  return { status: "failed" as const, statusCode: null, message: "Push delivery attempts exhausted." };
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
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return json({ error: "Notification service is not configured." }, 503);
  }
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || authData?.user?.id !== FAMILY_OWNER_ID) return json({ error: "Unauthorized" }, 401);

    const body = await request.json();
    const loanType = body?.loanType;
    const installmentId = body?.installmentId;
    if (!["car", "family"].includes(loanType) || typeof installmentId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(installmentId)) {
      return json({ error: "Invalid loan type or installment ID." }, 400);
    }

    let loan: any;
    let installment: any;
    let amountDue = 0;
    let currency: "USD" | "KHR" = loanType === "car" ? "USD" : "KHR";
    if (loanType === "car") {
      const { data, error } = await supabase.from("debt_type_one_installments")
        .select("id,loan_id,installment_number,payment_date,total_due,payment_status,debt_type_one_loans(person_name,principal_amount,currency)")
        .eq("id", installmentId).maybeSingle();
      if (error) throw error;
      installment = data;
      loan = Array.isArray(data?.debt_type_one_loans) ? data.debt_type_one_loans[0] : data?.debt_type_one_loans;
      amountDue = Number(installment?.total_due) || 0;
      if (loan?.currency !== "USD") return json({ error: "Car loan currency is invalid." }, 409);
    } else {
      const { data, error } = await supabase.from("family_loan_installments")
        .select("id,loan_id,installment_number,payment_date,principal_due,interest_due,payment_status,family_loans(person_name,principal_amount,currency)")
        .eq("id", installmentId).maybeSingle();
      if (error) throw error;
      installment = data;
      loan = Array.isArray(data?.family_loans) ? data.family_loans[0] : data?.family_loans;
      amountDue = (Number(installment?.principal_due) || 0) + (Number(installment?.interest_due) || 0);
      if (loan?.currency !== "KHR") return json({ error: "Family loan currency is invalid." }, 409);
    }
    if (!installment || !loan) return json({ error: "Installment not found." }, 404);
    if (installment.payment_status !== "success") return json({ error: "Payment is not marked successful." }, 409);

    const { data: existing, error: existingError } = await supabase.from("loan_payment_success_notification_history")
      .select("id,delivery_status,sent_count,device_count")
      .eq("loan_type", loanType).eq("installment_id", installmentId).maybeSingle();
    if (existingError) throw existingError;
    if (existing) return json({
      ok: ["sent", "partial"].includes(existing.delivery_status),
      alreadyProcessed: true,
      deliveryStatus: existing.delivery_status,
      sent: existing.sent_count,
      totalDevices: existing.device_count,
    });

    const { data: history, error: insertError } = await supabase.from("loan_payment_success_notification_history").insert({
      loan_type: loanType, loan_id: installment.loan_id, installment_id: installment.id,
      installment_number: installment.installment_number, payment_date: installment.payment_date,
      amount_due: amountDue, payment_status: "success", delivery_status: "processing",
    }).select("id").single();
    if (insertError) {
      if (insertError.code === "23505") return json({ ok: true, alreadyProcessed: true });
      throw insertError;
    }

    const subscriptions = await getRegisteredPushSubscriptions(supabase);
    if (!subscriptions?.length) {
      await supabase.from("loan_payment_success_notification_history").update({
        delivery_status: "no_devices", device_count: 0, sent_count: 0, failed_count: 0,
      }).eq("id", history.id);
      return json({ ok: false, deliveryStatus: "no_devices", sent: 0, totalDevices: 0 });
    }

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const loanLabel = loanType === "car" ? "CAR LOAN" : "FAMILY LOAN";
    const paymentDate = dateLabel(installment.payment_date);
    const amountText = money(amountDue, currency);
    const payload = JSON.stringify({
      title: "បានបង់ប្រាក់កម្ចីរួចរាល់ · " + loanLabel,
      body: "កាលបរិច្ឆេទបង់៖ " + paymentDate + "\nចំនួនទឹកប្រាក់ត្រូវបង់៖ " + amountText + "\nស្ថានភាព៖ ជោគជ័យ",
      tag: "family-finance-loan-payment-success-" + loanType + "-" + installment.id,
      url: "./#debtManagementView",
      loanType, installmentId: installment.id, paymentDate: installment.payment_date,
      amountDue, currency, paymentStatus: "success",
    });

    const results = await Promise.all(subscriptions.map(async (row: any) => {
      const result = await sendWithRetry(row.subscription, payload);
      if (result.status === "expired") {
        const { error } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
        return error ? "failed" : "expired";
      }
      return result.status;
    }));
    const sent = results.filter((status) => status === "sent").length;
    const failed = results.length - sent;
    const status = sent === 0 ? "failed" : failed > 0 ? "partial" : "sent";
    const { error: updateError } = await supabase.from("loan_payment_success_notification_history").update({
      delivery_status: status, device_count: results.length, sent_count: sent, failed_count: failed,
    }).eq("id", history.id);
    if (updateError) throw updateError;
    return json({ ok: status === "sent", deliveryStatus: status, sent, failed, totalDevices: results.length });
  } catch (error) {
    console.error("Loan payment success notification failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});