// A list to show, hide and put in order: by dragging, with the arrow keys, or one tap at a time.
export function create({t,dom:{el,box,btn,check,icon},words:{fmt}}) {
    // How far a pointer travels before a press becomes a drag, and how near an edge scrolls the list.
    const slack=4,edge=64;
    // `note` gives a row a second line. It follows the order and what is shown.
    function orderList(label,options,shown,note=()=>'') {
        const names=new Map(options.map(o=>[o.value,o.label])),on=new Set(shown);
        const keys=[...on,...options.map(o=>o.value).filter(v=>!on.has(v))];
        const list=Object.assign(el('ul'),{className:'order'}),status=Object.assign(el('p'),{className:'unseen'});
        list.setAttribute('aria-label',label);
        status.setAttribute('role','status');
        const rows=new Map(keys.map(key=>[key,row(key)]));
        list.append(...rows.values());
        annotate();

        function annotate() {for(const [key,item] of rows)item.note(note(key,keys,on));}
        function row(key) {
            const name=names.get(key)??key;
            const item=el('li');
            const mark=()=>{item.className=on.has(key)?'':'off';};
            const step=(shape,text,by)=>{
                const b=btn(icon(shape),()=>{move(key,keys.indexOf(key)+by);if(b.disabled)grip.focus();else b.focus();});
                b.setAttribute('aria-label',text+', '+name);
                return b;
            };
            const up=step('up',t.up,-1),down=step('down',t.down,1),steps=box('steps',up,down);
            const grip=btn(icon('grip'),()=>{
                const open=steps.hidden;
                for(const other of rows.values())other.opened(false);
                item.opened(open);
            },'grip');
            grip.setAttribute('aria-label',fmt(t.moveRow,name));
            grip.setAttribute('aria-description',t.moveHelp);
            grip.onkeydown=e=>{
                const to={ArrowUp:keys.indexOf(key)-1,ArrowDown:keys.indexOf(key)+1,Home:0,End:keys.length-1}[e.key];
                if(to==null||drag)return;
                e.preventDefault();
                move(key,to);
                grip.focus();
            };
            item.opened=open=>{steps.hidden=!open;grip.setAttribute('aria-expanded',open);};
            item.edges=()=>{up.disabled=keys[0]===key;down.disabled=keys.at(-1)===key;};
            item.opened(false);item.edges();mark();
            const tick=check(name,on.has(key),b=>{if(b)on.add(key);else on.delete(key);mark();annotate();}),line=el('small');
            item.note=text=>{line.textContent=text;line.hidden=!text;};
            tick.querySelector('span').append(line);
            item.append(tick,steps,grip);
            return item;
        }
        function move(key,to) {
            to=Math.max(0,Math.min(keys.length-1,to));
            if(to!==keys.indexOf(key))settle(()=>place(key,to));
            rows.get(key).scrollIntoView?.({block:'nearest'});
            status.textContent=fmt(t.position,names.get(key)??key,to+1,keys.length);
        }
        function place(key,to) {
            const focused=document.activeElement;
            keys.splice(to,0,...keys.splice(keys.indexOf(key),1));
            list.replaceChildren(...keys.map(k=>rows.get(k)));
            // Taking the rows out for a moment takes the focus away.
            if(list.contains(focused))focused.focus({preventScroll:true});
            for(const item of rows.values())item.edges();
            annotate();
        }
        // Change the list, then let every row glide from where it was seen to where it belongs.
        function settle(change) {
            const top=item=>item.getBoundingClientRect?.().top;
            const seen=[...rows.values()].map(item=>[item,top(item)]);
            change();
            if(globalThis.matchMedia?.('(prefers-reduced-motion:reduce)').matches)return;
            for(const [item,was] of seen) {
                const by=was-top(item);
                if(by)item.animate?.([{transform:`translateY(${by}px)`},{transform:'none'}],{duration:180,easing:'ease-out'});
            }
        }

        let drag;
        // A finger drags by the handle, so the rest of the row still scrolls. A mouse can take the row anywhere.
        list.onpointerdown=e=>{
            const item=e.target.closest('li'),grip=e.target.closest('.grip');
            if(drag||e.button||!item||!grip&&(e.pointerType!=='mouse'||e.target.closest('.steps')))return;
            const stop=new AbortController(),listen=(type,run)=>document.addEventListener(type,run,{signal:stop.signal,capture:true});
            drag={item,key:keys.find(k=>rows.get(k)===item),from:e.clientY,y:e.clientY,stop};
            const mine=run=>x=>{if(x.pointerId===e.pointerId)run(x);};
            listen('pointermove',mine(x=>{
                // The release can get lost, in a context menu or another app.
                if(!x.buttons){drop(false);return;}
                drag.y=x.clientY;
                if(!drag.tops&&Math.abs(drag.y-drag.from)>slack)lift(e.pointerId);
            }));
            listen('pointerup',mine(x=>{drag.y=x.clientY;drop(true);}));
            listen('pointercancel',mine(()=>drop(false)));
            // Escape puts the row back. It must not close the dialog too.
            listen('keydown',x=>{if(x.key==='Escape'&&drag.tops){x.preventDefault();x.stopPropagation();drop(false);}});
        };
        function lift(pointer) {
            const boxes=keys.map(k=>rows.get(k).getBoundingClientRect());
            const scroller=list.closest('.sheet-body');
            Object.assign(drag,{tops:boxes.map(b=>b.top-boxes[0].top),heights:boxes.map(b=>b.height),at:keys.indexOf(drag.key),to:keys.indexOf(drag.key),scroller,scrolled:scroller.scrollTop});
            for(const other of rows.values())other.opened(false);
            list.setPointerCapture(pointer);
            list.dataset.dragging='';drag.item.dataset.held='';
            frame();
        }
        // Everything follows from how far the row has travelled. Nothing depends on earlier moves.
        function follow() {
            const {tops,heights,at,item,scroller}=drag,last=keys.length-1;
            const by=Math.max(-tops[at],Math.min(tops[last]+heights[last]-tops[at]-heights[at],drag.y-drag.from+scroller.scrollTop-drag.scrolled));
            const middle=i=>tops[i]+heights[i]/2;
            const before=keys.findIndex((_,i)=>i<at&&tops[at]+by<middle(i)),after=keys.findLastIndex((_,i)=>i>at&&tops[at]+heights[at]+by>middle(i));
            drag.to=before>=0?before:after>=0?after:at;
            item.style.transform=`translateY(${by}px)`;
            keys.forEach((k,i)=>{
                if(i!==at)rows.get(k).style.transform=i<at&&i>=drag.to?`translateY(${heights[at]}px)`:i>at&&i<=drag.to?`translateY(${-heights[at]}px)`:'';
            });
        }
        // Once per frame, so the row also stays with the pointer when the list scrolls under it.
        function frame() {
            if(!drag?.tops)return;
            const {top,bottom}=drag.scroller.getBoundingClientRect();
            const speed=drag.y<top+edge?drag.y-top-edge:drag.y>bottom-edge?drag.y-bottom+edge:0;
            if(speed)drag.scroller.scrollTop+=Math.max(-edge,Math.min(edge,speed))/5;
            follow();
            requestAnimationFrame(frame);
        }
        function drop(keep) {
            if(drag.tops)follow();
            const {tops,to,at,key,item,stop}=drag;
            stop.abort();
            drag=null;
            if(!tops)return;
            // The release also counts as a click on the row. It must not tick it.
            const swallow=e=>{e.preventDefault();e.stopPropagation();};
            document.addEventListener('click',swallow,{capture:true});
            setTimeout(()=>document.removeEventListener('click',swallow,{capture:true}));
            settle(()=>{
                delete list.dataset.dragging;delete item.dataset.held;
                for(const other of rows.values())other.style.transform='';
                if(keep&&to!==at)place(key,to);
            });
            if(keep&&to!==at)status.textContent=fmt(t.position,names.get(key)??key,to+1,keys.length);
        }
        return {list:box('',list,status),value:()=>keys.filter(k=>on.has(k))};
    }
    return {orderList};
}
