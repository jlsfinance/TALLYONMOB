import {loadFamilies, familyOf, postedVoucher} from './voucherFamilies.mjs';
import { readAllPages } from './readAllPages.mjs';
import { createClient } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";

const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL || "").trim();
const SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();

if (!SUPABASE_ANON_KEY) {
  console.warn("[Supabase] Missing VITE_SUPABASE_ANON_KEY. Configure the anon key in .env before using the dashboard.");
}
if (!SUPABASE_URL) {
  console.warn("[Supabase] Missing VITE_SUPABASE_URL. Configure the Supabase URL in .env.");
}

import { captureRecovery } from './recovery';
const recovering = captureRecovery();
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: !recovering,
    flowType: Capacitor.getPlatform() === 'android' ? 'pkce' : 'implicit',
  },
});

// Auth compatibility layer
const auth = supabase.auth;

// Add Google OAuth helper
if (typeof auth.signInWithGoogle !== "function") {
  auth.signInWithGoogle = async (options = {}) => {
    const { redirectTo = `${window.location.origin}/auth/callback` } = options;
    return auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
  };
}

// 2FA methods (these call our backend proxy)
const API_URL = import.meta.env.DEV ? window.location.origin : SUPABASE_URL;

auth.verify2FALogin = async (tempToken, userId, email, code) => {
  try {
    const response = await fetch(`${API_URL}/api/mock/supa/auth/2fa/verify-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ temp_token: tempToken, user_id: userId, email, code }),
    });
    const result = await response.json();
    if (response.ok) {
      return { data: result, error: null };
    } else {
      return { data: null, error: new Error(result.message || "Invalid 2FA code") };
    }
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error("Failed to verify 2FA login") };
  }
};

auth.setup2FA = async () => {
  try {
    const { data: { session } } = await auth.getSession();
    const token = session?.access_token;
    const response = await fetch(`${API_URL}/api/mock/supa/auth/2fa/setup`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}` },
    });
    const result = await response.json();
    if (response.ok) return { data: result, error: null };
    return { data: null, error: new Error(result.message || "Failed to setup 2FA") };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error("Failed to setup 2FA") };
  }
};

auth.enable2FA = async (secret, code) => {
  try {
    const { data: { session } } = await auth.getSession();
    const token = session?.access_token;
    const response = await fetch(`${API_URL}/api/mock/supa/auth/2fa/enable`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify({ secret, code }),
    });
    const result = await response.json();
    if (response.ok) return { data: result, error: null };
    return { data: null, error: new Error(result.message || "Failed to enable 2FA") };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error("Failed to enable 2FA") };
  }
};

auth.disable2FA = async (code) => {
  try {
    const { data: { session } } = await auth.getSession();
    const token = session?.access_token;
    const response = await fetch(`${API_URL}/api/mock/supa/auth/2fa/disable`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify({ code }),
    });
    const result = await response.json();
    if (response.ok) return { data: result, error: null };
    return { data: null, error: new Error(result.message || "Failed to disable 2FA") };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error("Failed to disable 2FA") };
  }
};

auth.get2FAStatus = async () => {
  try {
    const { data: { session } } = await auth.getSession();
    const token = session?.access_token;
    const response = await fetch(`${API_URL}/api/mock/supa/auth/2fa/status`, {
      method: "GET",
      headers: { "Authorization": `Bearer ${token}` },
    });
    const result = await response.json();
    if (response.ok) return { data: result, error: null };
    return { data: null, error: new Error(result.message || "Failed to get 2FA status") };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error : new Error("Failed to get 2FA status") };
  }
};

// Supabase-native session helpers mapped to old InsForge API names
auth.getCurrentUser = async () => {
  const { data: { user }, error } = await supabase.auth.getUser();
  return { data: { user }, error };
};

auth.getCurrentSession = async () => {
  const { data: { session }, error } = await supabase.auth.getSession();
  return { data: { session }, error };
};

const originalSignUp = supabase.auth.signUp.bind(supabase.auth);
auth.signUp = async ({ email, password, name, mobile }) => {
  const { data, error } = await originalSignUp({
    email,
    password,
    options: {
      data: { name, ...(mobile ? { contact_mobile: mobile } : {}) }
    }
  });
  return { data, error };
};

