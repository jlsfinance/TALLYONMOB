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

export default async function handler(req, res) {
    if (!["GET", "POST"].includes(req.method)) {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    const auth = await requireSupabaseUser(req, res);
    if (!auth) return;
    if (!enforceRateLimit(req, res, { bucket: "appwrite-mappings", limit: 60, subject: auth.user.id })) return;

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
            const response = await databases.listDocuments(databaseId, "ledger_mappings", [
                Query.equal("userId", [userId]),
                Query.equal("clientId", [clientId]),
                Query.orderDesc("createdAt"),
                Query.limit(500)
            ]);

            return res.status(200).json({ mappings: response.documents || [] });
        } catch (error) {
            return res.status(appwriteErrorStatus(error)).json({
                error: error?.message || "Failed to list mappings"
            });
        }
    }

    const clientId = String(req.body?.clientId || "").trim();
    const normalizedKeyword = String(req.body?.normalizedKeyword || "").trim();
    const ledgerName = String(req.body?.ledgerName || "").trim();

    if (!clientId || !normalizedKeyword || !ledgerName) {
        return res.status(400).json({
            error: "clientId, normalizedKeyword and ledgerName are required"
        });
    }

    try {
        await assertClientAccess({ databases, userId, clientId });
        const permissions = buildUserPermissions(userId);
        const document = await databases.createDocument(
            databaseId,
            "ledger_mappings",
            appwriteId(),
            {
                userId,
                clientId,
                normalizedKeyword,
                ledgerName,
                createdAt: nowIso()
            },
            permissions.length > 0 ? permissions : undefined
        );

        return res.status(200).json({ mapping: document });
    } catch (error) {
        return res.status(appwriteErrorStatus(error)).json({
            error: error?.message || "Failed to save mapping"
        });
    }
}
