// Names, values and changes in plain words.
export function create({m,t,page}) {
    const fmt=(s,...args)=>s.replace(/\{(\d)\}/g,(_,n)=>args[n]);
    const labels=()=>new Map(page.items.map(i=>[i.id,i.label]));
    const personName=id=>page.users.find(u=>u.Id===id)?.Name??t.removed;
    const name=r=>r==='*'?t.everyone:r.startsWith('p:')?m.layer(page.doc,r)?.name:personName(r.slice(2));
    const val=v=>v==null?t.unknownValue:typeof v==='boolean'?(v?t.on:t.off):typeof v==='object'?t.custom:String(v);
    const display=(s,v)=>m.display(s,v,t);
    // The rows of Home as this person, profile or everyone sees them on Apple TV.
    const seen=(s,value,ref=page.ref)=>s.id==='home.layout'&&Array.isArray(value?.rows)&&m.mergesUpNext(page.doc,ref,page.items)?{...value,rows:m.joinUpNext(value.rows)}:value;
    const profileChoices=()=>[['',t.none],...page.doc.profiles.map(p=>[p.id,p.name])];
    const listNames=names=>new Intl.ListFormat('en').format(names);
    const shortList=names=>listNames(names.length>3?[...names.slice(0,2),fmt(t.morePeople,names.length-2)]:names);
    const count=(one,many,n)=>n?fmt(n===1?one:many,n):'';
    const hostOf=url=>{try {return new URL(url).host;} catch {return url??'';}};
    const rowCount=value=>value.rows.length?fmt(value.rows.length===1?t.oneRow:t.rows,value.rows.length):t.noRows;
    function describe(x,id,ref,short) {
        const item=page.items.find(i=>i.id===id);
        if(x?.mode&&item) {
            if(x.mode==='user'||x.value==null)return t[x.mode];
            const own=ref?seen(item,x.value,ref):x.value,value=short&&Array.isArray(own.rows)?rowCount(own):display(item,own);
            const text=fmt(x.mode==='enforced'?t.lockedValue:t.defaultValue,value);
            return x.reapply?text+'. '+t.marked:text;
        }
        if(x?.seerr)return describe(x.seerr,'seerr');
        if(id==='seerr'&&x)return x.enabled===false?t.hidden:[...x.urls,x.urlMode==='enforced'?t.addressLocked:t.editable,
            t.autoSignIn+' '+(x.autoSignIn==='quickConnect'?t.on:t.off)].join('. ');
        if(['profileId','newUserProfileId'].includes(id))return page.doc.profiles.find(p=>p.id===x)?.name??page.base.profiles.find(p=>p.id===x)?.name??t.none;
        if(id==='unlisted'&&x)return t[x];
        if(x?.settings||x?.overrides) {
            const layer=x.overrides??x;
            return [x.name,...Object.entries(layer.settings??{}).map(([key,entry])=>(labels().get(key)??key)+' '+describe(entry,key)),
                layer.services?.seerr&&describe(layer.services.seerr,'seerr'),x.profileId&&describe(x.profileId,'profileId'),
                x.managed===false&&t.unmanaged].filter(Boolean).join(', ')||t.inherit;
        }
        return val(x);
    }
    const widerName=(r,data=page.doc)=>(r.startsWith('u:')&&data.profiles.find(p=>p.id===m.profile(data,r.slice(2))))?.name??t.everyone;
    const same=r=>fmt(t.same,widerName(r));
    const access=x=>!x?t.notSetUp:x.enabled?t.provided:t.hidden;
    const theirs=(id,u,short)=>id==='seerr'?access(m.serviceFor(page.doc,'u:'+u.Id)):describe(m.effective(page.doc,'u:'+u.Id,page.items.find(x=>x.id===id)),id,'u:'+u.Id,short);
    // One change in words: what, its new value, for whom, and what it was. Short: a list of rows is only counted.
    function changeText(c,short) {
        const [kind,id]=c.path,last=c.path.at(-1);
        const r=kind==='people'?'u:'+id:kind==='profile'?'p:'+id:'*';
        if(kind==='profile'&&c.path.length===2)return {label:fmt(t.profileNamed,(c.after??c.before).name),value:c.after?t.created:t.deleted};
        if(kind==='people'&&c.path.length===2)return {label:name(r),value:describe(c.after),was:describe(c.before),who:''};
        const rule=last==='seerr'||last==='unlisted'||c.path.at(-2)==='settings';
        const say=(data,x)=>{
            if(last==='managed')return x===false?t.unmanaged:t.managed;
            if(!rule||x!==undefined)return last==='unlisted'?x==='locked'?t.enforced:t.user:describe(x,last,r,short);
            return r==='*'?last==='seerr'?t.notSetUp:t.user:fmt(t.same,widerName(r,data));
        };
        // The address says enough, unless only the rest changed.
        const place=x=>x?.enabled?x.urls?.[0]?fmt(t.setUpAt,hostOf(x.urls[0])):t.provided:x?t.hidden:'';
        const brief=(data,x)=>last==='seerr'&&x&&place(c.before)!==place(c.after)?place(x):say(data,x);
        const own=rule&&last!=='unlisted'&&c.after!==undefined&&r[0]!=='u'?m.exceptions(page.doc,page.users,r,last,page.items):[];
        const who=kind==='newUserProfileId'||last==='name'?'':r==='*'?t.everyoneInText:name(r);
        if(last==='managed')return {label:name(r),value:brief(page.doc,c.after),was:brief(page.base,c.before),who:''};
        return {label:last==='seerr'?t.seerr:labels().get(last)??t[last]??last,value:brief(page.doc,c.after),was:brief(page.base,c.before),
            everyone:r==='*'&&!own.length,
            who:who&&(own.length===1?fmt(t.exceptOne,who,own[0].Name,theirs(last,own[0],short)):own.length?fmt(t.exceptMany,who,shortList(own.map(u=>u.Name))):fmt(r[0]==='u'?t.onlyWho:t.forWho,who))};
    }
    return {fmt,labels,personName,name,display,seen,rowCount,profileChoices,listNames,shortList,count,hostOf,describe,
        widerName,same,access,theirs,changeText};
}
