// The page as a whole: its state, loading, drawing and moving between tabs. Everything else is in
// the modules put together below. entry.js loads them, because Jellyfin's addresses rule out imports.
export function create(m,api,t,draw,client,parts) {
    // The only state modules share. It is read as page.x where it is needed, never copied:
    // a save, another admin or a report can replace any of it.
    const page={
        // This visit. stamp changes with every show and hide, so a late answer knows it is late.
        root:null,blank:null,stamp:0,busy:false,updated:false,
        // The saved policy, the one being edited, and the tag the next save has to name.
        base:null,doc:null,tag:null,saved:false,broken:false,importing:false,wizard:false,conflicts:[],theirChanges:[],
        // What the server knows besides the policy. reports is null while the devices are unknown.
        items:[],templates:[],users:[],reports:{},known:[],history:[],
        // What the page says: at the top, beside a setting, and in the bar.
        warning:'',notice:null,problems:[],trouble:null,outcome:null,listed:false,
        // Where the admin is, and what is open there.
        tab:'people',ref:'*',side:'jellyfin',filter:'',view:'common',shownHidden:false,opened:'',peopleQuery:'',previewUser:null,
        // The policy that decided the order of the rows, and for whom it did.
        placed:null,placedKey:'',
        // Left by the People tab for others to call: close the menu, redraw the rows, refresh the line under the name.
        closeMenu:null,drawRows:null,presence:null
    };
    const uid=client.getCurrentUserId().replaceAll('-','').toLowerCase();
    const pending=()=>m.changes(page.base,page.doc);
    const dirty=()=>!!page.doc&&(page.importing||page.wizard||page.conflicts.length>0||pending().length>0);
    const unload=e=>{if(dirty()){e.preventDefault();e.returnValue='';}};
    const watch=()=>{window.removeEventListener('beforeunload',unload);if(dirty())window.addEventListener('beforeunload',unload);};
    const navigate=(to,r=page.ref)=>{
        if(to==='people'&&(r!==page.ref||page.tab!=='people')) {page.filter='';page.view='common';page.shownHidden=false;page.opened=page.side==='seerr'?'seerr':'';}
        const moved=to!==page.tab||r!==page.ref;
        page.placedKey='';
        page.ref=r;page.tab=to;page.notice=null;render();
        if(moved)page.root.querySelector('h1').scrollIntoView?.({block:'center'});
    };

    const dom=parts.dom.create({t,page,fail});
    const words=parts.words.create({m,t,page});
    const devices=parts.devices.create({m,api,t,page,arrived,fail,render,dom,words});
    const save=parts.save.create({m,api,t,page,uid,pending,dirty,watch,navigate,reset,fail,render,dom,words,devices});
    const conflict=parts.conflict.create({m,t,page,render,dom,words});
    const order=parts.order.create({t,dom,words});
    const editor=parts.editor.create({m,t,page,render,dom,words,save,order});
    const seerr=parts.seerr.create({m,t,page,watch,render,dom,words,devices,save,editor});
    const settings=parts.settings.create({m,t,page,render,dom,words,editor,seerr});
    const lock=parts.lock.create({m,t,page,navigate,dom,words,save});
    const sheets=parts.sheets.create({m,api,t,page,uid,navigate,render,dom,words,save});
    const people=parts.people.create({m,t,client,page,uid,dirty,navigate,render,dom,words,devices,save,settings,sheets});
    const preview=parts.preview.create({m,api,t,page,dirty,navigate,render,dom,words});
    const plugin=parts.plugin.create({m,api,t,page,navigate,fail,render,dom,words,devices,save});
    const setup=parts.setup.create({m,t,draw,client,page,navigate,render,dom,words,save,seerr});
    const {el,box,panel,row,h,small,note,btn,go}=dom;
    const tabs={people:people.people,lock:lock.lock,devices:devices.devices,preview:preview.preview,
        backup:plugin.backup,invite:setup.invite,about:plugin.about};

    let announced;
    // A report redraws the pages that list devices. Elsewhere only the words about them change.
    function arrived(first) {
        if(first||['devices','about'].includes(page.tab))render();
        else {page.presence?.();if(page.outcome&&!dirty())save.refreshBar();}
    }
    function reset(data) {
        page.placedKey='';
        page.base=m.clean(data);page.doc=structuredClone(page.base);page.tag=data.etag;page.saved=data.configured;
        page.problems=[];page.conflicts=[];page.importing=false;page.broken=false;page.notice=null;page.warning=data.writable===false?t.write:'';page.outcome=null;
        watch();
    }
    function fail(e) {
        page.busy=false;
        if(!page.root) return;
        page.problems=e.problems??[];
        const text=e.status===401||e.status===403?t.session:e.status===507?t.write:e.status===413?t.big:
            e.status===422?t.invalid:e.error==='tag'?t.tag:e.error==='mismatch'?t.mismatch:
            e.error==='import'?t.importError:e.error==='newer_format'?t.update:e.status===404?t.noBackup:page.doc?t.failed:t.error;
        page.notice={text,retry:text===t.failed||text===t.write};
        if(e.error==='store_unreadable') {page.broken=true;page.tag='*';}
        else if(page.doc&&dirty()){page.trouble={title:t.notSaved,text:text===t.failed?t.kept:text,at:JSON.stringify(page.doc)};page.notice=null;}
        render();
    }
    async function show(node,changed=false,placeholder) {
        page.closeMenu?.();
        page.root?.removeEventListener('focusin',save.keepVisible);
        page.root=node;page.updated=changed;
        page.root.addEventListener('focusin',save.keepVisible);
        const id=++page.stamp;
        page.blank=placeholder??page.blank;
        if(!page.root.querySelector('.loading'))page.root.replaceChildren(page.blank?.()??el('p',t.loading));
        try {
            const [cat,list,deviceList,knownList,saves]=await Promise.all([api.catalog(),api.users(),devices.readReports(),api.knownDevices().catch(()=>({})),api.history()]);
            if(id!==page.stamp)return;
            page.items=m.inAppOrder(cat.settings); page.templates=cat.templates??[];page.users=list;page.reports=deviceList;page.known=knownList.Items??[];page.history=saves.saves;
            page.previewUser??=page.users[0]?.Id;
            if(!dirty()) {
                try {
                    const data=await api.document();
                    if(id!==page.stamp)return;
                    reset(data);page.peopleQuery='';page.opened='';page.filter='';page.view='common';page.tab=page.saved?'people':'start';page.ref='*';
                } catch(e) {
                    if(e.error!=='store_unreadable') {page.doc=null;throw e;}
                    reset({...m.empty(),etag:'*'});page.broken=true;page.tab='backup';
                }
            } else if(!page.busy)page.notice={text:t.earlier};
            if(!page.broken&&!await api.test(m.token()).catch(()=>false)) page.warning=t.test;
            if(id===page.stamp){render();devices.listen();}
        } catch(e) {if(id===page.stamp)fail(e);}
    }
    function render() {
        if(!page.root)return;
        if(page.doc)m.tidy(page.doc);
        const active=document.activeElement;
        const controls='button,select,input,summary';
        const key=n=>n.getAttribute('aria-label')||n.textContent;
        const restore=active&&page.root.contains(active)&&!active.closest('dialog')?key(active):null;
        const listTop=page.root.querySelector('.directory')?.scrollTop;
        // Safari returns to the top when a redraw briefly empties the page.
        if(page.root.style)page.root.style.minHeight=page.root.offsetHeight+'px';
        drawPage();
        if(page.busy)save.showSaving();
        if(page.notice&&page.notice!==announced)page.root.querySelector('[role=status]').scrollIntoView?.({block:'center'});
        announced=page.notice;
        const directory=page.root.querySelector('.directory');
        if(directory&&listTop)directory.scrollTop=listTop;
        page.root.offsetHeight;
        if(page.root.style)page.root.style.minHeight='';
        if(restore&&!page.busy) {
            const target=[...page.root.querySelectorAll(controls)].find(n=>key(n)===restore&&n.getClientRects().length);
            // On iPhone and iPad, focusing a select opens its menu and focusing a field opens the
            // keyboard. After a tap, move to the heading instead, so the new name is read out.
            const opens=target&&['select','input'].includes(target.tagName?.toLowerCase())&&!['radio','checkbox'].includes(target.type);
            const place=opens&&window.matchMedia?.('(pointer:coarse)').matches?page.root.querySelector('.heading')?.querySelector('h2'):
                target||page.root.querySelector('.more button, .tabs [aria-current=true]');
            place?.focus({preventScroll:true});
        }
    }
    function drawPage() {
        if(!page.root)return;
        page.closeMenu?.();
        watch();
        page.root.replaceChildren(el('h1',t.title));
        const alerts=box('');
        alerts.setAttribute('role','status');
        page.root.append(alerts);
        if(!page.doc) {alerts.append(panel(note(page.notice?.text||t.error),go(t.retry,()=>show(page.root))));return;}
        if(page.conflicts.length)alerts.append(h(t.conflict),el('p',t.conflictHelp));
        else if(page.notice) alerts.append(page.notice.ok?box('ok',page.notice.text):note(page.notice.text));
        if(page.notice?.retry)alerts.append(btn(t.retry,()=>show(page.root)));
        if(page.warning)alerts.append(note(page.warning));
        if(page.updated)alerts.append(row(note(t.reload),btn(t.reloadAction,()=>location.reload())));
        if(page.problems.length)alerts.append(panel(...page.problems.map(p=>{
            const id=p.path.split('.settings.').at(-1);
            return el('p',p.code==='bad_url'?t.url:words.labels().get(id)??t.invalid);
        })));
        if(page.broken)alerts.append(row(note(t.broken),!page.importing&&plugin.restore(page.history[0]?.id)));
        if(page.doc.released) alerts.append(row(note(t.managementOff),go(t.resume,()=>save.release(false))));
        if(!page.reports)alerts.append(row(note(t.reportsUnavailable),btn(t.retry,devices.refreshReports)));
        else if(!Object.keys(page.reports).length&&['people','devices'].includes(page.tab))alerts.append(small(t.needs));
        if(page.conflicts.length){conflict.conflictView();return;}
        if(page.notice?.theirs&&page.theirChanges.length)conflict.showTheirChanges();
        if(!page.broken||page.importing) {
            if(['start','starter','address','automatic','check','finish','skipped'].includes(page.tab)){setup.setup();save.refreshBar();return;}
            page.root.append(box('tabs',...['people','devices','about'].map(k=>{
                const b=btn(k==='about'?t.plugin:t[k],()=>navigate(k));b.setAttribute('aria-current',k===(['preview','lock','invite'].includes(page.tab)?'people':page.tab));return b;
            })));
        }
        if(page.broken&&!page.importing) {plugin.backup();plugin.management();return;}
        tabs[page.tab]();
        save.refreshBar();
    }
    function hide(node) {
        if(!page.root||page.root!==node)return;
        page.root.removeEventListener('focusin',save.keepVisible);
        page.closeMenu?.();
        save.keepOpen();
        page.stamp++;
        page.root=null;
    }
    return {show,dirty,hide,dispose(){hide(page.root);window.removeEventListener('beforeunload',unload);}};
}
