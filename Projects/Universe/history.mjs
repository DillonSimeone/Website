// Files changed together share a single point in the replay.
export function historyPlayer(files,{start,asOf}){
    const times=new Set([start,asOf]);
    for(const file of files){
        for(const event of file.history)times.add(event[0]);
        if(file.created!=null)times.add(file.created);
        if(file.lastCommit!=null)times.add(file.lastCommit);
    }
    const dates=[...times].sort((a,b)=>a-b);
    let time=asOf,elapsed=0;
    const player={
        playing:false,direction:1,speed:1,calendar:false,bounce:false,
        seek(value){
            time=value;
            elapsed=0;
            player.playing=false;
        },
        toggle(){
            player.playing=!player.playing;
            elapsed=0;
            if(!player.playing)return null;
            if(time===(player.direction>0?asOf:start)){
                time=player.direction>0?start:asOf;
                return time;
            }
            return null;
        },
        advance(seconds){
            if(!player.playing)return null;
            elapsed+=seconds;
            const {direction,speed,calendar}=player;
            const step=calendar?1/8:1/(4*speed);
            if(elapsed<step)return null;
            if(time===(direction>0?asOf:start)){
                elapsed=0;
                time=direction>0?start:asOf;
                return time;
            }
            if(calendar){
                time=Math.max(start,Math.min(asOf,time+direction*Math.round(elapsed*speed*30*86400)));
                elapsed=0;
            }else{
                // Advance one snapshot at a time, even on a slow frame.
                elapsed=Math.min(step,elapsed-step);
                let lo=0,hi=dates.length;
                while(lo<hi){
                    const mid=(lo+hi)>>>1;
                    if(dates[mid]<time||(dates[mid]===time&&direction>0))lo=mid+1;
                    else hi=mid;
                }
                time=dates[direction>0?lo:lo-1];
            }
            if(time===start||time===asOf){
                if(player.bounce)player.direction*=-1;
                else player.playing=false;
            }
            return time;
        }
    };
    return player;
}