auth.sendVerificationEmail = async ({ email }) => {
  const { data, error } = await supabase.auth.resend({
    type: 'signup',
    email
  });
  return { error };
};

auth.verifyEmail = async ({ email, otp }) => {
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: otp,
    type: 'signup'
  });
  return { data, error };
};

const clearLocalSession = async () => {
  // Routine logout and expired browser sessions must not revoke the PC Connector.
  try { await auth.signOut({ scope: 'local' }); } catch (_) {}
};

// Database shorthand
const db = supabase;

// â”€â”€â”€ Voucher Helpers â”€â”€â”€
const DR_VOUCHER_TYPES = new Set(["Sales", "Sales Invoice", "Payment", "Debit Note"]);
const CR_VOUCHER_TYPES = new Set(["Purchase", "Purchase Invoice", "Receipt", "Credit Note"]);

const getVoucherAmount = (voucher) =>
  Math.abs(Number(voucher?.grand_total) || Number(voucher?.total_amount) || Number(voucher?.amount) || 0);

const getVoucherEffect = (voucherType, amount) => {
  const safeAmount = Math.abs(Number(amount) || 0);
  const isDebit = DR_VOUCHER_TYPES.has(voucherType);
  const isCredit = CR_VOUCHER_TYPES.has(voucherType);
  return { debit: isDebit ? safeAmount : 0, credit: isCredit ? safeAmount : 0, net: (isDebit ? safeAmount : 0) - (isCredit ? safeAmount : 0), isDebit, isCredit };
};

const compareByVoucherDate = (a, b) => {
  const ad = new Date(a?.voucher_date || a?.created_at || 0).getTime();
  const bd = new Date(b?.voucher_date || b?.created_at || 0).getTime();
  if (ad !== bd) return ad - bd;
  return String(a?.id || a?.voucher_id || "").localeCompare(String(b?.id || b?.voucher_id || ""));
};

const buildVoucherMap = (rows) => {
  const map = {};
  (rows || []).forEach((row) => {
    if (!row) return;
    if (row.id) map[row.id] = row;
    if (row.voucher_id) map[row.voucher_id] = row;
  });
  return map;
};

const chunkValues = (values, chunkSize = 40) => {
  const chunks = [];
  for (let i = 0; i < values.length; i += chunkSize) chunks.push(values.slice(i, i + chunkSize));
  return chunks;
};

// PostgREST caps one response at 1000 rows. Page through in parallel batches until a short page.
// shortcut: 40k rows per call; move the list to a server-side RPC if a company grows past that.
const fetchAllPages = async (buildQuery, { pageSize = 1000, maxRows = 40000 } = {}) => {
  const rows = [];
  for (let batch = 0; ; batch++) {
    const offsets = [0, 1, 2, 3].map((i) => (batch * 4 + i) * pageSize);
    const results = await Promise.all(offsets.map((from) => buildQuery().range(from, from + pageSize - 1)));
    let done = false;
    for (const { data, error } of results) {
      if (error) return { data: rows, error };
      rows.push(...(data || []));
      if (!data || data.length < pageSize) done = true;
    }
    if (done || rows.length >= maxRows) return { data: rows.slice(0, maxRows), error: null };
  }
};

const fetchVouchersByIds = async ({ companyId, voucherIds, select, partyName = null, partyLike = false, fromDate = null, toDate = null, voucherTypes = null }) => {
  const uniqIds = [...new Set((voucherIds || []).filter(Boolean))];
  if (!companyId || uniqIds.length === 0) return { data: [], error: null };
  // 200 ids per request (~7 KB URL) and 5 requests in flight: a 6k-voucher item loads in seconds, not minutes.
  const types = await loadFamilies(db, companyId);
  const requested = voucherTypes?.length ? types.names(...voucherTypes) : null;
  const chunks = chunkValues(uniqIds, 200);
  const rows = [];
  for (let i = 0; i < chunks.length; i += 5) {
    const batch = await Promise.all(chunks.slice(i, i + 5).map((idChunk) => {
      let q = db.from("vouchers").select(select).eq("company_id", companyId).in("id", idChunk);
      if (partyName) q = partyLike ? q.ilike("party_name", "%" + partyName + "%") : q.eq("party_name", partyName);
      if (fromDate) q = q.gte("voucher_date", fromDate);
      if (toDate) q = q.lte("voucher_date", toDate);
      if (requested) q = q.in("voucher_type", requested);
      return q;
    }));
    for (const res of batch) {
      if (res.error) return { data: rows, error: res.error };
      rows.push(...(res.data || []).map(types.classify));
    }
  }
  return { data: rows, error: null };
};

