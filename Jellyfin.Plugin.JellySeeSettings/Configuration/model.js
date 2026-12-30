export const empty=()=>({format:1,released:false,everyone:{settings:{},services:{}},profiles:[],people:{}});
export function clean({etag,configured,writable,...source}) {
    const doc=structuredClone(source);
    if(!object(doc.everyone)||('services' in doc&&!object(doc.services)))throw {error:'import'};
    if('services' in doc.everyone&&!object(doc.everyone.services))throw {error:'import'};
    doc.everyone.services={...doc.services,...doc.everyone.services};
    delete doc.services;
    for(const layer of [doc.everyone,...doc.profiles,...Object.values(doc.people).map(p=>p.overrides)]) {
        const service=layer?.services?.seerr;
        if(service!=null&&(!object(service)||('enabled' in service&&typeof service.enabled!=='boolean')))throw {error:'import'};
        if(service) {
            // A hidden Seerr keeps its address, so showing it again needs no typing.
            const {off,...rest}=service;
            layer.services.seerr={...rest,enabled:!off&&service.enabled!==false};
        }
    }
    return doc;
}
export const token=()=>[...crypto.getRandomValues(new Uint8Array(6))].map(v=>v.toString(16).padStart(2,'0')).join('');
export function slug(name,profiles) {
    const base=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,26)||'group';
    let id=base,i=1;
    while(profiles.some(p=>p.id===id)) id=base+'-'+ ++i;
    return id;
}
// The records that editing made, each with the profile it started with.
const made=new WeakMap();
export function person(doc,id) {
    if(!doc.people[id]) {
        doc.people[id]=blank(doc);
        made.set(doc.people[id],doc.people[id].profileId);
    }
    return doc.people[id];
}
export function profile(doc,id) {
    return doc.people[id]?doc.people[id].profileId:doc.newUserProfileId;
}
export function layers(doc,ref) {
    const chain=[doc.everyone];
    const id=ref.startsWith('u:')?profile(doc,ref.slice(2)):ref.slice(2);
    if(id) chain.push(doc.profiles.find(p=>p.id===id));
    if(ref.startsWith('u:')) chain.push(doc.people[ref.slice(2)]?.overrides);
    return chain.filter(Boolean);
}
export function layer(doc,ref,ensure=false) {
    if(ref==='*') return doc.everyone;
    if(ref.startsWith('p:')) return doc.profiles.find(p=>p.id===ref.slice(2));
    return (ensure?person(doc,ref.slice(2)):doc.people[ref.slice(2)])?.overrides;
}
export function defaults(item) {
    if(item.type==='object'&&item.cases?.length)return {v:1,rows:item.cases.map(c=>c.value)};
    return Object.values(item.appDefault??{}).find(v=>v!=null)??item.cases?.[0]?.value??
        ({bool:false,int:item.min??0,stringList:[],object:{}}[item.type]??'');
}
export function modes(item) {
    return {offOnly:['user','enforced'],defaultOnly:['user','default'],notManageable:[]}[item.class]??['user','default','enforced'];
}
export function autoLock(item) {
    return modes(item).includes('enforced')&&!item.ceiling&&!(item.class==='offOnly'&&Object.values(item.appDefault??{}).includes(true));
}
// Whether this value can be locked: a limit has to limit something, and some switches may only be locked off.
const lockable=(s,value)=>modes(s).includes('enforced')&&(s.ceiling?value>0:s.class!=='offOnly'||value===false);
// What applies, the layer that says so, and whether the value is the app's own. The server decides the
// same way in Catalogue.Resolve.
export function decide(doc,ref,s) {
    const chain=layers(doc,ref),at=chain.findLastIndex(l=>l.settings[s.id]),last=chain.findLastIndex(l=>l.unlisted);
    const rule=chain[at]?.settings[s.id];
    // Lock-all covers what wider layers say too: their value is locked, and their free choices end.
    if(chain[last]?.unlisted==='locked'&&at<last) {
        if(rule?.mode==='default'&&lockable(s,rule.value))return {rule:{mode:'enforced',value:rule.value},from:chain[last]};
        if(rule?.mode!=='enforced'&&rule?.mode!=='default'&&autoLock(s))return {rule:{mode:'enforced',value:defaults(s)},from:chain[last],implied:true};
    }
    return {rule:rule??{mode:'user'},from:chain[at]??(autoLock(s)?chain[last]:undefined)};
}
export function effective(doc,ref,s) {
    return ref.startsWith('u:')&&doc.people[ref.slice(2)]?.managed===false?{mode:'user'}:decide(doc,ref,s).rule;
}
export const source=(doc,ref,s)=>decide(doc,ref,s).from;
// People for whom a save changes something, not everyone who already has a rule.
export function reached(before,after,users,items) {
    const seen=(doc,id)=>{
        if(doc.people[id]?.managed===false)return '';
        const chain=layers(doc,'u:'+id).reverse();
        return JSON.stringify([items.map(s=>effective(doc,'u:'+id,s)),shown(chain.find(l=>l.services?.seerr)?.services.seerr)]);
    };
    return users.filter(u=>seen(before,u.Id)!==seen(after,u.Id));
}
export function lockRows(layer,items,chain=[]) {
    return items.map(s=>{
        const own=layer?.settings[s.id];
        const e=own??chain.slice().reverse().find(l=>Object.hasOwn(l.settings,s.id))?.settings[s.id];
        const can=autoLock(s)||lockable(s,e?.value);
        return {s,can,keep:!can||own?.mode==='user',value:e?.value??defaults(s),explicit:e?.value!=null||e?.mode==='user'};
    });
}
export function lock(layer,rows) {
    layer.unlisted='locked';
    for(const {s,keep,can,value,explicit} of rows) {
        if(!can||s.class==='notManageable') continue;
        if(keep) layer.settings[s.id]={mode:'user'};
        else if(explicit) layer.settings[s.id]={mode:'enforced',value};
        else delete layer.settings[s.id];
    }
}
export function dropProfile(doc,id) {
    doc.profiles=doc.profiles.filter(p=>p.id!==id);
    for(const p of Object.values(doc.people)) if(p.profileId===id) delete p.profileId;
    if(doc.newUserProfileId===id) delete doc.newUserProfileId;
}
export function strip(doc) {
    return JSON.parse(JSON.stringify(doc,(k,v)=>k==='reapply'?undefined:v));
}
export function imported(text,items,users,released=false) {
    if(new TextEncoder().encode(text).length>1048576) throw {status:413};
    const doc=strip(clean(JSON.parse(text)));
    if(doc.format!==1||!object(doc.people)||!Array.isArray(doc.profiles)) throw {error:'import'};
    const dropped=[];
    doc.released=released;
    delete doc._removed;
    for(const uid of Object.keys(doc.people)) if(!users.some(u=>u.Id===uid)) {
        dropped.push(uid); delete doc.people[uid];
    }
    if(doc.profiles.some(p=>!p||typeof p.name!=='string'||typeof p.id!=='string')) throw {error:'import'};
    for(const l of [doc.everyone,...doc.profiles,...Object.values(doc.people).map(p=>p.overrides)]) {
        if(!object(l?.settings)||Object.values(l.settings).some(e=>!object(e)||!['default','user','enforced'].includes(e.mode))) throw {error:'import'};
        const service=l.services?.seerr;
        if(service&&!service.off&&service.enabled!==false&&(!Array.isArray(service.urls)||!service.urls.every(x=>typeof x==='string'))) throw {error:'import'};
        for(const id of Object.keys(l.settings)) if(!items.some(s=>s.id===id&&s.class!=='notManageable')) {
            dropped.push(id); delete l.settings[id];
        }
    }
    return {doc,dropped};
}

