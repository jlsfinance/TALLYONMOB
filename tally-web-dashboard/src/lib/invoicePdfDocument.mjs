import { jsPDF } from 'jspdf';

export function createInvoicePdf(format='a4', unit='mm') {
    return new jsPDF({ format, unit, compress: true, putOnlyUsedFonts: true });
}
