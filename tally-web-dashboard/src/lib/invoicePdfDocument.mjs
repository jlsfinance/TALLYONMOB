import { jsPDF } from 'jspdf';

export function createInvoicePdf() {
    return new jsPDF({ format: 'a4', unit: 'mm', compress: true, putOnlyUsedFonts: true });
}
