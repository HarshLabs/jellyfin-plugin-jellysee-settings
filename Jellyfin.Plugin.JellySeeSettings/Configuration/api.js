export function connect(client, active) {
    const prefix='JellySee/Settings/v1/';
    async function request(path, method='GET', body, tag, query) {
        if (!active()) throw {status:401};
        const options={url:client.getUrl(path,query),type:method,headers:{}};
        if (tag) options.headers['If-Match']=tag==='*'||tag.startsWith('W/')||tag.startsWith('"')?tag:'"'+tag+'"';
        if (body!==undefined) Object.assign(options,{contentType:'application/json',data:JSON.stringify(body)});
        let result;
        try {
            const response=await client.ajax(options);
            result=response?.json ? (response.status===204?{}:await response.json()) : response;
        } catch(e) {
            let info;
            try { info=await e.json(); } catch {}
            throw {...info,status:e.status};
        }
        if (!active()) throw {status:401};
        if (path.endsWith('/Document') && !result?.etag) throw {error:'tag'};
        return result;
    }
    const admin=(path,...args)=>request(prefix+'Admin/'+path,...args);
    return {
        users:()=>request('Users'),
        // {version, people}. With the version already seen, it answers when a device reports, or after 20 seconds.
        devices:after=>admin('Devices','GET',undefined,null,after&&{after}),
        knownDevices:()=>request('Devices'),
        catalog:()=>admin('Catalog'),
        document:()=>admin('Document'),
        history:()=>admin('Backup'),
        preview:(userId,platform)=>admin('Preview','GET',undefined,null,{userId,platform}),
        test:async nonce=>(await request(prefix+'Me','GET',undefined,null,{platform:'ios',contract:1,nonce})).nonce===nonce,
        save:(doc,etag,action)=>admin('Document','PUT',doc,etag,{action}),
        restore:(id,etag)=>admin('Backup/Restore','POST',{id},etag,{review:true}),
        release:(released,etag)=>admin('Release','POST',{released},etag),
        policy:async id=>(await request('Users/'+id)).Policy,
        async setPolicy(id, changes) {
            const policy=await this.policy(id);
            const allowed=['EnableVideoPlaybackTranscoding','EnableAudioPlaybackTranscoding','RemoteClientBitrateLimit'];
            for(const key of allowed) if(Object.hasOwn(changes,key)) policy[key]=changes[key];
            await request('Users/'+id+'/Policy','POST',policy);
            const after=await this.policy(id);
            if(!allowed.every(k=>policy[k]===after[k])) throw {error:'mismatch'};
            return after;
        }
    };
}