// â”€â”€â”€ Company API â”€â”€â”€
const companyApi = {
  list: async () => db.from("companies").select("*").order("name"),
  getById: async (id) => db.from("companies").select("*").eq("id", id).single(),
  getAppSettings: async () => {
    const { data, error } = await db.from("app_settings").select("*");
    if (error) return { data: null, error };
    const settings = {};
    (data || []).forEach((s) => { settings[s.key] = s.value; });
    return { data: settings, error: null };
  },
  getSummary: async (companyId) => {
    try {
      const [l, v, s, types] = await Promise.all([
        db.from("ledgers").select("*", { head: true, count: "exact" }).eq("company_id", companyId).eq("is_deleted", false),
        readAllPages(() => db.from("vouchers").select("id,voucher_type,grand_total,total_amount,is_cancelled,is_optional").eq("company_id", companyId).eq("is_deleted", false).order("id")),
        db.from("stock_items").select("*", { head: true, count: "exact" }).eq("company_id", companyId),
        loadFamilies(db, companyId),
      ]);
      if (l.error || v.error || s.error) throw l.error || v.error || s.error;
      let totalSales = 0, totalPurchases = 0;
      if (v.data) {
        v.data.filter(postedVoucher).forEach((vd) => {
          const amt = Math.abs(Number(vd.grand_total) || Number(vd.total_amount) || 0);
          if (types.family(vd.voucher_type) === "Sales") totalSales += amt;
          if (types.family(vd.voucher_type) === "Purchase") totalPurchases += amt;
        });
      }
      return { ledgerCount: l.count || 0, voucherCount: v.data?.length || 0, stockCount: s.count || 0, totalSales, totalPurchases };
    } catch (e) {
      throw e;
    }
  },
  deleteCompanyData: async (companyId) => {
    // Cascade-deletes all company-scoped rows via SECURITY DEFINER RPC (see
    // supabase/migrations/20261228182100_company_delete_permissions.sql). Owner or authorized platform admin.
    const { data, error } = await db.rpc("delete_company_data", { p_company_id: companyId });
    if (error) return { success: false, error: error.code === '42501'
      ? 'Only the company owner or an authorized platform admin can delete this company.'
      : error.code === '57014'
      ? 'Company deletion timed out. No changes were saved. Please try again later.'
      : error.message };
    if (data !== true) return { success: false, error: 'Company was not deleted. Refresh and try again.' };
    return { success: true, error: null };
  },
};

