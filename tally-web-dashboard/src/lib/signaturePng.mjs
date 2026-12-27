export async function prepareSignature(file) {
    if (!file || file.size > 12*1024*1024) throw Error('Choose a photo up to 12 MB.');
    const head = new Uint8Array(await file.slice(0,12).arrayBuffer());
    const tag = String.fromCharCode(...head);
    if (!(head[0]===255 && head[1]===216 && head[2]===255 ||
        tag.startsWith('\x89PNG\r\n\x1a\n') || tag.startsWith('RIFF') && tag.endsWith('WEBP')))
        throw Error('Choose a JPG, PNG or WebP image.');
    const img = new Image(), url = URL.createObjectURL(file);
    try {
        img.src=url;
        await img.decode().catch(()=>{throw Error('Cannot read this photo. Try another image.');});
        const scale=Math.min(1,1280/Math.max(img.naturalWidth,img.naturalHeight));
        const canvas=document.createElement('canvas');
        const w=canvas.width=Math.round(img.naturalWidth*scale);
        const h=canvas.height=Math.round(img.naturalHeight*scale);
        if(Math.min(w,h)<16) throw Error('Use a larger photo.');
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        // Preserve existing transparent PNGs, including their original edge opacity.
        ctx.drawImage(img,0,0,w,h);
        const original=ctx.getImageData(0,0,w,h);
        let clear=0;
        for(let i=3;i<original.data.length;i+=4) if(original.data[i]<16) clear++;
        const transparent=clear>w*h*.25;
        ctx.fillStyle='white'; ctx.fillRect(0,0,w,h); ctx.drawImage(img,0,0,w,h);
        const pixels=ctx.getImageData(0,0,w,h), rgba=pixels.data;
        for(let i=3;i<rgba.length;i+=4) rgba[i]=0;
        const gray=new Uint8Array(w*h);
        // Local paper brightness compensates for mild shadows.
        const stride=w+1, sum=new Uint32Array(stride*(h+1));
        for(let y=0;y<h;y++) for(let x=0,row=0;x<w;x++){
            const i=y*w+x, k=4*i;
            gray[i]=(rgba[k]*3+rgba[k+1]*6+rgba[k+2])/10;
            row+=gray[i];
            sum[(y+1)*stride+x+1]=sum[y*stride+x+1]+row;
        }
        const radius=Math.max(10,Math.round(Math.max(w,h)/30));
        // Prefer coherent blue pen ink over brown desk edges and grey shadows.
        const blue=new Uint8Array(w*h);
        let blueCount=0;
        if(!transparent) for(let i=0;i<gray.length;i++){
            const j=i*4;
            if(rgba[j+2]-Math.max(rgba[j],rgba[j+1])>17 && gray[i]<213){
                blue[i]=1;
                blueCount++;
            }
        }
        const bluePen=blueCount>Math.max(45,w*h*.0004) && blueCount<w*h*.28;
        let left=w,right=0,top=h,bottom=0,count=0;
        for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
            const a=Math.max(0,x-radius),b=Math.min(w,x+radius);
            const c=Math.max(0,y-radius),d=Math.min(h,y+radius);
            const mean=(sum[d*stride+b]-sum[c*stride+b]-sum[d*stride+a]+sum[c*stride+a])/((b-a)*(d-c));
            const i=y*w+x;
            if(bluePen){
                const neighbours=blue[i-1]+blue[i+1]+blue[i-w]+blue[i+w]+blue[i-w-1]+blue[i-w+1]+blue[i+w-1]+blue[i+w+1];
                if(neighbours<2 || (!blue[i] && neighbours<3)) continue;
                rgba[i*4]=22; rgba[i*4+1]=40; rgba[i*4+2]=125;
                rgba[i*4+3]=blue[i]?255:175;
            } else if(transparent && original.data[4*i+3]>20 && gray[i]<236){
                rgba.set(original.data.subarray(4*i,4*i+4),4*i);
            } else if(gray[i]>Math.min(205,mean-34) || Math.min(gray[i-1],gray[i+1],gray[i-w],gray[i+w])>mean-25) continue;
            else rgba[i*4+3]=Math.min(255,(mean-gray[i]-18)*4);
            count++;
            left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        if(count<32 || count>w*h*.38 || right-left<15 || bottom-top<4)
            throw Error('Use a clear, close crop of dark ink on plain white paper.');
        ctx.putImageData(pixels,0,0);
        const cw=right-left+1,ch=bottom-top+1;
        const output=document.createElement('canvas');
        for(const width of [640,512,400,320,240]){
            const scale=Math.min(1,width/cw,width*.38/ch);
            output.width=Math.round(cw*scale)+4;
            output.height=Math.round(ch*scale)+4;
            const out=output.getContext('2d');
            out.imageSmoothingQuality='high';
            out.drawImage(canvas,left,top,cw,ch,2,2,output.width-4,output.height-4);
            // Quantize scanner noise while preserving colour, pen width and soft edges.
            const pixels=out.getImageData(0,0,output.width,output.height);
            const data=pixels.data;
            for(let i=0;i<data.length;i+=4){
                if(!data[i+3]) continue;
                for(let k=i;k<i+3;k++) data[k]=Math.round(data[k]/32)*32;
                data[i+3]=Math.round(data[i+3]/17)*17;
            }
            out.putImageData(pixels,0,0);
            const blob=await new Promise(resolve=>output.toBlob(resolve,'image/png'));
            if(blob && blob.size<=(width>400?15360:24576)) return decodeSignature(blob);
        }
        throw Error('Crop closer to the signature and try again.');
    } finally {URL.revokeObjectURL(url);}
}

// Decode only small, static raster inputs. Never use the original upload as a URL in the PDF.
export async function decodeSignature(blob) {
    if(!blob || blob.size>24576) throw Error('Invalid signature size');
    const head=new DataView(await blob.slice(0,24).arrayBuffer());
    if(head.byteLength<24 || head.getUint32(0)!==0x89504e47 || head.getUint32(4)!==0x0d0a1a0a ||
       head.getUint32(12)!==0x49484452 || head.getUint32(16)>644 || head.getUint32(20)>248)
        throw Error('Invalid signature PNG');
    const image=new Image(), url=URL.createObjectURL(blob);
    try {
        image.src=url;
        await image.decode();
        return {image,blob};
    } finally {URL.revokeObjectURL(url);}
}
