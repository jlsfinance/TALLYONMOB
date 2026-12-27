// Trace a photo locally into the same 512 x 128 pen paths used by touch input.
import {maxPoints} from './invoiceMarks.mjs';

export async function traceSignature(file) {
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
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='white'; ctx.fillRect(0,0,w,h); ctx.drawImage(img,0,0,w,h);
        const rgba=ctx.getImageData(0,0,w,h).data;
        const gray=new Uint8Array(w*h);
        // Local paper brightness compensates for mild shadows.
        const stride=w+1, sum=new Uint32Array(stride*(h+1));
        for(let y=0;y<h;y++) for(let x=0,row=0;x<w;x++){
            const i=y*w+x, k=4*i;
            gray[i]=(rgba[k]*3+rgba[k+1]*6+rgba[k+2])/10;
            row+=gray[i];
            sum[(y+1)*stride+x+1]=sum[y*stride+x+1]+row;
        }
        const mask=new Uint8Array(w*h), radius=Math.max(10,Math.round(Math.max(w,h)/30));
        let left=w,right=0,top=h,bottom=0,count=0;
        for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
            const a=Math.max(0,x-radius),b=Math.min(w,x+radius);
            const c=Math.max(0,y-radius),d=Math.min(h,y+radius);
            const mean=(sum[d*stride+b]-sum[c*stride+b]-sum[d*stride+a]+sum[c*stride+a])/((b-a)*(d-c));
            const i=y*w+x;
            if(gray[i]>Math.min(205,mean-34) || Math.min(gray[i-1],gray[i+1],gray[i-w],gray[i+w])>mean-25) continue;
            mask[i]=1; count++;
            left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        if(count<32 || count>w*h*.38 || right-left<15 || bottom-top<4)
            throw Error('Use a clear, close crop of dark ink on plain white paper.');
        const ratio=Math.min(1,509/(right-left),125/(bottom-top));
        const ink=new Uint8Array(512*128);
        for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++)
            if(mask[y*w+x]) ink[(1+Math.round((y-top)*ratio))*512+1+Math.round((x-left)*ratio)]=1;
        return paths(ink);
    } finally {URL.revokeObjectURL(url);}
}

// Zhang-Suen thinning keeps the centre line of each pen stroke.
const offsets=[-512,-511,1,513,512,511,-1,-513];
function paths(ink){
    const pixels=[];
    ink.forEach((v,i)=>{if(v)pixels.push(i);});
    let changed;
    do {
        changed=false;
        for(const phase of [0,1]){
            const drop=[];
            for(const i of pixels){
                if(!ink[i]) continue;
                const n=offsets.map(d=>ink[i+d]);
                const degree=n.reduce((a,b)=>a+b,0);
                if(degree<2 || degree>6 || n.filter((v,j)=>v&&!n[(j+1)%8]).length!==1) continue;
                const [a,,b,,c,,d]=n;
                if(phase ? a*d*(b+c) : b*c*(a+d)) continue;
                drop.push(i);
            }
            if(drop.length) changed=true;
            for(const i of drop) ink[i]=0;
        }
    } while(changed);
    const adjacent=i=>offsets.map(d=>i+d).filter(j=>ink[j]);
    const strokes=[];
    // Follow endpoints first, then closed loops. Prefer continuing straight at crossings.
    for(const loops of [false,true]) for(const start of pixels){
        if(!ink[start] || (!loops && adjacent(start).length!==1)) continue;
        const path=[];
        let i=start,angle=0;
        while(i!==undefined){
            ink[i]=0; path.push(i);
            const next=adjacent(i);
            const direction=j=>Math.atan2((j>>9)-(i>>9),j%512-i%512);
            if(path.length>1 && next.length>1) next.sort((a,b)=>Math.cos(direction(b)-angle)-Math.cos(direction(a)-angle));
            if(next.length) angle=direction(next[0]); i=next[0];
        }
        if(path.length<3) continue;
        const last=path.at(-1);
        if(path.length>6 && offsets.includes(last-start))path.push(start);
        strokes.push(path.filter((_,j)=>j%3===0 || j===path.length-1));
    }
    const total=strokes.flat().length;
    if(total<8 || total>maxPoints || JSON.stringify(strokes).length+total+strokes.length>8192)
        throw Error('Crop closer around just the signature and try again.');
    return strokes;
}
