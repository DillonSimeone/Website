export const screen=`
out vec2 coord;
void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
`;
export const blur=`
in vec2 coord;
uniform sampler2D inputImage;
uniform vec2 axis;
uniform bool extract;
out vec4 result;
vec3 tap(float offset){
    vec3 c=min(texture(inputImage,coord+axis*offset).rgb,vec3(16));
    if(extract){
        float l=max(c.x,max(c.y,c.z));
        c*=smoothstep(.82,1.72,l)*max(0.,l-.82)/max(l,.001);
    }
    return c;
}
void main(){
    result=vec4(.375*tap(0.)+.25*(tap(-1.)+tap(1.))+.0625*(tap(-2.)+tap(2.)),1.);
}`;
export const final=`
in vec2 coord;
uniform sampler2D mainImage,b0,b1,b2,b3;
uniform bool reduced,outline;
out vec4 result;
void main(){
    vec3 bloom=texture(b0,coord).rgb+texture(b1,coord).rgb+texture(b2,coord).rgb+texture(b3,coord).rgb;
    vec4 scene=texture(mainImage,coord);
    vec3 c=min(scene.rgb,vec3(reduced?1.65:16.))+bloom*(reduced?.009:.074);
    c*=reduced?.72:.89;
    vec3 mapped=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
    // Alpha marks visible selection pixels. Add the rim after bloom.
    if(outline&&scene.a<.5){
        vec2 px=1.65/vec2(textureSize(mainImage,0));
        float edge=0.;
        for(int i=0;i<4;i++){
            vec2 d=i<2?vec2(px.x,0.):vec2(0.,px.y);
            edge=max(edge,textureLod(mainImage,coord+(i%2==0?d:-d),0.).a);
        }
        mapped=mix(mapped,vec3(.014,.89,1.),smoothstep(.5,.98,edge));
    }
    result=linearToOutputTexel(vec4(mapped,1));
}`;

export function meter(gl){
    const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const frames=[];
    let pending=[],active=false,sampling=false,index=0,previous=0,label='Measuring';
    function clear(){
        for(const [,query] of pending)gl.deleteQuery(query);
        pending=[];
    }
    function stop(){
        if(active)gl.endQuery(ext.TIME_ELAPSED_EXT);
        active=false;
    }
    return {
        begin(){
            const now=performance.now();
            if(previous)frames.push(now-previous);
            previous=now;
            if(frames.length===90){
                frames.sort((a,b)=>a-b);
                if(!ext)label='Frame median / p95 '+frames[45].toFixed(1)+' / '+frames[85].toFixed(1)+' ms';
                frames.length=0;
            }
            if(!ext)return;
            if(gl.getParameter(ext.GPU_DISJOINT_EXT)){clear();label='Measuring';}
            if(pending.length&&pending.every(([,q])=>gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))){
                let total=0;
                const parts=pending.map(([name,q])=>{
                    const ms=gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6;
                    total+=ms;
                    return name+' '+ms.toFixed(2);
                });
                label='GPU '+total.toFixed(2)+' ms / '+parts.join(' / ')+' ms';
                clear();
            }
            sampling=index++%29===0&&!pending.length;
        },
        pass(name){
            if(!sampling)return;
            stop();
            const query=gl.createQuery();
            if(!query){clear();sampling=false;return;}
            pending.push([name,query]);
            gl.beginQuery(ext.TIME_ELAPSED_EXT,query);
            active=true;
        },
        end(){stop();return label;},
        dispose(){stop();clear();}
    };
}
