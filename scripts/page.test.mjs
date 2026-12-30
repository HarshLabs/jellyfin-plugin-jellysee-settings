import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import * as m from '../Jellyfin.Plugin.JellySeeSettings/Configuration/model.js';
import {connect} from '../Jellyfin.Plugin.JellySeeSettings/Configuration/api.js';
import t from '../Jellyfin.Plugin.JellySeeSettings/Configuration/strings.js';
import {matrix} from '../Jellyfin.Plugin.JellySeeSettings/Configuration/qr.js';
import {parts} from '../Jellyfin.Plugin.JellySeeSettings/Configuration/entry.js';

const path='Jellyfin.Plugin.JellySeeSettings/Configuration/';
const s={id:'a.b',type:'bool',class:'manageable',appDefault:{ios:false}};
const rule={mode:'enforced',value:true};
test('what floats over the page has the paper color under its tint, which is see-through on Jellyfin 12',()=>{
    const css=readFileSync(path+'page.css','utf8');
    for(const name of ['.jsset .bar[data-saved] {','.jsset .order [data-held] {']){
        const from=css.indexOf(name);
        assert.ok(from>=0,name);
        assert.match(css.slice(from,css.indexOf('}',from)),/background:linear-gradient\(var\(--(float|hover)\),var\(--\1\)\),var\(--paper\)/,name);
    }
});
test('narrowest wins, explicit user frees, no-record inherits, removal detaches',()=>{
    const doc=m.empty();
    doc.everyone.settings[s.id]=rule;
    doc.profiles.push({id:'kids',settings:{[s.id]:{mode:'default',value:false}}});
    doc.newUserProfileId='kids';
    assert.equal(m.effective(doc,'u:1',s).mode,'default');
    m.person(doc,'1').overrides.settings[s.id]={mode:'user'};
    assert.equal(m.effective(doc,'u:1',s).mode,'user');
    assert.equal(m.exceptions(doc,[{Id:'1'}],'*',s.id,[s]).length,1);
    m.applyAll(doc,[{Id:'1'}],'*',s.id,[s]);
    assert.deepEqual(m.effective(doc,'u:1',s),rule);
    m.dropProfile(doc,'kids');
    assert.equal(doc.newUserProfileId,undefined);
    assert.equal(doc.people['1'].profileId,undefined);
    assert.equal(m.slug('Kids',[{id:'kids'}]),'kids-2');
});
test('lock-all includes device settings, skips ceilings and protected classes',()=>{
    const items=[{...s,deviceScoped:true},{...s,id:'c',ceiling:true},{...s,id:'x',class:'defaultOnly'},
        {...s,id:'y',class:'offOnly',appDefault:{ios:true}},{...s,id:'z',class:'notManageable'}];
    const doc=m.empty();
    const rows=m.lockRows(doc.everyone,items);
    assert.deepEqual(rows.map(r=>r.can),[true,false,false,false,false]);
    m.lock(doc.everyone,rows);
    assert.equal(m.effective(doc,'*',s).mode,'enforced');
    rows[0].keep=true;
    m.lock(doc.everyone,rows);
    assert.equal(m.effective(doc,'*',s).mode,'user');
    assert.deepEqual(m.modes(items[3]),['user','enforced']);
    assert.deepEqual(m.modes(items[4]),[]);
});
test('rebase keeps unrelated entries, flags conflicts including dotted ids',()=>{
    const base=m.empty(); base.extra={unknown:'keep'};
    const theirs=structuredClone(base),mine=structuredClone(base);
    mine.everyone.settings[s.id]=rule;
    theirs.everyone.settings.c=rule;
    assert.equal(m.diff(base,structuredClone(base)).length,0);
    assert.equal(m.rebase(base,mine,theirs).doc.everyone.settings.c.mode,'enforced');
    theirs.everyone.settings[s.id]={mode:'user'};
    const {conflicts,doc}=m.rebase(base,mine,theirs);
    assert.equal(conflicts.length,1);
    m.assign(doc,conflicts[0]);
    assert.deepEqual(doc.everyone.settings[s.id],rule);
    assert.deepEqual(doc.extra,base.extra);
});
test('copy and import drop one-time tokens, released and unknown people',()=>{
    const doc=m.empty();doc.released=true;
    doc.everyone.settings[s.id]={mode:'default',value:true,reapply:m.token()};
    doc.everyone.settings.future=rule;
    m.person(doc,'missing');
    assert.match(doc.everyone.settings[s.id].reapply,/^[a-f0-9]{6,32}$/);
    const result=m.imported(JSON.stringify(doc),[s],[]);
    assert.deepEqual(result.dropped,['missing','future']);
    assert.equal(result.doc.released,false);
    assert.equal(result.doc.everyone.settings[s.id].reapply,undefined);
    for(const text of ['[]','{',JSON.stringify({...doc,format:2}),' '.repeat(1048577)])
        assert.throws(()=>m.imported(text,[s],[]));
});
test('writes use tag, preserve status and error details, and reject stale sessions',async()=>{
    let active=true;
    const client={getUrl:path=>path,ajax:async req=>{
        if(req.type==='GET')return {};
        assert.equal(req.headers['If-Match'],'"old"');
        throw {status:412,json:async()=>({changed:['x']})};
    }};
    const api=connect(client,()=>active);
    await assert.rejects(api.save({},'old'),{status:412,changed:['x']});
    await assert.rejects(api.document(),{error:'tag'});
    active=false;
    await assert.rejects(api.users(),{status:401});
});
test('Jellyfin policy read fresh, only three supported fields, verified read-back',async()=>{
    let policy={IsAdministrator:true,EnableVideoPlaybackTranscoding:true,RemoteClientBitrateLimit:0};
    const calls=[];
    const api=connect({getUrl:path=>path,ajax:async req=>{
        calls.push(req.type);
        if(req.type==='POST')policy=JSON.parse(req.data);
        return {Policy:{...policy}};
    }},()=>true);
    await api.setPolicy('id',{IsAdministrator:false,EnableVideoPlaybackTranscoding:false});
    assert.deepEqual(calls,['GET','POST','GET']);
    assert.deepEqual(policy,{IsAdministrator:true,EnableVideoPlaybackTranscoding:false,RemoteClientBitrateLimit:0});
});
test('page has no HTML sinks, credential access, external fetches or browser storage',()=>{
    for(const file of readdirSync(path)){
        // The SVG namespace is a name, never an address the page loads.
        const source=readFileSync(path+file,'utf8').replace('http://www.w3.org/2000/svg','');
        assert.doesNotMatch(source,/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|localStorage|sessionStorage|indexedDB|document\.cookie|accessToken\(|https?:\/\/|Sessions\/Logout/);
        if(file==='app.js'||parts.includes(file.slice(0,-3)))for(const [,key] of source.matchAll(/\bt\.(\w+)/g))assert.ok(t[key],key);
    }
});
test('every script is loaded by entry.js, and every shared value is declared in app.js',()=>{
    const loaded=['entry','app','model','api','strings','qr',...parts].map(name=>name+'.js').sort();
    assert.deepEqual(readdirSync(path).filter(file=>file.endsWith('.js')).sort(),loaded);
    const source=file=>readFileSync(path+file,'utf8').replace(/^\s*\/\/.*$/gm,'');
    const state=source('app.js').match(/const page=\{([\s\S]*?)\n    \};/)[1];
    const declared=new Set([...state.matchAll(/(?:^|,)\s*(\w+):/gm)].map(([,key])=>key));
    for(const file of ['app.js',...parts.map(name=>name+'.js')])for(const [,key] of source(file).matchAll(/\bpage\.(\w+)/g))assert.ok(declared.has(key),file+' page.'+key);
});
test('local QR encodes byte data with a quiet zone supplied by canvas',()=>{
    const a=matrix('https://example.net');
    assert.equal(a.length,37);
    assert.ok(a.flat().every(x=>x!=null));
    assert.notDeepEqual(a,matrix('https://example.com'));
    assert.equal(matrix('x'.repeat(107)),null);
});
test('lock-all keeps an inherited value when promoting a default, and honors explicit exceptions',()=>{
    const doc=m.empty();
    doc.everyone.settings[s.id]={mode:'default',value:true};
    const layer=m.person(doc,'1').overrides;
    m.lock(layer,m.lockRows(layer,[s],m.layers(doc,'u:1')));
    assert.deepEqual(m.effective(doc,'u:1',s),rule);
});
test('concurrent first edits to separate personal keys merge without a conflict',()=>{
    const a=m.empty(),b=m.empty();
    m.person(a,'1').overrides.settings.a=rule;
    m.person(b,'1').overrides.settings.b=rule;
    const result=m.rebase(m.empty(),a,b);
    assert.deepEqual(result.conflicts,[]);
    assert.deepEqual(result.doc.people['1'].overrides.settings,{a:rule,b:rule});
});
test('profile creation and removal survive a concurrent server change',()=>{
    const doc=m.empty(),mine=m.empty();
    mine.profiles.push({id:'x',name:'X',settings:{}});
    const merged=m.rebase(doc,mine,doc);
    assert.deepEqual(merged.doc.profiles,mine.profiles);
    assert.deepEqual(m.rebase(mine,doc,mine).doc.profiles,[]);
});

const catalogue=JSON.parse(readFileSync(path+'../Catalogue.json','utf8')).settings;
const item=id=>catalogue.find(s=>s.id===id);
test('catalogue values and menu labels use app units',()=>{
    for(const [id,value,label] of [
        ['audiobooks.defaultSpeed',100,'1x'],['audiobooks.defaultSpeed',125,'1.25x'],
        ['playback.quality.wifi',8000000,'8 Mbps'],['photos.slideshowInterval',15,'15 seconds'],
        ['audiobooks.skipBack',15,'15 seconds'],['playback.audioLanguage','original','Original Language']
    ]){
        assert.equal(m.display(item(id),value,t),label);
        assert.equal(m.options(item(id),t).find(x=>x.value===value)?.label,label);
    }
    assert.equal(m.display(item('home.layout'),{rows:['continueWatching','nextUp']},t),'Continue Watching, Next Up');
    assert.equal(m.display(item('playback.quality.wifi'),8300000,t),'8.3 Mbps');
    assert.equal(m.display(item('subtitles.style'),{opacity:75},t),'Opacity 75%');
    assert.equal(m.bits(8),8000000);
    for(const value of [0,720000,8345678,2147483647])assert.equal(m.bits(m.mbps(value)),value);
    for(const s of catalogue.filter(x=>x.class!=='notManageable')){
        assert.ok(t.categories[s.category]);
        if(s.type==='object'&&!s.cases)assert.ok(t.fields[s.id]);
        if(s.unit==='bps')assert.ok(s.cases?.length);
    }
});
test('settings come in the order of the app, and a new one still has a place',()=>{
    const listed=catalogue.filter(s=>s.class!=='notManageable'),ordered=m.inAppOrder(listed);
    assert.deepEqual(listed.filter(s=>!m.placed(s.id)).map(s=>s.id),[],'Give a new setting its place in appOrder');
    assert.equal(ordered.length,listed.length);
    const headings=[...m.groups(ordered).keys()];
    assert.deepEqual(headings.slice(0,5),['playback','audio','subtitles','quality','transcoding']);
    assert.equal(new Set(headings).size,headings.length);
    const extra={id:'home.new',category:'home',appliesOn:['tvos']};
    const home=m.inAppOrder([...listed,extra]).filter(s=>s.category==='home');
    assert.equal(home[0].id,'home.layout');
    assert.equal(home.at(-1),extra);
    assert.deepEqual([['tvos'],['ios','ipados'],['ios','ipados','tvos'],[],undefined].map(appliesOn=>m.onlyOn({appliesOn})),['tv','mobile','','','']);
});
test('common settings, search and sources distinguish inherited and personal settings',()=>{
    const doc=m.empty(),r='u:1';
    doc.everyone.settings['home.hideSpoilers']=rule;
    const common=m.featured(m.inAppOrder(catalogue));
    const spoilers=common.find(s=>s.id==='home.hideSpoilers');
    assert.deepEqual(m.freeChoices(catalogue,doc,r),['Auto-Play Next Episode','Streaming Limit','Show Subtitles']);
    assert.equal(m.source(doc,r,spoilers),doc.everyone);
    m.person(doc,'1').overrides.settings[spoilers.id]={mode:'user'};
    assert.equal(m.source(doc,r,spoilers),doc.people['1'].overrides);
    assert.ok(m.filtered(catalogue,'default speed').length);
    assert.ok(m.filtered(catalogue).every(s=>s.class!=='notManageable'));
});
test('Seerr inherits a complete block and migrates earlier format 1 exports',()=>{
    const source=m.empty();
    source.services={seerr:{urls:['https://example.net'],urlMode:'default'}};
    const doc=m.clean(source);
    assert.equal(doc.services,undefined);
    assert.equal(doc.everyone.services.seerr.enabled,true);
    doc.profiles.push({id:'kids',name:'Kids',settings:{},services:{seerr:{enabled:false}}});
    m.person(doc,'1').profileId='kids';
    assert.deepEqual(m.serviceFor(doc,'u:1'),{enabled:false});
    const own={enabled:true,urls:['https://home.example.net'],urlMode:'enforced',autoSignIn:'quickConnect'};
    doc.people['1'].overrides.services={seerr:own};
    assert.deepEqual(m.serviceFor(doc,'u:1'),own);
    assert.equal(m.serviceFor(doc,'u:2'),doc.everyone.services.seerr);
    const result=m.imported(JSON.stringify(doc),catalogue,[{Id:'1'}]);
    assert.deepEqual(result.doc,doc);
    assert.equal(m.validUrls(own.urls),true);
    for(const urls of [[],['file:///secret'],['https://x?p=1'],['https://u:p@x']])assert.equal(m.validUrls(urls),false);
});
test('dashboard theme, floating actions and centered lock rows use the external stylesheet',()=>{
    const css=readFileSync(path+'page.css','utf8');
    assert.doesNotMatch(css,/prefers-color-scheme|@import|url\(/i);
    assert.match(css,/html:is\(\[data-theme="light"\],\[data-theme="appletv"\]\) .jsset\s*\{[^}]*color-scheme:light/);
    assert.match(css,/\.actions\s*\{[^}]*position:absolute/);
    assert.match(css,/\.exceptions \.line\s*\{[^}]*align-items:center/);
    assert.doesNotMatch(readFileSync(path+'page.html','utf8'),/<(?:script|style)\b|\s(?:on\w+|style)\s*=/i);
});
test('deletion versus edits is one complete profile choice in either direction',()=>{
    const base=m.empty();
    base.profiles.push({id:'kids',name:'Kids',settings:{old:rule},unlisted:'locked'});
    const edited=structuredClone(base),removed=m.empty();
    delete edited.profiles[0].settings.old;
    edited.profiles[0].settings[s.id]=rule;
    for(const [mine,theirs] of [[edited,removed],[removed,edited]]){
        const {doc,conflicts}=m.rebase(base,mine,theirs);
        assert.equal(conflicts.length,1);
        assert.deepEqual(conflicts[0].path,['profile','kids']);
        assert.deepEqual(conflicts[0].theirs,theirs.profiles[0]);
        assert.deepEqual(doc,theirs);
        m.assign(doc,conflicts[0]);
        assert.deepEqual(doc,mine);
    }
});
test('a save reaches only the people whose result changes',()=>{
    const before=m.empty(),users=[{Id:'1'},{Id:'2'},{Id:'3'}],ids=doc=>m.reached(before,doc,users,[s]).map(u=>u.Id);
    before.everyone.settings[s.id]=rule;
    m.person(before,'3').managed=false;
    assert.deepEqual(ids(structuredClone(before)),[]);
    let doc=structuredClone(before);
    m.person(doc,'2').overrides.settings[s.id]={mode:'user'};
    assert.deepEqual(ids(doc),['2']);
    doc=structuredClone(before);
    doc.everyone.services={seerr:{enabled:true,urls:['http://seerr']}};
    assert.deepEqual(ids(doc),['1','2']);
    doc=structuredClone(before);
    doc.people['3'].managed=true;
    assert.deepEqual(ids(doc),['3']);
});

test('dashboard fallbacks maintain text, edge and focus contrast in both themes',()=>{
    const css=readFileSync(path+'page.css','utf8');
    const themes=[...css.matchAll(/\.jsset\s*\{([^}]*--canvas:[^}]+)\}/g)];
    assert.equal(themes.length,2);
    for(const [,body] of themes){
        const colors=Object.fromEntries([...body.matchAll(/--([\w-]+):(?:var\([^,]+,)?#([a-f0-9]+)/g)].map(([,role,hex])=>{
            const rgb=hex.length===3?[...hex].map(c=>c+c):hex.match(/../g);
            const [r,g,b]=rgb.map(c=>parseInt(c,16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
            return [role,0.2126*r+0.7152*g+0.0722*b];
        }));
        function contrast(text,background,minimum=4.5){
            const a=colors[text],b=colors[background];
            assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=minimum,text+' on '+background);
        }
        for(const bg of ['canvas','paper','hover']){
            for(const role of ['ink','secondary','accent','danger'])contrast(role,bg);
            contrast('edge',bg,3);
        }
        contrast('accent','selected');
        contrast('secondary','selected');
        contrast('on-accent','accent');
        contrast('warning','notice');
    }
});
test('a deleted profile leaves no assignment behind that the server would refuse',()=>{
    const base=m.empty(),theirs=m.empty();
    base.profiles.push({id:'kids',name:'Kids',settings:{}});
    const mine=structuredClone(base);
    m.person(mine,'1').profileId='kids';mine.newUserProfileId='kids';
    const {doc,conflicts}=m.rebase(base,mine,theirs);
    assert.deepEqual(conflicts,[]);
    assert.equal(doc.people['1'].profileId,undefined);
    assert.equal(doc.newUserProfileId,undefined);
});

test('a rule for everyone names the people it does not reach, for Seerr too',()=>{
    const doc=m.empty(),users=['1','2','3','4'].map(Id=>({Id}));
    const own={enabled:true,urls:['https://a.example'],urlMode:'default',autoSignIn:'off'};
    doc.everyone.services.seerr={...own,enabled:false};
    m.person(doc,'1').overrides.services={seerr:own};
    m.person(doc,'2').overrides.services={seerr:{enabled:false}};
    Object.assign(m.person(doc,'3'),{managed:false,overrides:{settings:{},services:{seerr:own}}});
    const names=(ref,id)=>m.exceptions(doc,users,ref,id,[s]).map(u=>u.Id);
    // 2 already has the same result and 3 is not managed, so only 1 keeps something else.
    assert.deepEqual(names('*','seerr'),['1']);
    m.applyAll(doc,[{Id:'1'}],'*','seerr',[s]);
    assert.deepEqual(names('*','seerr'),[]);
    assert.equal(m.serviceFor(doc,'u:1').enabled,false);
    doc.everyone.settings[s.id]=rule;
    doc.people['1'].overrides.settings[s.id]={mode:'user'};
    doc.people['2'].overrides.settings[s.id]=structuredClone(rule);
    assert.deepEqual(names('*',s.id),['1']);
});
test('a hidden Seerr keeps its address, and hiding it again reaches nobody new',()=>{
    const doc=m.empty(),seerr={urls:['https://a.example'],urlMode:'default',autoSignIn:'quickConnect'};
    doc.everyone.services.seerr={...seerr,enabled:false};
    assert.deepEqual(m.clean(doc).everyone.services.seerr,{...seerr,enabled:false});
    assert.equal(m.knownService(m.empty(),doc).urls[0],'https://a.example');
    assert.equal(m.knownService(m.empty()),undefined);
    const bare=structuredClone(doc);bare.everyone.services.seerr={enabled:false};
    assert.equal(m.reached(bare,doc,[{Id:'1'}],[s]).length,0);
});
test('changes lists what the admin did and skips records that only exist from looking',()=>{
    const base=m.empty(),doc=structuredClone(base);
    doc.newUserProfileId=base.newUserProfileId='kids';
    base.profiles.push({id:'kids',name:'Kids',settings:{}});doc.profiles.push({id:'kids',name:'Kids',settings:{}});
    m.person(doc,'1').overrides.services={};
    m.person(doc,'1').managed=true;
    assert.deepEqual(m.changes(base,doc),[]);
    doc.people['1'].overrides.services.seerr={enabled:false};
    doc.people['1'].overrides.settings[s.id]=rule;
    doc.profiles.push({id:'teens',name:'Teens',settings:{[s.id]:rule}});
    const paths=m.changes(base,doc).map(c=>c.path.join('/')).sort();
    assert.deepEqual(paths,['people/1/overrides/services/seerr','people/1/overrides/settings/a.b','profile/teens','profile/teens/settings/a.b'].sort());
    for(const c of m.changes(base,doc).filter(c=>c.path[0]==='people'))m.assign(doc,{path:c.path,after:c.before});
    assert.deepEqual(m.changes(base,doc).map(c=>c.path[0]),['profile','profile']);
    m.assign(doc,{path:['profile','teens'],after:undefined});
    assert.deepEqual(m.changes(base,doc),[]);
});
test('the server’s own notes are no change, so Undo meets no conflict about them',()=>{
    const base={...m.empty(),_savedAt:'1',_actor:'a'},mine=m.empty(),theirs={...m.empty(),_savedAt:'2',_actor:'b'};
    mine.everyone.settings[s.id]=rule;
    theirs.everyone.settings.c=rule;
    const {conflicts,doc,changes}=m.rebase(base,mine,theirs);
    assert.deepEqual(conflicts,[]);
    assert.deepEqual(changes.map(c=>c.path.at(-1)),['c']);
    assert.deepEqual([doc._savedAt,Object.keys(doc.everyone.settings).sort()],['2',[s.id,'c'].sort()]);
});
test('keeping an edit of someone another admin removed keeps the whole person',()=>{
    const base=m.empty();base.profiles.push({id:'kids',name:'Kids',settings:{}});m.person(base,'1').overrides.settings.c=rule;
    const mine=structuredClone(base),theirs=structuredClone(base);
    mine.people['1'].profileId='kids';delete theirs.people['1'];
    const {conflicts,doc}=m.rebase(base,mine,theirs);
    assert.deepEqual(conflicts.map(c=>c.path),[['people','1']]);
    m.assign(doc,conflicts[0]);
    assert.deepEqual(doc.people['1'],mine.people['1']);
});
test('a record that says nothing goes, a deliberate choice of no profile stays',()=>{
    const doc=m.empty();
    m.person(doc,'1');m.person(doc,'2').managed=false;m.person(doc,'3').overrides.settings[s.id]=rule;
    m.person(doc,'4').overrides.services={};
    m.tidy(doc);
    assert.deepEqual(Object.keys(doc.people),['2','3']);
    doc.profiles.push({id:'kids',name:'Kids',settings:{}});doc.newUserProfileId='kids';
    m.person(doc,'5');delete m.person(doc,'6').profileId;
    m.tidy(doc);
    assert.deepEqual(Object.keys(doc.people),['2','3','6']);
});
test('a profile chosen for a person outlives the same choice for new users',()=>{
    const base=m.empty();
    base.profiles.push({id:'kids',name:'Kids',settings:{},unlisted:'locked'});
    m.person(base,'1').profileId='kids';
    const doc=structuredClone(base);
    doc.newUserProfileId='kids';
    m.tidy(doc);
    assert.equal(doc.people['1']?.profileId,'kids');
    // Saved and opened again, then new users get no profile any more.
    const later=structuredClone(doc);
    m.tidy(later);
    delete later.newUserProfileId;
    m.tidy(later);
    assert.equal(m.profile(later,'1'),'kids');
});
test('an edit taken back leaves nobody pinned to the profile that new users get',()=>{
    const doc=m.empty();
    doc.profiles.push({id:'kids',name:'Kids',settings:{}});
    doc.newUserProfileId='kids';
    m.person(doc,'1').overrides.settings[s.id]=rule;
    delete doc.people['1'].overrides.settings[s.id];
    m.tidy(doc);
    assert.equal(doc.people['1'],undefined);
    // Chosen on purpose after another edit, it stays.
    delete doc.newUserProfileId;
    m.person(doc,'1').profileId='kids';
    doc.newUserProfileId='kids';
    m.tidy(doc);
    assert.equal(doc.people['1'].profileId,'kids');
});
test('an edit taken back after another admin saved leaves nobody pinned either',()=>{
    const base=m.empty();
    base.profiles.push({id:'kids',name:'Kids',settings:{}});base.newUserProfileId='kids';
    const mine=structuredClone(base),theirs=structuredClone(base);
    m.person(mine,'1').overrides.settings[s.id]=rule;
    theirs.everyone.settings.c=rule;
    const {doc}=m.rebase(base,mine,theirs);
    assert.deepEqual(doc.people['1'].overrides.settings[s.id],rule);
    delete doc.people['1'].overrides.settings[s.id];
    m.tidy(doc);
    assert.equal(doc.people['1'],undefined);
});
test('including everyone who keeps something else works for every mix of rules and lock-alls',()=>{
    const music=catalogue.find(x=>x.id==='home.themeMusic'),users=['mia','zoe'].map(Id=>({Id}));
    const rules=[undefined,{mode:'user'},{mode:'default',value:true},{mode:'enforced',value:false}];
    const layers=rules.flatMap(own=>[undefined,'locked','user'].map(unlisted=>({settings:own?{[music.id]:own}:{},...(unlisted?{unlisted}:{})})));
    let mixes=0;
    for(const wide of rules.slice(1))for(const kids of layers)for(const mia of layers)for(const zoe of layers) {
        const doc=m.empty();
        doc.everyone.settings[music.id]=wide;
        doc.profiles.push({id:'kids',name:'Kids',...kids});
        Object.assign(doc.people,{mia:{profileId:'kids',overrides:mia},zoe:{profileId:'kids',overrides:zoe}});
        const mix=structuredClone(doc);
        m.applyAll(mix,m.exceptions(mix,users,'*',music.id,catalogue),'*',music.id,catalogue);
        for(const u of users)assert.deepEqual(m.effective(mix,'u:'+u.Id,music),wide,u.Id+' '+JSON.stringify(doc));
        mixes++;
    }
    assert.equal(mixes,3*12**3);
});
test('a lock-all counts as keeping something else, and including the person ends it for that setting',()=>{
    const doc=m.empty(),users=[{Id:'1'},{Id:'2'}],music=catalogue.find(x=>x.id==='home.themeMusic');
    doc.profiles.push({id:'kids',name:'Kids',settings:{},unlisted:'locked'});
    m.person(doc,'1').profileId='kids';
    const names=()=>m.exceptions(doc,users,'*',music.id,catalogue).map(u=>u.Id);
    for(const own of [undefined,{mode:'enforced',value:true}])for(const wide of [{mode:'user'},{mode:'default',value:false}]) {
        if(own)doc.profiles[0].settings[music.id]=own;else delete doc.profiles[0].settings[music.id];
        doc.everyone.settings[music.id]=wide;
        assert.deepEqual(names(),['1']);
        m.applyAll(doc,users.slice(0,1),'*',music.id,catalogue);
        assert.deepEqual(names(),[]);
        assert.deepEqual(m.effective(doc,'u:1',music),wide);
    }
    // The same lock for everyone needs no exception.
    delete doc.profiles[0].settings[music.id];
    doc.everyone.settings[music.id]={mode:'enforced',value:true};
    assert.deepEqual(names(),[]);
});
test('a wider rule never opens a narrower lock-all: its value is locked there',()=>{
    const doc=m.empty(),r='u:1',find=id=>catalogue.find(x=>x.id===id);
    const music=find('home.themeMusic'),limit=find('playback.quality.wifi');
    doc.profiles.push({id:'kids',name:'Kids',settings:{},unlisted:'locked'});
    m.person(doc,'1').profileId='kids';
    doc.everyone.settings[music.id]={mode:'default',value:true,reapply:'x'};
    doc.everyone.settings['home.hideSpoilers']={mode:'user'};
    doc.everyone.settings[limit.id]={mode:'default',value:4000000};
    assert.deepEqual(m.effective(doc,r,music),{mode:'enforced',value:true});
    assert.equal(m.source(doc,r,music),doc.profiles[0]);
    assert.equal(m.effective(doc,r,find('home.hideSpoilers')).mode,'enforced');
    assert.deepEqual(m.effective(doc,r,limit),{mode:'enforced',value:4000000});
    // Beside or below the lock-all, a rule is an exception.
    doc.profiles[0].settings[music.id]={mode:'default',value:false};
    assert.equal(m.effective(doc,r,music).mode,'default');
    // A person freed from lock-all follows the wider rules again.
    delete doc.profiles[0].settings[music.id];
    m.person(doc,'1').overrides.unlisted='user';
    assert.equal(m.effective(doc,r,music).mode,'default');
});
test('search finds the headings as the page shows them',()=>{
    const items=[{id:'x',category:'transcoding',label:'Preset',help:'',class:'managed'},{id:'y',category:'home',label:'Rows',help:'',class:'managed'}];
    assert.deepEqual(m.filtered(items,'video conv',{transcoding:'Video conversion'}).map(x=>x.id),['x']);
    assert.deepEqual(m.filtered(items,'home').map(x=>x.id),['y']);
});
