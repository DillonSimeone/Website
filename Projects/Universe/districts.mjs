// Local plans are packed from the center out. Every plan has a perimeter
// walk connected to its neighbors, plus an approach point for each portal.
const tau=Math.PI*2;
const polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)];
function plan(ids,kind,seed){
    const lots=[],roads=[];
    const line=(a,b)=>roads.push([...a,...b]);
    const place=([x,z],[u,v])=>lots.push([x,z,Math.atan2(u-x,v-z),u,v]);
    function loop(radius,n=32){
        for(let i=0;i<n;i++)line(polar(radius,tau*i/n),polar(radius,tau*(i+1)/n));
    }
    let radius=0;
    if(kind==='cathedral'){
        const arms=ids.length>110?18:ids.length>70?14:8;
        const start=Math.ceil(10.8/Math.sin(Math.PI/arms));
        const hub=start-12;
        place([0,0],[hub,0]);
        loop(hub,arms*2);
        radius=start+15*(Math.ceil((ids.length-1)/arms)-1);
        for(let i=0;i<arms;i++){
            const a=tau*i/arms;
            line(polar(hub,a),polar(radius+11,a));
        }
        for(let i=0;i<ids.length-1;i++){
            const a=tau*(i%arms)/arms,r=start+15*Math.floor(i/arms);
            place(polar(r,a+Math.PI/arms),polar(r*Math.cos(Math.PI/arms),a));
        }
    }else if(['observatory','crescent','garden'].includes(kind)){
        const garden=kind==='garden',arc=kind==='crescent';
        for(let r=garden?27:21;lots.length<ids.length;r+=24){
            const gap=arc?1.48:2*Math.asin(12/r);
            const span=tau-gap;
            const n=Math.min(ids.length-lots.length,Math.floor(span*r/(garden?20:15)));
            loop(r-12);
            for(let i=0;i<n;i++){
                const a=gap*.5+span*(i+.5)/n;
                place(polar(r,a),polar(r-12,a));
            }
            radius=r;
        }
        line([9,0],[radius+11,0]);
    }else if(kind==='cloister'||kind==='citadel'){
        if(kind==='citadel')place([0,0],[14,0]);
        for(let r=26;lots.length<ids.length;r+=25){
            const steps=Math.floor((2*r-30)/13)+1;
            const n=Math.min(steps*4,ids.length-lots.length);
            for(let i=0;i<4;i++){
                const a=i*Math.PI/2, c=Math.cos(a),s=Math.sin(a);
                const pt=(x,z)=>[x*c-z*s,x*s+z*c];
                const d=r-12;
                line(pt(d,-d),pt(d,d));
                const count=Math.floor((n+3-i)/4);
                for(let j=0;j<count;j++){
                    const v=count===1?0:(r-15)*(2*j/(count-1)-1);
                    place(pt(r,v),pt(d,v));
                }
            }
            radius=r;
        }
        // Follow the clear diagonal through the open corners of each square.
        line([14,14],[radius+11,radius+11]);
    }else{
        const irregular=kind==='quarter';
        const cols=Math.ceil(Math.sqrt(ids.length*1.78));
        const rows=Math.ceil(ids.length/cols);
        const spacing=irregular?16:13;
        radius=Math.max((cols-1)*spacing/2+1,Math.ceil(rows/2)*23);
        for(let j=0;j<Math.ceil(rows/2);j++){
            const z=(j-(Math.ceil(rows/2)-1)/2)*46;
            line([-radius-11,z],[radius+11,z]);
            for(const sign of [-1,1]){
                const n=Math.min(cols,ids.length-lots.length);
                for(let i=0;i<n;i++){
                    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
                    const x=(i-(n-1)*.5)*spacing+(irregular?(seed%17-8)*.11:0);
                    const offset=irregular?11+(seed>>>8)%5:12;
                    place([x,z+sign*offset],[x+(irregular?(seed%7-3)*.65:0),z]);
                }
            }
        }
    }
    const half=Math.ceil((radius+12)/4)*4;
    // Extend the access lanes to the parcel edge after rounding.
    for(const road of roads)for(let k=0;k<4;k++){
        if(Math.abs(Math.abs(road[k])-radius-11)<.001)road[k]=Math.sign(road[k])*half;
    }
    return {ids,kind,lots,roads,half};
}

