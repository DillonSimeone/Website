import {repositoryURL} from './data.mjs';

export async function load(source,signal){
    const worker=new Worker(new URL('./city.worker.js',import.meta.url),{type:'module'});
    try{
        return await new Promise((resolve,reject)=>{
            signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
            worker.onerror=e=>reject(new Error(e.message||'City worker failed'));
            worker.onmessageerror=()=>reject(new Error('Cannot read city data'));
            worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.city);
            worker.postMessage(source);
        });
    }finally{worker.terminate();}
}

export function sourcePicker(replace){
    const el=id=>document.getElementById(id);
    const dialog=el('source-picker'),status=el('source-status'),form=el('github-source');
    const repo=el('repository'),file=el('source-file'),choose=el('choose-json');
    let pending;
    function message(text,error=false){
        status.textContent=text;
        status.classList.toggle('error',error);
    }
    function busy(value){
        for(const control of [...form.elements,choose,el('source-reset')])control.disabled=value;
    }
    function cancel(){
        pending?.abort();
        pending=null;
        busy(false);
    }
    async function open(source){
        cancel();
        const controller=pending=new AbortController();
        busy(true);
        message(source.repo?'Reading the public file tree…':'Building your city…');
        try{
            const data=await load(source,controller.signal);
            if(controller.signal.aborted)return;
            replace(data,source);
            dialog.close();
        }catch(error){
            if(!controller.signal.aborted)message(error.message==='GitHub HTTP 404'?
                'Repository not found. Check the name and make sure it is public.':error.message,true);
        }finally{if(pending===controller)cancel();}
    }
    // The HUD is replaced when the renderer switches to a new catalog.
    document.addEventListener('click',event=>{
        const source=event.target.closest('[data-source]')?.dataset.source;
        if(!source)return;
        message('');
        dialog.showModal();
        if(source==='local'){
            choose.focus();
            file.click();
        }else repo.focus();
    });
    dialog.onkeydown=e=>e.stopPropagation();
    dialog.oncancel=cancel;
    el('source-close').onclick=()=>{cancel();dialog.close();};
    el('source-reset').onclick=()=>open({});
    choose.onclick=()=>file.click();
    file.onchange=()=>{
        const selected=file.files[0];
        file.value='';
        if(selected)open({file:selected});
    };
    form.onsubmit=e=>{
        e.preventDefault();
        try{open({repo:repositoryURL(repo.value)});}
        catch{message('Enter owner/repository or https://github.com/owner/repository.',true);}
    };
}
