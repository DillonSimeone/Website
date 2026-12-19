// The CPU keeps absolute travel in doubles. The GPU receives only nearby offsets.
export const SIZE=128, HALF=64, GRID=64, STEP=SIZE/GRID;
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const cell=x=>Math.floor((x+HALF)/SIZE);
export const key=(x,z)=>x+','+z;
export const TAU=Math.PI*2;
const {sin,cos,abs,hypot}=Math;
export function rng(seed){
    let s=seed|0;
    return ()=>((s=Math.imul(s,1664525)+1013904223|0)>>>0)/4294967296;
}
export function curve(s,bend){
    return bend*sin(TAU*s/SIZE)*cos(Math.PI*s/SIZE)**2;
}
export function road(t,x,z){
    return Math.min(abs(x-curve(z,t.a)),abs(z-curve(x,t.b)));
}
function elevation(t,x,z){
    // The local contribution and its slope vanish along every tile edge.
    const wx=x+t.i*SIZE,wz=z+t.j*SIZE;
    const base=3*sin(wx*.034)+2.7*cos(wz*.039)+2*sin((wx+wz)*.024);
    const hill=(cos(x*Math.PI/SIZE)*cos(z*Math.PI/SIZE))**2;
    const d=road(t,x,z);
    const rough=clamp((d-6)/18,0,1);
    let y=base+hill*t.h+rough*rough*hill*18*(sin(x*.11)+cos(z*.1));
    if(t.stunt===1 && z>=-44 && z<=-30)
        y+=Math.min((z+44)*.32,(-30-z)*1.92)*clamp((7-abs(x))/2,0,1);
    return y;
}
// Sample the same two triangles as the indexed ground mesh.
export function surface(t,x,z){
    const u=clamp((x+HALF)/STEP,0,GRID), v=clamp((z+HALF)/STEP,0,GRID);
    const i=Math.min(GRID-1,Math.floor(u)),j=Math.min(GRID-1,Math.floor(v));
    const k=j*(GRID+1)+i,a=u-i,b=v-j,g=t.grid;
    return a+b<1 ? g[k]*(1-a-b)+g[k+1]*a+g[k+GRID+1]*b :
        g[k+GRID+2]*(a+b-1)+g[k+1]*(1-b)+g[k+GRID+1]*(1-a);
}
function makeTile(i,j,random,first,forced){
    const stunt=forced??(first?1:Math.floor(random()*5));
    const t={i,j,stunt,a:stunt===1||stunt===2||stunt===3?0:random()*34-17,
        b:random()*30-15,h:random()*10-5,grid:new Float32Array((GRID+1)**2),props:[]};
    let k=0;
    for(let z=-HALF;z<=HALF;z+=STEP)
        for(let x=-HALF;x<=HALF;x+=STEP)t.grid[k++]=elevation(t,x,z);
    for(let n=0;n<125;n++){
        const x=random()*122-61,z=random()*122-61;
        if(road(t,x,z)<8)continue;
        const type=random()<.25?'stone':random()<.55?'pine':'oak';
        t.props.push({x,z,y:surface(t,x,z)-.25,type,size:.65+random()*.85});
    }
    for(let z=-52;z<64;z+=32){
        const x=curve(z,t.a)+6.6;
        if(road(t,x,z)>5.7)t.props.push({x,z,y:surface(t,x,z)-.2,type:'lamp',size:1});
    }
    return t;
}
export class World{
    constructor(seed=Math.random()*4294967296){
        this.random=rng(seed);
        this.tiles=new Map();
        this.update(0,0);
    }
    update(x,z){
        const i=cell(x),j=cell(z);
        if(i===this.i&&j===this.j)return;
        const first=this.i===undefined;
        this.i=i;this.j=j;
        for(const [id,t] of this.tiles)
            if(abs(t.i-i)>2||abs(t.j-j)>2)this.tiles.delete(id);
        for(let a=i-2;a<=i+2;a++)for(let b=j-2;b<=j+2;b++){
            const id=key(a,b);
            if(!this.tiles.has(id)){
                const forced=first&&a===0&&b===1?2:first&&a===0&&b===2?3:undefined;
                this.tiles.set(id,makeTile(a,b,this.random,first&&a===0&&b===0,forced));
            }
        }
        this.ordered=[];
        for(let b=j-2;b<=j+2;b++)for(let a=i-2;a<=i+2;a++)
            this.ordered.push(this.tiles.get(key(a,b)));
    }
    tile(x,z){return this.tiles.get(key(cell(x),cell(z)))}
    height(x,z){
        const t=this.tile(x,z);
        return t?surface(t,x-t.i*SIZE,z-t.j*SIZE):0;
    }
    distance(x,z){
        const t=this.tile(x,z);
        return t?road(t,x-t.i*SIZE,z-t.j*SIZE):Infinity;
    }
}
export function newRun(mode,seed){
    const world=new World(seed);
    const p={x:0,z:-59,y:world.height(0,-59)+.18,yaw:0,pitch:0,roll:0,speed:0,slip:0,vy:0,
        boost:1,air:false,loop:null,lock:0};
    const traffic=Array.from({length:16},(_,i)=>({x:0,z:0,y:0,yaw:0,
        axis:i%3===2?1:0,sign:i%4===1?-1:1,speed:12+world.random()*14,index:i}));
    return {world,p,traffic,mode,time:0,distance:0,level:1,xp:0,goal:320,upgrades:[0,0,0],pending:false};
}
function driveTraffic(run,dt){
    const {world,p}=run;
    for(const car of run.traffic){
        const across=car.axis, s=car.sign;
        if(!car.ready || hypot(car.x-p.x,car.z-p.z)>171){
            const along=(world.random()<.45?-1:1)*(car.ready?123+world.random()*22:18+world.random()*113);
            car.pos=(across?p.x:p.z)+along;
            car.lane=cell(across?p.z:p.x)*SIZE;
            car.ready=true;
        }
        car.pos+=car.speed*dt*s;
        const t=world.tile(across?car.pos:car.lane,across?car.lane:car.pos);
        if(!t){car.ready=false;continue}
        const u=car.pos-cell(car.pos)*SIZE,bend=across?t.b:t.a;
        const offset=curve(u,bend)+(across?-1:1)*s*(2+.55*sin(run.time+car.index));
        car.x=across?car.pos:car.lane+offset;
        car.z=across?car.lane+offset:car.pos;
        const d=curve(u+.5,bend)-curve(u-.5,bend);
        car.yaw=Math.atan2(across?s:d*s,across?d*s:s);
        car.y=world.height(car.x,car.z)+.18;
        car.pitch=Math.atan2((world.height(car.x+sin(car.yaw),car.z+cos(car.yaw))-car.y+.18),1);
        const dx=p.x-car.x,dz=p.z-car.z,r=hypot(dx,dz);
        if(!p.loop&&r<1.7&&r>.001&&abs(p.y-car.y)<1){
            p.x+=dx/r*(1.7-r);p.z+=dz/r*(1.7-r);p.speed*=.965;
        }
    }
}
export function simulate(run,input,stats,dt){
    const {p,world,upgrades:u}=run;
    run.time+=dt;
    if(run.ascend){
        p.y+=dt*22;
        p.pitch=Math.min(1.1,p.pitch+dt);
        if(run.time-run.ascend>1.6)run.finished=true;
        return;
    }
    const dirt=world.distance(p.x,p.z)>5;
    const max=stats.top*(1+.12*u[0])*(dirt?.78:1);
    const throttle=+input.forward-+input.reverse;
    p.boosting=input.boost&&p.boost>.01&&p.speed>1;
    p.boost=clamp(p.boost+dt*(p.boosting?-.39/(1+.25*u[2]):.135),0,1);
    const braking=throttle*p.speed<0;
    p.speed+=dt*(throttle*(braking?34:stats.accel*(1+.15*u[1]))+(p.boosting?25:0));
    if(!throttle&&!p.boosting)p.speed*=Math.exp(-.62*dt);
    p.speed=clamp(p.speed,-max*.66,max*(p.boosting?1.53:1));
    p.lock=Math.max(0,p.lock-dt);
    p.drift=input.drift&&abs(p.speed)>6&&!p.air&&!p.loop;
    const steer=+input.right-+input.left;
    const prevZ=p.z;
    if(p.loop){
        const loop=p.loop;
        loop.angle+=Math.max(21,abs(p.speed))*dt/10;
        const a=Math.min(TAU,loop.angle);
        p.z=loop.z+loop.dir*10*sin(a);
        p.y=loop.y+10*(1-cos(a));
        p.pitch=a; p.roll=0;
        if(a>=TAU){p.pitch=0;p.loop=null;p.lock=1.25;p.vy=0}
    }else{
        p.yaw+=steer*dt*stats.turn*clamp(p.speed/7,-1,1)*(p.drift?1.45:1)*(p.air?.28:1);
        p.slip+=((p.drift?-.48*steer:0)-p.slip)*dt*(p.drift?4:9);
        const angle=p.yaw+p.slip;
        p.x+=sin(angle)*p.speed*dt;p.z+=cos(angle)*p.speed*dt;
        world.update(p.x,p.z);
        const t=world.tile(p.x,p.z),x=p.x-t.i*SIZE,z=p.z-t.j*SIZE;
        for(const prop of t.props){
            const dx=x-prop.x,dz=z-prop.z;
            if(abs(dx)>3||abs(dz)>3)continue;
            const rock=prop.type==='stone';
            if(p.y>prop.y+prop.size*(rock?1.8:4.5))continue;
            const radius=(rock?1.05:.24)*prop.size+stats.w*.4;
            const d=hypot(dx,dz);
            if(d>=radius||d<.00001)continue;
            p.x+=dx/d*(radius-d);p.z+=dz/d*(radius-d);
            p.speed*=-.22;
        }
        const floor=world.height(p.x,p.z)+.18, oldY=p.y;
        p.vy-=22*dt;p.y+=p.vy*dt;
        if(p.y<=floor+.015){
            p.y=floor;p.vy=clamp((floor-oldY)/dt,0,17);p.air=false;
        }else p.air=true;
        const sx=sin(p.yaw),sz=cos(p.yaw);
        const slope=(a,b)=>Math.atan2(world.height(p.x+a,p.z+b)-world.height(p.x-a,p.z-b),2);
        p.pitch+=((p.air?Math.atan2(p.vy,Math.max(5,abs(p.speed))):slope(sx,sz))-p.pitch)*dt*10;
        p.roll+=((slope(sz,-sx)+steer*.095)-p.roll)*dt*8;
        const crossing=z-30;
        if(t.stunt===3&&abs(x)<4.8&&abs(crossing)<2&&p.boosting&&p.speed>16){
            run.ascend=run.time;
        }
        if(t.stunt===2&&!p.lock&&abs(x)<4&&abs(sz)>.8&&p.speed>12&&
            crossing*(prevZ-t.j*SIZE-30)<=0){
            const center=t.j*SIZE+30;
            p.loop={z:center,y:world.height(t.i*SIZE,center)+.18,angle:0,dir:Math.sign(sz)};
            p.yaw=sz>0?0:Math.PI;
        }
    }
    driveTraffic(run,dt);
    run.distance+=abs(p.speed)*dt;
    if(run.mode==='rogue'){
        run.xp+=(abs(p.speed)*1.5+(p.drift?15:0))*dt;
        if(run.xp>=run.goal)run.pending=true;
    }
}

