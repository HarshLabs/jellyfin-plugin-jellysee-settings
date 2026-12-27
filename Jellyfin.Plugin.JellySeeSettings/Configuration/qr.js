// QR Model 2, version 5-L, byte mode. One 108-byte block, 26 parity bytes, mask 0.
export function matrix(address) {
    const data=new TextEncoder().encode(address);
    if(data.length>106) return null;
    const bytes=[0x40|(data.length>>4),data.length<<4&255];
    for(const byte of data) {
        bytes[bytes.length-1]|=byte>>4;
        bytes.push(byte<<4&255);
    }
    for(let i=0;bytes.length<108;i++) bytes.push(i%2?17:236);
    function mul(x,y) {
        let z=0;
        for(;y;y>>=1) {
            if(y&1) z^=x;
            x=(x<<1)^((x&128)?285:0);
        }
        return z;
    }
    let divisor=[1],root=1;
    for(let i=0;i<26;i++) {
        const next=[...divisor,0];
        divisor.forEach((v,j)=>next[j+1]^=mul(root,v));
        divisor=next;
        root=mul(root,2);
    }
    const code=bytes.concat(Array(26).fill(0));
    for(let i=0;i<108;i++) {
        const lead=code[i];
        divisor.forEach((v,j)=>code[i+j]^=mul(v,lead));
    }
    bytes.push(...code.slice(108));
    const n=37,m=Array.from({length:n},()=>Array(n).fill(null));
    for(let i=0;i<n;i++) m[6][i]=m[i][6]=!(i%2);
    for(const [x,y] of [[3,3],[3,33],[33,3],[30,30]]) {
        const align=x===30;
        for(let dy=-4;dy<=4;dy++) for(let dx=-4;dx<=4;dx++) {
            const d=Math.max(Math.abs(dy),Math.abs(dx));
            if(align&&d>2) continue;
            if(m[y+dy]?.[x+dx]===undefined) continue;
            m[y+dy][x+dx]=align?d!==1:d!==2&&d!==4;
        }
    }
    const format=0x77c4;
    for(let i=0;i<15;i++) {
        const bit=(format>>i)&1;
        if(i<8) m[8][n-1-i]=bit;
        else m[n-15+i][8]=bit;
        if(i<8) m[i<6?i:i+1][8]=bit;
        else m[8][i===8?7:14-i]=bit;
    }
    m[n-8][8]=1;
    let at=0,up=true;
    for(let col=n-1;col>0;col-=2) {
        if(col===6) col--;
        for(let i=0;i<n;i++) for(let x=col;x>=col-1;x--) {
            const y=up?n-1-i:i;
            if(m[y][x]!==null) continue;
            m[y][x]=((bytes[at>>3]>>(7-at%8))&1)^((x+y)%2===0);
            at++;
        }
        up=!up;
    }
    return m;
}
export function draw(canvas,address) {
    const m=matrix(address);
    if(!m) return false;
    canvas.width=canvas.height=270;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';
    ctx.fillRect(0,0,270,270);
    ctx.fillStyle='black';
    m.forEach((row,y)=>row.forEach((bit,x)=>{if(bit)ctx.fillRect(24+6*x,24+6*y,6,6);}));
    return true;
}
