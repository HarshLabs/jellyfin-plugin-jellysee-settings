import test,{afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as model from '../Jellyfin.Plugin.JellySeeSettings/Configuration/model.js';
import t from '../Jellyfin.Plugin.JellySeeSettings/Configuration/strings.js';
import Settings,{parts} from '../Jellyfin.Plugin.JellySeeSettings/Configuration/entry.js';
import {create} from '../Jellyfin.Plugin.JellySeeSettings/Configuration/app.js';

const modules=Object.fromEntries(await Promise.all(parts.map(async name=>
    [name,await import(`../Jellyfin.Plugin.JellySeeSettings/Configuration/${name}.js`)])));

// Exercise the actual event handlers with a small text tree. Layout needs a real browser.
class Element extends EventTarget {
    constructor(tag){super();this.tag=tag;this.nodes=[];this.attrs={};this.dataset={};this.classList={add:c=>this.className=c};}
    get isConnected(){return this.tag==='main'||!!this.parentElement?.isConnected;}
    get children(){return this.nodes.filter(x=>x instanceof Element);}
    get firstChild(){return this.nodes[0];}
    get lastChild(){return this.nodes.at(-1);}
    get textContent(){return this.nodes.map(n=>n.textContent??n).join(' ');}
    set textContent(v){this.nodes=[v];}
    setAttribute(k,v){this.attrs[k]=String(v);}
    getAttribute(k){return this.attrs[k];}
    append(...nodes){
        for(const n of nodes)if(n instanceof Element){n.remove();n.parentElement=this;}
        this.nodes.push(...nodes);
    }
    prepend(n){this.append(n);this.nodes.unshift(this.nodes.pop());}
    before(n){const p=this.parentElement;p.nodes.splice(p.nodes.indexOf(this),0,n);n.parentElement=p;}
    replaceChildren(...nodes){for(const child of this.children)child.parentElement=null;this.nodes=[];this.append(...nodes);}
    remove(){const p=this.parentElement;if(p)p.nodes=p.nodes.filter(n=>n!==this);}
    contains(node){return node===this||this.descendants.includes(node);}
    get descendants(){return this.children.flatMap(c=>[c,...c.descendants]);}
    querySelectorAll(query){
        return this.descendants.filter(n=>query.split(',').some(q=>{
            const [,attr,key]=q.match(/^\[(.+?)=(.+?)\]$/)??[];
            return attr?n.attrs[attr]===key:q[0]==='.'&&(n.className??'').split(' ').includes(q.slice(1))||q===n.tag;
        }));
    }
    querySelector(q){return this.querySelectorAll(q)[0];}
    closest(q){return q.split(',').some(x=>x[0]==='.'?(this.className??'').split(' ').includes(x.slice(1)):x===this.tag)?this:this.parentElement?.closest(q);}
    get text(){return this.textContent.replace(/\s+/g,' ').trim();}
    button(text){const b=this.querySelectorAll('button').find(n=>n.text===text);assert.ok(b,text);return b;}
    click(){return this.onclick();}
    focus(){this.focused=true;}
    showModal(){this.open=true;}
    close(){this.onclose();}
}
const catalogue=JSON.parse(readFileSync('Jellyfin.Plugin.JellySeeSettings/Catalogue.json'));
let leave;
// A page left open keeps asking for device reports.
afterEach(()=>{leave?.();leave=null;});
async function mount(configured=true,setup=()=>{}){
    globalThis.document=Object.assign(new EventTarget(),{createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)});
    globalThis.window={addEventListener(){},removeEventListener(){}};
    const root=new Element('main');
    const draft=model.empty();
    if(configured){
        draft.profiles.push({id:'kids',name:'Kids',settings:{}});
        model.person(draft,'1').profileId='kids';
    }
    const api={
        catalog:async()=>catalogue,users:async()=>[{Id:'1',Name:'Mia'},{Id:'2',Name:'Robin'}],
        reports:()=>({'1':[{limitReached:true,platform:'ios',notApplied:[],time:0,seerr:'none'}]}),history:async()=>({saves:[]}),knownDevices:async()=>({}),test:async()=>true,
        document:async()=>({...draft,etag:'a',configured}),
        save:async doc=>{root.saved=structuredClone(doc);return {...doc,etag:'b',configured:true};}
    };
    setup(draft,api);
    // Answers at once, except when asked to wait for news: these devices never have any.
    api.devices??=async after=>after?new Promise(()=>{}):{version:'v1',people:await api.reports()};
    const app=create(model,api,t,()=>true,{getCurrentUserId:()=> '2',serverAddress:()=> 'https://example.net'},modules);
    root.hide=leave=()=>app.hide(root);
    root.show=()=>app.show(root);
    await app.show(root);
    return root;
}
// Choose someone in the people list, as on a wide page.
async function person(root,name){
    const row=root.querySelector('.desktop').querySelectorAll('.who').find(n=>[name,name+' (you)'].includes(n.querySelector('.who-name').textContent));
    assert.ok(row,name);
    await row.click();
}
async function seerrSide(root){
    const field=radios(root,t.sides).find(n=>n.value==='seerr');
    field.checked=true;field.onchange();
}
const bar=root=>root.querySelector('.bar')?.text;
const settingRow=(root,label)=>root.querySelectorAll('.setting').find(n=>n.querySelector('.name').firstChild===label);
// Open a row the way a person does, then return its current node (a redraw replaces it).
const openRow=open;
async function open(root,label){
    const row=settingRow(root,label);
    assert.ok(row,label);
    if(row.querySelector('.open').attrs['aria-expanded']!=='true')await row.querySelector('.open').click();
    return settingRow(root,label);
}
const radios=(root,label)=>root.querySelectorAll('[role=radiogroup]').find(n=>n.attrs['aria-label']===label)?.querySelectorAll('input');
const checked=(root,label)=>radios(root,label).find(n=>n.checked)?.value;
async function pick(root,label,value,group=label+', '+t.decides){
    await open(root,label);
    const field=radios(root,group)?.find(n=>n.value===value);
    assert.ok(field,group+' '+value);field.checked=true;field.onchange();
}
const set=(root,label,value)=>pick(root,label,value,label);
function choose(root,label,value){
    const field=root.querySelectorAll('select').find(n=>n.attrs['aria-label']===label);
    assert.ok(field,label);field.value=value;field.onchange();
}
const fmtRows=label=>t.editRowsFor.replace('{0}',label);
test('person header, one opening row, native rule selection, a bar in words and the lock page',async()=>{
    const root=await mount();
    assert.deepEqual(root.querySelector('.tabs').children.map(n=>n.textContent),['People','Devices','Plugin']);
    assert.ok(root.querySelector('.managed').textContent.includes(t.nothingSet));
    await person(root,'Mia');
    assert.equal(root.querySelector('.managed').firstChild.textContent,'Only for Mia');
    assert.ok(root.querySelector('.actions').button('See what Mia gets'));
    const label='Streaming Limit, Who decides';
    assert.equal(radios(root,label),undefined);
    await open(root,'Theme Music');
    await open(root,'Streaming Limit');
    assert.equal(root.querySelectorAll('.edit').length,1);
    assert.deepEqual(radios(root,label).map(n=>n.attrs['aria-label']),['Same as Kids',t.user,t.default,t.enforced].map(x=>label+', '+x));
    assert.deepEqual(radios(root,label).map(n=>n.value),['inherit','user','default','enforced']);
    assert.equal(checked(root,label),'inherit');
    await pick(root,'Streaming Limit','enforced');
    assert.equal(checked(root,label),'enforced');
    choose(root,'Streaming Limit','8000000');
    assert.equal(settingRow(root,'Streaming Limit').querySelector('.open').text,'Streaming Limit 8 Mbps Locked for Mia');
    assert.equal(bar(root),'Streaming Limit: 8 Mbps, locked Only for Mia. Discard Save');
    await root.button(t.discard).click();
    assert.equal(bar(root),undefined);
    await person(root,'Mia');
    await root.button(t.lock).click();
    const page=root.querySelector('.lock');
    assert.equal(page.querySelector('h2').textContent,'What can Mia still change?');
    assert.equal(page.querySelector('h3').textContent,t.featured);
    assert.match(bar(root),/^For Mia\. Cancel Lock \d+ settings$/);
    assert.doesNotMatch(page.textContent,/Profile PIN and Face ID/);
    assert.match(page.textContent,/Always adjustable/);
});
test('Seerr is set on the page of everyone, a profile and a person alike, and Plugin holds the rest',async()=>{
    const root=await mount();
    const address=()=>root.querySelectorAll('input').find(n=>n.type==='url');
    await seerrSide(root);
    assert.equal(root.querySelector('.settings').querySelector('.name').textContent,t.seerrAccess);
    assert.deepEqual(radios(root,t.seerrAccess).map(n=>n.value),['inherit','provide','hide']);
    await pick(root,t.seerrAccess,'provide',t.seerrAccess);
    address().value='https://example.net';address().oninput();
    const change=root.querySelectorAll('input').find(n=>n.type==='checkbox'&&n.parentElement.text===t.letChange);
    change.checked=false;change.onchange();
    await person(root,'Kids');
    // The side stays, and Seerr access is already open.
    assert.match(settingRow(root,t.seerrAccess).text,/Same as Everyone Uses the Everyone setting\. Right now: Set up\./);
    await pick(root,t.seerrAccess,'hide',t.seerrAccess);
    assert.match(root.querySelector('.free').text,/Seerr is hidden, so these \d+ settings have no effect/);
    await person(root,'Mia');
    await pick(root,t.seerrAccess,'provide',t.seerrAccess);
    address().value='https://family.example.net';address().oninput();
    assert.match(bar(root),/^3 unsaved changes/);
    await root.button(t.save).click();
    assert.equal(root.saved.everyone.services.seerr.urlMode,'enforced');
    // Hiding keeps the address, so turning Seerr back on is one step.
    assert.equal(root.saved.profiles[0].services.seerr.enabled,false);
    assert.deepEqual(root.saved.profiles[0].services.seerr.urls,['https://example.net']);
    assert.deepEqual(root.saved.people['1'].overrides.services.seerr.urls,['https://family.example.net']);
    await root.button(t.devices).click();
    assert.ok(root.textContent.includes(t.moreDevices));
    await root.button(t.plugin).click();
    assert.ok(root.button(t.export));
    await root.button(t.people).click();
    await root.button(t.inviteSomeone).click();
    assert.ok(root.querySelector('canvas'));
});
test('hiding Seerr for everyone names the person it does not reach, and can include them',async()=>{
    const seerr={enabled:true,urls:['https://example.net'],urlMode:'default',autoSignIn:'off'};
    const root=await mount(true,d=>{d.everyone.services={seerr};model.person(d,'1').overrides.services={seerr:structuredClone(seerr)};});
    await seerrSide(root);
    await pick(root,t.seerrAccess,'hide',t.seerrAccess);
    assert.equal(bar(root),'Seerr: Hidden For everyone except Mia, who keeps Set up. '+t.leaveMe+' Discard Save');
    assert.match(root.querySelector('.keepers').text,/^Mia has a separate setting: Set up\. This change doesn’t reach Mia\./);
    await root.button('Use this for Mia too').click();
    assert.equal(root.querySelector('.keepers'),undefined);
    await root.button(t.save).click();
    assert.equal(root.saved.everyone.services.seerr.enabled,false);
    assert.equal(root.saved.people['1'].overrides.services?.seerr,undefined);
});
test('the saved bar follows the device and Undo puts the settings back',async()=>{
    const report={deviceId:'tv',deviceName:'Apple TV',platform:'tvos',hash:'a',online:true,upToDate:true,time:'2026-01-01T00:00:00Z',notApplied:[],seerr:'none'};
    let answer,asked=[],now=[report],version=1;
    const root=await mount(true,(_,api)=>{
        const people=()=>({version:String(version),people:{'1':now}});
        api.devices=async after=>{
            if(after===undefined)return people();
            asked.push(after);
            return new Promise(r=>answer=()=>r(people()));
        };
    });
    await person(root,'Mia');
    assert.match(root.querySelector('.heading').text,/Up to date on Apple TV\./);
    await pick(root,'Theme Music','enforced');
    now=[{...report,upToDate:false}];
    await root.button(t.save).click();
    assert.equal(bar(root),'Saved Sending to Apple TV Undo');
    assert.deepEqual(asked,['1']);
    now=[{...report,time:'2026-01-01T00:01:00Z'}];version=2;
    answer();
    await new Promise(r=>setTimeout(r));
    assert.equal(bar(root),'Saved Now on Apple TV Undo');
    assert.deepEqual(asked,['1','2']);
    await root.button(t.undo).click();
    assert.equal(root.saved.people['1']?.overrides?.settings['home.themeMusic'],undefined);
    assert.equal(bar(root),'Undone Now on Apple TV');
});
test('a dialog button does what it says and saves once',async()=>{
    const root=await mount(true,d=>{d.profiles[0].settings['home.themeMusic']={mode:'enforced',value:false};});
    await person(root,'Kids');
    await root.button(t.editProfile).click();
    const boxes=()=>root.querySelector('dialog').querySelectorAll('input').filter(n=>n.type==='checkbox');
    assert.deepEqual(boxes().map(n=>[n.parentElement.querySelector('.who-name')?.textContent??n.parentElement.text,n.checked]),[['Mia',true],['Robin (you)',false]]);
    const field=root.querySelector('dialog').querySelector('input');
    field.setCustomValidity=v=>field.error=v;field.reportValidity=()=>!field.error;
    field.value='  ';await root.button(t.updateProfile).click();
    assert.equal(field.error,t.nameNeeded);
    field.value='Children';boxes()[1].checked=true;boxes()[1].onchange();
    await root.button(t.updateProfile).click();
    assert.equal(root.querySelector('dialog'),undefined);
    assert.equal(root.saved.profiles[0].name,'Children');
    assert.equal(root.saved.people['2'].profileId,'kids');
    await root.button('Delete Children').click();
    assert.match(root.querySelector('dialog').text,/Delete the Children profile\? Mia and Robin will use the settings for everyone/);
    await root.querySelector('dialog').button('Delete Children').click();
    assert.deepEqual(root.saved.profiles,[]);
});
test('first run writes the explicit enabled flag under Everyone',async()=>{
    const root=await mount(false);
    await root.button(t.start).click();
    await root.button(t.plain).click();
    const i=root.querySelectorAll('input').find(n=>n.type==='url');
    i.value='https://example.net';i.oninput();
    await root.button(t.next).click();
    await root.button(t.next).click();
    await root.button(t.save).click();
    assert.equal(root.saved.everyone.services.seerr.enabled,true);
    assert.equal(root.saved.services,undefined);
});
test('every manageable setting has a keyboard selection and its category',async()=>{
    const root=await mount();
    await person(root,'Kids');
    const all=catalogue.settings.filter(s=>s.class!=='notManageable');
    for(const side of ['jellyfin','seerr']){
        const expected=all.filter(s=>model.side(s)===side);
        if(side==='seerr')await seerrSide(root);
        else await root.button('Show all '+expected.length+' settings').click();
        const settings=root.querySelector('.settings');
        const row=s=>settings.querySelectorAll('.setting').find(n=>n.dataset.id===s.id);
        // The Seerr side starts with Seerr access.
        assert.equal(settings.querySelectorAll('.setting').length,expected.length+(side==='seerr'?1:0));
        for(const s of expected){
            await row(s).querySelector('.open').click();
            const buttons=radios(row(s),s.label+', '+t.decides);
            assert.ok(buttons.every(b=>!b.disabled&&b.tabIndex!==-1));
            assert.equal(buttons[0].value,'inherit');
            assert.equal(buttons.filter(b=>b.checked).length,1);
            assert.ok(settings.querySelectorAll('h4').some(h=>h.textContent===t.categories[s.category]));
            assert.equal(buttons.some(b=>b.value==='enforced'),s.class!=='defaultOnly');
            assert.doesNotMatch(row(s).textContent,/undefined|\[object Object\]|\{\d\}/);
        }
        assert.doesNotMatch(settings.textContent,/undefined|\[object Object\]/);
    }
});
test('a closed row marks a setting that only some devices have, and the rows follow the app',async()=>{
    const root=await mount();
    await person(root,'Kids');
    const listed=catalogue.settings.filter(s=>s.class!=='notManageable'&&model.side(s)==='jellyfin');
    await root.button('Show all '+listed.length+' settings').click();
    const mark=label=>settingRow(root,label).querySelector('.open').querySelector('.only')?.title;
    assert.equal(mark('Swipe to Seek'),t.tvOnly);
    assert.equal(mark('Cellular Streaming Limit'),t.mobileOnly);
    assert.equal(mark('Theme Music'),undefined);
    const shown=root.querySelector('.free').querySelectorAll('.setting').map(n=>n.dataset.id);
    assert.deepEqual(shown,model.inAppOrder(listed).map(s=>s.id).filter(id=>shown.includes(id)));
    assert.ok(shown.indexOf('playback.skipIntroCredits')<shown.indexOf('playback.skipGraceSeconds'));
});
test('More closes on Escape and outside click, returns focus and cleans up on hide',async()=>{
    const root=await mount();
    const trigger=root.button(t.more),actions=root.querySelector('.actions');
    assert.ok(actions.hidden);
    await trigger.click();
    assert.equal(trigger.attrs['aria-expanded'],'true');
    assert.ok(actions.firstChild.focused);
    const escape=()=>Object.assign(new Event('keydown',{cancelable:true}),{key:'Escape'});
    assert.equal(document.dispatchEvent(escape()),false);
    assert.ok(actions.hidden&&trigger.focused);
    trigger.focused=false;
    await trigger.click();
    document.dispatchEvent(new Event('click'));
    assert.ok(actions.hidden&&trigger.focused);
    assert.equal(trigger.attrs['aria-expanded'],'false');
    await trigger.click();
    root.hide();
    assert.ok(actions.hidden);
    assert.equal(document.dispatchEvent(escape()),true);
});
test('the list says what is special about each person, and stopping leaves only their name',async()=>{
    const root=await mount(true,d=>{
        const rule={mode:'default',value:true};
        d.everyone.settings['home.heroTrailers']=rule;
        d.profiles[0].settings['home.hideSpoilers']={mode:'enforced',value:true};
        d.people['1'].overrides.settings['home.themeMusic']=rule;
        d.people['1'].overrides.services={seerr:{enabled:false}};
    });
    const rows=root.querySelector('.desktop').querySelectorAll('.who').map(n=>n.attrs['aria-label']);
    assert.deepEqual(rows,['Everyone, 1 setting','Kids, Mia','Mia, Kids, 1 setting, Seerr hidden','Robin (you)']);
    await person(root,'Mia');
    assert.deepEqual(root.querySelector('.managed').querySelectorAll('.name').map(n=>n.textContent).slice(0,2),['Theme Music','Hide Spoilers']);
    await root.button('Stop managing Mia').click();
    assert.match(root.querySelector('.heading').text,/Mia chooses all their own settings in JellySee\./);
    assert.equal(root.querySelectorAll('.setting').length,0);
    assert.equal(bar(root),'Mia: Not managed Discard Save');
    await root.button('Manage Mia’s settings').click();
    assert.ok(settingRow(root,'Theme Music'));
});
test('subtitle description, picker and exception sheet explain the file default',async()=>{
    const root=await mount();
    assert.equal(settingRow(root,'Show Subtitles').querySelector('.value').textContent,t.followFile);
    const subtitles=await open(root,'Show Subtitles');
    assert.equal(checked(subtitles,'Show Subtitles, Who decides'),'user');
    assert.match(subtitles.querySelector('.edit').textContent,/app default is “Follows the file”/);
    assert.equal(subtitles.querySelector('.open').attrs['aria-expanded'],'true');
    await root.button(t.lock).click();
    assert.match(root.querySelector('.lock').textContent,/locks at the value shown/);
    assert.match(root.querySelector('.lock').textContent,/Show Subtitles Follows the file/);
    await root.button(t.cancel).click();
    await pick(root,'Show Subtitles','default');
    const picker=root.querySelectorAll('select').find(n=>n.attrs['aria-label']==='Show Subtitles');
    assert.equal(picker.firstChild.textContent,t.followFile);
    assert.equal(picker.firstChild.value,'default');
    assert.match(bar(root),/^Show Subtitles: Follows the file by default For everyone\. This includes you\./);
});
test('load failure shows a notice and retry in a panel and can recover',async()=>{
    const root=await mount(true,(_,api)=>{
        const original=api.document;
        api.document=async()=>{api.document=original;throw {status:403};};
    });
    const card=root.querySelector('.panel');
    assert.equal(card.querySelector('.notice').textContent,t.session);
    await card.button(t.retry).click();
    assert.ok(root.querySelector('.editor'));
});
test('plugin lookup failure still loads server CSS and shows a retry card',async()=>{
    const root=new Element('main'),head=new Element('head');
    root.dataset={title:t.title,error:t.boot,retry:t.retry,reload:t.reloadAction};
    globalThis.document={createElement:tag=>new Element(tag),head,querySelectorAll:()=>[]};
    globalThis.window={ApiClient:{serverId:()=>1,getCurrentUserId:()=>2,getUrl:(path,q)=>'/server/'+path+'?'+new URLSearchParams(q),
        ajax:async()=>{throw {status:403};}}};
    const first=new Element('div'),slow=new Element('div');
    first.className='loading';slow.className='slow';first.append(slow);root.append(first);
    first.cloneNode=()=>first;
    const view={querySelector:()=>root,addEventListener(type,f){this[type]=f;}};
    Settings(view);
    const shown=view.viewshow();
    assert.equal(root.querySelector('.loading'),first);
    assert.equal(slow.button(t.reloadAction).type,'button');
    await shown;
    assert.equal(root.querySelector('.loading'),undefined);
    assert.equal(head.firstChild.href,'/server/web/ConfigurationPage?name=JellySeeSettings-page.css');
    assert.equal(root.querySelector('.panel').querySelector('.notice').textContent,t.boot);
    assert.equal(root.button(t.retry).className,'primary');
});
test('a damaged policy offers Restore in the banner and shows what the backup changes',async()=>{
    const root=await mount(true,(draft,api)=>{
        api.document=api.test=async()=>{throw {status:503,error:'store_unreadable'};};
        api.history=async()=>({saves:[{id:'good',date:0,actor:'Admin'}]});
        api.restore=async(id,tag)=>{assert.equal(id,'good');assert.equal(tag,'*');return draft;};
    });
    const banner=root.querySelector('[role=status]');
    assert.ok(banner.textContent.includes(t.broken));
    assert.ok(!banner.textContent.includes(t.test));
    assert.ok(!root.querySelector('.editor'));
    await banner.button(t.restore).click();
    assert.match(bar(root),/Backup ready to restore Saving replaces all current settings\./);
});
test('a backup that arrives after the admin went on replaces nothing',async()=>{
    let answer;
    const root=await mount(true,(draft,api)=>{
        api.history=async()=>({saves:[{id:'good',date:0,actor:'Admin'}]});
        api.restore=()=>new Promise(resolve=>{answer=()=>resolve(model.empty());});
    });
    await root.button(t.plugin).click();
    const waiting=root.button(t.restore).click();
    await root.button(t.people).click();
    await pick(root,'Hide Spoilers','enforced');
    answer();await waiting;
    assert.doesNotMatch(bar(root),/Backup ready/);
    assert.ok(root.querySelector('.desktop').text.includes('Kids'));
});
test('news that arrives under an open dialog is shown once it is closed',async()=>{
    const row=upToDate=>({'1':[{hash:'a',deviceName:'iPhone',platform:'ios',time:0,notApplied:[],seerr:'none',online:true,upToDate}]});
    let tell;
    const root=await mount(true,(_,api)=>{
        api.devices=async after=>after?new Promise(resolve=>{tell=resolve;}):{version:'1',people:row(false)};
    });
    const settle=async()=>{for(let i=0;i<10;i++)await null;};
    await root.button(t.devices).click();
    const dialog=new Element('dialog');
    root.append(dialog);
    tell({version:'2',people:row(true)});await settle();
    assert.ok(root.text.includes(t.behind));
    dialog.remove();
    // The server repeats what it knows after a quiet 20 seconds.
    tell({version:'2',people:row(true)});await settle();
    assert.ok(!root.text.includes(t.behind));
});
test('unknown device counts survive navigation until Retry succeeds',async()=>{
    let down=true;
    const root=await mount(true,(_,api)=>{
        api.reports=async()=>{
            if(down)throw {status:503,error:'devices_unreadable'};
            return {'1':[{hash:'a',platform:'ios',time:0,notApplied:[],seerr:'none'}]};
        };
    });
    const unknown=()=>{
        assert.doesNotMatch(root.textContent,/(No|[0-9]+) devices? follows? these settings/);
        assert.match(root.textContent,/number of devices following these settings is unknown/i);
    };
    await root.button(t.devices).click();
    unknown();
    await root.button(t.plugin).click();
    unknown();
    down=false;
    await root.button(t.retry).click();
    assert.match(root.textContent,/1 device follows these settings/);
    await root.button(t.devices).click();
});

