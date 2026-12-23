import { Capacitor } from '@capacitor/core';

export async function shareVoucherPdf(doc, filename, message = '') {
    if (Capacitor.getPlatform() === 'android') {
        const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
        const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
        const data = doc.output('datauristring').split(',')[1];
        if (!data) throw new Error('Could not prepare invoice PDF');
        const file = await Filesystem.writeFile({ path: `invoice-share/${Date.now()}-${safeName}`, data, directory: Directory.Cache, recursive: true });
        await Share.share({ title: filename, ...(message ? {text:message} : {}), files: [file.uri], dialogTitle: 'Share invoice PDF' });
        return true;
    }
    const file = new File([doc.output('blob')], filename, { type: 'application/pdf' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: filename, ...(message ? {text:message} : {}) });
        return true;
    }
    return false;
}
