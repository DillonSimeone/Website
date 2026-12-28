const $ = id => document.getElementById(id);
const labels = {
    laser:'Laser', '3dprinting':'3D printing', work:'Work', 'major-projects':'Major projects',
    'mini-projects':'Mini projects', esp32:'ESP32', shop:'Shop'
};
let state, view = 'mini-projects', editing, busy = false;
const cards = category => state.cards.filter(c => c.category === category && !c.hidden);
function element(tag, text, parent) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
}
function button(parent, text, run, label) {
    const el = element('button',text,parent);
    el.onclick = run;
    if (label) el.setAttribute('aria-label',label);
    return el;
}
async function sync(change, focusIndex) {
    if (busy) return;
    busy = true;
    $('error').textContent = '';
    $('status').textContent = change ? 'Saving…' : 'Checking local files…';
    try {
        const res = await fetch('/api', change && {
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({revision:state.revision, category:view, ...change})
        });
        const result = await res.json();
        if (!res.ok) throw Error(result.error);
        state = result;
        $('editor').close();
        render();
        $('status').textContent = (change ? 'Saved' : 'Audit complete') + ' · ' +
            new Date().toLocaleTimeString() + ' · ' + state.issues.length + ' issues across all sections';
        if (focusIndex !== undefined) $('rows').children[focusIndex]?.focus();
    } catch (e) {
        $('status').textContent = $('error').textContent = e.message;
    } finally { busy = false; }
}
function select(key) {
    if (busy) return;
    view = key;
    $('search').value = '';
    render();
    $('heading').focus();
}
function tab(parent,key,label,count) {
    const el = button($(parent),label,() => select(key));
    element('b',count,el);
    if (view === key) el.setAttribute('aria-current','page');
}
function render() {
    const hidden = state.cards.filter(c => c.hidden);
    const candidates = state.projects.filter(p => !p.ignored);
    $('stats').replaceChildren();
    $('sections').replaceChildren();
    tab('stats','all','Active',state.cards.length-hidden.length);
    tab('stats','hidden','Hidden',hidden.length);
    tab('stats','issues','Issues',state.issues.length);
    tab('stats','discover','Discover',candidates.length);
    for (const cat of state.categories) tab('sections',cat,labels[cat],cards(cat).length);
    tab('sections','excluded','Excluded',state.ignored.length);
    const category = state.categories.includes(view);
    $('add').hidden = $('normalize').hidden = !category;
    $('heading').tabIndex = -1;
    $('heading').textContent = labels[view] || {all:'Active cards',hidden:'Hidden cards',issues:'Audit report',discover:'Unlinked folders',excluded:'Excluded folders'}[view];
    $('hint').textContent = ({
        all:'Choose a section to reorder cards.',
        issues:'Checks numbering, headings, wrappers, link classes, image alt attributes and local paths. External URLs are skipped.',
        discover:'Top-level folders without direct card links. Some may be listed inside project hubs. Excluding a folder only hides this suggestion.',
        excluded:'These paths are skipped by discovery. Public files are unchanged.',
        hidden:'Restored cards go to the end of their section. Commented drafts require source review.'
    })[view] || 'Drag cards or use the arrows to reorder. Changes save immediately.';
    renderRows();
}
function row(title,detail) {
    const el = element('article','',$('rows'));
    el.tabIndex = -1;
    const copy = element('div','',el);
    element('strong',title,copy);
    element('code',detail,copy);
    return el;
}
function renderRows() {
    if (!state) return;
    $('rows').replaceChildren();
    const q = $('search').value.trim().toLowerCase();
    const matches = text => text.toLowerCase().includes(q);
    if (view === 'issues') {
        for (const i of state.issues) {
            if (matches(i.message+i.category+i.filename)) button(row(i.message,i.category+'/'+i.filename),'Open section',()=>select(i.category));
        }
    } else if (view === 'discover' || view === 'excluded') {
        const excluded = view === 'excluded';
        const paths = excluded ? state.ignored.map(name=>({name})) : state.projects.filter(p=>!p.ignored);
        for (const p of paths) {
            if (!matches(p.name)) continue;
            const el = row(p.name,excluded ? 'Excluded from discovery' : p.page || 'No top-level HTML page');
            button(el,excluded?'Include':'Exclude',()=>sync({action:'exclude',filename:p.name}));
        }
    } else {
        const list = view === 'all' || view === 'hidden' ? state.cards.filter(c=>c.hidden === (view==='hidden')) : cards(view);
        const move = (from,to) => {
            if (from === to || from < 0 || from >= list.length) return;
            const files = list.map(c=>c.filename);
            files.splice(to,0,files.splice(from,1)[0]);
            sync({action:'reorder',files},to);
        };
        let dragging;
        list.forEach((c,i)=>{
            const {title,filename,category} = c;
            if (!matches(title+filename+category)) return;
            const el = row(title || c.slug,category+'/'+filename);
            const change = action=>sync({action,filename,category});
            if (c.hidden) {
                if (c.commented) element('small','Commented draft',el);
                else button(el,'Restore',()=>{if(confirm('Publish '+title+' at the end of '+labels[category]+'?')) change('restore')});
                return;
            }
            if (view === category && !q) {
                el.draggable = true;
                el.ondragstart = e=>{dragging=i; e.dataTransfer.setData('text/plain',filename)};
                el.ondragover = e=>{e.preventDefault();el.classList.add('over')};
                el.ondragleave = el.ondragend = ()=>el.classList.remove('over');
                el.ondrop = e=>{
                    e.preventDefault();
                    el.classList.remove('over');
                    if (list[dragging]?.filename === e.dataTransfer.getData('text/plain')) move(dragging,i);
                };
                button(el,'↑',()=>move(i,i-1),'Move '+title+' up').disabled = i===0;
                button(el,'↓',()=>move(i,i+1),'Move '+title+' down').disabled = i===list.length-1;
            }
            button(el,'Edit',()=>edit(c));
            button(el,'Hide',()=>change('hide'));
            button(el,'Delete',()=>{
                if (confirm('Permanently delete '+category+'/'+filename+'? Use Hide to keep the file.')) change('delete');
            }).className='danger';
        });
    }
    if (!$('rows').childElementCount) element('p',q?'No matches':view==='issues'?'All local checks passed.':'Nothing here yet.',$('rows'));
}
function edit(card) {
    editing = card;
    $('formTitle').textContent = card ? 'Edit card' : 'New card';
    $('title').value = card?.title || '';
    $('title').readOnly = !!card?.rich;
    $('slug').value = card?.slug || '';
    $('note').textContent = card?.rich ? 'Edit this linked title in HTML to preserve its formatting.' :
        card ? 'Renaming preserves the card body.' : 'Creates an active template. Complete the placeholder paths in the HTML before publishing.';
    $('error').textContent = '';
    $('editor').showModal();
}
$('title').oninput = () => {
    if (!editing) $('slug').value = $('title').value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
};
$('form').onsubmit = e=>{
    e.preventDefault();
    sync({action:editing?'edit':'create',category:editing?.category || view,filename:editing?.filename,title:$('title').value,slug:$('slug').value});
};
$('cancel').onclick = ()=>$('editor').close();
$('refresh').onclick = ()=>sync();
$('normalize').onclick = ()=>sync({action:'normalize'});
$('add').onclick = ()=>edit();
$('search').oninput = renderRows;
const root = document.documentElement;
root.dataset.theme = localStorage.theme || (matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
$('theme').onclick = ()=>{ localStorage.theme = root.dataset.theme = root.dataset.theme==='dark'?'light':'dark' };
sync();