test('device reports prioritise attention, combine legacy names and keep report dates accessible',async()=>{
    const report={deviceName:'iPad',deviceId:'ipad',platform:'ipados',time:0,hash:'h',upToDate:true,notApplied:[],seerr:'ok'};
    const old={AppName:'JellySee',AppVersion:'4.3',LastUserId:'2',Name:'Old phone'};
    const root=await mount(true,(_,api)=>{
        api.users=async()=>['Mia','Robin','Ava','Lee'].map((Name,i)=>({Id:String(i+1),Name}));
        api.reports=async()=>({'1':[report],'2':[report,{...report,deviceId:'tv',deviceName:'Living room',otherProfiles:'unprotected'}]});
        api.knownDevices=async()=>({Items:[{...old,Id:'ipad',Name:'Ignore'}, {...old,Id:'a'}, {...old,Id:'b'}, {...old,Id:'c',AppVersion:'4.4'}]});
    });
    await root.button(t.devices).click();
    const groups=root.querySelectorAll('.devices');
    assert.deepEqual(groups.map(g=>g.querySelector('h3').textContent),['Robin','Mia']);
    assert.match(groups[0].textContent,/Update JellySee on Old phone \(2\)/);
    assert.doesNotMatch(groups[0].textContent,/Ignore/);
    assert.equal(groups[0].querySelectorAll('p').length,1);
    assert.equal(groups[0].querySelector('.device-row').querySelector('strong').textContent,'Living room');
    assert.equal(groups[0].querySelector('.notice').textContent,t.unprotected);
    assert.equal(root.querySelectorAll('.device-heading').length,1);
    assert.equal(groups[0].lastChild.tag,'p');
    const time=groups[0].querySelector('time');
    assert.equal(time.dateTime,new Date(0).toISOString());
    assert.equal(time.title,new Date(0).toLocaleString());
    assert.ok(time.attrs['aria-label'].includes(time.title));
    assert.match(root.querySelector('.silent').textContent,/Ava and Lee/);
});
test('Everyone lists only the people whose Seerr sign-in needs help',async()=>{
    const root=await mount(true,(d,api)=>{
        d.everyone.services={seerr:{enabled:true,urls:['https://example.net'],urlMode:'default',autoSignIn:'quickConnect'}};
        api.reports=async()=>({
            '1':[{time:1,seerr:'none'},{time:2,seerr:'ok'}],
            '2':[{time:5,seerr:'ok'},{time:3,seerr:'unreachable',deviceName:'Den'},{time:4,seerr:'failed',deviceName:'Kitchen'}]
        });
    });
    await seerrSide(root);
    assert.equal(root.querySelector('.stuck').text,'Needs help signing in Robin Sign-in failed');
    await person(root,'Robin');
    assert.match(settingRow(root,t.seerrAccess).text,/Sign-in failed on Kitchen\. Could not reach Seerr on Den\./);
});
test('the bar says that a change reaches you, and lets you leave yourself out',async()=>{
    const root=await mount(true,d=>{d.everyone.settings['home.hideSpoilers']={mode:'default',value:false};});
    await pick(root,'Hide Spoilers','enforced');
    await set(root,'Hide Spoilers','true');
    assert.equal(bar(root),'Hide Spoilers: On, locked For everyone. This includes you. Leave me out Discard Save');
    await root.querySelector('.bar').button(t.leaveMe).click();
    assert.match(bar(root),/^2 unsaved changes/);
    await root.button(t.seeChanges).click();
    const changes=root.querySelectorAll('.change').map(n=>n.text);
    assert.deepEqual(changes,['Hide Spoilers: On, locked For everyone. Was Off by default. Discard','Robin: Not managed Was Managed. Discard']);
    await root.querySelectorAll('.change')[1].button(t.discard).click();
    assert.match(bar(root),/^Hide Spoilers: On, locked/);
    await root.button(t.save).click();
    assert.deepEqual(root.saved.everyone.settings['home.hideSpoilers'],{mode:'enforced',value:true});
});

