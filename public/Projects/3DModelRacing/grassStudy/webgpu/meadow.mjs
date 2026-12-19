// Meadow | Native WebGPU meadow renderer
const shader = /* wgsl */ `
struct Frame {
    time: f32, aspect: f32, sun: f32, tint: f32,
    width: f32, height: f32, camera: f32, segments: f32,
}
@group(0) @binding(0) var<uniform> f: Frame;
@group(1) @binding(0) var linear: sampler;
@group(1) @binding(1) var low: texture_2d<f32>;
@group(1) @binding(2) var middle: texture_2d<f32>;
@group(1) @binding(3) var high: texture_2d<f32>;

fn random(i: u32) -> f32 {
    var x = i * 747796405u + 2891336453u;
    x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
    return f32((x >> 22u) ^ x) / 4294967296.;
}
fn lightUV(p: vec3f) -> vec2f {
    return (p.xz - p.y * vec2f(f.sun, 2.1)) / 22. + vec2f(.5, .1);
}
struct Leaf {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) color: vec3f,
    @location(2) t: f32,
    @location(3) shape: vec2f,
}
fn blade(v: u32, i: u32) -> Leaf {
    let id = i * 7u;
    let root = vec2f(random(id) * 2. - 1., random(id+1u)) * vec2f(10.,19.) - vec2f(0.,.42);
    let a = random(id+2u) * 6.283;
    let seed = random(id+3u);
    var t = floor(f32(v) * .5) / f.segments;
    let side = f32(v % 2u) * 2. - 1.;
    let patchiness = sin(root.x * 1.7 + sin(root.y)) * cos(root.y * 1.25);
    let flower = seed > .986 && patchiness > -.3;
    let broad = seed > .94 && !flower;
    if flower && t < 1. { t *= .85 * f.segments / (f.segments - 1.); }
    let h = (.28 + .37 * random(id+4u) + .15 * patchiness) + select(0.,.34,flower);
    let gust = sin(dot(root,vec2f(1.3, .8)) - f.time * 2.2 + sin(root.y * 2. - f.time));
    let lean = vec2f(cos(a),sin(a)) * select(.43,.13,flower) +
        vec2f(.26 + gust * .28 + sin(f.time * 4. + a) * .06, gust * .12);
    let center = root + lean * (h * t * t);
    let dir = select(vec2f(cos(a+t),sin(a+t)),vec2f(1.,0.),flower);
    var w = (.009 + .008 * seed) * (1. - t*t);
    if broad { w = .039 * sin(3.14159 * t); }
    if flower { w = .055 / f.width; }
    let xz = center + dir * side * w * f.width;
    let p = vec3f(xz.x,h*t*(1. - .23*t*t*dot(lean,lean)),xz.y);
    var pigment = mix(vec3f(.075,.29,.093),vec3f(.62,.75,.15),
        clamp(.32 + .38 * patchiness + .38 * random(id+5u),0.,1.));
    if broad { pigment *= vec3f(.52,.85,1.32); }
    if flower {
        pigment = select(vec3f(1.,.25,.065),vec3f(1.,.86,.54),random(id+6u) > .48);
    }
    let z = p.z + .92;
    let clip = vec4f(p.x * 1.64 / f.aspect, (p.y-f.camera)*1.64 + .44*z,z-.06,z);
    return Leaf(clip,p,pigment,t,vec2f(side,select(0.,1.,flower)));
}
fn surface(b: Leaf) -> vec3f {
    if b.shape.y > .5 {
        let uv = vec2f(b.shape.x,(b.t-.925)/.075);
        let radius = length(uv);
        if radius < .24 { return vec3f(.91,.48,.04); }
        if radius < .78 + .21*cos(6.*atan2(uv.y,uv.x)) { return b.color; }
        if abs(uv.x) > .075 || uv.y > 0. { discard; }
        return vec3f(.13,.32,.035);
    }
    return b.color * (1. - .19 * abs(b.shape.x));
}
@vertex fn foliage(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32) -> Leaf {
    return blade(v,i);
}
@vertex fn project(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32) -> Leaf {
    var b = blade(v,i);
    b.clip = vec4f(lightUV(b.world)*vec2f(2.,-2.) + vec2f(-1.,1.),0.,1.);
    return b;
}
// Accumulate wavelength-dependent optical depth along the sun direction.
struct Layers { @location(0) a: vec4f, @location(1) b: vec4f, @location(2) c: vec4f }
@fragment fn deposit(b: Leaf) -> Layers {
    let tau = vec4f((vec3f(1.12) - surface(b)) * (.14 - .055*b.t),0.);
    var out: Layers;
    if b.world.y < .22 { out.a = tau; }
    else if b.world.y < .45 { out.b = tau; }
    else { out.c = tau; }
    return out;
}
fn sunlight(p: vec3f) -> vec3f {
    let uv = lightUV(p);
    let tau = textureSampleLevel(low,linear,uv,0.).rgb * (1.-smoothstep(0.,.22,p.y)) +
        textureSampleLevel(middle,linear,uv,0.).rgb * (1.-smoothstep(.22,.45,p.y)) +
        textureSampleLevel(high,linear,uv,0.).rgb * (1.-smoothstep(.45,.86,p.y));
    let neutral = dot(tau,vec3f(.3,.55,.15));
    return exp(-3.6 * mix(vec3f(neutral),tau,f.tint));
}
fn haze(c: vec3f, z: f32) -> vec4f {
    return vec4f(sqrt(mix(c,vec3f(.82,.81,.47),smoothstep(3.,23.,z)*.85)),1.);
}
@fragment fn shade(b: Leaf) -> @location(0) vec4f {
    let light = sunlight(b.world);
    let diffuse = surface(b) * (.13 + .87*b.t) * (.22 + light * vec3f(1.32,1.12,.79));
    return haze(diffuse + .095 * light * b.t,b.world.z);
}
@vertex fn fullscreen(@builtin(vertex_index) i:u32) -> @builtin(position) vec4f {
    return vec4f(f32(i%2u)*4.-1.,f32(i/2u)*4.-1.,.99999,1.);
}
@fragment fn landscape(@builtin(position) pos:vec4f) -> @location(0) vec4f {
    let xy = (pos.xy / vec2f(f.height*f.aspect,f.height) - .5) * vec2f(2.*f.aspect,-2.);
    let d = vec2f(xy.x,xy.y-.44)/1.64;
    let z = f.camera / max(-d.y,.0001);
    if d.y < 0. && z < 20. && abs(d.x*z) < 10. {
        let p = vec3f(d.x*z,0.,z-.92);
        let soil = .8 + .13*sin(p.x*6. + sin(p.z*9.)) + .07*sin(p.z*36. + p.x*41.);
        return haze(vec3f(.027,.041,.012) + vec3f(.34,.42,.13)*soil*sunlight(p),p.z);
    }
    let r = length(d-vec2f(f.sun/2.1,.20));
    var sky = mix(vec3f(1.,.88,.61),vec3f(.41,.73,.76),smoothstep(.01,.37,d.y));
    sky += vec3f(.54,.4,.21)*exp(-7.*r) + .7*(1.-smoothstep(.037,.04,r));
    let ridge = sin(d.x*8.)*.023 + sin(d.x*24.)*.009;
    if d.y < .063 + ridge { sky = vec3f(.66,.72,.57); }
    if d.y < .023 - ridge { sky = vec3f(.46,.59,.39); }
    return vec4f(mix(sky,vec3f(.79,.81,.52),1.-smoothstep(-.07,.015,d.y)),1.);
}
`;

