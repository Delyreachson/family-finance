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
const VAPID_PUBLIC_KEY = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
const VAPID_PRIVATE_KEY = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "https://delyreachson.github.io/family-finance/";
const FAMILY_OWNER_ID = "4362d855-55f8-4ad8-b23a-7029f4579d97";
const TIME_ZONE = "Asia/Phnom_Penh";
const MAX_SEND_ATTEMPTS = 3;
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://delyreachson.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function getVapidPublicKeyFingerprint() {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(VAPID_PUBLIC_KEY));
  return Array.from(new Uint8Array(digest)).slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function getCambodiaDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getPushError(error: unknown) {
  const pushError = error as { statusCode?: number; body?: unknown };
  const statusCode = Number(pushError?.statusCode) || null;
  const message = error instanceof Error ? error.message : String(error);
  const responseBody = typeof pushError?.body === "string"
    ? pushError.body
    : pushError?.body == null ? "" : JSON.stringify(pushError.body);
  return {
    statusCode,
    message: message.slice(0, 500),
    responseBody: responseBody.slice(0, 500),
  };
}

function isRetryable(statusCode: number | null) {
  return statusCode === null || statusCode === 408 || statusCode === 425 ||
    statusCode === 429 || (statusCode >= 500 && statusCode <= 599);
}

async function sendWithRetry(subscription: unknown, payload: string) {
  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
    try {
      await webpush.sendNotification(
        subscription as Parameters<typeof webpush.sendNotification>[0],
        payload,
        { TTL: 3600 },
      );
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
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    return json({ error: "Notification service is not configured." }, 503);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: userResult, error: authError } = await supabase.auth.getUser(token);
    if (authError || !userResult?.user || userResult.user.id !== FAMILY_OWNER_ID) {
      return json({ error: "Unauthorized" }, 401);
    }

    let currentEndpoint: string | null = null;
    let clientVapidFingerprint: string | null = null;
    try {
      const body = await request.json();
      if (typeof body?.currentEndpoint === "string" && body.currentEndpoint.length <= 4096) {
        currentEndpoint = body.currentEndpoint;
      }
      if (typeof body?.vapidPublicKeyFingerprint === "string" &&
          /^[a-f0-9]{16}$/.test(body.vapidPublicKeyFingerprint)) {
        clientVapidFingerprint = body.vapidPublicKeyFingerprint;
      }
    } catch {
      // Older clients may send an empty body; aggregate testing remains supported.
    }

    const subscriptions = await getRegisteredPushSubscriptions(supabase);

    const today = getCambodiaDate();
    if (!subscriptions?.length) {
      const { error: historyError } = await supabase.from("notification_delivery_history").insert({
        notification_type: "test",
        notification_date: today,
        status: "no_devices",
        device_count: 0,
        sent_count: 0,
        failed_count: 0,
      });
      if (historyError) throw historyError;
      return json({ ok: true, status: "no_devices", totalDevices: 0, sent: 0, failed: 0, currentDevice: { status: "not_registered" } });
    }

    const serverVapidFingerprint = await getVapidPublicKeyFingerprint();
    const vapidKeyDiagnostic = {
      clientFingerprint: clientVapidFingerprint,
      serverFingerprint: serverVapidFingerprint,
      match: clientVapidFingerprint === null ? null : clientVapidFingerprint === serverVapidFingerprint,
    };

    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const payload = JSON.stringify({
      title: "Family Finance · សាកល្បង Notification",
      body: "ការជូនដំណឹង Push របស់ Family Finance ដំណើរការហើយ។",
      tag: "family-finance-notification-test-" + Date.now(),
      url: "./#notificationsView",
    });

    const results = await Promise.all(subscriptions.map(async (row) => {
      const delivery = await sendWithRetry(row.subscription, payload);
      if (delivery.status === "expired") {
        const { error: deleteError } = await supabase.from("push_subscriptions").delete().eq("id", row.id);
        return deleteError
          ? { deviceId: row.id, isCurrentDevice: row.endpoint === currentEndpoint, status: "failed", statusCode: delivery.statusCode, attempts: delivery.attempts, error: "Expired subscription cleanup failed.", pushServiceHost: new URL(row.endpoint).host }
          : { deviceId: row.id, isCurrentDevice: row.endpoint === currentEndpoint, status: "expired", statusCode: delivery.statusCode, attempts: delivery.attempts, pushServiceHost: new URL(row.endpoint).host };
      }
      if (delivery.status === "failed") {
        return {
          deviceId: row.id,
          isCurrentDevice: row.endpoint === currentEndpoint,
          status: "failed",
          statusCode: delivery.statusCode,
          attempts: delivery.attempts,
          error: delivery.message,
          responseBody: delivery.responseBody,
          pushServiceHost: new URL(row.endpoint).host,
        };
      }
      return { deviceId: row.id, isCurrentDevice: row.endpoint === currentEndpoint, status: "sent", attempts: delivery.attempts };
    }));

    const sent = results.filter((result) => result.status === "sent").length;
    const failed = results.length - sent;
    const status = sent === 0 ? "failed" : (failed > 0 ? "partial" : "sent");
    const { error: historyError } = await supabase.from("notification_delivery_history").insert({
      notification_type: "test",
      notification_date: today,
      status,
      device_count: results.length,
      sent_count: sent,
      failed_count: failed,
    });
    if (historyError) throw historyError;

    return json({
      ok: failed === 0,
      status,
      totalDevices: results.length,
      sent,
      failed,
      vapidKeyDiagnostic,
      currentDevice: results.find((result) => result.isCurrentDevice) ?? { status: "not_registered" },
    });
  } catch (error) {
    console.error("Test push notification failed:", error);
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 500);
  }
});