test('412 keeps both versions beside the choices and preserves unrelated server edits',async()=>{
    for(const keep of [t.mine,t.theirs]){
        let current;
        const root=await mount(true,(draft,api)=>{
            const save=api.save;
            current=structuredClone(draft);
            api.save=async(doc,tag)=>{
                if(tag==='a'){
                    current.everyone.settings['home.hideSpoilers']={mode:'default',value:false};
                    current.everyone.settings['home.themeMusic']={mode:'default',value:true};
                    api.document=async()=>({...current,etag:'new',configured:true});
                    throw {status:412};
                }
                assert.equal(tag,'new');
                return save(doc);
            };
        });
        await pick(root,'Hide Spoilers','default');
        await set(root,'Hide Spoilers','true');
        await pick(root,'Hero Carousel','default');
        await root.button(t.save).click();
        const versions=root.querySelector('.compare');
        assert.match(versions.firstChild.textContent,/You set On by default Keep mine/);
        assert.match(versions.lastChild.textContent,/They set Off by default Keep theirs/);
        assert.match(root.textContent,/What they changed Theme Music/);
        await root.button(keep).click();
        await root.button(t.save).click();
        assert.equal(root.saved.everyone.settings['home.hideSpoilers'].value,keep===t.mine);
        assert.equal(root.saved.everyone.settings['home.themeMusic'].value,true);
        assert.equal(root.saved.everyone.settings['home.heroCarousel'].mode,'default');
    }
});

