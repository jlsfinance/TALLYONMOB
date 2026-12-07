import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FIREBASE_PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID") ?? "";
const FIREBASE_CLIENT_EMAIL = Deno.env.get("FIREBASE_CLIENT_EMAIL") ?? "";
const FIREBASE_PRIVATE_KEY = (Deno.env.get("FIREBASE_PRIVATE_KEY") ?? "").replace(/\\n/g, "\n");

function json(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isFcmConfigured(): boolean {
  return Boolean(FIREBASE_PROJECT_ID && FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY);
}

function pemToDer(pem: string): Uint8Array {
  const b64 = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function getAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: FIREBASE_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };

  const base64url = (obj: unknown) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const unsignedToken = `${base64url(header)}.${base64url(payload)}`;
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(FIREBASE_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(unsignedToken),
  );
  const signedToken = `${unsignedToken}.${btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}`;

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${signedToken}`,
    signal: AbortSignal.timeout(10000),
  });

  const tokenData = await tokenResponse.json();
  if (!tokenData?.access_token) {
    throw new Error("Failed to obtain FCM access token");
  }
  return tokenData.access_token;
}

async function sendFCMMessage(
  accessToken: string,
  token: string,
  title: string,
  body: string,
  data: Record<string, string> = {},
): Promise<boolean> {
  try {
    const message = {
      message: {
        token,
        notification: { title, body },
        data,
        android: {
          priority: "high" as const,
          notification: { channel_id: "tally_channel", sound: "default" },
        },
        apns: {
          payload: { aps: { sound: "default", badge: 1 } },
        },
      },
    };

    const response = await fetch(
      `https://fcm.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(10000),
      },
    );

    const result = await response.json();
    return Boolean(result?.name);
  } catch {
    return false;
  }
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json({ error: "Server configuration missing" }, 503);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return json({ error: "Unauthorized: Bearer token required" }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await userClient.auth.getUser(match[1]);
    if (authError || !user) {
      return json({ error: "Unauthorized: Invalid session token" }, 401);
    }

    let companyId = "";
    let syncType = "incremental";
    let recordCount = 0;

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => ({}));
      companyId = typeof body?.company_id === "string" ? body.company_id.trim() : "";
      syncType = typeof body?.sync_type === "string" ? body.sync_type.trim() : "incremental";
      recordCount = Number.isFinite(Number(body?.record_count)) ? Number(body.record_count) : 0;
    } else {
      const url = new URL(req.url);
      companyId = (url.searchParams.get("company_id") || "").trim();
      syncType = (url.searchParams.get("sync_type") || "incremental").trim();
      recordCount = parseInt(url.searchParams.get("record_count") || "0", 10) || 0;
    }

    if (!companyId) {
      return json({ error: "company_id required" }, 400);
    }

    const { data: canWrite, error: permErr } = await userClient.rpc("sync_user_can_write_company", {
      p_company_id: companyId,
    });
    if (permErr || canWrite !== true) {
      return json({ error: "Forbidden: no write access to this company" }, 403);
    }

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const [{ data: devices }, { data: company }] = await Promise.all([
      serviceClient.from("device_tokens").select("token, platform").eq("company_id", companyId),
      serviceClient.from("companies").select("name").eq("id", companyId).maybeSingle(),
    ]);

    const companyName = company?.name || "Your company";
    const title = "Sync Complete";
    const bodyText = `${companyName}: ${recordCount} records synced from Tally.`;
    const data = { action: "sync-history", sync_type: syncType };

    let sent = 0;
    let failed = 0;
    const fcmConfigured = isFcmConfigured();

    if (fcmConfigured && devices && devices.length > 0) {
      const accessToken = await getAccessToken();
      for (const device of devices) {
        const ok = await sendFCMMessage(accessToken, device.token, title, bodyText, data);
        if (ok) sent++;
        else failed++;
      }
    }

    await serviceClient.from("notifications").insert({
      id: crypto.randomUUID(),
      company_id: companyId,
      title,
      body: bodyText,
      type: "sync_complete",
      metadata: { sync_type: syncType, record_count: recordCount, sent, failed, fcm_configured: fcmConfigured },
      created_at: new Date().toISOString(),
    });

    await serviceClient
      .from("companies")
      .update({ last_sync_at: new Date().toISOString() })
      .eq("id", companyId);

    return json({ sent, failed, total: devices?.length || 0, fcmConfigured });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Notification failed" }, 500);
  }
});