// â”€â”€â”€ Ledger API â”€â”€â”€
const ledgerApi = {
  list: async (companyId, parentGroup = null) => {
    let q = db.from("ledgers").select("*").eq("company_id", companyId).eq("is_deleted", false).order("name");
    if (parentGroup) q = q.eq("parent", parentGroup);
    return await q;
  },
  listPartyContacts: async (companyId) =>
    readAllPages(() => db.from("ledgers")
      .select("id,name,phone,parent,parent_group,master_id")
      .eq("company_id", companyId).eq("is_deleted", false).order("name").order("id")),
  listGroupHierarchy: async (companyId) =>
    readAllPages(() => db.from("ledger_groups").select("name,parent_group")
      .eq("company_id", companyId).order("id")),
  getById: async (id) => db.from("ledgers").select("*").eq("id", id).single(),
  updatePhone: async (companyId, ledgerId, phone) =>
    db.from("ledgers").update({ phone }).eq("id", ledgerId).eq("company_id", companyId).select().single(),
  getGroups: async (companyId) => {
    const { data, error } = await db.from("ledgers").select("parent").eq("company_id", companyId).eq("is_deleted", false);
    if (error) return { data: [], error };
    return { data: [...new Set(data.map((l) => l.parent).filter(Boolean))], error: null };
  },
  getTransactions: async (ledgerId, fromDate, toDate) => {
    return readAllPages(() => {
      let q = db.from("vouchers").select("*").eq("party_name", ledgerId).order("voucher_date", { ascending: false }).order("id");
      if (fromDate) q = q.gte("voucher_date", fromDate);
      if (toDate) q = q.lte("voucher_date", toDate);
      return q;
    });
  },
  getItemHistory: async (companyId, ledgerName, itemName, { fromDate, toDate, voucherTypes, sort = "desc", limit = 1e3 } = {}) => {
    try {
      if (!companyId || !ledgerName || !itemName) return { data: [], error: null };
      // shortcut: insforge_ledger_item_history RPC DB me nahi hai (sirf 404 console noise),
      // isliye seedha tables se merge karte hain. RPC banega to yahan call wapas laga do.
      let entriesRes = await db.from("voucher_stock_entries").select("*").eq('is_deleted', false).eq("company_id", companyId).eq("stock_item_name", itemName).limit(limit);
      if (entriesRes.error) return entriesRes;
      let entryRows = entriesRes.data || [];
      if (entryRows.length === 0 && itemName) {
        entriesRes = await db.from("voucher_stock_entries").select("*").eq('is_deleted', false).eq("company_id", companyId).ilike("stock_item_name", "%" + String(itemName).trim() + "%").limit(limit);
        if (entriesRes.error) return entriesRes;
        if (Array.isArray(entriesRes.data)) entryRows = entriesRes.data;
      }
      const voucherIds = [...new Set(entryRows.map((e) => e.voucher_id).filter(Boolean))];
      if (voucherIds.length === 0) return { data: [], error: null };
      const vouchersRes = await fetchVouchersByIds({ companyId, voucherIds, select: "id, voucher_date, voucher_type, voucher_number, party_name, total_amount, grand_total", partyName: ledgerName, partyLike: true, fromDate, toDate, voucherTypes });
      if (vouchersRes.error) return { data: [], error: vouchersRes.error };
      const voucherMap = buildVoucherMap(vouchersRes.data || []);
      const merged = entryRows.map((entry) => {
        const voucher = voucherMap[entry.voucher_id];
        if (!voucher) return null;
        const quantity = Math.abs(Number(entry.quantity) || 0);
        const isInward = entry.is_inward === true || familyOf(voucher) === "Purchase";
        return { ...entry, voucher, voucher_id: voucher.id || entry.voucher_id, voucher_date: voucher.voucher_date, voucher_type: voucher.voucher_type, voucher_number: voucher.voucher_number, party_name: voucher.party_name, qty_in: isInward ? quantity : 0, qty_out: isInward ? 0 : quantity, qty_delta: isInward ? quantity : -quantity, amount: Math.abs(Number(entry.amount) || 0), rate: Math.abs(Number(entry.rate) || 0) };
      }).filter(Boolean).sort(compareByVoucherDate);
      let runningQty = 0;
      const withRunning = merged.map((row) => { runningQty += row.qty_delta; return { ...row, running_item_qty: runningQty }; });
      const output = sort === "asc" ? withRunning : [...withRunning].reverse();
      return { data: output, error: null };
    } catch (error) {
      return { data: [], error: error instanceof Error ? error : new Error("Failed to load ledger item history") };
    }
  },
};

