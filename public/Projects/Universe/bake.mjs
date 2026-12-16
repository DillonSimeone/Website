// Refresh the bundled catalog only after validating the full replay.
import {writeFileSync,renameSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {buildManifest} from './universe-export.mjs';
import {normalize,snapshot} from './data.mjs';

const cwd=fileURLToPath(new URL('.',import.meta.url));
const output='universe-manifest.json';
const {manifest,commits,eventCount}=buildManifest(cwd,output);
const city=normalize(manifest);
const active=city.files.filter(f=>snapshot(f,manifest.asOf,'history'));
console.log({commits,events:eventCount,active:active.length,total:city.files.length,
    counted:active.filter(f=>f.lines!=null).length, timeline:city.timeline});
writeFileSync(cwd+output+'.tmp',JSON.stringify(manifest));
renameSync(cwd+output+'.tmp',cwd+output);