test('Preview aligns separate cells by category and keeps personal choices collapsed after managed settings',async()=>{
    const root=await mount(true,(_,api)=>{
        api.preview=async(id,platform)=>{
            assert.equal(id,'1');
            assert.equal(platform,'ios');
            return {managed:true,unlisted:'locked',services:{},settings:{
                'home.hideSpoilers':{mode:'enforced',value:false},
                'playback.autoPlayNext':{mode:'default',value:true},
                'appearance.theme':{mode:'user'}
            },sources:{'home.hideSpoilers':'1','playback.autoPlayNext':'kids'}};
        };
    });
    await person(root,'Mia');
    await root.button('See what Mia gets').click();
    const [managed,free]=root.querySelectorAll('.preview');
    const cells=(group,label)=>group.querySelectorAll('.setting').find(r=>r.firstChild.textContent===label)?.children.map(n=>n.textContent);
    assert.ok(managed.querySelectorAll('h3').some(h=>h.textContent==='Home'));
    assert.ok(managed.querySelectorAll('h3').some(h=>h.textContent==='Playback'));
    assert.deepEqual(cells(managed,'Hide Spoilers'),['Hide Spoilers','Off','Locked']);
    assert.deepEqual(cells(managed,'Auto-Play Next Episode'),['Auto-Play Next Episode','On','Default for Kids']);
    assert.deepEqual(cells(managed,'Theme Music'),['Theme Music','App default by device','Locked']);
    assert.equal(cells(managed,'Appearance'),undefined);
    assert.equal(free.parentElement.tag,'details');
    assert.ok(!free.parentElement.open);
    assert.deepEqual(cells(free,'Appearance'),['Appearance','System','Their choice']);
    assert.equal(cells(free,'Auto Skip Intro & Outro'),undefined);
});

