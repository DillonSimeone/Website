// Local diagnostic only. Run with node grassStudy/check-driving.mjs
import puppeteer from 'puppeteer';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {compare} from './compare-driving.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const server=createServer(async(req,res)=>{
    try{
        const url=new URL(req.url,'http://localhost');
        if(url.pathname==='/api/status'){res.end('{}');return}
        const file=resolve(root,'.'+(url.pathname==='/configure/grass.json'?'/three.js/configure/grass.json':url.pathname));
        if(!file.startsWith(root)||file.includes('node_modules'+sep))throw Error();
        res.setHeader('Content-Type',({'.mjs':'application/javascript','.js':'application/javascript','.css':'text/css','.html':'text/html'})[extname(file)]||'application/octet-stream');
        res.end(await readFile(file));
    }catch{res.statusCode=404;res.end()}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
    browser=await puppeteer.launch({args:['--enable-unsafe-webgpu']});
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()!=='error'||!m.text().includes('404'))console.log(m.text())});
    await page.setViewport({width:960,height:600});
    if(process.env.BASELINE){
        page.on('requestfailed',r=>console.log(r.url(),r.failure()?.errorText));
        await page.goto(base+'/grassStudy/index.html');
        await page.waitForFunction(()=>window.grassLab?.grass?.rings?.length>2,{timeout:15000});
        console.log(await page.evaluate(async()=>{
            const {labCamera:c,perfGovernor:g,grass}=window.grassLab;
            const wait=ms=>new Promise(r=>setTimeout(r,ms));
            const {dist,yaw}=c;
            const samples=[];
            const record=()=>samples.push([g.getStatus().emaFps,g.getStatus().densityPercent,grass.getMetrics().activeBlades]);
            await wait(2000);record();
            for(let i=0;i<90;i++){
                c.dist=i%2?3:80;c.yaw=i*2;c.updateOrbit();
                await new Promise(requestAnimationFrame);
            }
            c.dist=dist;c.yaw=yaw;c.updateOrbit();record();
            // A controlled overload also exercises the 12% floor on fast hardware.
            for(let i=0;i<100;i++)g.update(.04);
            record();
            for(let i=0;i<5;i++){await wait(2000);record()}
            return samples;
        }));
        await page.goto(base+'/three.js/index.html');
        await page.waitForFunction(()=>window.game);
        await page.click('#btn-arcade');await page.click('#garage-start-btn');
        await page.waitForFunction(()=>game.state==='RACE');
        await page.keyboard.down('w');
        console.log('Three.js',await page.evaluate(async()=>{
            const times=[];let last=performance.now();
            while(times.length<240){
                await new Promise(requestAnimationFrame);
                const now=performance.now();times.push(now-last);last=now;
            }
            times.sort((a,b)=>a-b);
            return [times[120],times[228],game.world.grass.getMetrics()];
        }));
        await page.keyboard.up('w');
        await page.goto(base+'/driving/world.mjs');
        await compare(page,base);
    }
    await page.goto(base+'/driving/world.mjs');
    console.log(await page.evaluate(async()=>{
        const {startRenderer}=await import('/driving/renderer.mjs');
        const {newRun}=await import('/driving/world.mjs');
        const {carMesh}=await import('/driving/models.mjs');
        const c=document.createElement('canvas');c.style='width:860px;height:540px';
        document.body.replaceChildren(c);
        const r=await startRenderer(c,console.error);
        r.d.pushErrorScope('validation');
        r.mesh('player',carMesh());
        const run=newRun('drive',123);
        for(let i=0;i<3;i++)r.render(run,{color:[1,.17,.01],pattern:0,level:2,orbit:0,zoom:8,clock:0,rain:0,theme:0});
        await r.d.queue.onSubmittedWorkDone();
        const e=await r.d.popErrorScope();
        if(e)throw Error(e.message);
        return '3 WebGPU frames passed';
    }));
    if(process.env.CAPTURE)await page.screenshot({path:'driving-check.png'});
    await page.goto(base+'/play/index.html');
    await page.waitForSelector('#menu',{visible:true,timeout:10000});
    if(process.env.CAPTURE)await page.screenshot({path:'driving-check.png'});
    await page.click('#endless');
    await page.click('#yaw');
    await page.click('#reset');
    if(process.env.CAPTURE)await page.screenshot({path:'garage-check.png'});
    await page.click('#start');
    await page.keyboard.down('w');
    console.log('Native frame times',await page.evaluate(async()=>{
        const samples=[];
        let last=performance.now();
        while(samples.length<240){
            await new Promise(requestAnimationFrame);
            const now=performance.now();samples.push(now-last);last=now;
        }
        samples.sort((a,b)=>a-b);
        return {median:samples[120],p95:samples[228],over20ms:samples.filter(t=>t>20).length};
    }));
    console.log(await page.evaluate(()=>['speed','perf','distance','state'].map(id=>document.getElementById(id).textContent)));
    assert.ok(Number(await page.$eval('#speed',e=>e.textContent))>0);
    await page.keyboard.up('w');
    await page.keyboard.press('Escape');
    await page.click('#retry');
    await page.click('#pause');
    await page.click('#return');
    await page.click('#mode');
    await page.click('#start');
    await page.keyboard.down('w');
    await page.waitForSelector('#upgrade',{visible:true,timeout:30000});
    await page.keyboard.up('w');
    await page.click('[data-up="0"]');
    await page.waitForFunction(()=>document.querySelector('#level').textContent.startsWith('LV 2'));
    console.log('Both modes, restart and upgrade passed');
    await page.setViewport({width:390,height:844,hasTouch:true,isMobile:true});
    await page.goto(base+'/driving/index.html');
    await page.waitForSelector('#endless',{visible:true});
    await page.tap('#endless');
    await page.waitForSelector('#garage',{visible:true});
    if(process.env.CAPTURE)await page.screenshot({path:'mobile-check.png'});
    await page.$eval('#start',el=>el.scrollIntoView({block:'center'}));
    await page.tap('#start');
    await page.waitForSelector('[data-key="forward"]',{visible:true});
    const xy=await page.$eval('[data-key="forward"]',el=>{
        const r=el.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];
    });
    await page.touchscreen.touchStart(...xy);
    await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>10);
    await page.touchscreen.touchEnd();
    console.log('Touch throttle passed');
    await page.evaluateOnNewDocument(()=>Object.defineProperty(navigator,'gpu',{value:undefined}));
    await page.goto(base+'/play/index.html',{waitUntil:'domcontentloaded'}).catch(()=>{});
    await page.waitForFunction(()=>location.pathname==='/three.js/index.html');
    console.log('Fallback passed');
    assert.deepEqual(errors,[]);
}finally{await browser?.close();server.close()}
