const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3456;
const ROOT_DIR = path.resolve(__dirname, '../../');
const CONTENT_DIR = path.join(ROOT_DIR, 'src/content');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Category templates configuration
const TEMPLATES = {
    laser: 'hobby',
    '3dprinting': 'hobby',
    work: 'work',
    'major-projects': 'grid',
    'mini-projects': 'grid',
    esp32: 'grid',
    shop: 'shop'
};

function getTemplateContent(type, title) {
    if (type === 'hobby') {
        return `<div class="artwork">
    <h2>${title}</h2>
    <p>Description goes here...</p>
    <div class="medias">
        <div class="images">
            <img loading="lazy" data-src="./path/to/image.webp" alt="${title}">
        </div>
    </div>
</div>\n`;
    } else if (type === 'grid') {
        return `<div class="grid-item">
    <h2>${title}</h2>
    <p>Summary goes here...</p>
    <ul class="card-links card-actions">
        <li><a class="card-link" href="./path/to/project/index.html">Launch</a></li>
    </ul>
</div>\n`;
    } else if (type === 'shop') {
        return `<div class="grid-item">
    <h2>${title}</h2>
    <p>Product description goes here...</p>
    <div class="medias">
        <div class="images">
            <img loading="lazy" data-src="./path/to/product-image.webp" alt="${title}">
        </div>
    </div>
    <div class="shop-actions">
        <a href="mailto:dillonsimeone@gmail.com?subject=Commission%20Request%3A%20${encodeURIComponent(title)}&body=Hi%20Dillon%2C%0A%0AI%27d%20like%20to%20commission%20a%20custom%20build%20of%20this%20project%21%0A%0A" class="commission-button">Commission this project!</a>
    </div>
</div>\n`;
    } else {
        return `<div>
    <h2>${title}</h2>
    <p>Professional description...</p>
    <div class="medias">
        <div class="images">
            <img loading="lazy" data-src="./path/to/image.webp" alt="${title}">
        </div>
    </div>
</div>\n`;
    }
}



const { randomUUID, createHash } = require('node:crypto');
const assets = path.join(ROOT_DIR, 'public');
const exclusions = path.join(__dirname, 'excluded.json');
const heading = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i;
const visible = html => html.replace(/<!--[\s\S]*?-->/g, '');
const escapeHtml = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const decode = s => s.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"');
const numbered = (index, slug) => String(index + 1).padStart(2,'0') + '-' + slug + '.html';
function check(ok, message) {
    if (!ok) throw new Error(message);
}

function readCards(category) {
    const dir = path.join(CONTENT_DIR, category);
    return fs.readdirSync(dir, {withFileTypes:true})
        .filter(entry => entry.isFile() && /\.html(?:\.hidden)?$/.test(entry.name))
        .map(entry => {
            const filename = entry.name;
            const html = fs.readFileSync(path.join(dir,filename),'utf8');
            const hidden = filename.endsWith('.hidden');
            const prefix = filename.match(/^(\d+)-/)?.[1] || '';
            const slug = filename.replace(/^\d+-/,'').replace(/\.html(?:\.hidden)?$/,'');
            const titleHtml = html.match(heading)?.[1] || '';
            const title = decode(titleHtml.replace(/<[^>]+>/g,'').trim());
            return {category, filename, prefix, slug, title, hidden, html,
                rich: titleHtml.includes('<'), commented: !visible(html).trim()};
        }).sort((a,b) => a.hidden-b.hidden || Number(a.prefix)-Number(b.prefix) || a.filename.localeCompare(b.filename));
}

function snapshot() {
    const categories = Object.keys(TEMPLATES);
    const cards = categories.flatMap(readCards);
    const ignored = JSON.parse(fs.readFileSync(exclusions, 'utf8'));
    const revision = createHash('sha256').update(JSON.stringify([cards,ignored])).digest('hex');
    return {cards, categories, ignored, revision};
}