test('Devices and About count only reports with a hash before and after Stop',async()=>{
    const cases=[
        [0,'No devices follow these settings.','No devices are waiting to release settings.'],
        [1,'1 device follows these settings.','1 device still needs to release settings.'],
        [2,'2 devices follow these settings.','2 devices still need to release settings.'],
        [null,t.following.unknown,t.pendingRelease.unknown]
    ];
    for(const [count,following,pending] of cases){
        const root=await mount(true,(draft,api)=>{
            const report={deviceName:'Phone',platform:'ios',time:0,notApplied:[],seerr:'none'};
            api.reports=async()=>{
                if(count===null)throw {status:503};
                return {'1':[report,...Array.from({length:count},(_,i)=>({...report,hash:'a',upToDate:i===0}))]};
            };
            api.release=async(released,tag)=>{
                assert.equal(tag,'a');
                assert.equal(released,true);
                return {...draft,configured:true,released,etag:'b'};
            };
        });
        for(const tab of [t.devices,t.plugin]){
            await root.button(tab).click();
            assert.ok(root.textContent.includes(following),following);
        }
        await root.button(t.stop).click();
        await root.querySelector('dialog').button(t.stop).click();
        for(const tab of [t.devices,t.plugin]){
            await root.button(tab).click();
            assert.ok(root.textContent.includes(pending),pending);
        }
    }
});

test('changes use the same value-first wording for limits and booleans and keep Their choice',async()=>{
    const root=await mount();
    await pick(root,'Streaming Limit','enforced');
    choose(root,'Streaming Limit','8000000');
    await pick(root,'Theme Music','default');
    await root.button(t.seeChanges).click();
    const changes=root.querySelectorAll('.change').map(n=>n.text);
    assert.ok(changes.includes('Streaming Limit: 8 Mbps, locked For everyone. Was Their choice. Discard'));
    assert.ok(changes.includes('Theme Music: On by default For everyone. Was Their choice. Discard'));
});

test('a rule that some people do not get says how many, and one button includes them all',async()=>{
    for(const count of [3,10]){
        const users=Array.from({length:count},(_,i)=>({Id:String(i+1),Name:'Person '+(i+1)}));
        const root=await mount(true,(draft,api)=>{
            api.users=async()=>users;
            draft.everyone.settings['home.hideSpoilers']={mode:'default',value:false};
            for(const u of users)model.person(draft,u.Id).overrides.settings['home.hideSpoilers']={mode:'user'};
        });
        assert.equal(settingRow(root,'Hide Spoilers').querySelector('.different').textContent,'Set separately for '+count+' people');
        await pick(root,'Hide Spoilers','enforced');
        const names=count===3?'Person 1, Person 2, and Person 3':'Person 1, Person 2, and 8 more';
        assert.match(bar(root),new RegExp('^Hide Spoilers: Off, locked For everyone except '+names+'\\.'));
        assert.ok(root.querySelector('.keepers').text.startsWith(names+' have separate settings.'));
        await root.button(t.alsoMany).click();
        assert.match(bar(root),/unsaved changes/);
        await root.button(t.save).click();
        assert.ok(Object.values(root.saved.people).every(p=>!p.overrides.settings['home.hideSpoilers']));
    }
});

