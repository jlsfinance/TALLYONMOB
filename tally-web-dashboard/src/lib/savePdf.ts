import { Capacitor, registerPlugin } from '@capacitor/core';
import type { jsPDF } from 'jspdf';

const PdfDownload = registerPlugin<{ save(options: { filename: string; data: string }): Promise<void> }>('PdfDownload');

export async function savePdf(doc: jsPDF, filename: string) {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
        const blob = doc.output('blob');
        if (!blob.size) throw new Error('Unable to create PDF');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        try {
            link.click();
            return url;
        } finally {
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
    }
    const data = doc.output('datauristring').split(',')[1];
    if (!data) throw new Error('Unable to create PDF');
    await PdfDownload.save({ filename, data });
}
