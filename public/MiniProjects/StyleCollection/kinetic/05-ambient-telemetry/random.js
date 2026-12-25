let seed
export function reset(value=925343){ seed=value }
export function rand(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296 }
export const range=(a,b)=>a+(b-a)*rand()
