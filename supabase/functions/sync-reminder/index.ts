import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FIREBASE_PROJECT_ID = Deno.env.get("FIREBASE_PROJECT_ID") ?? "";
const FIREBASE_CLIENT_EMAIL = Deno.env.get("FIREBASE_CLIENT_EMAIL") ?? "";
const FIREBASE_PRIVATE_KEY = (Deno.env.get("FIREBASE_PRIVATE_KEY") ?? "").replace(/\\n/g, "\n");
const SYNC_REMINDER_SECRET = Deno.env.get("SYNC_REMINDER_SECRET") ?? "";

function json(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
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

  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!SYNC_REMINDER_SECRET || !timingSafeEqualString(providedSecret, SYNC_REMINDER_SECRET)) {
    return json({ error: "Unauthorized" }, 401);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !supabaseKey) {
      return json({ error: "Server configuration missing" }, 503);
    }

    if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
      return json({ error: "FCM credentials not configured" }, 503);
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const { data: staleCompanies, error: fetchError } = await supabase
      .from("companies")
      .select("id, name, last_sync_at")
      .or(`last_sync_at.is.null,last_sync_at.lt.${twoDaysAgo}`);

    if (fetchError) {
      return json({ error: fetchError.message }, 500);
    }

    if (!staleCompanies || staleCompanies.length === 0) {
      return json({ notified: 0, sent: 0 });
    }

    const accessToken = await getAccessToken();
    let notified = 0;
    let totalSent = 0;

    for (const company of staleCompanies) {
      const { data: devices } = await supabase
        .from("device_tokens")
        .select("token")
        .eq("company_id", company.id);

      if (!devices || devices.length === 0) continue;

      const lastSync = company.last_sync_at
        ? Math.floor((Date.now() - new Date(company.last_sync_at).getTime()) / (1000 * 60 * 60 * 24))
        : null;

      const daysText = lastSync !== null ? `${lastSync} days` : "a while";
      const title = "Tally Sync Reminder";
      const bodyText = `${company.name || "Your company"} hasn't synced with Tally in ${daysText}. Open the sync app to keep your data up to date.`;
      const data = { action: "sync", company_id: company.id };

      let sent = 0;
      for (const device of devices) {
        const ok = await sendFCMMessage(accessToken, device.token, title, bodyText, data);
        if (ok) sent++;
      }

      await supabase.from("notifications").insert({
        id: crypto.randomUUID(),
        company_id: company.id,
        title,
        body: bodyText,
        type: "sync_reminder",
        metadata: { days_since_sync: lastSync, sent },
        created_at: new Date().toISOString(),
      });

      notified++;
      totalSent += sent;
    }

    return json({ notified, sent: totalSent });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Reminder job failed" }, 500);
  }
});
