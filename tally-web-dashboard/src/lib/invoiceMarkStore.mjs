import {cleanMark} from './invoiceMarks.mjs';
import {decodeSignature} from './signaturePng.mjs';

export async function readInvoiceMark(client,id,draft,previous) {
    const files=client.storage.from('invoice-signatures');
    const old=previous?.png?.file || null;
    let file=draft?.png?.file || null;
    const pending=draft?.png && !file;
    const path=name=>id+'/'+name;
    const remove=async name=>{
        // RLS also protects the active file if the save response was lost.
        try {
            const result=await files.remove([path(name)]);
            if(result.error) throw result.error;
        } catch {console.warn('Signature file cleanup pending');}
    };
    let save;
    if(draft){
        save=cleanMark(draft);
        if(pending){
            file=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')+'.png';
            const {error}=await files.upload(path(file),draft.png.blob,{contentType:'image/png',cacheControl:'0',upsert:false});
            if(error) throw error;
        }
        save={...save,previous_png:old,png_file:file};
    }
    let data;
    try {
        const response=await client.rpc('invoice_marks',{p_company:id,...(save?{p_save:save}:{})});
        data=response.data;
        if(response.error || (data && data.company!==id) || (save && (!data?.manager ||
            (data.profile?.png_file || null)!==file))) throw Error('Signature unavailable');
    } catch(error){
        if(pending) await remove(file);
        throw error;
    }
    if(save && old && old!==file) await remove(old);
    const profile=cleanMark(data?.profile);
    const name=data?.profile?.png_file;
    if(name){
        if(!/^[a-f0-9]{32}[.]png$/.test(name)) throw Error('Invalid signature name');
        if(draft?.png && name===file) profile.png={...draft.png,file:name};
        else {
            const result=await files.download(path(name));
            if(result.error) throw result.error;
            profile.png={...await decodeSignature(result.data),file:name};
        }
    }
    return {manager:!!data?.manager,profile};
}