test('the people list, its search and the profile menu keep full names and the No profile choice',async()=>{
    const email='christopher.vandenberg@example.org';
    const root=await mount(true,(_,api)=>{
        api.users=async()=>[{Id:'1',Name:'Mia'},{Id:'3',Name:email},{Id:'4',Name:'Ava',Policy:{IsDisabled:true}}];
    });
    const names=()=>root.querySelector('.directory').querySelectorAll('.who-name').map(n=>n.textContent);
    assert.deepEqual(names(),[email,'Mia','Ava']);
    await root.button(t.find).click();
    const search=root.querySelectorAll('input').find(n=>n.attrs['aria-label']===t.search);
    search.value='mi';search.oninput();
    assert.deepEqual(names(),['Mia']);
    search.value='zz';search.oninput();
    assert.match(root.querySelector('.directory').text,/No people found\. Show everyone/);
    await root.button(t.showEveryone).click();
    assert.equal(names().length,3);
    assert.equal(root.querySelector('.new-users').querySelector('select').firstChild.textContent,'No profile');
    await person(root,'Mia');
    assert.equal(root.querySelector('.controls').querySelector('select').firstChild.textContent,'No profile');
    choose(root,t.profile,'');
    assert.equal(bar(root),'Profile: No profile Only for Mia. Discard Save');
    // On a narrow page the name opens the same list.
    await root.querySelector('.pick').click();
    const sheet=root.querySelector('dialog');
    assert.equal(sheet.querySelector('h2').textContent,t.whoTitle);
    await sheet.querySelectorAll('.who').find(n=>n.attrs['aria-label'].startsWith(email)).click();
    assert.equal(root.querySelector('dialog'),undefined);
    assert.equal(root.querySelector('.heading').querySelector('h2').textContent,email);
});

test('details explain the effective rule and the lock sheet marks only admin-set values',async()=>{
    const root=await mount(true,(draft,api)=>{
        draft.everyone.settings['home.hideSpoilers']={mode:'enforced',value:false};
        draft.everyone.settings['home.themeMusic']={mode:'user'};
        api.policy=async()=>({RemoteClientBitrateLimit:0});
    });
    await person(root,'Mia');
    assert.equal(settingRow(root,'Hide Spoilers').querySelector('.state').textContent,'Locked');
    assert.deepEqual(root.querySelector('.managed').querySelectorAll('h3').map(n=>n.textContent),['Same for everyone']);
    const text=(await open(root,'Hide Spoilers')).querySelector('.edit').textContent;
    assert.match(text,/Same as Kids Uses the Kids setting\. Right now: Off, locked\./);
    assert.doesNotMatch(text,/App setting|Since 4\.4|Locked from/);
    await root.button(t.lock).click();
    const lines=root.querySelector('.exceptions').querySelectorAll('.line');
    const valueFor=label=>lines.find(l=>l.querySelector('label').text===label).querySelector('.exception-value').textContent;
    assert.equal(valueFor('Hide Spoilers'),'Set by admin Off');
    assert.equal(valueFor('Theme Music'),'On');
    await root.button(t.cancel).click();
    await root.button(t.permission).click();
    assert.deepEqual(root.querySelector('dialog').querySelectorAll('h2').map(h=>h.textContent),['Jellyfin permissions for Mia']);
    assert.equal(root.querySelector('dialog').querySelector('p').textContent,t.policy);
});

test('an edited row stays in place until it is saved, then joins what is set',async()=>{
    const root=await mount();
    await pick(root,'Theme Music','enforced');
    assert.ok(root.querySelector('.free').textContent.includes('Theme Music'));
    assert.equal(settingRow(root,'Theme Music').querySelector('.state').textContent,'Locked');
    await root.button(t.save).click();
    assert.deepEqual(root.querySelector('.managed').querySelectorAll('.name').map(n=>n.textContent),['Theme Music']);
    assert.ok(!root.querySelector('.free').querySelectorAll('.name').some(n=>n.textContent==='Theme Music'));
});
test('search looks through every setting and clears back to the short list',async()=>{
    const root=await mount();
    const short=root.querySelectorAll('.setting').length;
    const search=root.querySelectorAll('input').find(n=>n.attrs['aria-label']===t.filter);
    search.value='default speed';search.oninput();
    assert.ok(settingRow(root,'Default Speed'));
    search.value='';search.oninput();
    assert.equal(root.querySelectorAll('.setting').length,short);
    search.value='zzzz';search.oninput();
    assert.match(root.querySelector('.settings').textContent,/No settings found/);
});
test('taking back a change keeps an explicit free choice, so a wider lock-all cannot slip in',async()=>{
    const root=await mount(true,d=>{
        d.everyone.settings['home.hideSpoilers']={mode:'user'};
        d.profiles[0].unlisted='locked';
    });
    await pick(root,'Hide Spoilers','default');
    await pick(root,'Hide Spoilers','user');
    assert.ok(!root.querySelector('.bar'));
    await pick(root,'Theme Music','default');
    await pick(root,'Theme Music','user');
    assert.ok(!root.querySelector('.bar'));
});
test('a person’s first own style leaves everyone’s style alone',async()=>{
    const root=await mount(true,d=>{d.everyone.settings['subtitles.style']={mode:'default',value:{size:'small'}};});
    await person(root,'Mia');
    const label=catalogue.settings.find(s=>s.id==='subtitles.style').label;
    await pick(root,label,'default');
    choose(root,label+', Text size','large');
    await root.button(t.save).click();
    assert.equal(root.saved.everyone.settings['subtitles.style'].value.size,'small');
    assert.equal(root.saved.people['1'].overrides.settings['subtitles.style'].value.size,'large');
});
test('lock-all reads as locked here, can be edited, and counts every lock',async()=>{
    const root=await mount(true,d=>{model.person(d,'1').overrides.unlisted='locked';});
    await person(root,'Mia');
    const row=await open(root,'Theme Music');
    assert.equal(row.querySelector('.state').textContent,'Locked');
    assert.equal(checked(root,'Theme Music, Who decides'),'enforced');
    assert.ok(!radios(root,'Theme Music, Who decides').some(n=>n.value==='inherit'));
    const managed=root.querySelector('.managed'),count=()=>root.querySelector('.managed').querySelectorAll('.setting').length;
    const listed=count(),more=managed.querySelectorAll('button').find(b=>/more settings are locked/.test(b.textContent));
    await more.click();
    assert.equal(count(),listed+parseInt(more.textContent));
    await set(root,'Theme Music','false');
    await root.button(t.save).click();
    assert.deepEqual(root.saved.people['1'].overrides.settings['home.themeMusic'],{mode:'enforced',value:false});
});
test('a profile assigned in the draft shows its rules as set',async()=>{
    const root=await mount(true,d=>{d.profiles.push({id:'teens',name:'Teens',settings:{'home.themeMusic':{mode:'enforced',value:false}}});});
    await person(root,'Mia');
    choose(root,t.profile,'teens');
    assert.ok(root.querySelector('.managed').textContent.includes('Theme Music'));
});
test('saving refuses a number out of range even when its row is no longer shown',async()=>{
    const s=catalogue.settings.find(x=>x.unit==='Mbps'&&x.max&&!x.cases?.length&&x.class==='manageable');
    const root=await mount(true,d=>{d.everyone.settings[s.id]={mode:'default',value:s.max+1};});
    await pick(root,'Theme Music','default');
    await root.button(t.save).click();
    assert.equal(root.saved,undefined);
    assert.equal(settingRow(root,s.label).querySelector('.open').attrs['aria-expanded'],'true');
});

