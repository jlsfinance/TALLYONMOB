export const blankMark = {seal:false,ink:'blue',signed:false,signature_size:100,signature_ink:100,strokes:[]};
export const maxPoints = 950;
// Each integer encodes a 512 x 128 drawing coordinate. Uploaded PNGs live separately in private storage.
export function cleanMark(data) {
    if (!data) return blankMark;
    let count=0;
    const strokes=data.strokes ?? [];
    if (!Array.isArray(strokes) || strokes.some(row=>!Array.isArray(row) || !row.length ||
        row.some(n=>++count>maxPoints || !Number.isInteger(n) || n<0 || n>65535)))
        throw new Error('Invalid signature');
    const signature_size=Number.isInteger(data.signature_size) ? Math.max(50,Math.min(150,data.signature_size)) : 100;
    const signature_ink=Number.isInteger(data.signature_ink) ? Math.max(25,Math.min(175,data.signature_ink)) : 100;
    return {seal_options:sealOptions(data),signature_ink,signature_size,seal:data.seal===true,ink:data.ink==='red'?'red':'blue',signed:data.signed===true,strokes};
}

export function signable(v) {
    return !!v && !v.is_cancelled && !v.is_optional && !v.is_deleted &&
        !/purchase|credit note|debit note|order|journal|payment|receipt|contra/i.test(v.voucher_type) &&
        (v.syncora_series==='1' || v.sales_ledger && v.invoiceNumber != null ||
         /^(sales?|sales? voucher|.*invoice)$/i.test(String(v.voucher_type||'').trim()));
}

export function drawStrokes(ctx,strokes,x,y,w,h,crop=true) {
    const points=strokes.flat();
    if(!points.length) return;
    const xs=points.map(n=>n%512), ys=points.map(n=>n>>9);
    const left=crop?Math.min(...xs):0, top=crop?Math.min(...ys):0;
    const width=crop?Math.max(...xs)-left:512, height=crop?Math.max(...ys)-top:128;
    const scale=Math.min(w/Math.max(32,width),h/Math.max(10,height));
    ctx.save();
    ctx.translate(x+(w-width*scale)/2,y+(h-height*scale)/2);
    ctx.strokeStyle='#142e72';ctx.lineWidth=h*.022;ctx.lineCap=ctx.lineJoin='round';
    for(const stroke of strokes) {
        ctx.beginPath();
        const xy=n=>[(n%512-left)*scale,((n>>9)-top)*scale];
        ctx.moveTo(...xy(stroke[0]));
        for(let i=1;i<stroke.length;i++){
            const [a,b]=xy(stroke[i-1]),[c,d]=xy(stroke[i]);
            ctx.quadraticCurveTo(a,b,(a+c)/2,(b+d)/2);
        }
        const [a,b]=xy(stroke.at(-1));
        ctx.lineTo(a+.1,b);ctx.stroke();
    }
    ctx.restore();
}

export function paintMark(canvas,name,profile) {
    const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if(profile.seal && name) {
        const options=sealOptions(profile);
        ctx.save();ctx.translate(profile.signed?162:600,150);
        const ratio=options.size/100;
        ctx.scale(ratio,ratio);
        ctx.globalAlpha=options.opacity/100;
        name=name.trim().toUpperCase();
        if(options.style==='classic' && options.shape==='round'){
            ctx.rotate(-.17);
            ctx.strokeStyle=ctx.fillStyle=sealColors[options.color];
            ctx.globalAlpha*=.78;
            for(const [r,w] of [[143,5],[135,1.8],[99,2.8]]){
                ctx.lineWidth=w;ctx.beginPath();ctx.arc(0,0,r,0,2*Math.PI);ctx.stroke();
            }
            ctx.textAlign='center';ctx.textBaseline='middle';
            const letters=Array.from(name.trim().toUpperCase());
            ctx.font='bold 26px Arial';
            const widths=letters.map(ch=>ctx.measureText(ch).width+2);
            const size=widths.reduce((s,n)=>s+n,0);
            const factor=Math.min(1,574/Math.max(size,1));
            let angle=-size*factor/232;
            letters.forEach((ch,i)=>{
                const delta=widths[i]*factor/116;
                ctx.save();ctx.rotate(angle+delta/2);ctx.translate(0,-116);ctx.scale(factor,Math.max(.62,factor));
                ctx.fillText(ch,0,0);ctx.restore();angle+=delta;
            });
            ctx.font='bold 23px Arial';
            ctx.fillText('AUTHORISED',0,-15,175);ctx.fillText('SIGNATORY',0,15,174);
            ctx.font='bold 24px Arial';ctx.fillText('★',0,116);
        }else ornament(ctx,name,options);
        ctx.restore();
    }
    if(!profile.signed) return;
    // Reserve a fixed seal area. Scale only the signature about its centre.
    const factor=(profile.signature_size ?? 100)/100;
    const w=(profile.seal?560:750)*factor, h=157*factor;
    const cx=profile.seal?760:600,cy=150;
    if(profile.png){
        const img=profile.png.image;
        const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight);
        const dw=img.naturalWidth*scale,dh=img.naturalHeight*scale;
        const spread=Math.max(0,(profile.signature_ink ?? 100)-100)*0.045;
        if(spread) for(const [dx,dy] of [[-spread,0],[spread,0],[0,-spread],[0,spread]])
            ctx.drawImage(img,cx-dw/2+dx,cy-dh/2+dy,dw,dh);
        ctx.drawImage(img,cx-dw/2,cy-dh/2,dw,dh);
    } else drawStrokes(ctx,profile.strokes,cx-w/2,cy-h/2,w,h);
    // The seal ends before x=320. Adjust only rendered ink, never the stored PNG.
    const strength=(profile.signature_ink ?? 100)/100;
    if(strength===1) return;
    const x=profile.seal?320:0;
    const pixels=ctx.getImageData(x,0,canvas.width-x,canvas.height);
    const rgba=pixels.data;
    const shade=1-Math.max(0,strength-1)*0.85;
    for(let i=0;i<rgba.length;i+=4){
        if(!rgba[i+3]) continue;
        rgba[i+3]*=strength;
        if(strength>1){
            rgba[i]*=shade;
            rgba[i+1]*=shade;
            rgba[i+2]*=shade;
        }
    }
    ctx.putImageData(pixels,x,0);
}

