import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';

// Embedded fonts encode glyph IDs in the raw PDF operators.
export async function firstPageText(doc) {
    const pdf = await getDocument({data:new Uint8Array(doc.output('arraybuffer')),disableFontFace:true}).promise;
    try {
        const content = await (await pdf.getPage(1)).getTextContent();
        return content.items.map(item => item.str).join(' ').replace(/\s+/g,' ');
    } finally { await pdf.destroy(); }
}