test('headings say where a rule comes from, and an edited row says it in full until saved',async()=>{
    const root=await mount(true,d=>{
        d.everyone.settings['home.hideSpoilers']={mode:'enforced',value:false};
        d.profiles[0].settings['playback.autoPlayNext']={mode:'default',value:true};
        d.people['1'].overrides.settings['home.themeMusic']={mode:'enforced',value:false};
    });
    await person(root,'Mia');
    const headings=()=>root.querySelector('.managed').querySelectorAll('h3').map(n=>n.textContent);
    const state=label=>settingRow(root,label).querySelector('.state').textContent;
    assert.deepEqual(headings(),['Only for Mia','From the Kids profile','Same for everyone']);
    assert.deepEqual(['Theme Music','Auto-Play Next Episode','Hide Spoilers'].map(state),['Locked','Default','Locked']);
    await pick(root,'Hide Spoilers','default');
    assert.equal(state('Hide Spoilers'),'Default for Mia');
    await pick(root,'Hide Spoilers','inherit');
    assert.equal(state('Hide Spoilers'),'Locked');
    await pick(root,'Theme Music','inherit');
    assert.ok(!settingRow(root,'Theme Music').querySelector('.state'));
});
test('on a touch screen a redraw never focuses a menu or field, because iOS would open it',async()=>{
    for(const touch of [true,false]){
        const root=await mount();
        window.matchMedia=()=>({matches:touch});
        const find=()=>root.querySelectorAll('select').find(n=>n.attrs['aria-label']===t.profile);
        await person(root,'Mia');
        Element.prototype.getClientRects=()=>[1];
        const before=find();
        Object.assign(before,{tagName:'SELECT',value:'',closest:()=>null});
        document.activeElement=before;
        const make=document.createElement;
        document.createElement=tag=>Object.assign(make(tag),{tagName:tag.toUpperCase()});
        before.onchange();
        assert.equal(!!find().focused,!touch);
        assert.equal(!!root.querySelector('.heading').querySelector('h2').focused,touch);
        delete Element.prototype.getClientRects;
    }
});

test('loading keeps the page layout, and saving keeps the page in place',async()=>{
    let finish;
    const root=await mount(true,(draft,api)=>{const save=api.save;api.save=(...a)=>new Promise(r=>{finish=()=>r(save?.(...a)??{...draft,etag:'2',configured:true});});});
    await person(root,'Mia');
    await pick(root,'Theme Music','default');
    const saving=root.button(t.save).click();
    await new Promise(r=>setTimeout(r));
    assert.ok(settingRow(root,'Theme Music'));
    assert.equal(bar(root),t.saving+' '+t.save);
    assert.ok(root.children.filter(n=>n.className!=='bar').every(n=>n.inert));
    finish();await saving;
    assert.match(bar(root),/^Saved /);
    assert.ok(root.children.every(n=>!n.inert));
    const page=readFileSync(new URL('../Jellyfin.Plugin.JellySeeSettings/Configuration/page.html',import.meta.url),'utf8');
    for(const word of [t.title,t.loading,t.people,t.devices,t.plugin,t.fallback])assert.ok(page.includes(word),word);
});

