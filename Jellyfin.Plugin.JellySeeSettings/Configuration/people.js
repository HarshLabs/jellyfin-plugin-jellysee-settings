// The people list, and the heading and menu of whoever is chosen.
export function create({
    m,t,client,page,uid,dirty,navigate,render,
    dom:{el,box,span,h,sub,small,btn,go,picker,dialog,icon,finder},
    words:{fmt,name,profileChoices,listNames,shortList,count},
    devices:{deviceName},
    save:{ask,trySave},
    settings:{settingsList},
    sheets:{profileDialog,copyDialog,copyFrom,policy}
}) {
    const members=id=>page.users.filter(u=>m.profile(page.doc,u.Id)===id&&page.doc.people[u.Id]?.managed!==false);
    function face(u) {
        if(u.Policy?.IsDisabled)return span('face',icon('lock'));
        const initial=span('face',Array.from(u.Name)[0]?.toUpperCase()??'');
        if(!u.PrimaryImageTag)return initial;
        const image=Object.assign(el('img'),{src:client.getUrl('UserImage',{userId:u.Id,tag:u.PrimaryImageTag}),alt:'',loading:'lazy',className:'face'});
        image.onerror=()=>image.replaceWith(initial);
        return image;
    }
    function portrait(r) {
        if(r[0]==='u')return face(page.users.find(u=>u.Id===r.slice(2)));
        const pair=r[0]==='p'?m.sorted(members(r.slice(2))).slice(0,2):[];
        return pair.length===2&&pair.every(u=>u.PrimaryImageTag&&!u.Policy?.IsDisabled)?span('pair',...pair.map(face)):span('face group',icon('people'));
    }
    // What sets this person apart from everyone else, in a few words.
    function apart(r) {
        const u=r[0]==='u'&&page.users.find(x=>x.Id===r.slice(2)),layer=m.layer(page.doc,r);
        if(u?.Policy?.IsDisabled)return t.disabled;
        if(u&&page.doc.people[u.Id]?.managed===false)return t.unmanaged;
        const n=Object.keys(layer?.settings??{}).length,seerr=layer?.services?.seerr;
        if(r[0]==='p')return members(r.slice(2)).length?shortList(m.sorted(members(r.slice(2))).map(x=>x.Name)):t.noMembers;
        return [u?.Policy?.IsAdministrator&&t.admin,u&&page.doc.profiles.find(p=>p.id===m.profile(page.doc,u.Id))?.name,
            count(t.oneSetting,t.someSettings,n),seerr&&(seerr.enabled?u&&t.ownSeerr:t.seerrHidden)].filter(Boolean).join(', ').replace(/^./,c=>c.toUpperCase());
    }
    // One line under the name: who this covers, or where the settings have arrived.
    function presenceOf(r,unmanaged) {
        if(r==='*')return t.everyoneNote;
        if(r[0]==='p')return members(r.slice(2)).length?fmt(t.sharedBy,shortList(m.sorted(members(r.slice(2))).map(u=>u.Name))):t.noMembersNote;
        const u=page.users.find(x=>x.Id===r.slice(2));
        if(u.Policy?.IsDisabled)return t.disabledNote;
        if(unmanaged)return fmt(t.unmanagedSummary,u.Name);
        const known=page.reports?.[u.Id]?.some(d=>d.hash||d.online);
        const self=u.Id===uid?t.selfNote+' ':'';
        if(!known)return self+(page.reports?fmt(t.noDeviceFor,u.Name):'');
        const rows=page.reports[u.Id].filter(d=>d.hash||d.online),names=f=>[...new Set(rows.filter(f).map(deviceName))];
        const current=names(d=>d.upToDate),waiting=names(d=>!d.upToDate&&!d.online).filter(n=>!current.includes(n)),sending=names(d=>!d.upToDate&&d.online).filter(n=>!current.includes(n));
        return self+[current.length&&fmt(t.upToDateOn,listNames(current)),sending.length&&fmt(t.sendingTo,listNames(sending)),waiting.length&&fmt(t.waitingOn,listNames(waiting))].filter(Boolean).join(' ');
    }
    function directory(chosen=()=>{}) {
        function who(r) {
            const label=r==='u:'+uid?fmt(t.you,name(r)):name(r),info=apart(r);
            const b=btn([portrait(r),box('grow',span('who-name',label),info&&small(info)),page.ref===r&&icon('tick')].filter(Boolean),()=>{chosen();navigate('people',r);},'who');
            b.setAttribute('aria-current',page.ref===r);
            b.setAttribute('aria-label',info?label+', '+info:label);
            return b;
        }
        const many=page.users.length>12,list=box(many?'directory many':'directory'),total=span('total',String(page.users.length));
        function find(q) {
            page.peopleQuery=q;
            const found=m.sorted(page.users).filter(u=>u.Name.toLowerCase().includes(q.toLowerCase().trim()));
            total.textContent=q.trim()?fmt(t.countOf,found.length,page.users.length):String(page.users.length);
            list.replaceChildren(...found.map(u=>who('u:'+u.Id)));
            if(!found.length)list.append(box('nobody',small(t.nobody),btn(t.showEveryone,()=>{search.field.value='';search.field.oninput();},'link')));
        }
        const search=finder(t.search,page.peopleQuery,find);
        search.hidden=!many&&!page.peopleQuery;
        const open=!many&&btn([icon('search'),t.find],()=>{
            search.hidden=!search.hidden;
            open.setAttribute('aria-expanded',!search.hidden);
            if(search.hidden){search.field.value='';find('');}else search.field.focus();
        },'link');
        if(open)open.setAttribute('aria-expanded',!search.hidden);
        const create=btn([icon('plus'),t.newProfile],()=>{chosen();profileDialog();},'link');
        find(page.peopleQuery);
        return box('people',who('*'),
            box('section',box('line-head',sub(t.profiles),create),...page.doc.profiles.map(p=>who('p:'+p.id)),!page.doc.profiles.length&&small(t.profilesHelp)),
            box('section',box('line-head',el('h3',t.people,' ',total),open),search,list,btn(t.inviteSomeone,()=>{chosen();navigate('invite');},'link invite-link')));
    }
    function choosePerson() {
        const d=dialog(t.whoTitle,directory(()=>{
            d.close();
            // The sheet and its opener are gone, so start at the new name.
            queueMicrotask(()=>page.root?.querySelector('.heading')?.querySelector('h2')?.focus({preventScroll:true}));
        }),null);
        d.className='sheet picker';
        d.querySelector('[aria-current=true]')?.scrollIntoView?.({block:'center'});
    }
    function people() {
        if(page.ref[0]==='p'&&!m.layer(page.doc,page.ref)||page.ref[0]==='u'&&!page.users.some(u=>u.Id===page.ref.slice(2)))page.ref='*';
        const edit=box('editor'),aside=box('desktop',directory());
        aside.setAttribute('role','navigation');
        aside.setAttribute('aria-label',t.directory);
        page.root.append(box('layout',aside,edit));
        const unmanaged=page.ref[0]==='u'&&page.doc.people[page.ref.slice(2)]?.managed===false;
        const title=Object.assign(h(name(page.ref)),{tabIndex:-1});
        const info=small('');
        const describeRef=()=>{info.textContent=presenceOf(page.ref,unmanaged);};
        page.presence=describeRef;
        describeRef();
        // On a narrow page the name opens the same list in a sheet.
        const pick=btn([span('pick-name',name(page.ref))],choosePerson,'pick');
        pick.setAttribute('aria-haspopup','dialog');
        pick.setAttribute('aria-label',fmt(t.switchFrom,name(page.ref)));
        const heading=box('heading',portrait(page.ref),box('grow',title,pick,info));
        const head=box('target',heading);
        const controls=box('controls');
        const layer=m.layer(page.doc,page.ref);
        const actions=box('actions');
        actions.hidden=true;
        const trigger=btn(t.more,()=>{
            if(!actions.hidden)return close(true);
            actions.hidden=false;
            trigger.setAttribute('aria-expanded','true');
            page.closeMenu=close;
            document.addEventListener('click',outside,{capture:true});
            document.addEventListener('keydown',escape,{capture:true});
            actions.firstChild.focus();
        });
        trigger.setAttribute('aria-expanded','false');
        const menu=box('more',trigger,actions);
        function outside(e) {
            if(!menu.contains(e.target))close(true);
        }
        function escape(e) {
            if(e.key!=='Escape')return;
            e.preventDefault();
            e.stopPropagation();
            close(true);
        }
        function close(focus=false) {
            document.removeEventListener('click',outside,{capture:true});
            document.removeEventListener('keydown',escape,{capture:true});
            page.closeMenu=null;
            actions.hidden=true;
            trigger.setAttribute('aria-expanded','false');
            if(focus)trigger.focus({preventScroll:true});
        }
        function option(label,act,cls='') {
            actions.append(btn(label,()=>{close(true);page.placedKey='';return act();},cls));
        }
        const who=name(page.ref);
        if(page.ref.startsWith('p:')) {
            controls.append(btn(t.editProfile,()=>profileDialog(layer)));
            option(fmt(t.copyOf,who),copyDialog);
            option(t.lock,()=>navigate('lock'));
            if(layer.unlisted==='locked')option(t.unlock,()=>{layer.unlisted='user';render();});
            const inside=m.sorted(page.users.filter(u=>m.profile(page.doc,u.Id)===layer.id)).map(u=>u.Name);
            option(fmt(t.deleteNamed,who),()=>ask(fmt(t.deleteTitle,who),inside.length?fmt(t.deleteText,shortList(inside)):t.deleteEmpty,fmt(t.deleteNamed,who),
                ()=>{m.dropProfile(page.doc,layer.id);navigate('people','*');return trySave();},true),'last');
        } else if(page.ref==='*') {
            option(t.lock,()=>navigate('lock'));
            if(layer?.unlisted==='locked')option(t.unlock,()=>{layer.unlisted='user';render();});
            const mine=page.doc.people[uid]?.managed!==false;
            option(mine?t.leaveMe:t.includeMe,()=>{m.person(page.doc,uid).managed=!mine;render();},'last');
        } else {
            const id=page.ref.slice(2),u=page.users.find(v=>v.Id===id);
            const manage=on=>{m.person(page.doc,id).managed=on;render();};
            if(unmanaged)controls.append(go(fmt(t.manageOne,who),()=>manage(true)));
            else if(page.doc.profiles.length)controls.append(el('label',t.profile,picker(t.profile,profileChoices(),m.profile(page.doc,id)??'',v=>{
                const p=m.person(page.doc,id);if(v)p.profileId=v;else delete p.profileId;
                render();
            })));
            const own=Object.keys(layer?.settings??{}).length||layer?.services?.seerr;
            if(!unmanaged) {
                option(fmt(t.previewOf,who),()=>{page.previewUser=id;navigate('preview');});
                if(page.users.length>1)option(t.copyFrom,copyFrom);
                if(own&&page.users.length>1)option(fmt(t.copyOf,who),copyDialog);
                if(own)option(t.toProfile,()=>profileDialog(null,layer));
                option(t.lock,()=>navigate('lock'));
                if(layer?.unlisted==='locked')option(t.unlock,()=>{layer.unlisted='user';render();});
            }
            option(t.permission,()=>policy(id));
            const old=page.doc._removed?.find(r=>r.name===u.Name&&Date.parse(r.date)>Date.now()-30*86400000);
            if(old)option(t.previous,()=>{page.doc.people[id]=m.strip(old.person);render();});
            if(own&&!unmanaged)option(fmt(t.clearOf,who),()=>{page.doc.people[id].overrides={settings:{}};render();},'last');
            if(!unmanaged)option(fmt(t.stopOne,who),()=>manage(false),own?'':'last');
        }
        const tools=box('controls',...controls.children,menu);
        heading.append(tools);
        if(!page.saved&&!dirty())head.append(small(t.installed));
        edit.append(head);
        if(!unmanaged)settingsList(edit);
    }
    return {people};
}
