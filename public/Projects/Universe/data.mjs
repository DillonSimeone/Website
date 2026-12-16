function check(condition, message) {
    if (!condition) throw new Error(message);
}

function pathOf(value) {
    check(typeof value === 'string', 'Missing file path');
    const path = value.replaceAll('\\', '/').replace(/^\//, '');
    check(!/[\x00-\x1f]/.test(path) && path.split('/').every(s => s && s !== '.' && s !== '..'),
        'Invalid path: ' + value);
    return path;
}

function metric(value, label, optional = true) {
    if (optional && value == null) return null;
    check(Number.isSafeInteger(value) && value >= 0, 'Invalid ' + label);
    return value;
}

function flatten(roots) {
    const files = [], stack = [...roots];
    while (stack.length) {
        const node = stack.pop();
        check(node && ['file', 'dir'].includes(node.type), 'Invalid legacy entry');
        if (node.type === 'file') files.push(node);
        else if (node.children) {
            for (const child of [node.children].flat()) stack.push(child);
        }
    }
    return files;
}

export function hash(path) {
    let h = 2166136261;
    for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 16777619);
    return h >>> 0;
}

function normalizeFile(raw) {
    const key = pathOf(raw?.path);
    const parts = key.split('/');
    const name = parts.pop();
    const ext = name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
    const read = (field, optional) => metric(raw[field], key + ' ' + field, optional);
    const history = raw.history ?? [];
    check(Array.isArray(history), 'Invalid history: ' + key);
    let previous = -1;
    for (const event of history) {
        check(Array.isArray(event) && event.length === 4, 'Invalid history tuple: ' + key);
        event.forEach((n, i) => metric(n, key + ' history[' + i + ']', i !== 0));
        check(event[0] > previous, 'Unordered history: ' + key);
        previous = event[0];
    }
    const created = read('created'), lastCommit = read('lastCommit');
    check(created == null || lastCommit == null || created <= lastCommit, 'Invalid dates: ' + key);
    const stableID = raw.id ?? key;
    check(typeof stableID === 'string' && stableID.length > 0, 'Invalid id: ' + key);
    return {
        stableID, path: '/' + key, name, ext, type: 'file', depth: parts.length,
        folder: parts.join('/'), seed: hash(stableID), size: read('size', false),
        lines: read('lines'), churn: read('churn'), created, lastCommit, history
    };
}

export function snapshot(file, time, mode) {
    const events = file.history;
    if (events.length) {
        let lo = 0, hi = events.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (events[mid][0] <= time) lo = mid + 1;
            else hi = mid;
        }
        if (!lo || events[lo - 1][1] === null) return null;
        const [lastCommit, size, lines, churn] = events[lo - 1];
        return { size, lines, churn, lastCommit };
    }
    if (file.created != null && file.created > time) return null;
    if (mode === 'filter' && file.lastCommit != null && file.lastCommit > time) return null;
    return { size: file.size, lines: file.lines, churn: file.churn, lastCommit: file.lastCommit };
}

function scoreGraph(files, edges) {
    check(Array.isArray(edges), 'Invalid edges');
    const ids = new Map(files.map(f => [f.path.slice(1), f.id]));
    const inbound = files.map(() => new Set());
    let unresolved = 0;
    for (const edge of edges) {
        check(Array.isArray(edge) && edge.length === 2, 'Invalid edge');
        const [from, to] = edge.map(p => ids.get(pathOf(p)));
        if (from == null || to == null) unresolved++;
        else if (from !== to) inbound[to].add(from);
    }
    const counts = inbound.map(s => s.size).filter(Boolean).sort((a,b) => a-b);
    const ranks = new Map();
    // Lower percentile for ties prevents an all-equal graph from becoming all gold.
    counts.forEach((n,i) => {
        if (!ranks.has(n)) ranks.set(n, counts.length === 1 ? 1 : i / (counts.length - 1));
    });
    const pairs = [];
    files.forEach((file,i) => {
        file.centrality = ranks.get(inbound[i].size) ?? 0;
        for (const from of inbound[i]) pairs.push(from, i);
    });
    return { edges: new Uint32Array(pairs), unresolved };
}

import {layout} from './districts.mjs';

