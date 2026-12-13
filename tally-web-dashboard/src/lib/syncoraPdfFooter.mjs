export function addSyncoraPDFFooter(doc) {
    const pageCount = doc.getNumberOfPages();
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(120, 128, 138);
        doc.text('Powered by Syncora', 10, pageH - 6);
        doc.text(`Page ${i} of ${pageCount}`, pageW - 10, pageH - 6, { align: 'right' });
    }
}
