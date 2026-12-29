// The page that locks everything except what is ticked.
export function create({
    m,t,page,navigate,
    dom:{el,box,line,h,sub,small,btn,go,check,deviceMark},
    words:{fmt,name,display},
    save:{alsoSaves,trySave}
}) {
    // A page, not a dialog: it lists every setting, and the bar says what will happen.
    function lock() {
        const rows=m.lockRows(m.layer(page.doc,page.ref),page.items,m.layers(page.doc,page.ref)).filter(r=>r.can&&r.s.class!=='notManageable');
        const back=()=>navigate('people');
        const apply=go('',()=>{m.lock(m.layer(page.doc,page.ref,true),rows);navigate('people');return trySave();});
        const count=()=>apply.textContent=fmt(t.lockCount,rows.filter(r=>!r.keep).length);
        count();
        const content=box('exceptions');
        function section(title,group) {
            if(!group.length)return;
            content.append(sub(title));
            for(const s of group) {
                const r=rows.find(r=>r.s===s);
                const values=[...new Set(Object.values(s.appDefault??{}).map(v=>display(s,v)))];
                if(values.length>1)values.splice(0,values.length,...Object.entries(s.appDefault).map(([key,v])=>(key==='ios'?t.mobileDevices:t[key])+' '+display(s,v)));
                const choice=check(s.label,r.keep,b=>{r.keep=b;count();}),mark=deviceMark(m.onlyOn(s));
                if(mark)choice.lastChild.append(mark);
                content.append(line(choice,
                    box('exception-value',m.source(page.doc,page.ref,s)?.settings[s.id]?.value!=null&&small(t.adminValue),
                        r.explicit?display(s,r.value):values.join(', ')||t.varies)));
            }
        }
        section(t.featured,m.featured(rows.map(r=>r.s)));
        for(const [key,group] of m.groups(rows.map(r=>r.s).filter(s=>!s.featured)))section(t.categories[key],group);
        const accessible=page.items.filter(s=>s.class==='defaultOnly').map(s=>s.label);
        if(accessible.length)content.append(small(fmt(t.defaultNote,accessible.join(', '))));
        page.root.append(box('editor lock',Object.assign(h(fmt(t.lockTitle,name(page.ref))),{tabIndex:-1}),el('p',t.except),content,box('bar',box('grow',small(fmt(t.forWho,page.ref==='*'?t.everyoneInText:name(page.ref))),alsoSaves()),btn(t.cancel,back),apply)));
    }
    return {lock};
}