export function layout(files){
    const folders=new Map();
    for(const file of files){
        if(!folders.has(file.folder))folders.set(file.folder,[]);
        folders.get(file.folder).push(file.id);
    }
    const districts=[...folders].sort((a,b)=>b[1].length-a[1].length);
    const types=['cathedral','observatory','citadel','crescent','cloister','quarter','procession','garden'];
    const plans=[];
    function add(ids){
        const seed=files[ids[0]].seed;
        let kind=types[plans.length%types.length];
        if(ids.length<18)kind=['garden','quarter','procession','cloister','observatory'][seed%5];
        if(kind==='cathedral'||kind==='citadel'){
            const largest=ids.reduce((a,b)=>files[a].size>files[b].size?a:b);
            const k=ids.indexOf(largest);
            [ids[0],ids[k]]=[largest,ids[0]];
        }
        plans.push(plan(ids,kind,seed));
    }
    let pocket=[];
    for(const [,ids] of districts){
        if(ids.length<10){
            pocket.push(...ids);
            if(pocket.length>=32){add(pocket);pocket=[];}
        }else for(let i=0;i<ids.length;i+=180)add(ids.slice(i,i+180));
    }
    if(pocket.length)add(pocket);
    plans.sort((a,b)=>b.half-a.half);
    const lots=new Float32Array(files.length*4),approaches=new Float32Array(files.length*2);
    const streets=[], precincts=[];
    const units=Math.ceil(Math.sqrt(plans.reduce((s,p)=>s+p.half**2,0))/8);
    const quadrants=Array.from({length:4},()=>new Uint32Array(Math.max(units,plans[0].half/4)));
    const edges=new Set();
    function edge(x,z,X,Z){
        const key=[x,z,X,Z].join(',');
        if(!edges.has(key)){edges.add(key);streets.push(x,z,X,Z);}
    }
    let extent=0;
    for(const p of plans){
        const n=p.half/4;
        let best=Infinity,col,row,q;
        for(let j=0;j<4;j++){
            const skyline=quadrants[j];
            for(let i=0;i+n<=skyline.length;i++){
                let y=0;
                for(let k=i;k<i+n;k++)y=Math.max(y,skyline[k]);
                const cost=(i+n/2)**2+(y+n/2)**2;
                if(cost<best){best=cost;col=i;row=y;q=j;}
            }
        }
        quadrants[q].fill(row+n,col,col+n);
        const x=(q&1?-1:1)*(col*8+p.half+10);
        const z=(q&2?-1:1)*(row*8+p.half+10);
        const a=x-p.half,b=x+p.half,c=z-p.half,d=z+p.half;
        extent=Math.max(extent,Math.abs(x)+p.half,Math.abs(z)+p.half);
        edge(a,c,b,c);edge(a,d,b,d);edge(a,c,a,d);edge(b,c,b,d);
        if(col===0)edge(0,c,Math.sign(x)*10,c);
        if(row===0)edge(a,0,a,Math.sign(z)*10);
        for(const [u,v,U,V] of p.roads)edge(x+u,z+v,x+U,z+V);
        p.lots.forEach(([u,v,yaw,X,Z],i)=>{
            const id=p.ids[i];
            // The empty hub is bounded by the first walk, including its chord sag.
            const center=i===0&&(p.kind==='cathedral'||p.kind==='citadel');
            const limit=center?Math.min(34,Math.floor((Math.hypot(X,Z)-4)*Math.SQRT2)):10;
            lots.set([x+u,z+v,yaw,limit],id*4);
            approaches.set([x+X,z+Z],id*2);
        });
        precincts.push({x,z,half:p.half,kind:p.kind});
    }
    edge(-extent,0,extent,0);edge(0,-extent,0,extent);
    return {lots,approaches,precincts,streets:new Float32Array(streets),districts};
}
