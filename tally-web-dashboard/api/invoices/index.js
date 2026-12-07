import {
    getDatabases,
    getDatabaseId,
    appwriteId,
    buildUserPermissions,
    assertClientAccess,
    appwriteErrorStatus,
    nowIso
} from "../_lib/appwrite.js";
import { requireSupabaseUser, enforceRateLimit } from "../_lib/auth.js";
import { Query } from "appwrite";

function toNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function normalizeInvoicePayload(payload = {}) {
    const gstin = String(payload.gstin || "").trim().toUpperCase();
    const invoiceNumber = String(payload.invoiceNumber || payload.invoice_number || "").trim();
    const date = String(payload.date || payload.invoiceDate || payload.invoice_date || "").trim();

    return {
        gstin,
        invoiceNumber,
        date,
        taxableValue: toNumber(payload.taxableValue ?? payload.taxable_value),
        cgst: toNumber(payload.cgst),
        sgst: toNumber(payload.sgst),
        igst: toNumber(payload.igst),
        hsn: String(payload.hsn || payload.hsnCode || payload.hsn_code || "").trim(),
        invoiceType: gstin ? "B2B" : "B2C"
    };
}

export default async function handler(req, res) {
    if (!["GET", "POST"].includes(req.method)) {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    const auth = await requireSupabaseUser(req, res);
    if (!auth) return;
    if (!enforceRateLimit(req, res, { bucket: "appwrite-invoices", limit: 60, subject: auth.user.id })) return;

    const userId = auth.user.id;
    const databases = getDatabases();
    const databaseId = getDatabaseId();

    if (req.method === "GET") {
        const clientId = String(req.query?.clientId || "").trim();

        if (!clientId) {
            return res.status(400).json({ error: "clientId is required" });
        }

        try {
            await assertClientAccess({ databases, userId, clientId });
            const response = await databases.listDocuments(databaseId, "invoices", [
                Query.equal("userId", [userId]),
                Query.equal("clientId", [clientId]),
                Query.orderDesc("createdAt"),
                Query.limit(5000)
            ]);

            return res.status(200).json({ invoices: response.documents || [] });
        } catch (error) {
            return res.status(appwriteErrorStatus(error)).json({
                error: error?.message || "Failed to list invoices"
            });
        }
    }

    const clientId = String(req.body?.clientId || "").trim();
    const invoice = normalizeInvoicePayload(req.body?.invoice || {});

    if (!clientId) {
        return res.status(400).json({ error: "clientId is required" });
    }

    if (!invoice.invoiceNumber) {
        return res.status(400).json({ error: "invoiceNumber is required" });
    }

    try {
        await assertClientAccess({ databases, userId, clientId });

        const permissions = buildUserPermissions(userId);
        const document = await databases.createDocument(
            databaseId,
            "invoices",
            appwriteId(),
            {
                userId,
                clientId,
                ...invoice,
                createdAt: nowIso()
            },
            permissions.length > 0 ? permissions : undefined
        );

        return res.status(200).json({ invoice: document });
    } catch (error) {
        return res.status(appwriteErrorStatus(error)).json({
            error: error?.message || "Failed to save invoice"
        });
    }
}
