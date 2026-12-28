// What app.js is put together from. Each file has one create(), called with what it uses.
export const parts=['dom','words','devices','save','conflict','order','editor','seerr','settings','lock','sheets','people','preview','plugin','setup'];
let app, owner, version, generation = 0;
export default function Settings(view) {
    const root = view.querySelector('.jsset');
    const first = root.querySelector('.loading');
    const blank = () => {
        const copy=first.cloneNode(true);
        // A page that waits forever needs a way out. Only a running script can offer a button.
        const reload=document.createElement('button');
        reload.type='button';
        reload.textContent=root.dataset.reload;
        reload.onclick=()=>location.reload();
        copy.querySelector('.slow').append(reload);
        return copy;
    };
    const identity = () => window.ApiClient.serverId() + '|' + window.ApiClient.getCurrentUserId();
    view.addEventListener('viewshow', async () => {
        const tick = ++generation;
        const api = window.ApiClient;
        const key = identity();
        const url = (name,v) => api.getUrl('web/ConfigurationPage', {name:'JellySeeSettings-'+name,...(v?{v}:{})});
        function stylesheet(v) {
            const sheets=[...document.querySelectorAll('link.jsset-style')];
            // The page brings its own copy, so the first paint already has the layout.
            const own=!app&&sheets.find(x=>!x.dataset.version&&x.sheet);
            if(own)own.dataset.version=v??'';
            if(sheets.some(x=>x.sheet&&(!v||x.dataset.version===v)))return;
            const style=document.createElement('link');
            style.rel='stylesheet';
            style.href=url('page.css',v);
            style.className='jsset-style';
            style.dataset.version=v??'';
            // Keep the old rules until the new ones are here, or the page would flash without a layout.
            style.onload=()=>sheets.forEach(x=>x.remove());
            document.head.append(style);
        }
        if (owner !== key) {
            app?.dispose();
            app = null;
            owner = key;
        }
        root.replaceChildren(blank());
        try {
            const plugins = await api.ajax({type:'GET', url:api.getUrl('Plugins'), dataType:'json'});
            const current = plugins.find(p => p.Id.replaceAll('-','').toLowerCase() === 'c51d53b26df94f9a994b72ce979b391f').Version;
            if (key !== identity() || tick !== generation) return;
            if (!app || (version !== current && !app.dirty())) {
                stylesheet(current);
                const modules = await Promise.all(['app','model','api','strings','qr',...parts].map(file => import(url(file+'.js',current))));
                if (key !== identity() || tick !== generation) return;
                app?.dispose();
                const [ui,model,client,strings,qr,...rest] = modules;
                app = ui.create(model,client.connect(api,()=>identity()===key),strings.default,qr.draw,api,
                    Object.fromEntries(parts.map((name,i)=>[name,rest[i]])));
                version = current;
            }
            await app.show(root,version!==current,blank);
        } catch {
            if (key===identity() && tick===generation) {
                stylesheet();
                const heading=document.createElement('h1');
                heading.textContent=root.dataset.title;
                const card=document.createElement('div');
                card.className='panel';
                card.setAttribute('role','alert');
                const message=document.createElement('div');
                message.className='notice';
                message.textContent=root.dataset.error;
                const retry=document.createElement('button');
                retry.type='button';
                retry.className='primary';
                retry.textContent=root.dataset.retry;
                retry.onclick=()=>location.reload();
                card.append(message,retry);
                root.replaceChildren(heading,card);
            }
        }
    });
    view.addEventListener('viewbeforehide',()=>{ generation++; app?.hide(root); });
}
