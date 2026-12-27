// Seerr: the access row, its address and automatic sign-in.
export function create({
    m,t,page,watch,render,
    dom:{el,box,line,small,input,check,radios},
    words:{fmt,personName,name,widerName,same,access},
    devices:{deviceName,serviceText,serviceReports},
    save:{refreshBar},
    editor:{rowHead,keepers}
}) {
    // Address and sign-in, for the first setup and for the Seerr row of anyone.
    function serviceFields(r,first=false) {
        const layer=m.layer(page.doc,r,true);
        const own=layer.services?.seerr,known=m.serviceFor(page.doc,r);
        const value=own?.enabled?own:{urls:[],autoSignIn:'off',urlMode:'default',...structuredClone(m.validUrls(known?.urls)?known:m.knownService(page.doc,page.base)),enabled:true};
        const store=()=>{(layer.services??={}).seerr=value;refreshBar();};
        const urls=()=>{value.urls=[address.value.trim(),away.value.trim()].filter(Boolean);store();};
        const address=input('url',t.address,value.urls[0],urls),away=input('url',t.away,value.urls[1],urls);
        address.placeholder=away.placeholder='';
        if(m.validUrls(value.urls))(layer.services??={}).seerr=value;
        return box('service',el('label',t.address,address),el('label',t.away,away),
            check(t.letChange,value.urlMode!=='enforced',on=>{value.urlMode=on?'default':'enforced';store();}),
            !first&&box('auto',toggleAuto(value,store),small(t.autoHelp)));
    }
    function toggleAuto(value,update=watch) {
        return check(t.auto,value?.autoSignIn==='quickConnect',on=>{value.autoSignIn=on?'quickConnect':'off';update();});
    }
    const signIn=id=>serviceReports({[id]:page.reports?.[id]??[]})[0];
    function seerrRow() {
        const layer=m.layer(page.doc,page.ref),own=layer?.services?.seerr,now=m.serviceFor(page.doc,page.ref),everyone=page.ref==='*';
        const mode=!own?'inherit':own.enabled?'provide':'hide';
        const kept=everyone||page.ref[0]==='p'?m.exceptions(page.doc,page.users,page.ref,'seerr',page.items):[];
        const report=page.ref[0]==='u'&&now?.enabled&&JSON.stringify(now)===JSON.stringify(m.serviceFor(page.base,page.ref))&&signIn(page.ref.slice(2)),status=report&&(page.reports[page.ref.slice(2)].some(d=>d.seerr&&d.seerr!=='none'))&&report;
        const result=rowHead({id:'seerr',label:t.seerrAccess,value:access(now),
            state:everyone?'':own?fmt(t.onlyFor,name(page.ref)):now&&same(page.ref),
            different:kept.length?fmt(kept.length===1?t.differentOne:t.differentMany,kept.length===1?kept[0].Name:kept.length):status&&status.outcome});
        result.dataset.mode=now?'default':'user';
        if(page.opened!=='seerr')return result;
        const choose=key=>{
            const services=m.layer(page.doc,page.ref,true).services??={};
            const known=services.seerr??m.serviceFor(page.doc,page.ref);
            if(key==='inherit')delete services.seerr;
            else if(key==='hide')services.seerr={...(m.validUrls(known?.urls)?structuredClone(known):{}),enabled:false};
            else services.seerr={urls:[],autoSignIn:'off',urlMode:'default',...structuredClone(m.validUrls(known?.urls)?known:m.knownService(page.doc,page.base)),enabled:true};
            render();
            const row=[...page.root.querySelectorAll('.setting')].find(x=>x.dataset.id==='seerr');
            if(row&&!row.contains(document.activeElement))row.querySelector('.open').focus({preventScroll:true});
        };
        const bare=structuredClone(page.doc),bareLayer=m.layer(bare,page.ref);
        if(bareLayer?.services)delete bareLayer.services.seerr;
        const wider=m.serviceFor(bare,page.ref);
        const who=everyone?t.everyoneInText:name(page.ref);
        const options=[everyone?['inherit',t.notSetUp,t.seerrFree]:['inherit',same(page.ref),fmt(t.rightNow,widerName(page.ref),access(wider))],
            ['provide',fmt(t.provideFor,who),t.provideHelp],['hide',t.hidden,t.hideHelp]];
        const body=box('edit',radios('rules',t.seerrAccess,options,mode,choose));
        if(mode==='provide')body.append(serviceFields(page.ref));
        const others=keepers('seerr');
        if(others)body.append(others);
        if(mode==='hide')body.append(small(t.hideLimit));
        if(status&&status.issues.length)for(const d of status.issues)body.append(small(fmt(t.signInOn,serviceText(d),deviceName(d))));
        if(everyone&&now?.enabled) {
            const stuck=serviceReports(page.reports??{}).filter(x=>x.issues.length);
            if(stuck.length)body.append(box('stuck',el('strong',t.needHelp),...stuck.map(x=>line(personName(x.id),small(x.outcome)))));
        }
        result.append(body);
        return result;
    }
    return {serviceFields,toggleAuto,seerrRow};
}
