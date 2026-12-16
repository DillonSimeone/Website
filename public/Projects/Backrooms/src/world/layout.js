import { roll, local, openings as doors } from './seed.js';

// Floor centers are the datum. Half a 10 cm tile, 14 cm backing and
// half an 8 cm ceiling meet between neighboring room centers.
export const roomHeight = y => y > 0 ? 2.5 : [3.2,4.2,5,3.8][-y] ?? 3.5;
const centerGap=0.23;
const firstRise=roomHeight(0)+centerGap;
const upperRise=roomHeight(1)+centerGap;
const deepRise=roomHeight(-4)+centerGap;
const levels = [0];
for (let i=1;i<=4;i++) levels.push(levels[i-1]-roomHeight(-i)-centerGap);
export function elevation(y) {
  if (y > 0) return firstRise+(y-1)*upperRise;
  return y >= -4 ? levels[-y] : levels[4]+(y+4)*deepRise;
}
export function stratum(h) {
  if (h>=0 && h<firstRise) return 0;
  let y = h>=firstRise ? 1+Math.floor((h-firstRise)/upperRise)
    : Math.min(-1,-4+Math.floor((h-levels[4])/deepRise));
  // Correct rounding at exact seams and the four irregular levels.
  if (h < elevation(y)) y--;
  while (y<0 && h>=elevation(y+1)) y++;
  if (y>=0 && h>=elevation(y+1)) y++;
  return y || 0;
}
export const baseline = h => elevation(stratum(h));

export function connected(blocked, openings) {
  const seen=new Set(), queue=[27];
  for (let i=0;i<queue.length;i++) {
    const n=queue[i];
    if (n<0 || n>=64 || seen.has(n) || blocked.has(n)) continue;
    seen.add(n);
    if (n%8) queue.push(n-1);
    if (n%8<7) queue.push(n+1);
    queue.push(n-8,n+8);
  }
  return Object.entries({north:3,south:59,west:24,east:31}).every(([k,n])=>
    !openings[k] || (seen.has(n) && seen.has(n+(n===24 || n===31 ? 8 : 1))));
}

export function layout(seed,x,y,z,biome) {
  const pick=k=>roll(seed,k,x,y,z), openings=doors(seed,x,y,z);
  const hall=local(z)===2 && [1,2].includes(local(x));
  // Each seam belongs to its lower floor. Separate rows keep landings clear.
  const flight = floor => {
    if (local(z) !== (floor % 2 ? 3 : 1)) return false;
    const column = floor === 0 ? 3 :
      Math.floor(4 * roll(seed,'flight',Math.floor(x/4),floor,Math.floor(z/4)));
    return local(x) === column;
  };
  const up=flight(y), down=flight(y-1), stairs=up || down;
  const spawn=!x && !y && !z;
  const anomaly=!spawn && !stairs && !hall && pick('anomaly')<Math.min(0.32,0.018+Math.abs(y)*0.032);
  const office=biome==='level0_monoyellow';
  const purpose=stairs?'stairwell':hall?'gallery':spawn?'lobby':anomaly?'inversion':
    office ? (pick('purpose')<0.32?'conference':'offices') :
    biome==='level37_poolrooms'?'basin':pick('purpose')<0.5?'storage':'colonnade';
  const base={purpose,openings,anomaly,wideWest:hall && local(x)===2,
    condition:pick('condition')<0.18?'dim':'lit',encounter:pick('encounter'),
    up:up?(y%2?6:1):null,down:down?(y%2?1:6):null};
  for (let attempt=0;attempt<3;attempt++) {
    const pieces=[], blocked=new Set();
    function place(kind,i,j,w=1,d=1) {
      pieces.push({kind,i,j,w,d});
      for(let a=i;a<i+w;a++) for(let b=j;b<j+d;b++) blocked.add(a+8*b);
    }
    if (stairs) for(const i of [1,6]) for(let j=2;j<=5;j++) blocked.add(i+j*8);
    if (hall || purpose==='colonnade') {
      for(const i of [1,6]) for(const j of [1,6]) place('column',i,j);
    } else if (purpose==='offices' || purpose==='storage') {
      function split(i,j,w,d,depth) {
        if (!depth) return;
        const vertical=w===d ? pick('axis'+[attempt,i,j])<0.5 : w>d;
        const mid=Math.floor((vertical?w:d)/2);
        const gap=1+Math.floor(pick('gap'+[attempt,i,j,depth])*((vertical?d:w)-2));
        for(let t=0;t<(vertical?d:w);t++) if(t!==gap && t!==gap-1)
          place(vertical?'vertical':'horizontal',i+(vertical?mid:t),j+(vertical?t:mid));
        split(i,j,vertical?mid:w,vertical?d:mid,depth-1);
        split(i+(vertical?mid+1:0),j+(vertical?0:mid+1),vertical?w-mid-1:w,vertical?d:d-mid-1,depth-1);
      }
      split(1,1,6,6,2);
    }
    if (purpose==='conference') {
      const turn=pick('rotation')<0.5;
      place(turn?'tableX':'tableZ',pick('furniture'+attempt)<0.5?1:5,2,2,3);
    } else if (anomaly) {
      for(const i of [1,2,5,6]) {
        place('inverted',i,2);
        place('hanging',i,5);
      }
    } else if (office && !stairs && !hall && !spawn) {
      for(const n of [9,14,49,54]) if(!blocked.has(n) && pick('seat'+n)<0.45) place('chair',n%8,n>>3);
    }
    if (!stairs && !spawn && !hall && pick('plumbing')<0.2) place('sink',2,0);
    if (hall || (office && !stairs && pick('painting')<0.3)) place('painting',5,0);
    if (connected(blocked,openings)) return {...base,pieces};
  }
  return {...base,pieces:[]};
}
