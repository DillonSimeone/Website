import {gaugeLayout} from './workshop.js';

export function setupWorkshop(params,rebuild,download) {
    for (const key of ['handleTexture','ringTexture','railGap','guideGap','gaugeGap']) {
        const input = document.getElementById(key);
        input.value = params[key];
        input.addEventListener('change', () => {
            params[key] = input.type === 'range' ? Number(input.value) : input.value;
            rebuild();
        });
        if (input.type === 'range') {
            const readout = document.getElementById(key+'Value');
            const update = () => readout.textContent = Number(input.value).toFixed(2)+' mm';
            input.addEventListener('input',update);
            update();
        }
    }
    for (const part of ['guide','gauge','railSample']) {
        document.getElementById('btn-'+part).onclick = () => download(part);
    }

    const {width,height,holes,clip} = gaugeLayout();
    const svg = document.getElementById('gauge-map');
    svg.setAttribute('viewBox',[-1,-1,width+2,height+2].join(' '));
    svg.innerHTML = '<path d="M'+clip+' 0 H'+width+' V'+height+' H0 V'+clip+' Z"/>';
    const output = document.getElementById('gauge-reading');
    const reset = document.getElementById('gauge-auto');
    const gap = document.getElementById('gaugeGap');
    let selected;
    function select(circle, d) {
        if (params.gaugeDiameter === d) return;
        selected?.classList.remove('selected');
        selected?.setAttribute('aria-pressed','false');
        selected = circle;
        selected?.classList.add('selected');
        selected?.setAttribute('aria-pressed','true');
        params.gaugeDiameter = d;
        gap.disabled = reset.disabled = !selected;
        restore();
        rebuild();
    }
    function restore() {
        output.textContent = selected?.getAttribute('aria-label') || 'Select a hole';
    }
    reset.onclick = () => select(null,null);
    holes.forEach(({x,y,d},i) => {
        const circle = document.createElementNS(svg.namespaceURI,'circle');
        const label = 'Hole '+(i+1)+' / diameter '+d+' mm';
        for (const [key,val] of Object.entries({cx:x,cy:y,r:d/2,tabindex:0,role:'button','aria-label':label,'aria-pressed':'false'})) {
            circle.setAttribute(key,val);
        }
        const show = () => { output.textContent = label; };
        circle.addEventListener('pointerenter',show);
        circle.addEventListener('focus',show);
        circle.addEventListener('pointerleave',restore);
        circle.addEventListener('blur',restore);
        circle.addEventListener('click',()=>select(circle,d));
        circle.addEventListener('keydown',e => {
            if (e.key==='Enter' || e.key===' ') { e.preventDefault(); select(circle,d); }
        });
        svg.append(circle);
    });
}
