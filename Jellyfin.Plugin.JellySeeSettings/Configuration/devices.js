// What devices report: the question that waits for news, where settings have arrived, and the Devices page.
export function create({
    m,api,t,page,arrived,fail,render,
    dom:{el,box,span,row,h,sub,small,note,btn},
    words:{fmt,labels,personName,listNames}
}) {
    let version,waiting;
    const taken=x=>{version=x.version;return x.people;};
    const readReports=()=>api.devices().then(taken).catch(()=>null);
    async function refreshReports() {
        const tick=page.stamp, result=await readReports();
        if(tick===page.stamp){page.reports=result;render();}
    }
    // The server answers when a device reports, so the page follows along without a timer. The
    // question outlives a visit to another page, so coming back never leaves a second one open.
    const nextReport=()=>waiting??=api.devices(version).finally(()=>{waiting=null;});
    async function listen() {
        const node=page.root,tick=page.stamp;
        const here=()=>page.root===node&&page.stamp===tick;
        while(here()) {
            const next=await nextReport().catch(e=>({failed:e.status??0}));
            if(!here())return;
            if(next.failed===401||next.failed===403){fail({status:next.failed});return;}
            if('failed' in next) {await new Promise(r=>setTimeout(r,10000));continue;}
            // Also after a quiet 20 seconds: a device can have gone offline without a report.
            const first=!page.reports,reports=taken(next);
            // Not under an open dialog. The next answer still differs from what is shown, so it is drawn then.
            if(JSON.stringify(reports)===JSON.stringify(page.reports)||page.busy||page.root.querySelector('dialog'))continue;
            page.reports=reports;
            arrived(first);
        }
    }
    function releaseCount() {
        const words=page.doc.released?t.pendingRelease:t.following;
        if(!page.reports)return el('p',words.unknown);
        const count=Object.values(page.reports).flat().filter(d=>d.hash).length;
        return el('p',fmt(count===0?words.zero:count===1?words.one:words.many,count));
    }
    // Where the settings of these people have arrived. A device that was reset leaves an old report
    // under the same name, so one that is up to date speaks for both.
    function delivery(ids,named=true) {
        if(!page.reports)return {};
        const done=new Set(),sending=new Set(),later=new Set();
        for(const id of ids)for(const d of page.reports[id]??[]) {
            if(!d.hash&&!d.online)continue;
            const label=named?fmt(t.owned,personName(id),deviceName(d)):deviceName(d);
            (d.upToDate?done:d.online?sending:later).add(label);
        }
        for(const x of [...done,...sending])later.delete(x);
        for(const x of sending)done.delete(x);
        const places=x=>x.size>3?fmt(t.devicesCount,x.size):listNames([...x]);
        return {done:done.size?fmt(t.nowOn,places(done)):'',rest:[sending.size?fmt(t.sendingTo,places(sending)):'',later.size?fmt(t.laterOn,places(later)):'',
            !done.size&&!sending.size&&!later.size&&ids.length?ids.length===1?fmt(t.noDeviceFor,personName(ids[0])):t.noDevice:''].filter(Boolean).join(' ')};
    }
    const deviceName=d=>d.deviceName||t[d.platform]||d.platform;
    const serviceText=d=>t.resultsText[d.seerr]??t.resultsText.other;
    const needsSignIn=d=>d.seerr&&!['ok','none','signedOutByUser','consentDeclined'].includes(d.seerr);
    function serviceReports(reports) {
        return Object.entries(reports).filter(([,rows])=>rows.length).map(([id,rows])=>{
            const latest=[...rows].sort((a,b)=>new Date(b.time)-new Date(a.time));
            const issues=latest.filter(needsSignIn);
            return {id,outcome:serviceText(issues[0]??latest[0]),issues};
        }).sort((a,b)=>b.issues.length-a.issues.length);
    }
    function reportedAt(time) {
        const date=new Date(time);
        if(!Number.isFinite(date.getTime()))return small(t.unknownCount);
        const seconds=(date-Date.now())/1000;
        const [unit,size]=[['year',31536000],['month',2592000],['day',86400],['hour',3600],['minute',60]]
            .find(([,size])=>Math.abs(seconds)>=size)??['second',1];
        const relative=new Intl.RelativeTimeFormat(undefined,{numeric:'auto'}).format(Math.round(seconds/size),unit);
        const full=date.toLocaleString();
        const timestamp=Object.assign(el('time',relative),{dateTime:date.toISOString(),title:full,className:'time'});
        timestamp.setAttribute('aria-label',relative+', '+full);
        return timestamp;
    }
    function deviceGroups() {
        const priority=d=>d.limitReached||d.otherProfiles==='unprotected'||d.notApplied.length||needsSignIn(d)?2:d.hash&&!d.upToDate?1:0;
        return page.users.map(u=>{
            const rows=[...(page.reports[u.Id]??[])].sort((a,b)=>priority(b)-priority(a));
            // A report supersedes Jellyfin's version string for the same device.
            const old=new Map();
            for(const d of page.known) {
                if(d.LastUserId!==u.Id||rows.some(r=>r.deviceId===d.Id)||!/^jellysee$/i.test(d.AppName)||!(parseFloat(d.AppVersion)<4.4))continue;
                const name=d.Name||t.unknownCount;
                old.set(name,(old.get(name)??0)+1);
            }
            const updates=[...old].map(([name,count])=>count>1?fmt(t.copies,name,count):name);
            return {u,rows,updates,rank:Math.max(updates.length?2:0,...rows.map(priority))};
        }).sort((a,b)=>b.rank-a.rank);
    }
    function devices() {
        page.root.append(box('heading',h(t.devices)),releaseCount(),small(t.devicesHelp));
        if(!page.reports)return;
        const silent=[],groups=deviceGroups();
        if(groups.some(g=>g.rows.length))page.root.append(box('device-heading',small(t.deviceLabel),small(t.settings),small(t.seerr),small(t.updated)));
        for(const {u,rows,updates} of groups) {
            if(!rows.length&&!updates.length) {
                silent.push(u.Name);
                continue;
            }
            const p=box('devices',sub(u.Name));
            for(const d of rows) {
                const name=deviceName(d), platform=t[d.platform];
                const state=d.hash?(d.upToDate?t.current:t.behind):t.released;
                const description=box('device-name',el('strong',name),small([name!==platform&&platform,d.appVersion&&'JellySee '+d.appVersion].filter(Boolean).join(', ')));
                p.append(box('device-row',description,box('state',state),box('sign-in',span('tag',t.seerr+': '),m.serviceFor(page.base,'u:'+u.Id)?.enabled===false?t.hidden:serviceText(d)),d.online?box('time now',t.openNow):reportedAt(d.time)));
                if(d.otherProfiles==='unprotected')p.append(note(t.unprotected));
                for(const issue of d.notApplied) {
                    const problem=row(el('strong',labels().get(issue.id)??issue.id),t.issues[issue.reason]??t.issues.other);
                    if(!labels().has(issue.id))problem.append(btn(t.free,()=>{
                        m.person(page.doc,u.Id).overrides.settings[issue.id]={mode:'user'};render();
                    }));
                    p.append(problem);
                }
            }
            if(updates.length)p.append(el('p',fmt(t.old,listNames(updates))));
            if(rows.some(d=>d.limitReached))p.append(el('p',t.moreDevices));
            page.root.append(p);
        }
        if(silent.length)page.root.append(box('silent',small(fmt(t.noReports,listNames(silent)))));
    }
    return {readReports,refreshReports,listen,releaseCount,delivery,deviceName,serviceText,serviceReports,
        devices};
}