export function normalize(data, source = 'manifest') {
    const legacy = Array.isArray(data);
    check(legacy || (data?.version === 1 && Array.isArray(data.files)), 'Expected manifest v1');
    const raw = legacy ? flatten(data) : data.files;
    check(raw.length > 0, 'No files found');
    const files = raw.map(normalizeFile).sort((a,b) => a.stableID < b.stableID ? -1 : a.stableID > b.stableID ? 1 : 0);
    const paths = new Set();
    let dated = 0, histories = 0, start = Infinity, end = 0;
    files.forEach((file,id) => {
        check(!paths.has(file.path) && file.stableID !== files[id-1]?.stableID, 'Duplicate file: ' + file.path);
        paths.add(file.path);
        file.id = id;
        if (file.history.length) histories++;
        if (file.lastCommit != null || file.history.length) dated++;
        for (const t of [file.created,file.lastCommit,file.history[0]?.[0],file.history.at(-1)?.[0]]) {
            if (t != null) { start = Math.min(start,t); end = Math.max(end,t); }
        }
    });
    const asOf = metric(data.asOf, 'asOf') ?? end;
    check(asOf >= end, 'asOf precedes file events');
    const mode = histories === files.length ? 'history' : dated ? 'filter' : 'disabled';
    if (data.repo != null) parseRepo('https://github.com/' + data.repo);
    check(data.ref == null || typeof data.ref === 'string' && data.ref.length > 0, 'Invalid ref');
    return {
        source, repo: data.repo ?? null, ref: data.ref ?? 'main', files,
        timeline: { mode, dated, histories, start: dated ? start : null, asOf },
        ...scoreGraph(files, data.edges ?? []), ...layout(files)
    };
}

function parseRepo(url) {
    const match = /^https:\/\/github\.com\/([a-z\d-]+\/[\w.-]+)\/?$/i.exec(url);
    check(match && !['.','..'].includes(match[1].split('/')[1]), 'Expected https://github.com/owner/repo');
    return match[1];
}

async function github(url, ref, request) {
    const repo = parseRepo(url);
    const get = async path => {
        const response = await request('https://api.github.com/repos/' + repo + path);
        const reset = response.headers.get('x-ratelimit-reset');
        const suffix = response.status === 403 && reset ? ' · reset ' + new Date(Number(reset)*1000).toUTCString() : '';
        check(response.ok, 'GitHub HTTP ' + response.status + suffix);
        return response.json();
    };
    const branch = ref || (await get('')).default_branch;
    const commit = await get('/commits/' + encodeURIComponent(branch));
    const tree = '/git/trees/' + commit.commit.tree.sha;
    const initial = await get(tree + '?recursive=1');
    const files = [];
    const queue = initial.truncated ? [[tree,'']] : [];
    function collect(entries, prefix, recurse) {
        for (const entry of entries) {
            const path = prefix + entry.path;
            if (entry.type === 'tree' && recurse) queue.push(['/git/trees/' + entry.sha, path + '/']);
            if (entry.type === 'blob' && entry.mode !== '120000') files.push({path, size:entry.size});
        }
    }
    if (!initial.truncated) collect(initial.tree, '', false);
    while (queue.length) {
        await Promise.all(queue.splice(0,4).map(async ([path,prefix]) => {
            const result = await get(path);
            check(!result.truncated, 'Incomplete GitHub subtree: ' + prefix);
            collect(result.tree, prefix, true);
        }));
    }
    return normalize({version:1,repo,ref:commit.sha,files}, 'github');
}

export function repositoryURL(value){
    const clean=value.trim().replace(/\/$/,'').replace(/\.git$/i,'');
    const ownerRepo=parseRepo(clean.includes('://')?clean:'https://github.com/'+clean);
    return 'https://github.com/'+ownerRepo;
}

export async function loadCity({repo, ref, file} = {}, request = fetch) {
    if(file){
        let raw;
        try{raw=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}
        catch{throw Error('Cannot read this JSON. Choose a Universe export.');}
        const city=normalize(raw,'local');
        city.filename=file.name;
        return city;
    }
    if (repo) return github(repo, ref, request);
    const manifest = await request('./universe-manifest.json');
    // Static SPA hosts can return the HTML entry point for missing JSON.
    if (manifest.status === 404 || (manifest.ok && manifest.headers.get('content-type')?.includes('text/html'))) {
        const legacy = await request('./universe-data.json');
        check(legacy.ok, 'Legacy data HTTP ' + legacy.status);
        return normalize(await legacy.json(), 'legacy');
    }
    check(manifest.ok, 'Manifest HTTP ' + manifest.status);
    const data = await manifest.json();
    check(!Array.isArray(data), 'Expected manifest v1');
    return normalize(data);
}