// â”€â”€â”€ Voucher API â”€â”€â”€
const voucherApi = {
  list: async (companyId, { fromDate, toDate, type, party } = {}) => {
    return readAllPages(() => {
      let q = db.from("vouchers").select("*").eq("company_id", companyId).eq("is_deleted", false).order("voucher_date", { ascending: false }).order("id");
      if (type) q = q.eq("voucher_type", type);
      if (fromDate) q = q.gte("voucher_date", fromDate);
      if (toDate) q = q.lte("voucher_date", toDate);
      if (party) q = q.ilike("party_name", "%" + party + "%");
      return q;
    });
  },
  getById: async (id) => {
    let q = await db.from("vouchers").select("*").eq("id", id).maybeSingle();
    if (!q.data) q = await db.from("vouchers").select("*").eq("voucher_id", id).maybeSingle();
    if (q.error || !q.data) return q;
    const lookupIds = [...new Set([q.data.id, q.data.voucher_id, id].filter(Boolean))];
    const [ledgerRes, stockRes] = await Promise.all([
      db.from("voucher_ledger_entries").select("*").eq('is_deleted', false).in("voucher_id", lookupIds),
      db.from("voucher_stock_entries").select("*").eq('is_deleted', false).in("voucher_id", lookupIds),
    ]);
    return { data: { ...q.data, ledger_entries: ledgerRes.data || [], stock_entries: stockRes.data || [] }, error: q.error || ledgerRes.error || stockRes.error || null };
  },
  getWithContext: async (id, { companyId = null, ledgerName = null } = {}) => {
    const base = await voucherApi.getById(id);
    if (base.error || !base.data) return base;
    const voucher = base.data;
    const voucherAmount = getVoucherAmount(voucher);
    let voucherEffect = getVoucherEffect(familyOf(voucher), voucherAmount);
    const party = ledgerName || voucher.party_name || null;
    if (!companyId || !party || !voucher.voucher_date) {
      return { data: { ...voucher, context: { voucher_effect: voucherEffect, running_balance_after: null, opening_balance: null } }, error: null };
    }
    try {
      // shortcut: insforge_voucher_context RPC DB me nahi hai (404 console noise), local
      // calculation hi chalega. RPC banega to yahan call wapas laga do.
      const [ledgerRes, vouchersRes, types] = await Promise.all([
        db.from("ledgers").select("id, name, opening_balance").eq("company_id", companyId).ilike("name", party).maybeSingle(),
        readAllPages(() => db.from("vouchers").select("id, voucher_type, voucher_date, total_amount, grand_total, is_deleted").eq("company_id", companyId).eq("party_name", party).lte("voucher_date", voucher.voucher_date).eq("is_deleted", false).order("id")),
        loadFamilies(db, companyId),
      ]);
      voucherEffect = getVoucherEffect(types.family(voucher.voucher_type), voucherAmount);
      const openingBalance = Number(ledgerRes?.data?.opening_balance) || 0;
      const ordered = (vouchersRes.data || []).sort(compareByVoucherDate);
      let running = openingBalance;
      let runningAtVoucher = null;
      for (const row of ordered) {
        const rowAmount = getVoucherAmount(row);
        const eff = getVoucherEffect(types.family(row.voucher_type), rowAmount);
        running += eff.net;
        if (row.id === voucher.id || row.voucher_id === voucher.id || row.id === id || row.voucher_id === id) runningAtVoucher = running;
      }
      return { data: { ...voucher, context: { voucher_effect: voucherEffect, opening_balance: openingBalance, running_balance_after: runningAtVoucher } }, error: ledgerRes?.error || vouchersRes?.error || null };
    } catch (error) {
      return { data: { ...voucher, context: { voucher_effect: voucherEffect, opening_balance: null, running_balance_after: null } }, error: error instanceof Error ? error : new Error("Failed to build voucher context") };
    }
  },
  getTypes: async (companyId) => {
    const { data, error } = await readAllPages(() => db.from("vouchers").select("voucher_type").eq("company_id", companyId).eq("is_deleted", false).order("id"));
    if (error) return { data: [], error };
    return { data: [...new Set(data.map((v) => v.voucher_type).filter(Boolean))], error: null };
  },
};

// â”€â”€â”€ Master API â”€â”€â”€
const masterApi = {
  getLedgers: async (companyId) => db.from("ledgers").select("*").eq("company_id", companyId).eq("is_deleted", false).order("name"),
  getStockItems: async (companyId) => db.from("stock_items").select("*").eq("company_id", companyId).order("name"),
};

// â”€â”€â”€ Sales / Purchases API â”€â”€â”€
const salesApi = {
  list: async (companyId, params = {}) => voucherApi.list(companyId, { ...params, type: "Sales" }),
  getById: voucherApi.getById,
};

const purchasesApi = {
  list: async (companyId, params = {}) => voucherApi.list(companyId, { ...params, type: "Purchase" }),
  getById: voucherApi.getById,
};

