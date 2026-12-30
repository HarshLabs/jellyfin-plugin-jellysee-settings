// Saving, undoing and discarding, and the bar that says how it went.
export function create({
    m,api,t,page,uid,pending,dirty,watch,navigate,reset,fail,render,
    dom:{el,box,small,btn,go,dialog,icon},
    words:{fmt,changeText},
    devices:{readReports,releaseCount,delivery}
}) {
    // The button in a dialog does what it says and saves, so there is nothing left to confirm.
    // Undo in the bar takes it back.
    function settle(d,act) {
        page.placedKey='';
        act();
        d.close();
        return trySave();
    }
    const alsoSaves=()=>dirty()&&small(pending().length===1?t.alsoSavesOne:fmt(t.alsoSaves,pending().length));
    // One question, answered by a button that says what it does.
    function ask(title,body,label,act,danger) {
        const d=dialog(title,el('p',body),alsoSaves(),btn(label,()=>{d.close();return act();},danger?'danger':'primary'));
        d.className='sheet small';
    }
    // Saves at once. Only a value the server would refuse stops it, and then the page goes there.
    function trySave() {
        for(const field of page.root.querySelectorAll('input[type=number]'))if(!field.reportValidity())return;
        // The row with a bad number may have been closed by a search or another page.
        const bad=m.outOfRange(page.doc,page.items);
        if(bad) {
            navigate('people',bad.ref);
            page.opened=bad.id;page.view='all';page.side=m.side(page.items.find(s=>s.id===bad.id));render();
            const row=[...page.root.querySelectorAll('.setting')].find(x=>x.dataset.id===bad.id);
            row?.scrollIntoView?.({block:'center'});
            row?.querySelector('input[type=number]')?.reportValidity();
            return;
        }
        for(const layer of [page.doc.everyone,...page.doc.profiles,...Object.values(page.doc.people).map(p=>p.overrides)]) {
            const seerr=layer.services?.seerr;
            if(seerr?.enabled&&!m.validUrls(seerr.urls)) {
                navigate('people',layer===page.doc.everyone?'*':layer.id?'p:'+layer.id:'u:'+Object.keys(page.doc.people).find(id=>page.doc.people[id].overrides===layer));
                page.side='seerr';page.opened='seerr';page.trouble={title:t.cantSave,text:seerr.urls?.some(Boolean)?t.url:t.urlNeeded,fix:true,at:JSON.stringify(page.doc)};
                render();
                page.root.querySelector('input[type=url]')?.focus();
                return;
            }
        }
        return save();
    }
    async function save(released) {
        if(page.busy)return;
        const tick=page.stamp;
        page.busy=true;render();
        try {
            // What was sent is saved even when the admin has gone to another page meanwhile.
            const data=await (released===undefined?api.save(page.doc,page.tag,page.importing?'import':'put'):api.release(released,page.tag));
            const all=pending(),before=page.base,first=!page.saved||page.broken;
            const x=all.length===1?changeText(all[0],true):null,text=x?[x.label+': '+x.value+'.',x.who].filter(Boolean).join(' '):'';
            reset(data);
            page.outcome=page.wizard?null:{released,text,before:first||released!==undefined?null:before,people:m.reached(before,page.base,page.users,page.items).map(u=>u.Id)};
            if(page.tab==='backup')page.tab='people';
            if(page.wizard)page.tab='finish';
            page.wizard=false;
            const [saves,seen]=await Promise.all([api.history().catch(()=>({saves:[]})),readReports()]);
            page.history=saves.saves;page.reports=seen;
        } catch(e) {
            if(page.stamp!==tick)return;
            if(e.status!==412){fail(e);return;}
            let current;
            try {current=await api.document();} catch(x) {if(page.stamp===tick)fail(x);return;}
            if(page.stamp!==tick)return;
            const merged=m.rebase(page.base,page.doc,m.clean(current));
            page.base=m.clean(current);page.doc=merged.doc;page.tag=current.etag;page.conflicts=merged.conflicts;page.theirChanges=merged.changes;
            page.notice={text:t.conflict,theirs:true};page.tab='people';
        } finally {
            page.busy=false;
            render();
            // The button that was pressed is gone. Keep the place, and let a screen reader say how it went.
            if(page.root&&page.stamp===tick&&(!document.activeElement||document.activeElement===document.body)) {
                const place=page.root.querySelector('.bar')??page.root.querySelector('h2');
                if(place){place.tabIndex=-1;place.focus({preventScroll:true});}
            }
        }
    }
    async function undo() {
        // Only what the admin can change goes back, so another admin's save in between is no conflict.
        page.doc=structuredClone(page.outcome.before);
        await save();
        if(page.outcome&&page.root){page.outcome.undone=true;page.outcome.before=null;refreshBar();}
    }
    function release(state) {
        if(dirty()) {page.notice={text:t.saveFirst};render();return;}
        ask(state?t.stopTitle:t.resumeTitle,state?t.stopText:t.resumeText,state?t.stop:t.resume,()=>save(state),state);
    }
    function discard() {
        page.doc=structuredClone(page.base);page.listed=false;page.trouble=null;page.conflicts=[];page.importing=false;page.problems=[];page.wizard=false;
        navigate(page.broken?'backup':page.saved?'people':'start');
    }
    // The page stays where it is while a save is on its way, but takes no more changes.
    function showSaving() {
        page.root.querySelector('.bar')?.remove();
        for(const part of page.root.children)part.inert=true;
        const wait=btn(t.save,()=>{},'primary');
        wait.disabled=true;
        const bar=box('bar',box('grow',el('p',el('strong',t.saving))),wait);
        bar.setAttribute('role','status');
        page.root.append(bar);
    }
    // Sticky controls can appear after focus was placed (for example on input).
    function keepVisible() {
        const field=document.activeElement;
        if(!page.root||!field||!page.root.contains(field)||field.closest('dialog,.bar,.actions'))return;
        const bar=page.root.querySelector('.bar');
        if(!bar)return;
        const bounds=field.getBoundingClientRect(), top=bar.getBoundingClientRect().top;
        if(bounds.bottom>top-4&&bounds.top<window.innerHeight)field.scrollIntoView({block:'center'});
    }
    function changeList() {
        const list=box('changes');
        for(const c of pending()) {
            const x=changeText(c);
            const back=btn(t.discard,()=>{m.assign(page.doc,{path:c.path,after:c.before});m.prune(page.doc);page.placedKey='';render();},'link');
            back.setAttribute('aria-label',t.discard+' '+x.label+(x.who?', '+x.who:''));
            list.append(box('change',box('grow',el('p',el('strong',x.label+': '),x.value),small([x.who,x.was&&fmt(t.was,x.was)].filter(Boolean).join(' '))),back));
        }
        return list;
    }
    // Said once, it goes away by itself. It stays while a pointer or the keyboard is on its buttons.
    let closing;
    const keepOpen=()=>clearTimeout(closing);
    function closeLater(bar) {
        const outcome=page.outcome;
        const wait=ms=>{keepOpen();closing=setTimeout(close,ms);};
        function close() {
            // A save on its way, or a newer message, brings its own bar.
            if(page.outcome!==outcome||page.busy||!page.root)return;
            const focused=document.activeElement===bar;
            page.outcome=null;
            refreshBar();
            const place=focused&&page.root.querySelector('h2');
            if(place){place.tabIndex=-1;place.focus({preventScroll:true});}
        }
        bar.onpointerenter=keepOpen;
        bar.onpointerleave=()=>wait(3000);
        bar.addEventListener('focusin',e=>{if(e.target!==bar)keepOpen();});
        bar.addEventListener('focusout',e=>{if(e.target!==bar)wait(3000);});
        wait(Math.max(0,outcome.until-Date.now()));
    }
    // The bar says what will be saved, and afterwards where it has arrived.
    function refreshBar() {
        watch();
        if(page.tab==='lock')return;
        const old=page.root.querySelector('.bar'),editing=dirty()&&!['starter','address','automatic','check'].includes(page.tab);
        const whole=!!old&&old===document.activeElement,held=!whole&&old?.contains(document.activeElement)&&document.activeElement.textContent;
        old?.remove();
        if(editing)page.outcome=null;
        if(!editing&&!page.outcome)return;
        const text=box('grow'),bar=box('bar',text);
        const stuck=editing&&page.trouble?.at===JSON.stringify(page.doc)&&page.trouble;
        const all=editing?pending():[];
        if(editing) {
            const one=all.length===1&&!page.importing&&!page.wizard&&changeText(all[0],true);
            const list=(all.length>1||page.importing||page.wizard)&&btn(page.listed?t.hideChanges:t.seeChanges,()=>{page.listed=!page.listed;refreshBar();page.root.querySelector('.bar').querySelector('.link')?.focus();},'link');
            if(list)list.setAttribute('aria-expanded',page.listed);
            const mine=all.some(c=>['everyone','profile'].includes(c.path[0]))&&m.reached(page.base,page.doc,page.users,page.items).some(u=>u.Id===uid);
            const leave=mine&&btn(t.leaveMe,()=>{m.person(page.doc,uid).managed=false;render();},'link');
            text.append(...[el('p',el('strong',stuck?stuck.title:one?one.label+': '+one.value:page.importing?t.backupReady:fmt(t.unsaved,all.length))),
                box('detail',small(stuck?stuck.text:one?one.who+(mine&&one.everyone?' '+t.withYou:''):page.importing?t.replaces:t.notYet),list,!stuck&&leave)].filter(Boolean));
            if(page.listed&&list)bar.prepend(changeList());
            if(stuck)bar.dataset.stuck='true';
            bar.append(btn(all.length>1?t.discardAll:t.discard,discard),go(stuck&&!stuck.fix?t.tryAgain:t.save,trySave));
        } else {
            // A short message above the page: that it is saved, and where it has arrived.
            const outcome=page.outcome;
            const line=outcome.released===undefined?delivery(outcome.people)||outcome.text:releaseCount().textContent;
            if(outcome.line!==line){outcome.line=line;outcome.until=Math.max(outcome.until??0,Date.now()+(outcome.until?3000:6000));}
            bar.setAttribute('role','status');
            bar.dataset.saved=outcome.shown?'still':'new';
            outcome.shown=true;
            bar.prepend(icon('tick'));
            text.append(el('strong',outcome.released===undefined?outcome.undone?t.undone:t.saved:outcome.released?t.stopped:t.resumed),small(line));
            if(outcome.before)bar.append(btn(t.undo,undo,'link'));
            closeLater(bar);
        }
        page.root.append(bar);
        if(whole){bar.tabIndex=-1;bar.focus({preventScroll:true});}
        else if(held)[...bar.querySelectorAll('button')].find(b=>b.textContent===held)?.focus({preventScroll:true});
        if(editing&&!old)keepVisible();
    }
    return {keepOpen,settle,alsoSaves,ask,trySave,release,showSaving,keepVisible,refreshBar};
}