function audit(state) {
    const issues = [], linked = new Set(), projects = [];
    const counts = {};
    for (const card of state.cards) {
        if (card.hidden) continue;
        const {category,filename,slug} = card;
        const warn = message => issues.push({category,filename,message});
        const index = counts[category] || 0;
        counts[category] = index + 1;
        if (filename !== numbered(index,slug)) warn('Expected ' + numbered(index,slug));
        const html = visible(card.html);
        if (!heading.test(html) || !card.title) warn('Missing visible heading');
        if (!/^<div\b/i.test(html.trim())) warn('Check card wrapper');
        if (TEMPLATES[category] === 'grid' && !/\bgrid-item\b/.test(html)) warn('Missing grid-item');
        if (/<a\s(?![^>]*\bclass=)[^>]*>/i.test(html)) warn('Unstyled link');
        if (/<img\s(?![^>]*\balt=)[^>]*>/i.test(html)) warn('Image missing alt attribute');
        for (const [,raw] of html.matchAll(/\s(?:href|src|data-src|poster|data-zip-root)=["']([^'"]*)["']/gi)) {
            if (/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(raw)) continue;
            let local;
            try {
                local = decodeURIComponent(new URL(decode(raw),'http://localhost/').pathname).slice(1);
            } catch { warn('Invalid URL ' + raw); continue; }
            const target = path.resolve(assets,local);
            if (!local || !target.startsWith(assets + path.sep) || !fs.existsSync(target)) {
                warn('Missing local target ' + raw);
            } else {
                linked.add(local.split('/').slice(0,2).join('/').toLowerCase());
            }
        }
    }
    // Limit discovery to immediate project folders. Never crawl toolchains or builds.
    for (const section of ['Projects','MiniProjects','Work','ESP32Codes','Glue','Hobby']) {
        const dir = path.join(assets,section);
        if (!fs.existsSync(dir)) continue;
        for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
            const name = section + '/' + entry.name;
            if (!entry.isDirectory() || entry.name.startsWith('.') || linked.has(name.toLowerCase())) continue;
            const pages = fs.readdirSync(path.join(dir,entry.name)).filter(f => /\.html?$/i.test(f));
            projects.push({name, page: pages.includes('index.html') ? 'index.html' : pages[0] || '', ignored:state.ignored.includes(name)});
        }
    }
    return {issues, projects};
}

// Stage every changed file first so swaps never overwrite another card.
function commit(dir, changes) {
    const staged = [], written = [];
    try {
        for (const c of changes) {
            if (!c.from) continue;
            c.temp = path.join(dir,'.' + randomUUID() + '.tmp');
            fs.renameSync(path.join(dir,c.from),c.temp);
            staged.push(c);
        }
        for (const c of changes) {
            if (!c.to) continue;
            const dest = path.join(dir,c.to);
            const fd = fs.openSync(dest,'wx');
            written.push(dest);
            try { fs.writeFileSync(fd,c.html); } finally { fs.closeSync(fd); }
        }
    } catch (err) {
        for (const dest of written) fs.unlinkSync(dest);
        for (const c of staged) fs.renameSync(c.temp,path.join(dir,c.from));
        throw err;
    }
    for (const c of staged) fs.unlinkSync(c.temp);
}