// â”€â”€â”€ Stock API â”€â”€â”€
const STOCK_LIST_COLUMNS = "id, name, stock_group, current_stock, unit, closing_value, opening_stock, gst_rate, base_unit, is_deleted";
const STOCK_ENTRY_COLUMNS = "id, voucher_id, quantity, amount, rate, is_inward, tax_rate";

const stockApi = {
  list: async (companyId, stockGroup = null) => {
    const { data, error } = await fetchAllPages(() => {
      let q = db.from("stock_items").select(STOCK_LIST_COLUMNS).eq("company_id", companyId).order("name").order("id");
      if (stockGroup) q = q.eq("stock_group", stockGroup);
      return q;
    });
    return { data: data || [], error };
  },
  getById: async (id) => db.from("stock_items").select("*").eq("id", id).single(),
  getGroups: async (companyId) => {
    const { data, error } = await db.from("stock_items").select("stock_group").eq("company_id", companyId);
    if (error) return { data: [], error };
    return { data: [...new Set(data.map((s) => s.stock_group).filter(Boolean))], error: null };
  },
  getHistory: async (companyId, itemIdOrName, { fromDate, toDate, party, voucherTypes, sort = "desc", limit = 5e3, knownItem } = {}) => {
    try {
      if (!companyId || !itemIdOrName) return { data: null, error: null };
      let item = null;
      let itemName = itemIdOrName;
      const itemByIdRes = knownItem?.id === itemIdOrName && knownItem?.company_id === companyId ? {data:knownItem} : await db.from("stock_items").select("*").eq("company_id", companyId).eq("id", itemIdOrName).maybeSingle();
      if (itemByIdRes.data) { item = itemByIdRes.data; itemName = item.name; }
      else {
        const itemByNameRes = await db.from("stock_items").select("*").eq("company_id", companyId).ilike("name", String(itemIdOrName)).maybeSingle();
        item = itemByNameRes.data || null;
        if (item?.name) itemName = item.name;
      }
      const readEntries = knownItem ? readAllPages : query => fetchAllPages(query, { maxRows: limit });
      let entriesRes = await readEntries(() => db.from("voucher_stock_entries").select(STOCK_ENTRY_COLUMNS).eq('is_deleted', false).eq("company_id", companyId).eq("stock_item_name", itemName).order("id"));
      if (entriesRes.error) return entriesRes;
      let entryRows = entriesRes.data || [];
      if (entryRows.length === 0 && itemName) {
        entriesRes = await readEntries(() => db.from("voucher_stock_entries").select(STOCK_ENTRY_COLUMNS).eq('is_deleted', false).eq("company_id", companyId).ilike("stock_item_name", "%" + String(itemName).trim() + "%").order("id"));
        if (!entriesRes.error && Array.isArray(entriesRes.data)) entryRows = entriesRes.data;
      }
      const voucherIds = [...new Set(entryRows.map((e) => e.voucher_id).filter(Boolean))];
      if (voucherIds.length === 0) {
        const emptySummary = { opening_qty: Number(item?.opening_stock || item?.opening_balance || 0), total_in_qty: 0, total_out_qty: 0, total_in_amount: 0, total_out_amount: 0, closing_qty: Number(item?.opening_stock || item?.opening_balance || 0) };
        return { data: { item, rows: [], summary: emptySummary }, error: null };
      }
      const vouchersRes = await fetchVouchersByIds({ companyId, voucherIds, select: "id, voucher_number, voucher_type, voucher_date, party_name", partyName: party || null, partyLike: true, fromDate, toDate, voucherTypes });
      if (vouchersRes.error) return { data: null, error: vouchersRes.error };
      const voucherMap = buildVoucherMap(vouchersRes.data || []);
      const normalized = entryRows.map((entry) => {
        const voucher = voucherMap[entry.voucher_id];
        if (!voucher) return null;
        const quantity = Math.abs(Number(entry.quantity) || 0);
        const amount = Math.abs(Number(entry.amount) || 0);
        const rate = Math.abs(Number(entry.rate) || 0);
        const isInward = entry.is_inward === true || familyOf(voucher) === "Purchase";
        return { id: entry.id, voucher_id: voucher.id || entry.voucher_id, voucher_type: voucher.voucher_type, voucher_date: voucher.voucher_date, voucher_number: voucher.voucher_number, party_name: voucher.party_name, quantity, rate, amount, tax_rate: Number(entry.tax_rate ?? entry.gst_rate ?? 0), qty_in: isInward ? quantity : 0, qty_out: isInward ? 0 : quantity, qty_delta: isInward ? quantity : -quantity, raw: entry };
      }).filter(Boolean).sort(compareByVoucherDate);
      let runningQty = Number(item?.opening_stock || item?.opening_balance || 0);
      let totalInQty = 0, totalOutQty = 0, totalInAmount = 0, totalOutAmount = 0;
      const rowsAsc = normalized.map((row) => {
        runningQty += row.qty_delta; totalInQty += row.qty_in; totalOutQty += row.qty_out;
        totalInAmount += row.qty_in > 0 ? row.amount : 0; totalOutAmount += row.qty_out > 0 ? row.amount : 0;
        return { ...row, running_stock: runningQty };
      });
      const summary = { opening_qty: Number(item?.opening_stock || item?.opening_balance || 0), total_in_qty: totalInQty, total_out_qty: totalOutQty, total_in_amount: totalInAmount, total_out_amount: totalOutAmount, closing_qty: runningQty };
      return { data: { item, rows: sort === "asc" ? rowsAsc : [...rowsAsc].reverse(), summary }, error: null };
    } catch (error) {
      return { data: null, error: error instanceof Error ? error : new Error("Failed to load stock history") };
    }
  },
  getHistorySummary: async (companyId, itemIdOrName, filters = {}) => {
    const { data, error } = await stockApi.getHistory(companyId, itemIdOrName, filters);
    if (error) return { data: null, error };
    return { data: data?.summary || null, error: null };
  },
};

