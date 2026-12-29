import {discountIssue} from '../../lib/saleChecks.mjs';
import { useQuery } from '@tanstack/react-query';
import { useInvoiceMark } from '../../hooks/useInvoiceMark';
import { useCompanyPayments } from '../../hooks/useCompanyPayments';
import { supabase } from '../../lib/insforge';
import { fetchPdfDefaults, preferenceKey, readPreferences } from '../../lib/invoicePreferences.mjs';
import { shareVoucherPdf } from '../../lib/shareVoucherPdf.mjs';
import { savePdf } from '../../lib/savePdf';
import type { jsPDF } from 'jspdf';
import { useEffect, useRef, useState } from 'react';
import { Check, Download, Clock3, Copy, Share2 } from 'lucide-react';

export interface QueuedVoucher {
    voucher_type: string;
    voucher_date: string;
    voucher_number?: string;
    party_name?: string;
    grand_total: number;
    items?: { stock_item_name: string; quantity: number; rate: number }[];
    stock_entries?: QueuedVoucher['items'];
    ledger_entries?: { ledger_name: string; type: string; amount: number }[];
}

const money = (amount: number) => Number(amount).toLocaleString('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 2,
});

import { pendingLabel, isPendingWebSale } from '../../lib/pendingSale.mjs';

export function queuedSummary(company: string, voucher: QueuedVoucher, status = pendingLabel) {
    const number = voucher.voucher_number;
    const label = number && !number.startsWith('MOBILE-') ? ' #' + number : '';
    return [
        company,
        voucher.voucher_type + label + ' · ' + voucher.voucher_date,
        voucher.party_name,
        ...(voucher.stock_entries ?? voucher.items ?? []).map(item =>
            item.stock_item_name + ' · ' + item.quantity + ' × ' + money(item.rate)),
        ...(voucher.ledger_entries ?? []).filter(row => !voucher.party_name && row.ledger_name)
            .map(row => row.ledger_name + ' · ' + row.type + ' ' + money(row.amount)),
        'Total: ' + money(voucher.grand_total),
        status,
    ].filter(Boolean).join('\n');
}