// Profile IDs and setting IDs are indivisible path components, including dots.
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const indexed=v=>Object.fromEntries(v.map(p=>[p.id,p]));
export function diff(a,b,path=[],whole) {
    if(JSON.stringify(a)===JSON.stringify(b)) return [];
    if(path.length===1&&path[0]==='profiles') return diff(indexed(a),indexed(b),['profile'],whole);
    if(path.length===2&&whole?.has(path[0]+':'+path[1]))return [{path,before:a,after:b}];
    if(path.at(-2)!=='settings'&&path.at(-1)!=='seerr'&&object(a)&&object(b)) {
        // The server's own notes at the top level (_savedAt, _actor, _removed) are nobody's change.
        const keys=[...new Set([...Object.keys(a??{}),...Object.keys(b??{})])].filter(k=>path.length||k[0]!=='_');
        if(keys.length) return keys.flatMap(k=>diff(a?.[k],b?.[k],[...path,k],whole));
    }
    return [{path,before:a,after:b}];
}
export function assign(doc,{path,after}) {
    const keys=path.slice();
    let target=doc;
    if(keys[0]==='profile') {
        const id=keys[1];
        if(keys.length===2) {
            const i=doc.profiles.findIndex(p=>p.id===id);
            if(after===undefined){if(i>=0)doc.profiles.splice(i,1);}
            else if(i<0)doc.profiles.push(structuredClone(after));
            else doc.profiles[i]=structuredClone(after);
            return;
        }
        target=doc.profiles.find(p=>p.id===id);
        keys.splice(0,2);
    }
    const last=keys.pop();
    for(const k of keys) {
        if(!Object.hasOwn(target,k)) Object.defineProperty(target,k,{value:{},enumerable:true,writable:true,configurable:true});
        target=target[k];
    }
    if(after===undefined) {delete target[last];return;}
    const copy=structuredClone(after);
    if(made.has(after))made.set(copy,made.get(after));
    Object.defineProperty(target,last,{value:copy,enumerable:true,writable:true,configurable:true});
}
export function rebase(base,mine,theirs) {
    const doc=structuredClone(theirs), conflicts=[];
    // Two admins can independently create a person's first override.
    const common=structuredClone(base);
    for(const id of Object.keys(mine.people)) if(!common.people[id]&&theirs.people[id])person(common,id);
    // A deletion must compete with the whole edited profile or person, not with one field of it.
    const deleted=new Set([...common.profiles.map(p=>p.id).filter(id=>!layer(mine,'p:'+id)||!layer(theirs,'p:'+id)).map(id=>'profile:'+id),
        ...Object.keys(common.people).filter(id=>!mine.people[id]||!theirs.people[id]).map(id=>'people:'+id)]);
    const changes=diff(common,theirs,[],deleted);
    for(const change of diff(common,mine,[],deleted)) {
        const other=changes.find(c=>c.path.slice(0,Math.min(c.path.length,change.path.length)).every((k,i)=>k===change.path[i]));
        if(other&&JSON.stringify(other.after)!==JSON.stringify(change.after)) conflicts.push({...change,theirs:other.after});
        else assign(doc,change);
    }
    prune(doc,conflicts);
    return {doc,conflicts,changes};
}
// Someone else may have deleted a profile that this draft assigns. Undecided profiles stay.
export function prune(doc,conflicts=[]) {
    const open=new Set(conflicts.filter(c=>c.path[0]==='profile').map(c=>c.path[1]));
    const gone=id=>id&&!open.has(id)&&!doc.profiles.some(p=>p.id===id);
    for(const p of Object.values(doc.people))if(gone(p.profileId))delete p.profileId;
    if(gone(doc.newUserProfileId))delete doc.newUserProfileId;
}
// Taking an edit back can leave a record that says nothing. Saved, it would quietly pin the person to
// what new users get today. Only records that editing made go: a stored or imported one, or a profile
// chosen for the person, was somebody's decision.
export function tidy(doc) {
    for(const [id,record] of Object.entries(doc.people)) {
        const {overrides,profileId,managed}=record;
        const own=Object.keys(overrides.settings).length||overrides.services?.seerr||overrides.unlisted==='locked';
        if(!own&&managed!==false&&made.has(record)&&made.get(record)===profileId)delete doc.people[id];
    }
}
const blank=doc=>({overrides:{settings:{}},...(doc.newUserProfileId?{profileId:doc.newUserProfileId}:{})});
// What applies when a layer has no entry of its own for this setting.
export function without(doc,ref,s) {
    const bare=structuredClone(doc),own=layer(bare,ref);
    if(own)delete own.settings[s.id];
    const rule=effective(bare,ref,s);
    return {rule,lockAll:!!own&&rule.mode==='enforced'&&source(bare,ref,s)===own};
}
export function outOfRange(doc,items) {
    const refs=['*',...doc.profiles.map(p=>'p:'+p.id),...Object.keys(doc.people).map(id=>'u:'+id)];
    for(const ref of refs)for(const s of items) {
        const entry=layer(doc,ref)?.settings[s.id];
        if(s.type!=='int'||s.cases?.length||entry?.value===undefined)continue;
        const v=entry.value;
        if(!Number.isFinite(v)||v<s.min||v>s.max)return {ref,id:s.id};
    }
}
const outcome=(doc,ref,id,s)=>JSON.stringify(id==='seerr'?shown(serviceFor(doc,ref)):effective(doc,ref,s));
const shown=x=>x?.enabled===false?{enabled:false}:x;
// People this layer's rule does not reach, because a narrower rule or lock-all gives them something else.
export function exceptions(doc,users,ref,id,items) {
    const s=items.find(x=>x.id===id),here=layer(doc,ref);
    return users.filter(u=>{
        const chain=layers(doc,'u:'+u.Id),at=chain.indexOf(here);
        const by=id==='seerr'?chain.findLast(l=>l.services?.seerr):decide(doc,'u:'+u.Id,s).from;
        return at>=0&&chain.indexOf(by)>at&&doc.people[u.Id]?.managed!==false&&outcome(doc,'u:'+u.Id,id,s)!==outcome(doc,ref,id,s);
    });
}
export function applyAll(doc,users,ref,id,items) {
    const here=layer(doc,ref);
    const narrower=u=>{const chain=layers(doc,'u:'+u.Id);return chain.slice(chain.indexOf(here)+1);};
    if(id==='seerr') {
        for(const u of users)for(const l of narrower(u))delete l.services?.seerr;
        return;
    }
    const s=items.find(x=>x.id===id),rule=here.settings[id],same=x=>JSON.stringify(x)===JSON.stringify(rule);
    // First what says otherwise goes, for everybody. A rule that agrees can be what lets others through.
    for(const u of users)for(const l of narrower(u))if(!same(l.settings[id]))delete l.settings[id];
    // Then, where a lock-all still holds someone, the exception goes beside it.
    for(const u of users) {
        const {rule:now,from}=decide(doc,'u:'+u.Id,s);
        if(!same(now)&&narrower(u).includes(from))from.settings[id]=structuredClone(rule);
    }
}

