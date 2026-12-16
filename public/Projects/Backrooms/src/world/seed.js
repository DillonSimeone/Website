// Stateless rolls keep layout independent of chunk loading order.
export function roll(seed, channel, x = 0, y = 0, z = 0) {
  const key = JSON.stringify([seed, channel, x, y, z]);
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Every cell joins a parent closer to the NW root. Adjacent regions
// share one mandatory gate per side plus independently rolled loops.
export const local = n => n-4*Math.floor(n/4);
function edge(seed,x,y,z,east) {
  const a=local(x), b=local(z);
  if ((east ? a : b) === 3) {
    const gate=roll(seed,east?'gate-x':'gate-z',Math.floor(x/4),y,Math.floor(z/4));
    return (east ? b : a) === Math.floor(gate*4) || roll(seed,east?'extra-x':'extra-z',x,y,z)<0.14;
  }
  const i=x+Number(east), j=z+Number(!east);
  const west=local(j)===0 || (local(i)!==0 && roll(seed,'parent',i,y,j)<0.5);
  return east===west || (east && a===1 && b===2) || roll(seed,east?'loop-x':'loop-z',x,y,z)<0.28;
}
export function openings(seed,x,y,z) {
  return {north:edge(seed,x,y,z-1,false),south:edge(seed,x,y,z,false),
    east:edge(seed,x,y,z,true),west:edge(seed,x-1,y,z,true)};
}
