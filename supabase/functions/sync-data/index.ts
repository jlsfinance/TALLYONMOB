import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_TABLES = new Set([
    "companies", "ledgers", "vouchers", "stock_items",
    "voucher_ledger_entries", "voucher_stock_entries",
    "ledger_groups", "stock_groups", "stock_categories",
    "cost_centres", "godowns", "currencies", "voucher_types",
    "units", "budgets", "budget_allocations",
    "bank_allocations", "bill_allocations", "gst_details",
    "price_lists", "debit_credit_notes", "sales", "sales_items",
    "purchases", "purchase_items",
    "sync_history", "sync_state", "data_chunks",
]);

function json(payload: Record<string, unknown>, status = 200) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
}

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
        return json({ error: "Method not allowed" }, 405);
    }

    try {
        const authHeader = req.headers.get("Authorization") ?? "";
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (!match) {
            return json({ error: "Missing Authorization header" }, 401);
        }

        const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
        const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
        if (!supabaseUrl || !anonKey) {
            return json({ error: "Server configuration missing" }, 503);
        }

        // Always operate with the caller's JWT so RLS, RBAC, and subscription rules apply.
        const userClient = createClient(supabaseUrl, anonKey, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: { headers: { Authorization: authHeader } },
        });

        const { data: { user }, error: authError } = await userClient.auth.getUser(match[1]);
        if (authError || !user) {
            return json({ error: "AUTH_FAILED", message: "Invalid or expired token", code: 42501 }, 401);
        }

        const body = await req.json().catch(() => null);
        const table = typeof body?.table === "string" ? body.table.trim() : "";
        const data = body?.data;
        const operation = body?.operation ?? "upsert";
        const onConflict = typeof body?.onConflict === "string" && body.onConflict.trim()
            ? body.onConflict.trim()
            : "id";

        if (!table || !data) {
            return json({ error: "Missing table or data" }, 400);
        }

        if (!ALLOWED_TABLES.has(table)) {
            return json({ error: `Table '${table}' not allowed` }, 403);
        }

        const rawRows = Array.isArray(data) ? data : [data];
        if (rawRows.length === 0 || rawRows.length > 1000) {
            return json({ error: "Data must contain between 1 and 1000 rows" }, 400);
        }

        const rows = rawRows.map((r: Record<string, unknown>) => ({ ...r }));
        const companyIds = new Set<string>();

        for (const row of rows) {
            if (table === "companies") {
                const cid = typeof row.id === "string" ? row.id.trim() : "";
                if (operation === "insert" && !cid) {
                    row.owner_id = user.id;
                } else {
                    if (!cid) {
                        return json({ error: "Company id is required" }, 400);
                    }
                    if (operation === "insert") {
                        row.owner_id = user.id;
                    } else {
                        companyIds.add(cid);
                    }
                }
            } else {
                const cid = typeof row.company_id === "string" ? row.company_id.trim() : "";
                if (!cid) {
                    return json({ error: `company_id is required on every row for '${table}'` }, 400);
                }
                companyIds.add(cid);
            }
        }

        for (const cid of companyIds) {
            const { data: canWrite, error: permErr } = await userClient.rpc("sync_user_can_write_company", {
                p_company_id: cid,
            });
            if (permErr || canWrite !== true) {
                return json({ error: `Forbidden: no write access to company '${cid}'` }, 403);
            }
        }

        let result;
        if (operation === "insert") {
            const { data: inserted, error } = await userClient.from(table).insert(rows).select();
            if (error) return json({ success: false, error: error.message }, 400);
            result = inserted;
        } else if (operation === "update") {
            const idValue = rows[0]?.id;
            if (!idValue) {
                return json({ error: "Missing id for update" }, 400);
            }
            let q = userClient.from(table).update(rows[0]).eq("id", idValue);
            if (table !== "companies" && rows[0].company_id) {
                q = q.eq("company_id", rows[0].company_id);
            }
            const { data: updated, error } = await q.select();
            if (error) return json({ success: false, error: error.message }, 400);
            result = updated;
        } else if (operation === "upsert") {
            const { data: upserted, error } = await userClient
                .from(table)
                .upsert(rows, { onConflict, ignoreDuplicates: false })
                .select();
            if (error) return json({ success: false, error: error.message }, 400);
            result = upserted;
        } else {
            return json({ error: "Unsupported operation" }, 400);
        }

        return json({
            success: true,
            count: Array.isArray(result) ? result.length : 1,
            data: result,
        });
    } catch (err) {
        return json({
            success: false,
            error: err instanceof Error ? err.message : "Internal server error",
        }, 500);
    }
});
