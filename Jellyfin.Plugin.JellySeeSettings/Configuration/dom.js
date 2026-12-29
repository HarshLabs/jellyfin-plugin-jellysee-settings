// The page's elements and dialogs. Text only ever goes in as text.
export function create({t,page,fail}) {
    const el=(name,...children)=>{
        const e=document.createElement(name);
        e.append(...children.flat().filter(x=>x!=null&&x!==false));
        return e;
    };
    const box=(cls,...children)=>Object.assign(el('div',...children),{className:cls});
    const span=(cls,...c)=>Object.assign(el('span',...c),{className:cls});
    const panel=(...c)=>box('panel',...c), row=(...c)=>box('row',...c), line=(...c)=>box('line',...c);
    const h=x=>el('h2',x), sub=x=>el('h3',x), small=x=>el('small',x), note=x=>box('notice',x);
    function btn(label,action,cls='') {
        const b=Object.assign(el('button',label),{type:'button',className:cls});
        b.onclick=async()=>{if(!page.busy) try {await action(b);} catch(e) {fail(e);}};
        return b;
    }
    const go=(label,action)=>btn(label,action,'primary');
    function input(type,label,value='',change=()=>{}) {
        const i=Object.assign(el('input'),{type,value,placeholder:label});
        // A checkbox is named by the label around it, with what ticking it means.
        if(type!=='checkbox')i.setAttribute('aria-label',label);
        i.oninput=()=>change(i.value);
        return i;
    }
    function check(label,checked,change,disabled=false) {
        const i=Object.assign(input('checkbox',label),{checked,disabled});
        i.onchange=()=>change(i.checked);
        return el('label',i,el('span',label));
    }
    function select(label,options,value,change) {
        const s=el('select',options.map(([key,name])=>Object.assign(el('option',name),{value:key})));
        s.setAttribute('aria-label',label);
        s.value=value;
        s.onchange=()=>change(s.value);
        return s;
    }
    // Native radio buttons, so arrow keys and screen readers work without extra code.
    let group=0;
    function radios(cls,label,options,value,change) {
        const id='jellysee-'+ ++group;
        const list=box(cls,...options.map(([key,text,help])=>{
            const i=Object.assign(el('input'),{type:'radio',name:id,value:key,checked:key===value});
            i.setAttribute('aria-label',label+', '+text);
            if(help)i.setAttribute('aria-description',help);
            i.onchange=()=>change(key);
            return el('label',i,el('span',text,help&&small(help)));
        }));
        list.setAttribute('role','radiogroup');
        list.setAttribute('aria-label',label);
        return list;
    }
    const dropdown=field=>Object.assign(el('span',field),{className:'dropdown'});
    const picker=(...args)=>dropdown(select(...args));
    function dialog(title,...content) {
        const action=content.pop();
        const footer=box('footer',btn(action?t.cancel:t.close,()=>d.close(),action?'link':''),action);
        const body=box('sheet-body',h(title),...content);
        const d=el('dialog',body,footer);
        d.className='sheet';
        d.setAttribute('aria-label',title);
        body.tabIndex=-1;
        d.onclose=()=>d.remove();
        page.root.append(d);
        d.showModal();
        body.focus({preventScroll:true});
        body.scrollTop=0;
        return d;
    }
    const shapes={people:'M9 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM2 20v-1c0-6 14-6 14 0v1M16 5a3.5 3.5 0 0 1 0 6.5M18 15q4 1 4 5',
        search:'M10.5 3.5a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm5.5 12.5 5 5',close:'m6 6 12 12M6 18 18 6',tick:'m4 12 5 5L20 6',up:'m6 15 6-6 6 6',down:'m6 9 6 6 6-6',grip:'M4 8h16M4 12h16M4 16h16',plus:'M12 4v16M4 12h16',
        tv:'M4 5h16a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 17H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 5ZM8 20.5h8',
        mobile:'M11.5 20H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1.5M16.5 10H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 21h-3.5a1.5 1.5 0 0 1-1.5-1.5v-8a1.5 1.5 0 0 1 1.5-1.5Z',
        lock:'M6 11h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2ZM8 11V7a4 4 0 0 1 8 0v4'};
    function icon(name) {
        const make=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag),svg=make('svg'),path=make('path');
        path.setAttribute('d',shapes[name]);
        svg.setAttribute('viewBox','0 0 24 24');
        svg.setAttribute('class','icon '+name);
        svg.setAttribute('aria-hidden','true');
        svg.append(path);
        return svg;
    }
    // Beside the name of a setting that only some devices have. A pointer and a screen reader get the words.
    function deviceMark(kind) {
        if(!kind)return null;
        const words=t[kind+'Only'];
        return Object.assign(span('only',icon(kind),span('unseen',' '+words)),{title:words});
    }
    // A search field with its glass, and a button to clear it once there is something to clear.
    function finder(label,value,change) {
        const i=input('search',label,value,v=>{clear.hidden=!v;change(v);});
        i.autocomplete='off';
        const clear=btn(icon('close'),()=>{i.value='';clear.hidden=true;change('');i.focus();},'clear');
        clear.setAttribute('aria-label',t.clearSearch+', '+label);
        clear.hidden=!value;
        return Object.assign(box('finder',icon('search'),i,clear),{field:i});
    }
    return {el,box,span,panel,row,line,h,sub,small,note,btn,go,input,check,select,radios,dropdown,picker,dialog,
        icon,deviceMark,finder};
}
