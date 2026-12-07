import { callGemini, resolveGeminiApiKeyFromRequest } from "../_lib/geminiService.js";
import { requireSupabaseUser, enforceRateLimit } from "../_lib/auth.js";

const MAX_PROMPT_CHARS = 50000;
const MAX_ATTACHMENTS = 5;

function normalizeAttachments(input) {
    if (!Array.isArray(input)) return [];

    return input
        .slice(0, MAX_ATTACHMENTS)
        .map((item) => ({
            mimeType: String(item?.mimeType || "").trim(),
            dataBase64: String(item?.dataBase64 || "").trim()
        }))
        .filter((item) => item.mimeType && item.dataBase64);
}

export default async function handler(req, res) {
    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    const auth = await requireSupabaseUser(req, res);
    if (!auth) return;
    if (!enforceRateLimit(req, res, { bucket: "ai-call", limit: 30, subject: auth.user.id })) return;

    const systemPrompt = String(req.body?.systemPrompt || "");
    const userPrompt = String(req.body?.userPrompt || "");
    const temperature = Number.isFinite(Number(req.body?.temperature))
        ? Number(req.body.temperature)
        : 0;
    const expectJson = Boolean(req.body?.expectJson);
    const rawAttachments = req.body?.attachments;

    if (systemPrompt.length > MAX_PROMPT_CHARS || userPrompt.length > MAX_PROMPT_CHARS) {
        return res.status(413).json({ error: "Prompt exceeds maximum allowed length" });
    }

    if (Array.isArray(rawAttachments) && rawAttachments.length > MAX_ATTACHMENTS) {
        return res.status(400).json({ error: `At most ${MAX_ATTACHMENTS} attachments are allowed` });
    }

    const attachments = normalizeAttachments(rawAttachments);
    const apiKey = resolveGeminiApiKeyFromRequest(req);

    if (!userPrompt.trim()) {
        return res.status(400).json({ error: "userPrompt is required" });
    }

    const result = await callGemini({
        systemPrompt,
        userPrompt,
        temperature,
        expectJson,
        attachments,
        apiKey
    });

    if (!result.ok) {
        return res.status(500).json({
            error: result.error || "Gemini call failed",
            usedFallback: result.usedFallback,
            rawText: result.text || ""
        });
    }

    return res.status(200).json({
        text: result.text,
        json: result.json,
        temperature: result.temperature,
        expectJson
    });
}