// Parents generally want to check spoilers, autoplay and data use first.
const priorities=['home.hideSpoilers','playback.autoPlayNext','playback.quality.wifi','playback.subtitleMode','downloads.quality','home.heroTrailers'];
const rank=s=>priorities.includes(s.id)?priorities.indexOf(s.id):priorities.length;
// The order of JellySee's own Settings, page by page. Where Apple TV and iPhone differ, rows both have follow
// Apple TV, and a row only one has sits by its neighbours there. A setting missing here goes after its category.
const appOrder=Object.entries({
    playback:['playback.externalPlayer','playback.onDevice','playback.engineStruggle','playback.skipIntroCredits','playback.skipGraceSeconds','playback.autoPlayNext','playback.upNext','playback.cinemaMode','playback.swipeToScrub','playback.hdr','playback.remuxHDR','playback.openNowPlayingOnReturn','trailers.playInApp','playback.forceTranscode'],
    audio:['playback.losslessSurroundAudio','playback.objectAudio','playback.audioLanguage','playback.defaultAudioTrack'],
    subtitles:['playback.pictureSubtitleText','playback.autoSelectSubtitle','playback.subtitleLanguage','playback.subtitleMode','playback.prioritizeForcedSubtitle','subtitles.style'],
    quality:['playback.quality.wifi','playback.quality.cellular'],
    transcoding:['playback.transcode.preset','playback.transcode.videoCodec','playback.transcode.maxResolution','playback.transcode.maxBitrateMbps','playback.transcode.maxFramerate','playback.transcode.audioCodec','playback.transcode.maxAudioChannels','playback.transcode.maxAudioBitrateKbps','playback.burnInSubtitles'],
    downloads:['downloads.musicQuality','downloads.quality','downloads.cellular','downloads.smart','downloads.smartAhead','downloads.liveActivity'],
    music:['music.autoplay','music.crossfade','music.soundCheck','music.onlineLyrics'],
    audiobooks:['audiobooks.defaultSpeed','audiobooks.skipBack','audiobooks.skipForward','audiobooks.smartRewind','audiobooks.sleepFade','audiobooks.autoplayNextInSeries'],
    books:['books.reader'],
    home:['home.layout','home.continueListening','home.discoveryFeed','home.heroCarousel','home.heroItemCount','home.heroTrailers','home.trailerSound','home.heroHidesDetails','home.heroDescriptions','home.themeMusic','home.hideSpoilers','home.mergedUpNext','home.recentlyAddedTVStyle'],
    discover:['seerr.discover.layout','seerr.discover.hero','seerr.discover.heroTrailers','seerr.discover.trailerSound','seerr.discover.heroRequiresTrailer','seerr.discover.heroDescriptions','seerr.catalog.hideIncompleteMetadata'],
    browsing:['browse.genreArtworkRating','browse.genreArtworkFromSeerr','browse.episodeFocusPreview','browse.scrollToTappedEpisode','browse.taglineFallback','browse.hideSyncPlayButton'],
    requests:['seerr.requests.layout','seerr.request.hideRootFolder','seerr.request.hideTags','seerr.detail.recommendedToRequest'],
    photos:['photos.slideshowTransition','photos.slideshowInterval','photos.slideshowShuffle','photos.autoplayVideos'],
    notifications:['notifications.libraryUpdates','notifications.sound','seerr.notifications.requests'],
    topShelf:['topShelf.mode','topShelf.style','topShelf.youTubeTrailers','topShelf.hideUser'],
    privacy:['integrations.spotlight','privacy.hideServerAddress'],
    appearance:['appearance.theme']
});
const categoryPlace=new Map(appOrder.map(([key],i)=>[key,i]));
const place=new Map(appOrder.flatMap(([,ids])=>ids).map((id,i)=>[id,i]));
export const inAppOrder=items=>[...items].sort((a,b)=>
    (categoryPlace.get(a.category)??99)-(categoryPlace.get(b.category)??99)||(place.get(a.id)??999)-(place.get(b.id)??999));