function mutate(state, data) {
    const {action,category,filename,files} = data;
    check(data.revision === state.revision,'Content changed. Refresh before saving.');
    if (action === 'exclude') {
        const names = new Set(state.ignored);
        if (names.has(filename)) names.delete(filename);
        else {
            check(audit(state).projects.some(p => p.name === filename),'Unknown project');
            names.add(filename);
        }
        const tmp = exclusions + '.tmp';
        fs.writeFileSync(tmp,JSON.stringify([...names].sort(),null,2) + '\n');
        fs.renameSync(tmp,exclusions);
        return;
    }
    check(state.categories.includes(category),'Unknown category');
    const dir = path.join(CONTENT_DIR,category);
    const cards = state.cards.filter(c => c.category === category);
    let active = cards.filter(c => !c.hidden);
    const card = cards.find(c => c.filename === filename);
    const changes = [];
    if (action === 'reorder') {
        check(Array.isArray(files) && files.length === active.length &&
            new Set(files).size === active.length && active.every(c => files.includes(c.filename)), 'Invalid order');
        active = files.map(name => active.find(c => c.filename === name));
    } else if (action === 'create' || action === 'edit') {
        const title = data.title?.trim(), slug = data.slug;
        check(title && title.length <= 250 && typeof slug === 'string' && /^[\w-]{1,100}$/.test(slug),'Check title and slug');
        check(!cards.some(c => (action === 'create' || c !== card) && c.slug.toLowerCase() === slug.toLowerCase()), 'Slug already in use');
        if (action === 'create') {
            active.push({slug,html:getTemplateContent(TEMPLATES[category],escapeHtml(title))});
        } else {
            check(card && !card.hidden,'Select an active card');
            if (title !== card.title) {
                check(!card.rich && heading.test(card.html),'Edit formatted headings in the HTML file');
                card.html = card.html.replace(heading,match => match.slice(0,match.indexOf('>')+1) + escapeHtml(title) + '</h2>');
                card.edited = true;
            }
            card.slug = slug;
        }
    } else if (action === 'hide' || action === 'delete') {
        check(card && !card.hidden,'Select an active card');
        active = active.filter(c => c !== card);
        changes.push({from:filename,to:action === 'hide' ? filename+'.hidden' : null,html:card.html});
    } else if (action === 'restore') {
        check(card?.hidden && !card.commented,'Commented cards must be reviewed in the source first');
        check(!active.some(c => c.slug.toLowerCase() === card.slug.toLowerCase()),'Slug already active');
        active.push(card);
    } else check(action === 'normalize','Unknown action');
    active.forEach((c,i) => {
        const to = numbered(i,c.slug);
        if (to !== c.filename || c.edited) changes.push({from:c.filename,to,html:c.html});
    });
    commit(dir, changes);
}

const server = http.createServer(async (req,res) => {
    const host = req.headers.host;
    res.setHeader('Cache-Control','no-store');
    const json = (status,data) => {
        res.writeHead(status,{'Content-Type':'application/json'});
        res.end(JSON.stringify(data));
    };
    try {
        if (!['localhost:'+PORT,'127.0.0.1:'+PORT].includes(host) ||
            (req.headers.origin && req.headers.origin !== 'http://'+host)) return json(403,{error:'Local access only'});
        if (req.method === 'GET' && ['/','/app.js','/style.css'].includes(req.url)) {
            res.setHeader('Content-Type',({'/':'text/html','/app.js':'text/javascript','/style.css':'text/css'})[req.url] + '; charset=utf-8');
            return res.end(fs.readFileSync(path.join(PUBLIC_DIR,req.url === '/' ? 'index.html' : req.url)));
        }
        if (req.url !== '/api' || !['GET','POST'].includes(req.method)) return json(404,{error:'Unknown route'});
        if (req.method === 'POST') {
            check(req.headers['content-type'] === 'application/json','Expected JSON');
            let body = '';
            req.setEncoding('utf8');
            for await (const chunk of req) {
                body += chunk;
                check(body.length < 65536,'Request too large');
            }
            mutate(snapshot(),JSON.parse(body));
        }
        const state = snapshot();
        return json(200,{...state,...audit(state),cards:state.cards.map(({html,...card}) => card)});
    } catch (err) { json(400,{error:err.message}); }
});

if (require.main === module) server.listen(PORT,'127.0.0.1',() => {
    const url = 'http://127.0.0.1:' + PORT;
    console.log('Content Manager listening on ' + url);
    if (process.argv.includes('--open') && process.platform === 'win32') {
        require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler',url]);
    }
});
module.exports = {snapshot,audit,mutate,commit};
