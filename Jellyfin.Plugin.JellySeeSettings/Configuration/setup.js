// The first setup step by step, and the invitation for a new person.
export function create({
    m,t,draw,client,page,navigate,render,
    dom:{el,box,panel,row,line,h,sub,small,note,btn,go},
    words:{fmt,labels,describe,access},
    save:{trySave},
    seerr:{serviceFields,toggleAuto}
}) {
    function setup() {
        const steps=['start','starter','address','automatic','check'];
        if(steps.includes(page.tab))page.root.append(small(fmt(t.progress,steps.indexOf(page.tab)+1,steps.length)));
        if(page.tab==='start') {
            page.root.append(panel(h(t.installed),el('p',t.intro),small(t.scope),small(t.needs),row(go(t.start,()=>navigate('starter')),btn(t.skip,()=>navigate('skipped')))));
        } else if(page.tab==='starter') {
            const start=template=>{
                page.doc=m.empty();page.doc.released=page.base.released;page.wizard=true;
                page.doc.everyone={services:{},unlisted:template.unlisted??'user',settings:m.strip(template.settings)};
                navigate('address','*');
            };
            const choices=page.templates.map(template=>{
                const entries=Object.entries(template.settings);
                const details=entries.length?el('details',el('summary',t.details),...entries.map(([key,e])=>
                    line(el('span',labels().get(key)??key),el('span',describe(e,key))))):null;
                const choose=btn(t.use,()=>start(template));
                choose.setAttribute('aria-label',t.use+' '+template.name);
                return line(box('grow',sub(template.name),el('p',template.summary),details),choose);
            });
            page.root.append(panel(h(t.choose),page.saved&&el('p',t.replace),box('presets',...choices),row(
                btn(t.back,()=>navigate(page.saved?'about':'start')),
                btn(t.plain,()=>start({settings:{}}),'link'))));
        } else if(page.tab==='address') {
            page.root.append(panel(h(t.seerr),el('p',t.service),serviceFields('*',true)),row(btn(t.back,()=>navigate('starter')),btn(t.noSeerr,()=>{delete page.doc.everyone.services.seerr;navigate('check');}),
                go(t.next,()=>{if(validService()) navigate('automatic');})));
        } else if(page.tab==='automatic') {
            page.root.append(panel(h(t.auto),toggleAuto(page.doc.everyone.services.seerr),small(t.autoHelp),small(t.help),row(btn(t.back,()=>navigate('address')),go(t.next,()=>navigate('check')))));
        } else if(page.tab==='check') {
            const tally=k=>page.items.filter(s=>s.class!=='notManageable'&&m.effective(page.doc,'*',s).mode===k).length,defaults=tally('default');
            page.root.append(panel(h(t.ready),el('p',fmt(defaults===1?t.oneDefault:t.counts,tally('enforced'),defaults)+' '+t.seerr+': '+access(page.doc.everyone.services.seerr)+'.'),small(t.readyHelp),
                row(btn(t.back,()=>navigate(page.doc.everyone.services.seerr?'automatic':'address')),btn(t.edit,()=>navigate('people','*')),go(t.save,trySave))));
        } else {
            page.root.append(panel(h(page.tab==='finish'?t.finish:t.skipped),el('p',page.tab==='finish'?t.finishText:t.scope),row(go(t.manage,()=>navigate('people','*')),btn(t.invite,()=>navigate('invite')),btn(t.restart,()=>navigate('starter')))));
        }
    }
    function validService() {
        if(m.validUrls(page.doc.everyone.services.seerr?.urls))return true;
        page.notice={text:page.doc.everyone.services.seerr?.urls?.some(Boolean)?t.url:t.urlNeeded};render();return false;
    }
    function invite() {
        const url=new URL(client.serverAddress());
        const address=url.origin+url.pathname.replace(/\/$/,'');
        const canvas=el('canvas');
        canvas.setAttribute('role','img');
        canvas.setAttribute('aria-label',address);
        page.root.append(row(btn(t.back,()=>navigate('people')),h(t.invite)),panel(el('p',t.invitation),box('invite',draw(canvas,address)?canvas:note(t.long),box('grow',el('p',address),el('p',t.invite1),el('p',t.invite2),el('p',t.invite3)))));
    }
    return {setup,invite};
}
