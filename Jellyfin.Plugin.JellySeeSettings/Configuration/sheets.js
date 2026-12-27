// The sheets that change a profile or copy settings between people, and the Jellyfin permissions of one person.
export function create({
    m,api,t,page,uid,navigate,render,
    dom:{el,box,sub,small,go,input,check,select,dropdown,dialog},
    words:{fmt,personName,name,shortList,count},
    save:{settle,alsoSaves,trySave}
}) {
    // People to tick, each with what ticking them means.
    function chooseUsers(list,picked,about,changed=()=>{}) {
        const chosen=new Set(picked);
        return {chosen,list:box('choices',...m.sorted(list).map(u=>{
            const text=about(u);
            const row=check(u.Id===uid?fmt(t.you,u.Name):u.Name,chosen.has(u.Id),on=>{if(on)chosen.add(u.Id);else chosen.delete(u.Id);changed();});
            if(text)row.lastChild.append(small(text));
            return row;
        }))};
    }
    const ownCount=id=>Object.keys(page.doc.people[id]?.overrides?.settings??{}).length+(page.doc.people[id]?.overrides?.services?.seerr?1:0);
    // Name and members together, for a new profile, one made from a person's settings, or an existing one.
    function profileDialog(p,from) {
        const inside=p?page.users.filter(u=>m.profile(page.doc,u.Id)===p.id).map(u=>u.Id):from?[page.ref.slice(2)]:[];
        const i=input('text',t.name,p?.name);
        i.maxLength=64;
        const {list,chosen}=chooseUsers(page.users,inside,u=>{
            if(page.doc.people[u.Id]?.managed===false)return inside.includes(u.Id)?t.unmanaged:t.startsManaging;
            const now=page.doc.profiles.find(x=>x.id===m.profile(page.doc,u.Id)),n=ownCount(u.Id);
            return now&&now!==p?fmt(t.movesFrom,now.name):n&&!(from&&u.Id===page.ref.slice(2))?count(t.keepsOwnOne,t.keepsOwn,n):'';
        });
        const d=dialog(p?fmt(t.editTitle,p.name):from?t.toProfile:t.newProfile,el('p',from?t.toProfileHelp:t.profilesHelp),el('label',t.name,i),sub(t.whoIsIn),list,alsoSaves(),go(p?t.updateProfile:t.create,()=>{
            const n=i.value.trim();
            i.setCustomValidity(!n?t.nameNeeded:page.doc.profiles.some(x=>x!==p&&x.name.toLowerCase()===n.toLowerCase())?t.nameTaken:'');
            if(!i.reportValidity())return;
            const rules=from&&m.strip(from),id=p?.id??m.slug(n,page.doc.profiles);
            if(p)p.name=n;else page.doc.profiles.push({settings:{},...rules,id,name:n});
            for(const u of page.users) {
                const moves=from&&u.Id===page.ref.slice(2)&&chosen.has(u.Id);
                if(chosen.has(u.Id)===inside.includes(u.Id)&&!moves)continue;
                if(chosen.has(u.Id)) {
                    const own=m.person(page.doc,u.Id);
                    own.profileId=id;
                    if(own.managed===false)own.managed=true;
                    // Only the person the settings came from gives theirs up.
                    if(!moves)continue;
                    for(const k of Object.keys(rules.settings??{}))delete own.overrides.settings[k];
                    if(rules.services?.seerr)delete own.overrides.services?.seerr;
                    delete own.overrides.unlisted;
                } else delete m.person(page.doc,u.Id).profileId;
            }
            d.close();navigate('people','p:'+id);
            return trySave();
        }));
        i.addEventListener('input',()=>i.setCustomValidity(''));
        i.addEventListener('keydown',e=>{if(e.key==='Enter')d.querySelector('.primary').click();});
    }
    function copyDialog() {
        const {name:label,id,...rules}=m.strip(m.layer(page.doc,page.ref)??{settings:{}});
        const {list,chosen}=chooseUsers(page.users.filter(u=>'u:'+u.Id!==page.ref),[],u=>page.doc.people[u.Id]?.managed===false?t.startsManaging:count(t.replacesOne,t.replacesOwn,ownCount(u.Id)),()=>reflect());
        const act=go('',()=>settle(d,()=>{for(const user of chosen) {
            const own=m.person(page.doc,user);
            own.overrides=structuredClone(rules);
            if(own.managed===false)own.managed=true;
        }}));
        const reflect=()=>{
            act.disabled=!chosen.size;
            act.textContent=chosen.size?fmt(t.copyTo,shortList(m.sorted(page.users).filter(u=>chosen.has(u.Id)).map(u=>u.Name))):t.copy;
        };
        reflect();
        const d=dialog(fmt(t.copyTitle,name(page.ref)),el('p',fmt(t.copyHelp,name(page.ref))),list,alsoSaves(),act);
    }
    function copyFrom() {
        const options=m.sorted(page.users).filter(u=>'u:'+u.Id!==page.ref).map(u=>[u.Id,u.Name]);
        const help=el('p',''),act=go('',()=>settle(d,()=>{
            const {overrides,profileId}=m.strip(page.doc.people[s.value]??{overrides:{settings:{}},profileId:page.doc.newUserProfileId});
            const target=m.person(page.doc,page.ref.slice(2));target.overrides=overrides;
            if(profileId)target.profileId=profileId;else delete target.profileId;
        }));
        const s=select(t.person,options,options[0]?.[0],()=>reflect());
        const reflect=()=>{
            const other=personName(s.value),group=page.doc.profiles.find(p=>p.id===m.profile(page.doc,s.value));
            const mine=page.doc.profiles.find(p=>p.id===m.profile(page.doc,page.ref.slice(2)));
            help.textContent=[fmt(t.copyFromHelp,name(page.ref),other),group!==mine&&(group?fmt(t.joins,name(page.ref),group.name):fmt(t.leaves,name(page.ref),mine.name)),fmt(t.staysSame,other)].filter(Boolean).join(' ');
            act.textContent=fmt(t.useOf,other);
        };
        reflect();
        const d=dialog(fmt(t.copyFromTitle,name(page.ref)),el('label',t.person,dropdown(s)),help,alsoSaves(),act);
        d.className='sheet small';
    }
    async function policy(id) {
        const tick=page.stamp;
        const values=await api.policy(id);
        if(tick!==page.stamp||page.ref!=='u:'+id)return;
        const changes={};
        const limit=input('number',t.bitrate,m.mbps(values.RemoteClientBitrateLimit??0),v=>changes.RemoteClientBitrateLimit=m.bits(Number(v)));
        limit.required=true;limit.min=0;limit.step=0.000001;limit.max=m.mbps(2147483647);
        const d=dialog(fmt(t.permissionsFor,personName(id)),el('p',t.policy),check(t.video,values.EnableVideoPlaybackTranscoding,b=>changes.EnableVideoPlaybackTranscoding=b),
            check(t.audio,values.EnableAudioPlaybackTranscoding,b=>changes.EnableAudioPlaybackTranscoding=b),el('label',t.bitrate,limit),
            go(t.policySave,async button=>{
                if(!limit.reportValidity())return;
                button.disabled=true;
                await api.setPolicy(id,changes);
                if(tick!==page.stamp)return;
                d.close();page.notice={text:t.policyDone,ok:true};render();
            }));
    }
    return {profileDialog,copyDialog,copyFrom,policy};
}
