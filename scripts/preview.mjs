// The page with a made-up household and no server. Run it, then open the printed address.
// ?light; ?slow keeps devices waiting; ?empty has no devices; ?many adds 60 people; ?fail refuses saves;
// ?conflict makes the first save meet someone else's.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const dir='Jellyfin.Plugin.JellySeeSettings/', file=n=>readFileSync(dir+'Configuration/'+n);
const catalogue=readFileSync(dir+'Catalogue.json','utf8');
const script=`
const q=new URLSearchParams(location.search), on=v=>({mode:'enforced',value:v}), start=v=>({mode:'default',value:v});
document.documentElement.dataset.theme=q.has('light')?'light':'dark';
const id=n=>n.toString(16).padStart(32,'0'), ago=m=>new Date(Date.now()-m*60000).toISOString().replace('Z','0000+00:00');
const seerr={enabled:true,urls:['https://requests.example.net'],urlMode:'default',autoSignIn:'quickConnect'};
const names=['Alex','Lily','Mia','Noah','Robin','Guest',...(q.has('many')?Array.from({length:60},(_,i)=>'Friend '+(i+1)):[])];
const users=names.map((Name,i)=>({Id:id(i+1),Name,Policy:{IsAdministrator:!i,IsDisabled:i===5,EnableVideoPlaybackTranscoding:true,EnableAudioPlaybackTranscoding:true,RemoteClientBitrateLimit:0}}));
let doc=q.has('fresh')?{format:1,released:false,everyone:{settings:{},services:{}},profiles:[],people:{}}:{format:1,released:false,
 everyone:{settings:{'home.hideSpoilers':on(true),'playback.autoPlayNext':start(true),'home.heroTrailers':start(false),'playback.quality.cellular':start(4000000)},services:{seerr:q.has('hidden')?{...seerr,enabled:false}:seerr}},
 profiles:[{id:'kids',name:'Kids',settings:{'playback.quality.wifi':on(8000000),'home.hideSpoilers':on(true)}}],
 people:{[id(2)]:{overrides:{settings:{'playback.onDevice':on(false),'home.layout':on({v:1,rows:['myMedia','latest','watchAgain']}),'playback.autoPlayNext':on(false),'home.heroCarousel':start(false),'playback.quality.wifi':on(8000000)},services:{seerr:q.has('hidden')?seerr:{enabled:false,urls:seerr.urls,urlMode:'default',autoSignIn:'quickConnect'}}}},
  [id(3)]:{profileId:'kids',overrides:{settings:{}}},[id(4)]:{profileId:'kids',overrides:{settings:{}}},[id(5)]:{managed:false,overrides:{settings:{}}}}};
let etag=1; const saves=[];
const device=(deviceId,deviceName,platform,minutes,online,upToDate,code='ok')=>({deviceId,deviceName,platform,time:ago(minutes),online,upToDate,hash:'a',appVersion:'4.4',seerr:code,notApplied:[],otherProfiles:'allPinned'});
let reports=q.has('empty')||q.has('fresh')?{}:{[id(1)]:[device('a','iPhone','ios',12,false,true)],[id(2)]:[device('l','Apple TV','tvos',2,true,true,'none')],
 [id(3)]:[device('m','iPhone','ios',2900,false,false)],[id(4)]:[device('n','Apple TV','tvos',300,false,true,'approvalTimeout')]};
let wake=()=>{},version=1;
function arrive() {
 if(q.has('slow'))return;
 setTimeout(()=>{for(const d of Object.values(reports).flat())if(d.online){d.upToDate=true;d.time=ago(0);}version++;wake();},1200);
}
const same=(a,b,u)=>JSON.stringify([a.everyone,a.people[u]?.overrides,a.profiles])===JSON.stringify([b.everyone,b.people[u]?.overrides,b.profiles]);
window.ApiClient={serverId:()=>'s',getCurrentUserId:()=>id(1),serverAddress:()=>'https://jellyfin.example.net',
 getUrl:(path,query)=>'/'+path+(query?'?'+new URLSearchParams(query):''),
 async ajax({url,type,data}) {
  const path=url.split('?')[0].slice(1), query=new URLSearchParams(url.split('?')[1]), copy=structuredClone;
  await new Promise(r=>setTimeout(r,q.has('wait')?4000:60));
  if(path==='Plugins')return [{Id:'c51d53b26df94f9a994b72ce979b391f',Version:'1.0.0.0'}];
  if(path==='Users')return copy(users);
  if(path==='Devices')return {Items:[]};
  if(path.endsWith('/Catalog'))return catalogue;
  if(path.endsWith('/Me'))return {nonce:query.get('nonce')};
  if(path.endsWith('/Backup'))return {saves:[{id:'1',date:ago(3000),actor:'Alex'}]};
  if(path.endsWith('/Preview'))return {managed:true,settings:doc.everyone.settings,sources:{},services:{seerr:{enabled:false}}};
  if(path.endsWith('/Admin/Devices')) {
   if(query.get('after')===String(version))await new Promise(r=>{wake=r;setTimeout(r,20000);});
   return {version:String(version),people:copy(reports)};
  }
  if(path.endsWith('/Document')&&type==='PUT') {
   await new Promise(r=>setTimeout(r,q.has('fail')?900:500));
   if(q.has('fail'))throw {status:500};
   const next=JSON.parse(data);
   if(q.has('conflict')&&etag<2) {
    doc.everyone.settings['home.hideSpoilers']={mode:'user'};doc.everyone.settings['home.themeMusic']=start(false);etag++;
    throw {status:412};
   }
   for(const u of users)if(!same(doc,next,u.Id))for(const d of reports[u.Id]??[])d.upToDate=false;
   doc=next;etag++;arrive();
  }
  if(path.endsWith('/Release')){doc.released=JSON.parse(data).released;etag++;}
  if(path.startsWith('Users/'))return copy(users.find(u=>u.Id===path.split('/')[1]));
  return {...copy(doc),etag:String(etag),configured:!q.has('fresh'),writable:true};
 }};
const {default:Settings}=await import('/configurationpage?name=JellySeeSettings-entry.js');
const view=document.querySelector('#jellySeePage');Settings(view);view.dispatchEvent(new Event('viewshow'));
`;
const frame=()=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,viewport-fit=cover"><title>Preview</title>
<style>body{margin:0;background:#101010;color:#fff;font:400 16px/1.5 "Noto Sans",system-ui,sans-serif}html[data-theme=light] body{background:#f2f2f2;color:#191919}
main{padding:24px}.shell{display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}.shell>nav{border-right:1px solid #8884;padding:24px;opacity:.6}
@media(max-width:899px){.shell{display:block}.shell>nav{display:none}}</style>
<div class="shell"><nav>Dashboard</nav><div>${file('page.html')}</div></div><script type="module">const catalogue=${catalogue.replaceAll('<','\\u003c')};${script}</script></html>`;
const port=Number(process.argv[2]??8794);
createServer((req,res)=>{
    const url=new URL(req.url,'http://x'), name=url.searchParams.get('name')?.replace('JellySeeSettings-','');
    if(!name){res.setHeader('content-type','text/html');res.end(url.pathname==='/'?frame():'');return;}
    if(!/^[a-z]+\.(js|css)$/.test(name)){res.statusCode=404;res.end();return;}
    res.setHeader('content-type',name.endsWith('css')?'text/css':'text/javascript');res.end(file(name));
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port));
