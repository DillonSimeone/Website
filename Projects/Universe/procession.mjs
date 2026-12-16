// Closed nonuniform Hermite form of centripetal Catmull-Rom.
function perimeter({x,z,half:h}){
    const knots=[], curve=[], distances=[0];
    for(let side=0;side<4;side++){
        for(let t of [-h+4,-h+9,0,h-9,h-4]){
            let v=-h;
            for(let i=0;i<side;i++) [t,v]=[-v,t];
            knots.push([x+t,z+v]);
        }
    }
    const step=(a,b)=>Math.sqrt(Math.hypot(a[0]-b[0],a[1]-b[1]));
    const n=knots.length;
    for(let i=0;i<n;i++){
        const [a,b,c,d]=[-1,0,1,2].map(j=>knots[(i+j+n)%n]);
        const l=step(a,b),m=step(b,c),r=step(c,d);
        for(let j=0;j<64;j++){
            const t=j/64;
            curve.push(b.map((p,k)=>{
                const delta=c[k]-p;
                const u=m*((p-a[k])/l-(c[k]-a[k])/(l+m))+delta;
                const v=m*((d[k]-c[k])/r-(d[k]-p)/(m+r))+delta;
                return p+t*t*(3-2*t)*delta+t*(1-t)*((1-t)*u-t*v);
            }));
        }
    }
    curve.push(curve[0]);
    for(let i=1;i<curve.length;i++)distances.push(distances[i-1]+step(curve[i-1],curve[i])**2);
    const length=distances.at(-1), row=new Float32Array(2048);
    let j=1;
    for(let i=0;i<256;i++){
        const arc=i*length/256;
        while(distances[j]<arc)j++;
        const t=(arc-distances[j-1])/(distances[j]-distances[j-1]);
        const [X,Z]=curve[j-1].map((p,k)=>p+(curve[j][k]-p)*t);
        row.set([X,.34,Z,length],4*i);
    }
    for(let i=0;i<256;i++){
        const a=4*((i+255)%256),b=4*((i+1)%256);
        const dx=row[b]-row[a],dz=row[b+2]-row[a+2],s=Math.hypot(dx,dz);
        row.set([dx/s,0,dz/s,0],1024+4*i);
    }
    return row;
}

export function procession({lots,precincts}){
    const extent=Math.max(...precincts.map(p=>Math.max(Math.abs(p.x),Math.abs(p.z))+p.half));
    const size=Math.ceil(extent/12)*2, cells=new Map();
    const cell=x=>Math.floor(x/12)+size/2;
    function visit(x,z,r,fn){
        for(let i=Math.max(0,cell(x-r));i<=Math.min(size-1,cell(x+r));i++)
            for(let j=Math.max(0,cell(z-r));j<=Math.min(size-1,cell(z+r));j++)fn(j*size+i);
    }
    for(let i=0;i<lots.length;i+=4){
        visit(lots[i],lots[i+1],lots[i+3]*Math.SQRT1_2,key=>{
            if(!cells.has(key))cells.set(key,[]);
            cells.get(key).push(i/4);
        });
    }
    // Cell header points into a packed list of candidate lot IDs.
    const entries=size*size+[...cells.values()].reduce((sum,a)=>sum+a.length,0);
    const lookup=new Float32Array(Math.ceil(entries/1024)*4096);
    let offset=size*size;
    for(const [key,ids] of cells){
        lookup.set([offset,ids.length],key*4);
        for(const id of ids)lookup[4*offset++]=id;
    }
    const rows=[];
    for(const p of precincts){
        const row=perimeter(p);
        let safe=true;
        for(let i=0;i<1024&&safe;i+=4){
            // A disk enclosing the entire segment plus the moving cloak.
            const x=row[i],z=row[i+2],next=(i+4)%1024;
            const radius=1+Math.hypot(x-row[next],z-row[next+2]);
            visit(x,z,radius,key=>{
                for(const id of cells.get(key)??[]){
                    const k=id*4;
                    if(Math.hypot(x-lots[k],z-lots[k+1])<radius+lots[k+3]*Math.SQRT1_2)safe=false;
                }
            });
        }
        if(safe)rows.push(row);
        if(rows.length===96)break;
    }
    if(!rows.length)throw new Error('No clear perimeter road for procession');
    const routes=new Float32Array(rows.length*2048);
    rows.forEach((row,i)=>routes.set(row,i*2048));
    return {routes,lookup,size};
}
