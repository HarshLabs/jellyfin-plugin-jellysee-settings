// What one person gets on one kind of device, as the server resolves it.
export function create({
    m,api,t,page,dirty,navigate,render,
    dom:{el,box,span,row,h,sub,small,note,btn,picker},
    words:{fmt,personName,display,hostOf}
}) {
    let platform='ios';
    function appendGroups(rows,items,makeRow) {
        for(const [key,group] of m.groups(items))rows.append(sub(t.categories[key]??key),...group.map(makeRow));
    }
    function preview() {
        const rows=page.blank?.().querySelector('.managed');
        const content=box('editor',rows?box('loading',box('ghosts',...rows.children)):t.loading);
        if(rows)content.append(Object.assign(box('unseen',t.loading),{role:'status'}));
        const pickers=row(picker(t.people,page.users.map(u=>[u.Id,u.Name]),page.previewUser,v=>{page.previewUser=v;render();}),
            picker(t.preview,m.platforms.map(p=>[p,t[p]]),platform,v=>{platform=v;render();}));
        page.root.append(row(btn(t.back,()=>navigate('people','u:'+page.previewUser)),h(t.preview)),pickers);
        if(dirty())page.root.append(note(t.last));
        page.root.append(content);
        if(!page.previewUser){content.replaceChildren(t.empty);return;}
        api.preview(page.previewUser,platform).then(body=>{
            if(!content.isConnected)return;
            content.replaceChildren(h(personName(page.previewUser)));
            if(!body.managed){content.append(body.reason==='released'?t.released:t.unmanaged);return;}
            const managed=[],free=[];
            // A value this kind of device can't use: a lock holds the app's own value there, a default counts as not listed.
            const unusable=s=>{
                const can=s.storage?.[platform==='ipados'?'ios':platform]?.supports,entry=body.settings[s.id];
                return !!can&&entry?.value!=null&&!can.includes(entry.value);
            };
            const unlisted=s=>body.unlisted==='locked'&&m.autoLock(s)?'enforced':'user';
            const modeFor=s=>unusable(s)&&body.settings[s.id].mode==='default'?unlisted(s):body.settings[s.id]?.mode??unlisted(s);
            for(const s of page.items) {
                if(s.class==='notManageable'||!s.appliesOn.includes(platform))continue;
                if(modeFor(s)==='user')free.push(s);else managed.push(s);
            }
            function previewRow(s) {
                const entry=body.settings[s.id],source=body.sources[s.id];
                const by=source===page.previewUser?personName(source):page.base.profiles.find(p=>p.id===source)?.name??t.everyoneInText;
                const mode=modeFor(s);
                const app=s.appDefault?.[platform==='ipados'?'ios':platform];
                let shown=mode==='user'||unusable(s)?app:entry?.value;
                if(s.id==='home.layout'&&Array.isArray(shown?.rows)&&(platform!=='tvos'||body.settings['home.mergedUpNext']?.value===true))
                    shown={...shown,rows:m.joinUpNext(shown.rows,platform!=='tvos')};
                const value=display(s,shown);
                const rule=entry&&mode!=='user'&&source!==page.previewUser?fmt(mode==='default'?t.defaultFor:t.lockedFor,by):t[mode];
                const result=box('setting',span('name',s.label),span('value',value),span('decision',span('state',rule)));
                result.dataset.mode=mode;
                if(mode==='enforced')result.dataset.locked='true';
                return result;
            }
            const rows=box('preview');
            appendGroups(rows,managed,previewRow);
            if(body.services.seerr)rows.append(sub(t.seerr),box('setting',span('name',t.seerrAccess),span('value',body.services.seerr.enabled===false?t.hidden:fmt(t.setUpAt,hostOf(body.services.seerr.urls?.[0])))));
            content.append(rows);
            if(free.length) {
                const choices=box('preview');
                appendGroups(choices,free,previewRow);
                content.append(el('details',el('summary',fmt(t.freeSettings,free.length)),small(t.freeDefaults),choices));
            }
        }).catch(()=>content.replaceChildren(t.error,btn(t.retry,render)));
    }
    return {preview};
}
