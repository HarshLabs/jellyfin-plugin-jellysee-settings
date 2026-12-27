// Someone else saved first: both versions side by side, and what else they changed.
export function create({
    m,t,page,render,
    dom:{el,box,panel,line,h,sub,small,btn},
    words:{labels,personName,describe,changeText}
}) {
    function changeLabel(c) {
        const [kind,id]=c.path;
        const owner=kind==='people'?personName(id):kind==='profile'?
            (page.doc.profiles.find(p=>p.id===id)??page.base.profiles.find(p=>p.id===id))?.name??c.after?.name??c.before?.name:t[kind];
        if(['people','profile'].includes(kind)&&c.path.length===2)return el('strong',owner);
        const last=c.path.at(-1);
        const label=last==='services'?t.seerr:labels().get(last)??t[last]??last;
        return box('subject',el('strong',label),owner&&owner!==label&&small(owner));
    }
    function showTheirChanges(changes=page.theirChanges) {
        page.root.append(Object.assign(panel(h(t.other),...changes.map(c=>line(changeLabel(c),describe(c.after,c.path.at(-1))))),{className:'panel theirs'}));
    }
    function conflictView() {
        for(const c of page.conflicts) {
            function choose(mine) {
                if(mine)m.assign(page.doc,c);
                page.conflicts=page.conflicts.filter(x=>x!==c);
                if(!page.conflicts.length)m.prune(page.doc);
                render();
            }
            const id=c.path.at(-1);
            const x=changeText(c),say=v=>v?.mode==='user'||v===undefined&&c.path.at(-2)==='settings'?t.eachChooses:describe(v,id);
            const version=(title,v,label,mine)=>{
                const b=btn(label,()=>choose(mine));
                b.setAttribute('aria-label',label+', '+x.label+': '+say(v));
                return box('',small(title),el('p',el('strong',say(v))),b);
            };
            page.root.append(panel(sub(x.label),x.who&&small(x.who),box('compare',version(t.yourVersion,c.after,t.mine,true),version(t.theirVersion,c.theirs,t.theirs,false))));
        }
        // Overlapping changes are already shown beside the resolution buttons.
        const others=page.theirChanges.filter(other=>!page.conflicts.some(c=>
            c.path.slice(0,Math.min(c.path.length,other.path.length)).every((key,i)=>key===other.path[i])));
        if(others.length)showTheirChanges(others);
    }
    return {showTheirChanges,conflictView};
}
