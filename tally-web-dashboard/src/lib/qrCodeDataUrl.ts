import { useEffect, useState } from 'react';

const qrCache = new Map<string, string>();

export async function generateQrDataUrl(text: string | null | undefined, width = 160): Promise<string> {
    const clean = String(text || '').trim();
    if (!clean) return '';
    const cacheKey = `${width}:${clean}`;
    const cached = qrCache.get(cacheKey);
    if (cached) return cached;
    try {
        const mod = await import('qrcode');
        const QRCode = mod.default || mod;
        const dataUrl = await QRCode.toDataURL(clean, {
            errorCorrectionLevel: 'M',
            margin: clean.startsWith('upi://pay?') ? 4 : 1,
            width,
            color: {
                dark: '#0f172a',
                light: '#ffffff',
            },
        });
        if (qrCache.size >= 64) qrCache.delete(qrCache.keys().next().value!);
        qrCache.set(cacheKey, dataUrl);
        return dataUrl;
    } catch {
        return '';
    }
}

export function useQrDataUrl(text: string | null | undefined, width = 160): string {
    const clean = String(text || '').trim();
    const cacheKey = `${width}:${clean}`;
    const [url, setUrl] = useState<string>(() => (clean ? qrCache.get(cacheKey) || '' : ''));

    useEffect(() => {
        let cancelled = false;
        if (!clean) {
            setUrl('');
            return () => {
                cancelled = true;
            };
        }
        const hit = qrCache.get(cacheKey);
        if (hit) {
            setUrl(hit);
            return () => {
                cancelled = true;
            };
        }
        generateQrDataUrl(clean, width).then((result) => {
            if (!cancelled) setUrl(result);
        });
        return () => {
            cancelled = true;
        };
    }, [clean, width, cacheKey]);

    return clean && qrCache.get(cacheKey) === url ? url : '';
}