export function addMark(doc,company,x,y,width,hidden=[]) {
    const profile=company?.invoiceMark;
    if(!profile || hidden.includes('sign') || hidden.includes('company') ||
        !(profile.seal || profile.signed)) return;
    const canvas=document.createElement('canvas');
    canvas.width=1200;canvas.height=300;
    paintMark(canvas,company.name,profile);
    doc.addImage(canvas.toDataURL('image/png'),'PNG',x,y,width,width/4,undefined,'FAST');
}
export const sealColors={blue:'#174aaa',red:'#b51d30',purple:'#602990',black:'#202124'};
export const sealStyles={classic:'Classic',royal:'Royal Ring',mono:'Monogram',banner:'Banner'};
export const sealShapes={round:'Round',square:'Square',rectangle:'Rectangle'};
export function sealOptions(p){
    const o=p.seal_options || {};
    return {
        style:Object.hasOwn(sealStyles,o.style)?o.style:'classic',
        shape:Object.hasOwn(sealShapes,o.shape)?o.shape:'round',
        color:Object.hasOwn(sealColors,o.color)?o.color:(p.ink==='red'?'red':'blue'),
        size:Number.isInteger(o.size)?Math.max(60,Math.min(100,o.size)):100,
        opacity:Number.isInteger(o.opacity)?Math.max(30,Math.min(100,o.opacity)):100,
    };
}

function ornament(c,name,o){
    const ink=sealColors[o.color], round=o.shape==='round',rect=o.shape==='rectangle';
    const royal=o.style==='royal',banner=o.style==='banner',mono=o.style==='mono';
    const h=rect?87:138;
    const initials=name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>Array.from(w)[0]).join('');
    function paint(reverse=false){
        c.globalCompositeOperation=reverse?'destination-out':'source-over';
        c.fillStyle=c.strokeStyle=ink;
    }
    function line(x,y,w,t=3){paint();c.fillRect(x,y,w,t);}
    function word(t,x,y,size,max,reverse=false){
        paint(reverse);c.font='bold '+size+'px Arial';c.fillText(t,x,y,max);
    }
    function ring(r,weight=0,reverse=false){
        paint(reverse);c.beginPath();
        if(round)c.arc(0,0,r,0,Math.PI*2);
        else c.rect(-r,-h+138-r,2*r,2*(h-138+r));
        if(weight){c.lineWidth=weight;c.stroke();}else c.fill();
    }
    function arc(text,bottom,size,span,reverse){
        const chars=Array.from(text), sign=bottom?-1:1;
        c.font='bold '+size+'px Arial';
        const widths=chars.map(ch=>c.measureText(ch).width+2);
        const sum=widths.reduce((a,b)=>a+b,0);
        let angle=-span/2;
        chars.forEach((ch,i)=>{
            const step=widths[i]*span/sum;
            c.save();c.rotate(sign*(angle+step/2));
            word(ch,0,-sign*116,size,step*111,reverse);
            c.restore();angle+=step;
        });
    }
    c.textAlign='center';c.textBaseline='middle';
    if(round && royal){
        paint();c.beginPath();
        for(let i=0;i<88;i++){
            const a=i*Math.PI/44,r=i%2?138:148;
            c.lineTo(r*Math.cos(a),r*Math.sin(a));
        }
        c.closePath();c.fill();ring(134,3,true);
    }else ring(143,5);
    if(royal||banner){ring(round?132:136);ring(98,0,true);}
    else ring(134,2);
    ring(94,3);
    if(round){
        arc(name,false,24,3.07,royal||banner);
        arc(royal?'COMPANY SEAL':'AUTHORISED SIGNATORY',true,royal?24:19,royal?2.15:2.58,royal||banner);
        for(const x of [-114,114])word('★',x,18,20,22,royal||banner);
    }else{
        word(name,0,-h+20,24,252,royal||banner);
        word(royal||o.style==='classic'?'COMPANY SEAL':'AUTHORISED SIGNATORY',0,h-20,19,247,royal||banner);
        for(const x of [-115,115])word('★',x,0,24,25,royal||banner);
    }
    if(mono){
        ring(85);
        word(initials,0,0,rect?54:70,144,true);
        if(!rect)for(const y of [-54,54])word('★',0,y,17,22,true);
    }else if(banner){
        if(!rect)for(const y of [-57,57])word('★',0,y,25,25);
        paint(true);c.fillRect(-151,-34,302,68);
        paint();c.beginPath();
        for(const [x,y] of [[-150,-29],[150,-29],[136,0],[150,29],[-150,29],[-136,0]])c.lineTo(x,y);
        c.closePath();c.fill();
        word(name,0,0,29,257,true);
    }else{
        if(!rect){
            for(const y of [-33,33])line(-73,y,146);
            word('★',0,-59,27,30);word('•  •  •',0,56,20,70);
        }
        word('AUTHORISED',0,-13,22,164);
        word('SIGNATORY',0,14,23,163);
    }
}
