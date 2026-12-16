import { elevation } from './layout.js';

export const restoreAfter = {
  level0_monoyellow: Infinity, level1_industrial: Infinity, subbasement: Infinity,
  level37_poolrooms: 180000, crawlspaces: 90000
};

// A journal belongs to one seeded world. Apply before indexing or publishing.
export class Journal {
  edits = new Map();
  prepare(chunk, now, occupied) {
    chunk.editKey=JSON.stringify([chunk.seed,chunk.biome?.id,chunk.key]);
    const edits=this.edits.get(chunk.editKey);
    const survivors=[];
    let defer;
    for (const obj of chunk.objects) {
      const p=obj.position;
      obj.editId=[obj.type,p.x,p.y,p.z].join();
      if (edits?.has(obj.editId)) {
        if (now<edits.get(obj.editId) || (defer ??= occupied())) {
          chunk.collidables=chunk.collidables.filter(c=>c!==obj.mesh && c.worldObject!==obj);
          chunk.lights=chunk.lights.filter(l=>l!==obj);
          obj.destroy();
          continue;
        }
        edits.delete(obj.editId);
      }
      survivors.push(obj);
    }
    if (edits) {
      chunk.objects=survivors;
      chunk.rebuildLocalDestructibles();
      if (!edits.size) this.edits.delete(chunk.editKey);
    }
  }

  record(chunk,obj,now) {
    if (!this.edits.has(chunk.editKey)) this.edits.set(chunk.editKey,new Map());
    this.edits.get(chunk.editKey).set(obj.editId,now+(restoreAfter[chunk.biome?.id]??Infinity));
  }
}

// Each upper chunk owns the links through its floor. Recompute just the
// affected pair on a surface change, including restoration on reload.
export function refreshSeam(world,x,y,z) {
  const upper=world.loadedChunks.get([x,y,z].join());
  if (!upper?.plan) return;
  const links=world.navigation.links;
  for (const link of upper.passages??[]) links.delete(link);
  upper.passages=[];
  upper.backing=new Set();
  world.navigation.support.delete(upper);
  const lower=world.loadedChunks.get([x,y-1,z].join());
  if (!lower?.plan) return;
  const v=world.voxelSize;
  const point=(i,j,level)=>({x:x*world.chunkWidth+(i+0.5)*v,z:z*world.chunkDepth+(j+0.5)*v,y:elevation(level)});
  const register=(from,to,via,kind)=>{
    const link={from,to,via,kind};
    links.add(link);
    upper.passages.push(link);
  };
  const intact=new Set();
  let steps=0;
  for (const chunk of [lower,upper]) for (const obj of chunk.objects) {
    if (chunk===lower && obj.type==='stair') steps++;
    if (!(chunk===lower ? ['ceiling','fixture'] : ['floor','subfloor']).includes(obj.type)) continue;
    const p=obj.position;
    const tile=Math.floor(p.x/v)-8*x+8*(Math.floor(p.z/v)-8*z);
    intact.add(tile);
    if (chunk===lower) upper.backing.add(tile);
  }
  const lane=upper.plan.down;
  if (lane!==null && lane===lower.plan.up && steps===lower.treadCount) {
    const bottom=point(lane,1,y-1), top=point(lane,6,y);
    register(bottom,top,null,'stairs');
    register(top,bottom,null,'stairs');
  }
  for (let n=0;n<64;n++) {
    const i=n%8,j=n>>3;
    if (intact.has(n) || (i===lane && j>=2 && j<=5)) continue;
    const landing=point(i,j,y-1), shaft=point(i,j,y);
    for(const [a,b] of [[i-1,j],[i+1,j],[i,j-1],[i,j+1]]) {
      if (a>=0 && b>=0 && a<8 && b<8 && intact.has(a+8*b))
        register(point(a,b,y),landing,shaft,'drop');
    }
  }
}
