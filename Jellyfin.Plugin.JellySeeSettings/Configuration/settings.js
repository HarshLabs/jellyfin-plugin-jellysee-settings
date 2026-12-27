// The settings of whoever is chosen: search, the two sides and the rows.
export function create({
    m,t,page,render,
    dom:{el,box,line,sub,small,note,btn,radios,picker,finder},
    words:{fmt,name,display,profileChoices},
    editor:{rowHead,settingEditor},
    seerr:{seerrRow}
}) {
    // Where a setting on this page comes from: this person or profile, a profile, everyone or nothing.
    function origin(data,s) {
        const own=m.layer(data,page.ref);
        if(own?.settings[s.id])return page.ref==='*'&&own.settings[s.id].mode==='user'?'':page.ref;
        if(m.effective(data,page.ref,s).mode==='user')return '';
        const by=m.source(data,page.ref,s);
        return by===own?page.ref:by===data.everyone?'*':'p:'+by.id;
    }
    // Short enough for one line. The open row shows the full value.
    function brief(s,value) {
        if(value==null)return t.app;
        if(typeof value!=='object')return display(s,value);
        if(!Array.isArray(value.rows))return Object.keys(value).length?t.customised:t.app;
        return value.rows.length?fmt(value.rows.length===1?t.oneRow:t.rows,value.rows.length):t.noRows;
    }
    function setting(s) {
        const current=m.layer(page.doc,page.ref)?.settings[s.id];
        const effective=m.effective(page.doc,page.ref,s);
        const {from:by,implied}=m.decide(page.doc,page.ref,s);
        const here=page.ref==='*'||effective.mode==='enforced'&&by===m.layer(page.doc,page.ref);
        const mode=current?.mode??(here?effective.mode:'inherit');
        const defaults=Object.entries(s.appDefault??{});
        const varied=new Set(defaults.map(([,v])=>JSON.stringify(v))).size>1;
        const appValue=varied?defaults.map(([k,v])=>(k==='ios'?t.mobileDevices:t[k])+' '+display(s,v)).join(', '):display(s,defaults[0]?.[1]);
        const usesApp=effective.value==null||implied;
        // An edit can leave a row under a heading that no longer fits until the save. Then say it in full.
        const from=origin(page.doc,s),moved=page.ref!=='*'&&effective.mode!=='user'&&from!==origin(page.placed,s);
        const state=moved?fmt(effective.mode==='default'?t.defaultFor:t.lockedFor,from==='*'?t.everyoneInText:name(from)):t[effective.mode];
        const shown=effective.mode!=='user'||current;
        const kept=current&&page.ref[0]!=='u'?m.exceptions(page.doc,page.users,page.ref,s.id,page.items):[];
        const result=rowHead({id:s.id,label:s.label,value:usesApp?(varied?t.varies:brief(s,defaults[0]?.[1])):brief(s,effective.value),state:shown&&state,
            different:kept.length?fmt(kept.length===1?t.differentOne:t.differentMany,kept.length===1?kept[0].Name:kept.length):''});
        result.dataset.mode=mode;
        if(effective.mode==='enforced')result.dataset.locked='true';
        if(page.problems.some(p=>p.path.endsWith('.'+s.id)))result.append(note(t.invalid));
        if(page.opened===s.id)result.append(settingEditor(s,{current,effective,mode,appValue,varied,usesApp}));
        return result;
    }
    // The search, the two sides and the rows of whoever is chosen.
    function settingsList(edit) {
        const layer=m.layer(page.doc,page.ref);
        const rows=box('settings');
        const search=finder(t.filter,page.filter,q=>{
            page.filter=q;
            // Go to the side that has the match, when only one does.
            const hits=matches();
            if(q.trim()&&!hits[page.side]&&hits[other()])page.side=other();
            filterRows();
        });
        const other=()=>page.side==='seerr'?'jellyfin':'seerr';
        const accessFound=()=>!page.filter.trim()||[t.seerr,t.seerrAccess,t.service].join(' ').toLowerCase().includes(page.filter.trim().toLowerCase());
        const matches=()=>{
            const found=m.filtered(page.items,page.filter,t.categories);
            return {jellyfin:found.filter(s=>m.side(s)==='jellyfin').length,seerr:found.filter(s=>m.side(s)==='seerr').length+(accessFound()?1:0)};
        };
        const sides=box('sides');
        function drawSides() {
            const hits=page.filter.trim()&&matches();
            const choice=radios('switch',t.sides,['jellyfin','seerr'].map(k=>[k,t[k]+(hits?' ('+hits[k]+')':'')]),page.side,k=>{page.side=k;page.opened=k==='seerr'?'seerr':'';filterRows();sides.querySelector('input:checked')?.focus();});
            sides.replaceChildren(choice);
        }
        // What is already set comes first. Decide that when the page opens for a person or
        // profile, so a row stays under the pointer while it is being edited.
        const key=JSON.stringify([page.ref,page.tag,page.ref[0]==='u'&&m.profile(page.doc,page.ref.slice(2))]);
        if(key!==page.placedKey){page.placedKey=key;page.placed=structuredClone(page.doc);}
        const has=(data,s)=>m.layers(data,page.ref).some(l=>l.settings[s.id]);
        const isSet=s=>!!origin(page.placed,s);
        const rank=new Map(m.featured(page.items).map((s,i)=>[s,i]));
        const order=s=>(rank.get(s)??99)/100+(m.effective(page.placed,page.ref,s).mode==='enforced'?0:1);
        function filterRows() {
            drawSides();
            const seerr=page.side==='seerr',hidden=seerr&&m.serviceFor(page.doc,page.ref)?.enabled===false;
            const every=seerr||page.view==='all'||page.filter.trim();
            const found=m.filtered(page.items,page.filter,t.categories).filter(s=>m.side(s)===page.side);
            const pool=found.filter(s=>every||s.featured||has(page.placed,s)||has(page.doc,s));
            const set=pool.filter(isSet).sort((a,b)=>order(a)-order(b)),rest=pool.filter(s=>!isSet(s));
            rows.replaceChildren();
            if(seerr&&accessFound())rows.append(box('managed access',seerrRow()));
            // The heading says where a rule comes from, so a row only needs to say Locked or Default.
            const profile=page.ref[0]==='u'&&m.profile(page.placed,page.ref.slice(2));
            const groups=[[page.ref,page.ref==='*'?t.setEveryone:fmt(page.ref[0]==='u'?t.onlyFor:t.setFor,name(page.ref))],
                profile&&['p:'+profile,fmt(t.fromProfile,name('p:'+profile))],page.ref!=='*'&&['*',t.sameEveryone]].filter(Boolean)
                .map(([from,title])=>[title,set.filter(s=>origin(page.placed,s)===from)]);
            const filled=groups.filter(([,list])=>list.length);
            if(hidden&&!page.filter.trim()&&!page.shownHidden) {
                rows.append(box('free',el('p',fmt(t.whileHidden,found.length)),btn(t.showAnyway,()=>{page.shownHidden=true;filterRows();},'link')));
                return;
            }
            if(filled.length||!seerr&&!page.filter.trim())rows.append(box('managed',...(filled.length?
                filled.flatMap(([title,list])=>[sub(title),...list.map(setting)]):[sub(groups[0][0]),el('p',t.nothingSet)])));
            // Lock-all can cover far more than the common settings. Say so instead of hiding it.
            const more=found.filter(s=>isSet(s)&&!pool.includes(s)).length;
            if(more)rows.lastChild.append(btn(fmt(more===1?t.oneMoreLocked:t.moreLocked,more),()=>{page.view='all';filterRows();},'link'));
            for(const k of Object.keys(layer?.settings??{})) if(!page.items.some(s=>s.id===k)) rows.append(line(t.unknown+' '+k,btn(t.remove,()=>{delete layer.settings[k];render();})));
            if(rest.length) {
                const free=box('free',sub(page.ref==='*'?t.freeEveryone:fmt(page.ref[0]==='p'?t.freeGroup:t.freeFor,name(page.ref))),small(t.freeNote));
                if(every)for(const [key,group] of m.groups(rest))free.append(el('h4',t.categories[key]??key),...group.map(setting));
                else free.append(...[...m.featured(rest),...rest.filter(s=>!s.featured)].map(setting));
                rows.append(free);
            }
            if(!rows.children.length) {
                const elsewhere=matches()[other()];
                rows.append(box('nobody',el('p',t.noneYet),btn(elsewhere?fmt(t.lookIn,t[other()]):t.clearSearch,()=>{
                    if(elsewhere)page.side=other();else {page.filter='';search.field.value='';}
                    filterRows();
                },'link')));
            }
            if(page.filter.trim()||seerr)return;
            const total=page.items.filter(s=>s.class!=='notManageable'&&m.side(s)===page.side).length;
            rows.append(btn(every?t.showFewer:fmt(t.showAll,total),()=>{
                page.view=every?'common':'all';filterRows();
                rows.querySelector('.show')?.focus({preventScroll:true});
            },'show'));
            if(page.ref==='*'&&(page.doc.profiles.length||page.doc.newUserProfileId))rows.append(box('new-users',el('label',t.newUsers,
                picker(t.newUsers,profileChoices(),page.doc.newUserProfileId??'',id=>{
                    if(id)page.doc.newUserProfileId=id;else delete page.doc.newUserProfileId;
                    render();
                }))));
        }
        page.drawRows=filterRows;
        edit.append(search,sides,rows);
        filterRows();
    }
    return {settingsList};
}