export const placed=id=>place.has(id);
// A setting that only some devices have: 'tv' or 'mobile'. Nothing when every kind has it.
export function onlyOn(s) {
    const tv=s.appliesOn?.includes('tvos'),mobile=s.appliesOn?.some(k=>k!=='tvos');
    return tv===mobile||!s.appliesOn?.length?'':tv?'tv':'mobile';
}
export function featured(items) {
    return items.filter(s=>s.featured&&s.class!=='notManageable');
}
// The page's two halves: everything about requests is on the Seerr side.
export const side=s=>['discover','requests'].includes(s.category)||/seerr/i.test(s.id)?'seerr':'jellyfin';
export function groups(items) {
    const groups=new Map();
    for(const s of items) {
        if(!groups.has(s.category))groups.set(s.category,[]);
        groups.get(s.category).push(s);
    }
    return groups;
}
// `names`: the headings as the page shows them.
export function filtered(items,query='',names={}) {
    const q=query.toLowerCase().trim();
    return items.filter(s=>s.class!=='notManageable'&&[names[s.category]??s.category,s.label,s.help].join(' ').toLowerCase().includes(q));
}
export function freeChoices(items,doc,ref) {
    return featured(items).filter(s=>effective(doc,ref,s).mode!=='enforced').sort((a,b)=>rank(a)-rank(b)).slice(0,3).map(s=>s.label);
}
export const serviceFor=(doc,ref)=>layers(doc,ref).reverse().find(l=>l.services?.seerr)?.services.seerr;
// Addresses typed before, for a layer that has none of its own yet.
export const knownService=(...docs)=>docs.flatMap(d=>[d.everyone,...d.profiles,...Object.values(d.people).map(p=>p.overrides)])
    .map(l=>l?.services?.seerr).find(x=>validUrls(x?.urls));
