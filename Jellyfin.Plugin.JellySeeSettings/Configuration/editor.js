// One row that opens: its head, the rule and the value inside.
export function create({
    m,t,page,render,
    dom:{el,box,span,line,small,note,btn,go,input,check,select,radios,dropdown,picker,dialog},
    words:{fmt,name,display,listNames,shortList,describe,widerName,same,theirs},
    save:{refreshBar}
}) {
    function rowHead({id,label,value,state,different}) {
        const head=btn('',b=>toggle(id,b),'open');
        head.append(span('name',label),span('value',value),span('decision',state&&span('state',state),different&&span('different',different)));
        head.setAttribute('aria-expanded',page.opened===id);
        const result=box('setting',head);
        result.dataset.id=id;
        return result;
    }
    function toggle(id,button) {
        for(const field of page.root.querySelectorAll('input[type=number]'))if(!field.reportValidity())return;
        const top=button.getBoundingClientRect?.().top;
        page.opened=page.opened===id?'':id;
        page.drawRows();
        const next=[...page.root.querySelectorAll('.setting')].find(x=>x.dataset.id===id)?.querySelector('.open');
        next?.focus({preventScroll:true});
        // Closing a row above this one must not move it away from the finger.
        const moved=next?.getBoundingClientRect?.().top-top;
        if(moved)window.scrollBy(0,moved);
    }
    // Rules closer to a person win. Say so where the wider rule is made, and offer to replace them.
    function keepers(id) {
        if(page.ref[0]==='u')return null;
        const own=m.exceptions(page.doc,page.users,page.ref,id,page.items);
        if(!own.length)return null;
        const one=own.length===1&&own[0];
        return box('keepers',el('p',one?fmt(t.keepsOne,one.Name,theirs(id,one)):fmt(t.keepsMany,shortList(own.map(u=>u.Name)))),
            btn(one?fmt(t.alsoOne,one.Name):t.alsoMany,()=>{m.applyAll(page.doc,own,page.ref,id,page.items);render();}));
    }
    function settingEditor(s,{current,effective,mode,appValue,varied,usesApp}) {
        const body=box('edit');
        function set(entry) {
            const layer=m.layer(page.doc,page.ref,true);
            if(entry)layer.settings[s.id]=entry;else delete layer.settings[s.id];
            render();
            // Safari does not focus a tapped radio button, so keep the place here.
            const row=[...page.root.querySelectorAll('.setting')].find(x=>x.dataset.id===s.id);
            if(row&&!row.contains(document.activeElement))row.querySelector('.open').focus({preventScroll:true});
        }
        const help=s.type==='object'&&s.cases?t.homeLayout:s.unit==='percent'?t.speedHelp:
            s.id==='subtitles.style'?t.subtitleHelp:s.id==='playback.quality.wifi'?t.streamingHelp:s.help;
        if(help)body.append(el('p',help));
        const who=page.ref.startsWith('u:')?name(page.ref):t.each;
        const helps={user:fmt(t.userHelp,who),default:page.ref.startsWith('u:')?fmt(t.defaultHelp,who):t.defaultHelpAll,enforced:fmt(t.lockedHelp,page.ref.startsWith('u:')?name(page.ref):t.peopleName)};
        const options=m.modes(s).map(key=>[key,t[key],helps[key]]);
        // Show what following the wider rule means before it is chosen. Lock-all leaves nothing to follow.
        const wider=m.without(page.doc,page.ref,s);
        if(page.ref!=='*'&&!wider.lockAll)options.unshift(['inherit',same(page.ref),fmt(t.rightNow,widerName(page.ref),describe(wider.rule,s.id))]);
        body.append(radios('rules',s.label+', '+t.decides,options,mode,key=>set(key==='inherit'||key==='user'&&page.ref==='*'&&!page.base.everyone.settings[s.id]&&page.doc.everyone.unlisted!=='locked'?undefined:key==='user'?{mode:key}:
            {mode:key,value:s.class==='offOnly'?false:structuredClone(effective.value??m.defaults(s))})));
        if(['default','enforced'].includes(mode)&&s.class!=='offOnly') {
            const entry=current??{mode,value:structuredClone(effective.value??m.defaults(s))};
            if(s.cases&&s.type==='object')body.append(el('p',display(s,entry.value)));
            const field=valueField(s,entry,set);
            const labelled=['fields','number'].includes(field.className)||s.type==='object';
            body.append(box('set-value',!labelled&&el('span',t.setTo),field));
            if(!current&&varied)body.append(small(t.missingDefault+'.'));
        }
        if(s.ceiling&&current?.value>0&&current.value<=1000000)body.append(note(t.stereo));
        const others=current&&keepers(s.id);
        if(others)body.append(others);
        const onDevice=s.ceiling&&mode==='enforced'&&effective.value>0&&page.items.find(x=>x.type==='bool'&&/on.device playback/i.test(x.label));
        if(onDevice&&(x=>x.mode!=='enforced'||x.value!==false)(m.effective(page.doc,page.ref,onDevice)))
            body.append(btn(t.turnOff,()=>{m.layer(page.doc,page.ref,true).settings[onDevice.id]={mode:'enforced',value:false};render();}));
        const extra=[];
        if(s.class!=='manageable')extra.push(t[s.class]+'.');
        if(s.deviceScoped)extra.push(t.device);
        if(defaults(s)&&(varied||s.id==='playback.subtitleMode'||!usesApp))extra.push(fmt(t.appValue,appValue));
        if(s.appliesOn?.length&&s.appliesOn.length<m.platforms.length)extra.push(fmt(t.availability,listNames(s.appliesOn.map(k=>t[k]))));
        if(s.since&&String(s.since).localeCompare('4.4',undefined,{numeric:true})>0)extra.push(fmt(t.since,s.since));
        if(s.ceiling)extra.push(t.cap);
        if(extra.length)body.append(small(extra.join(' ')));
        if(current&&mode==='default'&&!s.deviceScoped)body.append(btn(current.reapply?t.marked:t.again,()=>set({...current,reapply:m.token()}),'link'),small(t.againHelp));
        return body;
    }
    const defaults=s=>Object.keys(s.appDefault??{}).length>0;
    function valueField(s,entry,set) {
        const change=value=>set({...entry,value});
        // Typing must not redraw the field. A lock-all value becomes this layer's own entry here.
        const keep=value=>{entry.value=value;m.layer(page.doc,page.ref,true).settings[s.id]=entry;refreshBar();};
        if(s.type==='bool')return radios('switcher',s.label,[['true',t.on],['false',t.off]],String(entry.value),v=>change(v==='true'));
        if(s.type==='object'&&s.cases?.length) {
            const button=btn(t.order,()=>{
                const rows=[...(entry.value?.rows??[])];
                const list=box('');
                function drawList(focusKey,moved=false) {
                    const keys=[...rows,...s.cases.map(c=>c.value).filter(v=>!rows.includes(v))];
                    list.replaceChildren(...keys.map((key,i)=>{
                        const current=rows.includes(key);
                        const label=s.cases.find(c=>c.value===key)?.label??key;
                        const item=line(check(label,current,b=>{
                            if(b)rows.push(key);else rows.splice(i,1);
                            drawList(key);
                        }));
                        if(current&&i>0) {
                            const up=btn(t.up,()=>{rows.splice(i-1,0,...rows.splice(i,1));drawList(key,true);});
                            up.setAttribute('aria-label',t.up+', '+label);
                            item.append(up);
                        }
                        return item;
                    }));
                    const active=list.children[keys.indexOf(focusKey)];
                    if(active)(active.querySelector(moved?'button':'input')??active.querySelector('input')).focus();
                }
                drawList();
                const d=dialog(s.label,list,go(t.use,()=>{d.close();change({v:1,rows});}));
            },'link');
            button.setAttribute('aria-label',fmt(t.editRowsFor,s.label));
            return button;
        }
        if(t.fields[s.id]) {
            return box('fields',...Object.entries(t.fields[s.id]).map(([k,[label,choices]])=>{
                const field=select(s.label+', '+label,[['',t.app],...Object.entries(choices)],entry.value[k]??'',v=>{
                    if(v)entry.value[k]=k==='opacity'?Number(v):v;else delete entry.value[k];
                    keep(entry.value);
                });
                return el('label',label,dropdown(field));
            }));
        }
        const options=m.options(s,t);
        if(options.length) {
            if(!options.some(c=>c.value===entry.value))options.unshift({value:entry.value,label:display(s,entry.value)});
            return picker(s.label,options.map(c=>[String(c.value),c.label]),String(entry.value),v=>change(options.find(c=>String(c.value)===v).value));
        }
        const i=input('number',s.label,entry.value);
        i.required=true;
        for(const k of ['min','max','step'])if(s[k]!=null)i[k]=s[k];
        i.oninput=()=>keep(i.valueAsNumber);
        return Object.assign(el('label',s.unit==='Mbps'?t.mbps:t.value,i),{className:'number'});
    }
    return {rowHead,keepers,settingEditor};
}