test('setting up Seerr without an address asks for one in plain words and keeps Save',async()=>{
    const root=await mount(true,d=>{model.person(d,'1').overrides.services={seerr:{enabled:false}};});
    await person(root,'Mia');
    await seerrSide(root);
    await pick(root,t.seerrAccess,'provide',t.seerrAccess);
    assert.match(bar(root),/^Seerr: Set up Only for Mia\./);
    await root.button(t.save).click();
    assert.equal(root.saved,undefined);
    assert.equal(bar(root),t.cantSave+' '+t.urlNeeded+' Discard Save');
    const address=root.querySelectorAll('input').find(n=>n.type==='url');
    address.value='example.net';address.oninput();
    await root.button(t.save).click();
    assert.equal(bar(root),t.cantSave+' '+t.url+' Discard Save');
});
test('renaming a profile keeps a member who is not managed, and Enter confirms',async()=>{
    const root=await mount(true,d=>{model.person(d,'1').managed=false;});
    await person(root,'Kids');
    await root.button(t.editProfile).click();
    const dialog=root.querySelector('dialog'),field=dialog.querySelector('input');
    assert.match(dialog.querySelector('.choices').text,/Mia Not managed/);
    field.setCustomValidity=()=>{};field.reportValidity=()=>true;
    field.value='Children';
    const enter=new Event('keydown');enter.key='Enter';
    field.dispatchEvent(enter);
    await new Promise(r=>setTimeout(r));
    assert.equal(root.saved.profiles[0].name,'Children');
    assert.deepEqual([root.saved.people['1'].profileId,root.saved.people['1'].managed],['kids',false]);
});
test('a profile made from one person never takes the locks of the others who join it',async()=>{
    const root=await mount(true,d=>{
        model.person(d,'1').overrides.settings['home.hideSpoilers']={mode:'default',value:true};
        model.person(d,'2').overrides.settings['home.hideSpoilers']={mode:'enforced',value:true};
    });
    await person(root,'Mia');
    await root.button(t.toProfile).click();
    const dialog=root.querySelector('dialog'),field=dialog.querySelector('input');
    field.setCustomValidity=()=>{};field.reportValidity=()=>true;field.value='Teens';
    const robin=dialog.querySelectorAll('input').filter(n=>n.type==='checkbox').find(n=>n.parentElement.text.startsWith('Robin'));
    robin.checked=true;robin.onchange();
    await dialog.button(t.create).click();
    assert.deepEqual(root.saved.people['2'].overrides.settings['home.hideSpoilers'],{mode:'enforced',value:true});
    assert.equal(root.saved.people['1'].overrides.settings['home.hideSpoilers'],undefined);
    assert.deepEqual(['1','2'].map(id=>root.saved.people[id].profileId),['teens','teens']);
});
test('discarding stays with the person, and leaves no record that would keep them out of a later profile',async()=>{
    const root=await mount();
    await person(root,'Robin');
    await pick(root,'Theme Music','enforced');
    await pick(root,'Hide Spoilers','enforced');
    await root.button(t.discardAll).click();
    assert.match(root.querySelector('.heading').querySelector('h2').textContent,/Robin/);
    await pick(root,'Theme Music','enforced');
    await person(root,'Everyone');
    await pick(root,'Hide Spoilers','enforced');
    await root.button(t.seeChanges).click();
    await root.querySelectorAll('.change').find(n=>/Theme Music/.test(n.text)).querySelector('button').click();
    await root.button(t.save).click();
    assert.equal(root.saved.people['2'],undefined);
});
test('a save that lands after leaving the page is a save, not an unsaved change',async()=>{
    let land;
    const root=await mount(true,(_,api)=>{
        const save=api.save;
        api.save=async(...x)=>{await new Promise(r=>land=r);return save(...x);};
    });
    await pick(root,'Hide Spoilers','enforced');
    const saving=root.button(t.save).click();
    root.hide();
    await root.show();
    assert.match(bar(root),/Saving/);
    land();
    await saving;
    assert.doesNotMatch(root.text,new RegExp(t.earlier));
    assert.match(bar(root),/^Saved /);
    assert.ok(root.querySelector('.tabs').children.every(n=>!n.inert));
});
test('leaving and coming back never leaves a second question open, and a lost session is said',async()=>{
    let asked=0,answer;
    const root=await mount(true,(_,api)=>{
        api.devices=after=>after===undefined?Promise.resolve({version:'1',people:{}}):new Promise((_,no)=>{asked++;answer=no;});
    });
    for(let i=0;i<5;i++){root.hide();await root.show();}
    assert.equal(asked,1);
    answer({status:401});
    await new Promise(r=>setTimeout(r));
    assert.ok(root.text.includes(t.session));
});
test('importing after Start over ends on the settings with Undo, and setup lists no change nobody made',async()=>{
    const root=await mount();
    await root.button(t.plugin).click();
    await root.button(t.restart).click();
    await root.querySelectorAll('button').find(b=>b.text===t.plain).click();
    assert.doesNotMatch(root.text,/Other settings/);
    const file=JSON.stringify({...model.empty(),everyone:{services:{},settings:{'home.hideSpoilers':{mode:'enforced',value:true}}}});
    await root.button(t.noSeerr).click();
    await root.button(t.edit).click();
    await root.button(t.plugin).click();
    const field=root.querySelectorAll('input').find(n=>n.type==='file');
    field.files=[{text:async()=>file}];
    await field.onchange();
    await root.button(t.save).click();
    assert.ok(root.querySelector('.tabs'));
    assert.match(bar(root),/Undo$/);
});
test('hidden Seerr settings show only when asked for, and Show all does not count as asking',async()=>{
    const root=await mount(true,d=>{d.everyone.services={seerr:{enabled:false,urls:['https://example.net'],urlMode:'default',autoSignIn:'off'}};});
    await root.querySelectorAll('button').find(b=>/^Show all \d+ settings$/.test(b.text)).click();
    await seerrSide(root);
    assert.ok(root.button(t.showAnyway));
    await root.button(t.showAnyway).click();
    assert.equal(root.querySelectorAll('button').find(b=>b.text===t.showAnyway),undefined);
});
test('the Saved message leaves by itself, but not from under a pointer, and says when it is on the device',async ctx=>{
    ctx.mock.timers.enable({apis:['setTimeout','Date']});
    const root=await mount();
    await person(root,'Mia');
    await pick(root,'Theme Music','enforced');
    await root.button(t.save).click();
    assert.match(bar(root),/^Saved .* Undo$/);
    assert.equal(root.querySelector('.bar').querySelectorAll('button').length,1);
    ctx.mock.timers.tick(5000);
    root.querySelector('.bar').onpointerenter();
    ctx.mock.timers.tick(60000);
    assert.match(bar(root),/^Saved/);
    root.querySelector('.bar').onpointerleave();
    ctx.mock.timers.tick(3000);
    assert.equal(bar(root),undefined);
});
test('Up Next is one row once it is merged on Apple TV, and named beside the row that places it otherwise',async()=>{
    const rows=['upcoming','nextUp','myMedia','continueWatching'];
    const open=async merged=>{
        leave?.();
        const root=await mount(true,d=>{
            d.everyone.settings['home.layout']={mode:'enforced',value:{v:1,rows}};
            if(merged)d.everyone.settings['home.mergedUpNext']={mode:'default',value:true};
        });
        await openRow(root,'Home Layout');
        await root.querySelectorAll('button').find(b=>b.attrs['aria-label']===fmtRows('Home Layout')).click();
        const d=root.querySelector('dialog'),nameOf=n=>n.querySelector('label').querySelector('span').nodes[0],items=()=>d.querySelectorAll('li').map(n=>[nameOf(n),n.querySelector('small').textContent]);
        return {root,d,items,tick:(name,on)=>{const box=d.querySelectorAll('li').find(n=>nameOf(n)===name).querySelector('input');box.checked=on;box.onchange();}};
    };
    const saved=async({root,d})=>{await d.button(t.done).click();await root.button(t.save).click();return root.saved.everyone.settings['home.layout'].value.rows;};
    const one=await open(true);
    assert.deepEqual(one.items().slice(0,3).map(i=>i[0]),['Upcoming','My Media',t.upNext]);
    assert.ok(!one.items().some(([name])=>['Continue Watching','Next Up'].includes(name)));
    one.tick('Upcoming',false);
    assert.deepEqual(await saved(one),['myMedia','continueWatching','nextUp']);
    const two=await open(false),notes=()=>Object.fromEntries(two.items().filter(i=>i[1]));
    assert.deepEqual(notes(),{'Next Up':t.upNextMobile,'Continue Watching':t.upNextTV});
    two.tick('Next Up',false);
    assert.deepEqual(notes(),{'Next Up':t.upNextTV,'Continue Watching':t.upNextMobile});
    assert.deepEqual(await saved(two),['upcoming','myMedia','continueWatching']);
});
test('rows are put in order and hidden in place, and only the shown ones are kept',async()=>{
    const root=await mount();
    await person(root,'Mia');
    await pick(root,'Home Layout','enforced');
    const edit=async()=>{await root.querySelectorAll('button').find(b=>b.attrs['aria-label']===fmtRows('Home Layout')).click();return root.querySelector('dialog');};
    const nameOf=n=>n.querySelector('label').querySelector('span').nodes[0],names=d=>d.querySelectorAll('li').map(nameOf);
    let d=await edit();
    const before=names(d),row=name=>d.querySelectorAll('li').find(n=>nameOf(n)===name);
    const grip=name=>row(name).querySelector('.grip'),key=(name,k)=>grip(name).onkeydown({key:k,preventDefault(){}});
    // The arrows belong to one row at a time.
    assert.equal(d.querySelectorAll('.steps').filter(n=>!n.hidden).length,0);
    await grip(before[1]).click();await grip(before[2]).click();
    assert.equal(d.querySelectorAll('.steps').filter(n=>!n.hidden).length,1);
    await row(before[2]).querySelector('.steps').querySelectorAll('button')[0].click();
    key(before[3],'Home');key(before[0],'End');key(before[0],'ArrowDown');
    const after=[before[3],before[2],before[1],...before.slice(4),before[0]];
    assert.deepEqual(names(d),after);
    assert.equal(d.querySelector('.unseen').textContent,`${before[0]}, ${before.length} of ${before.length}`);
    assert.equal(row(after[0]).querySelector('.steps').querySelectorAll('button')[0].disabled,true);
    // Hiding a row leaves it where it is.
    const box=row(after[1]).querySelector('input');
    box.checked=false;box.onchange();
    assert.deepEqual(names(d),after);
    await d.button(t.done).click();
    const label=v=>catalogue.settings.find(s=>s.id==='home.layout').cases.find(c=>c.value===v).label;
    await root.button(t.save).click();
    assert.deepEqual(root.saved.people['1'].overrides.settings['home.layout'].value.rows.map(label),after.filter((_,i)=>i!==1));
});
