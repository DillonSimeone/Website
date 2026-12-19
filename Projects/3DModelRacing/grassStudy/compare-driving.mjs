// Render-only comparison. Match submitted blade counts, viewport, FOV and
// relative camera path. Geometry, shader cost and lighting still differ.
export async function compare(page,base){
    const angles=Array.from({length:120},(_,i)=>Math.sin(i*Math.PI/60)*.8);
    const native=await page.evaluate(async angles=>{
        const {startRenderer}=await import('/driving/renderer.mjs');
        const {newRun}=await import('/driving/world.mjs');
        const {carMesh}=await import('/driving/models.mjs');
        const c=document.createElement('canvas');
        c.style='position:fixed;inset:0;width:960px;height:600px';
        document.body.replaceChildren(c);
        const r=await startRenderer(c,console.error);
        r.mesh('player',carMesh());
        const run=newRun('drive',1234);
        const draw=orbit=>r.render(run,{color:[1,.17,.01],pattern:0,level:3,orbit,zoom:8,clock:0,rain:0,theme:0});
        const d=r.d;
        const buf=d.createBuffer({size:angles.length*16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
        for(const [i,a] of angles.entries()){
            draw(a);
            const encoder=d.createCommandEncoder();
            encoder.copyBufferToBuffer(r.args,0,buf,i*16,16);
            d.queue.submit([encoder.finish()]);
            if(i%10===9)await d.queue.onSubmittedWorkDone();
        }
        await buf.mapAsync(GPUMapMode.READ);
        const args=new Uint32Array(buf.getMappedRange());
        const counts=angles.map((_,i)=>args[i*4+1]*args[i*4]/12);
        buf.destroy();
        const frames=[];
        let last=await new Promise(requestAnimationFrame);
        for(const a of angles){
            draw(a);
            const now=await new Promise(requestAnimationFrame);
            frames.push(now-last);last=now;
        }
        r.destroy();
        return {counts,frames};
    },angles);
    await page.goto(base+'/three.js/index.html');
    await page.waitForFunction(()=>window.game);
    await page.click('#btn-arcade');await page.click('#garage-start-btn');
    await page.waitForFunction(()=>game.state==='RACE');
    const legacy=await page.evaluate(async({counts,angles})=>{
        const {camera,player,world,renderer,raceScene}=game;
        game.state='BENCHMARK';
        renderer.setPixelRatio(1);renderer.setSize(960,600);
        camera.fov=2*Math.atan(1/1.48)*180/Math.PI;
        camera.updateProjectionMatrix();
        world.grass.setActiveRingLimit(6);
        const rings=world.grass.rings.filter(r=>r.mesh.visible);
        const pool=rings.reduce((n,r)=>n+r.maxInstances,0);
        function draw(i){
            let remain=counts[i];
            for(const [j,r] of rings.entries()){
                const n=j===rings.length-1?remain:Math.floor(counts[i]*r.maxInstances/pool);
                if(n>r.maxInstances)throw Error('Insufficient blade pool');
                r.geometry.instanceCount=n;remain-=n;
            }
            const a=angles[i];
            camera.position.copy(player.position);
            camera.position.x-=Math.sin(a)*8;
            camera.position.z+=Math.cos(a)*8;
            camera.position.y+=3.37;
            camera.rotation.set(-.22,-a,0,'YXZ');
            world.update(0,camera.position,player.position,[player.position],camera,null);
            renderer.render(raceScene,camera);
        }
        for(let i=0;i<15;i++){draw(i);await new Promise(requestAnimationFrame)}
        let last=await new Promise(requestAnimationFrame);
        const frames=[];
        for(let i=0;i<angles.length;i++){
            draw(i);
            const now=await new Promise(requestAnimationFrame);
            frames.push(now-last);last=now;
        }
        return frames;
    },{angles,counts:native.counts});
    const metrics=frames=>{
        frames.sort((a,b)=>a-b);
        return {median:frames[60],p95:frames[114],over20ms:frames.filter(t=>t>20).length};
    };
    console.log('Controlled orbit', {minBlades:Math.min(...native.counts),maxBlades:Math.max(...native.counts),
        WebGPU:metrics(native.frames),Three:metrics(legacy)});
}