// Each change as the admin made it. A record that only came to exist while editing is not a change.
export function changes(base,doc) {
    const out=[];
    for(const c of diff(base,doc)) {
        const [kind,id]=c.path;
        if(c.path.length>2||!['people','profile'].includes(kind)) {out.push(c);continue;}
        if(kind==='profile') {
            out.push(c);
            if(c.before||!c.after)continue;
            out.push(...diff({id:c.after.id,name:c.after.name,settings:{}},c.after,c.path));
        } else {
            out.push(...diff(c.before??blank(base),c.after??blank(doc),c.path));
        }
    }
    return out.flatMap(c=>{
        if(c.path.at(-1)==='overrides')return diff(c.before??{settings:{}},c.after??{settings:{}},c.path);
        return [c];
    }).flatMap(c=>c.path.at(-1)!=='services'?[c]:
        JSON.stringify(c.before?.seerr)===JSON.stringify(c.after?.seerr)?[]:
            [{path:[...c.path,'seerr'],before:c.before?.seerr,after:c.after?.seerr}])
        .filter(c=>c.path.at(-1)!=='managed'||(c.before!==false)!==(c.after!==false))
        .filter(c=>c.path.at(-1)!=='unlisted'||(c.before??'user')!==(c.after??'user'));
}
export const mbps=bits=>bits/1000000;
export const bits=mbps=>Math.round(mbps*1000000);
export function options(s,t) {
    if(s.cases?.length)return s.type==='enum'?s.cases.map(c=>({...c,label:display(s,c.value,t)})):[...s.cases];
    if(s.type==='int'&&s.unit!=='Mbps'&&s.max-s.min<=250) {
        const list=[];
        for(let value=s.min;value<=s.max;value+=s.step||1)list.push({value,label:display(s,value,t)});
        return list;
    }
    return [];
}
// Continue Watching and Next Up are one Up Next row on iPhone and iPad, and on Apple TV once they are merged.
// The policy keeps naming both, side by side, so every version of the app understands it.
export const upNext=['continueWatching','nextUp'];
export function mergesUpNext(doc,ref,items) {
    const s=items.find(s=>s.id==='home.mergedUpNext');
    const rule=s&&effective(doc,ref,s);
    return !!rule&&rule.mode!=='user'&&rule.value===true;
}
// Apple TV shows it in the place of Continue Watching, iPhone and iPad in the place of the upper one.
export function joinUpNext(rows,upper=false) {
    const at=rows.find(v=>upper?upNext.includes(v):v===upNext[0])??upNext[1];
    return rows.filter(v=>v===at||!upNext.includes(v)).map(v=>v===at?'upNext':v);
}
export const splitUpNext=rows=>rows.flatMap(v=>v==='upNext'?upNext:[v]);
export const joinedCases=(cases,t)=>cases.filter(c=>c.value!==upNext[1]).map(c=>c.value===upNext[0]?{value:'upNext',label:t.upNext}:c);
export function display(s,value,t) {
    if(value==null)return t.inferred;
    if(s.id==='playback.subtitleMode'&&value==='default')return t.followFile;
    const label=v=>s.cases?.find(c=>c.value===v)?.label;
    if(label(value))return label(value);
    if(typeof value==='boolean')return value?t.on:t.off;
    if(typeof value==='object') {
        if(Array.isArray(value.rows))return value.rows.map(v=>label(v)??(v==='upNext'?t.upNext:t.unknown)).join(', ')||t.noRows;
        const fields=t.fields[s.id]??{};
        return Object.entries(value).map(([k,v])=>{
            const field=fields[k];
            if(!field)return t.custom;
            return field[0]+' '+(field[1][v]??t.custom);
        }).join(', ')||t.app;
    }
    switch(s.unit) {
        case 'bps': return value?mbps(value)+' '+t.mbps:t.unlimited;
        case 'Mbps': return value?value+' '+t.mbps:t.original;
        case 'percent': return value/100+t.speed;
        case 'seconds': return value+' '+(value===1?t.second:t.seconds);
        default:return String(value);
    }
}
export function validUrls(urls) {
    try {
        return Array.isArray(urls)&&urls.length>=1&&urls.length<=2&&urls.every(s=>{
            const url=new URL(s);
            return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&
                !/[\\@?#\s]/.test(s)&&new TextEncoder().encode(s).length<=2048;
        });
    } catch {return false;}
}
export const platforms=['ios','ipados','tvos'];
export const sorted=list=>[...list].sort((a,b)=>!!a.Policy?.IsDisabled-!!b.Policy?.IsDisabled||a.Name.localeCompare(b.Name,undefined,{numeric:true}));