// â”€â”€â”€ Reports API â”€â”€â”€
const reportsApi = {
  getLedgerStatement: async (companyId, ledgerName, fromDate, toDate) => {
    return readAllPages(() => {
      let q = db.from("vouchers").select("*").eq("company_id", companyId).eq("party_name", ledgerName).eq("is_deleted", false).order("voucher_date", { ascending: true }).order("id");
      if (fromDate) q = q.gte("voucher_date", fromDate);
      if (toDate) q = q.lte("voucher_date", toDate);
      return q;
    });
  },
  getSalesSummary: async (companyId, fromDate, toDate) => salesApi.list(companyId, { fromDate, toDate }),
  getPurchaseSummary: async (companyId, fromDate, toDate) => purchasesApi.list(companyId, { fromDate, toDate }),
  getStockSummary: async (companyId) => stockApi.list(companyId),
};

// â”€â”€â”€ Sync History API â”€â”€â”€
const syncHistoryApi = {
  list: async (companyId, limitCount = 20) => db.from("sync_history").select("*").eq("company_id", companyId).order("started_at", { ascending: false }).limit(limitCount),
  getById: async (id) => db.from("sync_history").select("*").eq("id", id).single(),
  deleteSync: async (syncId, companyId) => {
    try {
      const { data: deleted } = await db.from("vouchers").delete().eq("sync_batch_id", syncId).select("id");
      await db.from("sync_history").delete().eq("id", syncId);
      return { success: true, deletedVouchers: deleted?.length || 0, error: null };
    } catch (e) {
      return { success: false, deletedVouchers: 0, error: e.message };
    }
  },
  getStats: async (companyId) => {
    const { data, error } = await syncHistoryApi.list(companyId, 10);
    if (error || !data) return { data: null, error };
    return { data: { totalSyncs: data.length, lastSync: data[0] || null, successCount: data.filter((s) => s.status === "completed").length, failedCount: data.filter((s) => s.status === "failed").length, totalRecordsSynced: data.reduce((sum, s) => sum + (s.total_records || 0), 0) }, error: null };
  },
};

// â”€â”€â”€ Pending Transaction API â”€â”€â”€
const normalizePendingVoucherData = (transactionType, voucherData) => {
  const safe = voucherData && typeof voucherData === "object" ? { ...voucherData } : {};
  if (!safe.voucher_type_name && transactionType) safe.voucher_type_name = transactionType;
  if (!safe.voucher_type && transactionType) safe.voucher_type = transactionType;
  if (!safe.voucher_date && safe.date) safe.voucher_date = safe.date;
  if (!safe.invoice_date && safe.voucher_date) safe.invoice_date = safe.voucher_date;
  return safe;
};

