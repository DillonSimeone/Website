export const fields = [
    ['width','Temple width',154,130,186,1],
    ['rest','Forehead rest depth',26,20,36,1],
    ['relief','Pattern height',7,3,14,1],
    ['pack','Pack length',40,26,44,1],
    ['height','Pack width',20,14,22,1],
    ['depth','Pack depth',10,6,16,1],
    ['gap','Sliding & snap clearance',.3,.2,.45,.05]
]
export function param(form,key,label,value,min,max,step){
    const row=document.createElement('label')
    row.innerHTML = label+'<output></output><input type="range" name="'+key+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'">'
    form.append(row)
}
export function getParams(form){
    for(const input of form.querySelectorAll('input[name][type=range]')){
        input.previousElementSibling.value=input.value+' mm'
    }
    return Object.fromEntries(Array.from(new FormData(form),([k,v])=>[k,Number(v)]))
}