export default function QueuedVoucherShare({ voucher, company, onDone, status = pendingLabel, autoDownload = false, savedOnly = false }: {
    voucher: QueuedVoucher; company: string; onDone: () => void;
    autoDownload?: boolean; status?: string; savedOnly?: boolean;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [feedback, setFeedback] = useState('');
    const [busy, setBusy] = useState(false);
    const issue = discountIssue(voucher);
    const text = queuedSummary(company, voucher, status);
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        return () => node.close();
    }, []);

    const pay = useCompanyPayments();
    const mark = useInvoiceMark(pay,voucher);
    const companyId = pay.company?.id;
    const userId = pay.user?.id;
    const defaults = useQuery(['company-pdf-defaults', userId, companyId],
        () => fetchPdfDefaults(supabase,companyId), {enabled: !!companyId && !!userId, retry: 1, refetchOnMount: 'always'});
    const [pdf,setPdf] = useState<{doc:jsPDF;filename:string;key:string}>();
    const [failed,setFailed] = useState(false);
    const [attempt,setAttempt] = useState(0);
    // Prepare before the tap so Web Share retains the browser's user activation.
    const key = JSON.stringify([companyId,userId,company,voucher,status]);
    useEffect(() => {
        setPdf(undefined);
        setFailed(false);
        if (issue || mark.loading || mark.error || !defaults.data || defaults.isFetching || defaults.isError || pay.loading) return;
        let stale = false;
        async function prepare() {
            const [{buildQueuedPdf},{renderStyledInvoicePDF},{generateQrDataUrl}] = await Promise.all([
                import('../../lib/queuedVoucherPdf.mjs'),import('../../pages/InvoiceStyledDocument'),import('../../lib/qrCodeDataUrl')
            ]);
            const prefs = (kind:'invoice'|'voucher') => defaults.data?.[kind] ??
                readPreferences(localStorage,preferenceKey(userId,companyId,kind==='voucher'),localStorage.getItem('syncora_invoice_style_'+companyId));
            const info = {...pay.details,invoiceMark:mark.active,name:company,gstin:pay.details.gstin || pay.details.gst_number};
            const result = await buildQueuedPdf(voucher,info,status,{invoice:prefs('invoice'),voucher:prefs('voucher')},
                renderStyledInvoicePDF,generateQrDataUrl,supabase,companyId);
            if (!stale) setPdf({...result,key});
        }
        prepare().catch(()=>{if (!stale) setFailed(true);});
        return () => {stale = true;};
    },[key,defaults.data,defaults.isFetching,defaults.isError,pay.loading,pay.details,mark.active,mark.loading,mark.error,attempt]);

    const retry = mark.error || failed || defaults.isError;
    const ready = !mark.loading && !mark.error && pdf?.key === key && !defaults.isFetching && !pay.loading;
    const sale = isPendingWebSale(voucher, status);
    const started = useRef(false);
    useEffect(() => {
        if (autoDownload && sale && ready && pdf && !started.current) {
            started.current = true;
            setBusy(true);
            savePdf(pdf.doc, pdf.filename).then(onDone).catch(() => {
                setFeedback('Download failed. Please try again.');
                setBusy(false);
            });
        }
    }, [autoDownload, sale, ready, pdf, onDone]);

    async function share(copy = false, download = false) {
        setFeedback('');
        setBusy(true);
        try {
            if (!copy && retry) {
                if(mark.error) mark.retry();
                if (defaults.isError) await defaults.refetch();
                setAttempt(n=>n+1);
            } else if (!copy && pdf && ready) {
                if (download) {
                    await savePdf(pdf.doc,pdf.filename);
                    setFeedback('PDF download started.');
                } else if (!await shareVoucherPdf(pdf.doc,pdf.filename)) {
                    await savePdf(pdf.doc,pdf.filename);
                    setFeedback('PDF downloaded. Attach it in your chat.');
                }
            } else if (copy) {
                await navigator.clipboard.writeText(text);
                setFeedback('Voucher copied. Paste it in your chat.');
            }
        } catch (error) {
            if ((error as Error).name !== 'AbortError') {
                setFeedback(download ? 'Download failed. Please try again.' : copy ? 'Select and copy the details above.' : 'Unable to share the PDF. Please try again.');
            }
        } finally {
            setBusy(false);
        }
    }

    return (
        <dialog ref={dialog} aria-labelledby="queued-heading" onCancel={onDone}
            className="fixed inset-0 mx-auto mb-0 mt-auto w-full max-w-md max-h-[90dvh] overflow-auto rounded-t-3xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/50 sm:my-auto sm:rounded-3xl"
            style={{ paddingBottom: 'max(20px, env(safe-area-inset-bottom))' }}>
            <div className="flex items-center gap-3">
                <span className="rounded-full bg-emerald-100 p-2 text-emerald-800"><Check size={20} /></span>
                <h2 id="queued-heading" className="text-lg font-bold">{savedOnly ? 'Share saved voucher' : voucher.voucher_type + ' saved'}</h2>
            </div>
            {savedOnly && <p className="mt-2 text-sm text-slate-600">Unsaved changes are excluded.</p>}
            <div className="my-4 rounded-2xl bg-slate-50 p-4">
                <div className="max-h-[30dvh] overflow-auto whitespace-pre-line break-words text-sm leading-6 select-text">
                    {issue || text.slice(0, text.lastIndexOf('\n'))}
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                    <Clock3 size={14} /> {status}
                </p>
            </div>
            {!issue && <div className="flex gap-2">
                <button type="button" disabled={busy || (!retry && !ready)} onClick={() => share()}
                    className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 font-semibold text-white disabled:opacity-60">
                    <Share2 size={18} /> {retry ? 'Retry PDF' : ready ? 'Share PDF' : 'Preparing PDF…'}
                </button>
                {sale && <button type="button" disabled={busy || !ready || retry} aria-label="Download PDF" title="Download PDF"
                    onClick={() => share(false, true)}
                    className="flex items-center justify-center gap-1 rounded-xl border border-slate-300 px-3 font-semibold disabled:opacity-50">
                    <Download size={18} /><span className="hidden sm:inline">Download</span>
                </button>}
                <button type="button" disabled={busy} aria-label="Copy voucher" onClick={() => share(true)}
                    className="rounded-xl border border-slate-300 px-4"><Copy size={18} /></button>
            </div>}
            <p role="status" className="mt-2 text-center text-sm text-slate-600">{mark.error ? 'Signature settings unavailable. Retry PDF.' : feedback}</p>
            <button type="button" onClick={onDone} className="min-h-11 w-full font-semibold text-slate-700">Done</button>
        </dialog>
    );
}