// blades, segments, light resolution, light interval, max pixels, width
const levels = [
    [7000, 2, 128, 5, 210000, 2.7],
    [16000, 2, 192, 3, 360000, 2],
    [35000, 3, 256, 2, 600000, 1.55],
    [70000, 4, 512, 1, 1100000, 1.15],
    [110000, 5, 768, 1, 1900000, 1]
];

export async function createMeadow(canvas, options = {}) {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw Error('WebGPU unavailable. Use HTTPS or localhost with a WebGPU browser.');
    const device = await adapter.requestDevice();
    const ctx = canvas.getContext('webgpu');
    const format = navigator.gpu.getPreferredCanvasFormat();
    try {
        ctx.configure({ device, format, alphaMode: 'opaque' });
        return await setup(device, ctx, canvas, format, options);
    } catch (error) {
        device.destroy();
        throw error;
    }
}

async function setup(device, ctx, canvas, format, options) {
    const module = device.createShaderModule({code: shader});
    const errors = (await module.getCompilationInfo()).messages.filter(m => m.type === 'error');
    if (errors.length) throw Error(errors.map(m => m.lineNum + ' ' + m.message).join('\n'));
    const uniform = device.createBuffer({size:32, usage:GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
    const frameLayout = device.createBindGroupLayout({entries:[{
        binding:0, visibility:GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer:{}
    }]});
    const frame = device.createBindGroup({layout:frameLayout, entries:[{binding:0,resource:{buffer:uniform}}]});
    const lightLayout = device.createBindGroupLayout({entries:[
        {binding:0,visibility:GPUShaderStage.FRAGMENT,sampler:{}},
        ...[1,2,3].map(binding => ({binding,visibility:GPUShaderStage.FRAGMENT,texture:{}}))
    ]});
    const sampler = device.createSampler({minFilter:'linear',magFilter:'linear'});
    const add = {srcFactor:'one',dstFactor:'one'};
    const pipeline = (vertex,fragment,light=false) => device.createRenderPipelineAsync({
        layout:device.createPipelineLayout({bindGroupLayouts:light?[frameLayout]:[frameLayout,lightLayout]}),
        vertex:{module,entryPoint:vertex},
        primitive:{topology:vertex==='fullscreen'?'triangle-list':'triangle-strip'},
        fragment:{module,entryPoint:fragment,targets:light?
            Array(3).fill({format:'rgba8unorm',blend:{color:add,alpha:add}}):[{format}]},
        depthStencil:light?undefined:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'}
    });
    const [project,ground,grass] = await Promise.all([
        pipeline('project','deposit',true),pipeline('fullscreen','landscape'),pipeline('foliage','shade')
    ]);
    const settings = {sun:.54,tint:1,camera:.87,wind:1,...options};
    let level = navigator.hardwareConcurrency <= 4 || matchMedia('(pointer: coarse)').matches ? 1 : 3;
    let maps=[], lights, depth, raf, last=0, start=0, ticks=0, count=0, time=0, fast=0, stopped=false;
    let retryAfter=0;
    const values = new Float32Array(8);
    const texture = (w,h,format) => device.createTexture({
        size:[w,h],format,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING
    });
    const colorTarget = view => ({view,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,0]});
    function render(now) {
        if (stopped) return;
        const dt = now-last;
        if (!last || dt>250) { start=now; ticks=0; fast=0; }
        else { time+=dt*.001*settings.wind; ticks++; }
        last=now;
        if (now-start >= 750) {
            const fps=ticks*1000/(now-start);
            settings.onStats?.({fps,level,blades:levels[level][0],resolution:levels[level][2]});
            fast = fps>59.6 ? fast+1 : 0;
            if (fps<58.8 && level>0) {
                level--;
                retryAfter=now+30000;
            } else if (fast>=6 && now>=retryAfter && level<levels.length-1) {
                level++;
                fast=0;
            }
            start=now; ticks=0;
        }
        const [blades,segments,size,interval,pixels,width]=levels[level];
        const cw=Math.max(1,canvas.clientWidth), ch=Math.max(1,canvas.clientHeight);
        const scale=Math.min(devicePixelRatio,Math.sqrt(pixels/(cw*ch)),device.limits.maxTextureDimension2D/Math.max(cw,ch));
        const w=Math.max(1,Math.round(cw*scale)), h=Math.max(1,Math.round(ch*scale));
        if (!depth || canvas.width!==w || canvas.height!==h) {
            canvas.width=w; canvas.height=h;
            depth?.destroy();
            depth=texture(w,h,'depth24plus');
        }
        if (maps[0]?.width!==size) {
            maps.forEach(m=>m.destroy());
            maps=[1,2,3].map(()=>texture(size,size,'rgba8unorm'));
            lights=device.createBindGroup({layout:lightLayout,entries:[
                {binding:0,resource:sampler},
                ...maps.map((m,i)=>({binding:i+1,resource:m.createView()}))
            ]});
            count=0;
        }
        const moved = values[2]!==Math.fround(settings.sun);
        values.set([time,w/h,settings.sun,settings.tint,width,h,settings.camera,segments]);
        device.queue.writeBuffer(uniform,0,values);
        const encoder=device.createCommandEncoder();
        if (count++%interval===0 || moved) {
            const pass=encoder.beginRenderPass({colorAttachments:maps.map(m=>colorTarget(m.createView()))});
            pass.setPipeline(project);
            pass.setBindGroup(0,frame);
            pass.draw(2*(segments+1),blades);
            pass.end();
        }
        const pass=encoder.beginRenderPass({
            colorAttachments:[colorTarget(ctx.getCurrentTexture().createView())],
            depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'discard'}
        });
        pass.setPipeline(ground);
        pass.setBindGroup(0,frame);
        pass.setBindGroup(1,lights);
        pass.draw(3);
        pass.setPipeline(grass);
        pass.draw(2*(segments+1),blades);
        pass.end();
        device.queue.submit([encoder.finish()]);
        raf=requestAnimationFrame(render);
    }
    function destroy() {
        stopped=true;
        cancelAnimationFrame(raf);
        ctx.unconfigure();
        device.destroy();
    }
    device.lost.then(info=>{
        if (!stopped) { destroy(); settings.onError?.(Error(info.message || 'Graphics device lost')); }
    });
    raf=requestAnimationFrame(render);
    return {settings,destroy};
}