const pendingTransactionApi = {
  create: async (companyId, transactionType, voucherData) => {
    const normalizedCompanyId = String(companyId || "").trim();
    if (!normalizedCompanyId) return { data: null, error: new Error("company_id is required") };
    const { data: { user } } = await auth.getUser();
    const now = new Date().toISOString();
    const payload = {
      company_id: normalizedCompanyId,
      transaction_type: String(transactionType || "Vouchers"),
      voucher_data: normalizePendingVoucherData(transactionType, voucherData),
      status: "pending",
      created_by: user?.id || null,
      created_at: now,
    };
    return await db.from("pending_transactions").insert([payload]).select().single();
  },
  list: async (companyId, status = null) => {
    let q = db.from("pending_transactions").select("*").eq("company_id", companyId).order("created_at", { ascending: false });
    if (Array.isArray(status) && status.length > 0) q = q.in("status", status);
    else if (status) q = q.eq("status", status);
    return await q;
  },
  getPendingCount: async (companyId) => db.from("pending_transactions").select("*", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "pending"),
  createSalesInvoice: async (companyId, invoiceData) => pendingTransactionApi.create(companyId, "Sales", invoiceData),
  createPurchaseInvoice: async (companyId, invoiceData) => pendingTransactionApi.create(companyId, "Purchase", invoiceData),
  createReceipt: async (companyId, receiptData) => pendingTransactionApi.create(companyId, "Receipt", receiptData),
  createPayment: async (companyId, paymentData) => pendingTransactionApi.create(companyId, "Payment", paymentData),
  createParty: async (companyId, partyData) => pendingTransactionApi.create(companyId, "LEDGER_CREATE", partyData),
  createStockItem: async (companyId, itemData) => pendingTransactionApi.create(companyId, "STOCK_ITEM_CREATE", itemData),
  createLedgerPhoneUpdate: async (companyId, phoneUpdateData) =>
    pendingTransactionApi.create(companyId, "LEDGER_PHONE_UPDATE", phoneUpdateData),
  listByType: async (companyId, transactionType) => readAllPages(() =>
    db
      .from("pending_transactions")
      .select("id,transaction_type,status,created_at,voucher_data,error_message")
      .eq("company_id", companyId)
      .eq("transaction_type", transactionType)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })),
  updateStatus: async (id, status, tallyVoucherNumber = null, errorMessage = null) => {
    const updates = { status, error_message: errorMessage };
    if (tallyVoucherNumber) { updates.tally_voucher_number = tallyVoucherNumber; updates.synced_at = new Date().toISOString(); }
    return await db.from("pending_transactions").update(updates).eq("id", id).select().single();
  },
  retry: async (id) =>
    db.from("pending_transactions").update({ status: "pending", error_message: null }).eq("id", id).select().single(),
  delete: async (id) => db.from("pending_transactions").delete().eq("id", id),
};

// â”€â”€â”€ Portal API (disabled) â”€â”€â”€
const PORTAL_DISABLED_REASON = "Customer portal is disabled until a secure token-based backend is implemented.";
const createPortalDisabledResponse = () => ({ data: null, error: new Error(PORTAL_DISABLED_REASON) });
const portalApi = {
  isEnabled: () => false,
  getDisabledReason: () => PORTAL_DISABLED_REASON,
  getCompanyInfo: async () => createPortalDisabledResponse(),
  getPartyInfo: async () => createPortalDisabledResponse(),
  getStatement: async () => ({ data: [], error: new Error(PORTAL_DISABLED_REASON) }),
  getInvoiceDetails: async () => createPortalDisabledResponse(),
  submitContact: async () => createPortalDisabledResponse(),
};

export default supabase;
export {
  auth,
  clearLocalSession,
  companyApi,
  ledgerApi,
  masterApi,
  pendingTransactionApi,
  portalApi,
  purchasesApi,
  reportsApi,
  salesApi,
  stockApi,
  supabase,
  syncHistoryApi,
  voucherApi,
};
