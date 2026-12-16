// Keep the raw frame interval separate from the simulation's capped step.
export function diagnostics(params,report,scale){
    const verbose=params.get('logs')!=='0';
    const adaptive=params.get('scale')==='auto';
    const frames=[];
    let elapsed=0,slow=0,fast=0;
    return (seconds,visible,cost)=>{
        if(!visible){
            frames.length=elapsed=slow=fast=0;
            return;
        }
        if(seconds<=0||(!verbose&&!adaptive))return;
        elapsed+=seconds;
        frames.push(seconds*1000);
        if(elapsed<5)return;
        frames.sort((a,b)=>a-b);
        const n=frames.length,median=frames[Math.ceil(n/2)-1];
        if(verbose)report({
            samples:n,fps:n/elapsed,medianMs:median,p95Ms:frames[Math.ceil(.95*n)-1],
            worstMs:frames[n-1],over33ms:frames.filter(ms=>ms>33.33).length
        },cost);
        if(adaptive){
            slow=median>23?slow+1:0;
            fast=median<17.5&&frames[Math.ceil(.95*n)-1]<21?fast+1:0;
            if(slow>=2||fast>=6){
                scale(slow>=2?-.1:.1);
                fast=slow=0;
            }
        }
        elapsed=frames.length=0;
    };
}
