// The Plugin tab: about, backup and stopping management.
export function create({
    m,api,t,page,navigate,fail,render,
    dom:{el,box,panel,row,line,h,small,btn,input},
    words:{listNames},
    devices:{releaseCount},
    save:{release}
}) {
    const userLink=()=>Object.assign(el('a',t.open),{href:'#/dashboard/users'});
    function about() {
        page.root.append(panel(h(t.about),el('p',t.intro),el('p',t.scope),small(t.needs),el('p',t.note),userLink()));
        backup();management();
    }
    let asked=0;
    const restore=id=>btn(t.restore,async()=>{
        const {stamp,tab}=page,draft=JSON.stringify(page.doc),turn=++asked;
        const saved=await api.restore(id,page.tag);
        // An answer that comes after the admin went on, or chose another backup, must replace nothing.
        if(turn===asked&&stamp===page.stamp&&tab===page.tab&&draft===JSON.stringify(page.doc))loadDraft(JSON.stringify(saved));
    });
    function backup() {
        const file=input('file',t.import);file.accept='.json';
        file.onchange=async()=>{
            if(!file.files[0])return;
            try {loadDraft(await file.files[0].text());}catch(e){fail(e.status?e:{error:'import'});}
        };
        const b=panel(h(t.backup),el('p',t.backupNote));
        if(!page.broken)b.append(btn(t.export,()=>{
            const link=el('a');
            link.href=URL.createObjectURL(new Blob([JSON.stringify(page.base)],{type:'application/json'}));
            link.download='jellysee-settings.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
        }));
        const saves=el('details',el('summary',t.history));
        saves.open=page.broken;
        for(const item of page.history)saves.append(line(box('grow',new Date(item.date).toLocaleString(),small(item.actor)),restore(item.id)));
        if(!page.history.length)saves.append(row(t.noBackup,restore()));
        b.append(el('label',t.import,file),saves);
        if(!page.broken)b.append(btn(t.restart,()=>navigate('starter'),'link'));
        const removed=(page.doc._removed??[]).filter(x=>Date.parse(x.date)>Date.now()-30*86400000);
        if(removed.length)b.append(el('details',el('summary',t.removed),small(t.removeNote),el('p',listNames(removed.map(x=>x.name||t.removed)))));
        page.root.append(b);
    }
    function management() {
        page.root.append(panel(h(t.state),releaseCount(),el('p',t.removal),
            btn(page.doc.released?t.resume:t.stop,()=>release(!page.doc.released),page.doc.released?'primary':'danger')));
    }
    function loadDraft(text) {
        const parsed=m.imported(text,page.items,page.users,page.base.released);
        page.doc=parsed.doc;page.importing=true;page.wizard=false;page.tab='people';page.ref='*';page.notice=parsed.dropped.length?{text:t.dropped+'. '+listNames(parsed.dropped)}:null;
        page.listed=true;render();
    }
    return {about,restore,backup,management};
}
