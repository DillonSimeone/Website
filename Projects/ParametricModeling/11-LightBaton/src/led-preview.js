// Visual approximation only. Mechanical clearances use the full rectangular strip.
export function createLedPreview(THREE, doc) {
    const mode = doc.getElementById('light-mode');
    const density = doc.getElementById('led-density');
    const status = doc.getElementById('light-status');
    const settings = doc.getElementById('light-settings');
    const picker = doc.getElementById('led-color');
    const brightness = doc.getElementById('led-brightness');
    const level = doc.getElementById('brightness-value');
    const preset = doc.getElementById('led-effect');
    const base = new THREE.Color(picker.value);
    const tint = new THREE.Color();
    const unlit = new THREE.Color(0x334852);
    const strips = [];
    let power = Number(brightness.value)/100;
    let time = 0;
    let reduced = false, start = 0, frames = 0, slowWindows = 0, fps = 0;
    const lit = () => mode.value === 'on' || (mode.value === 'auto' && !reduced);

    // All four faces share the same axial phase. Update instance colors in
    // place so changing the light controls never rebuilds a strip or CAD mesh.
    function paint() {
        if (!strips.length) return;
        const enabled = lit() && power > 0;
        const count = strips[0].pixels.count;
        const effect = preset.value;
        const breath = .55 + .45*Math.cos(time*2);
        for (let i=0; i<count; i++) {
            const along = (i+.5)/count;
            let strength = power;
            if (effect === 'rainbow') {
                tint.setHSL(along-time*.24, 1, .53);
            } else {
                tint.copy(base);
                if (effect === 'pulse') strength *= breath;
                if (effect === 'chase') {
                    const phase = time*.47-along;
                    strength *= .035+.965*Math.exp(-6*(phase-Math.floor(phase)));
                }
            }
            if (enabled) tint.multiplyScalar(strength);
            else tint.copy(unlit);
            for (const {pixels,glow} of strips) {
                pixels.setColorAt(i,tint);
                glow.setColorAt(i,tint);
            }
        }
        for (const {light,pixels,glow,index} of strips) {
            glow.visible = light.visible = enabled;
            pixels.instanceColor.needsUpdate = glow.instanceColor.needsUpdate = true;
            const sample = Math.floor((index+.5)*count/4);
            pixels.getColorAt(sample,light.color);
        }
    }

    function update() {
        paint();
        const state = !lit() && mode.value === 'auto' ? 'Lighting paused' :
            lit() && power > 0 ? 'Lit' : 'Unlit';
        status.textContent = strips.length
            ? strips[0].pixels.count+' per strip · '+state+(fps ? ' · '+fps+' FPS' : '')
            : 'Show the LED strips to preview lighting.';
    }

    function reset() {
        frames = slowWindows = start = fps = 0;
        update();
    }

    picker.addEventListener('input', () => {
        base.set(picker.value);
        if (preset.value === 'rainbow') preset.value = 'solid';
        update();
    });
    preset.addEventListener('change', update);
    brightness.addEventListener('input', () => {
        power = Number(brightness.value)/100;
        level.textContent = brightness.value+'%';
        update();
    });

    mode.addEventListener('change', () => {
        reduced = false;
        reset();
    });
    density.addEventListener('change', () => {
        strips.forEach(layout);
        update();
    });

    function layout({pixels, packages, pads, glow, length, height, width}) {
        const pitch = 1000 / (Number(density.value) || 60);
        const count = Math.max(1, Math.floor(length / pitch));
        const matrix = new THREE.Matrix4();
        for (let i=0; i<count; i++) {
            const z = (i-(count-1)/2)*pitch;
            packages.setMatrixAt(i,matrix.makeTranslation(.15,0,z));
            pixels.setMatrixAt(i,matrix.makeTranslation(height/2-.1,0,z));
            glow.setMatrixAt(i,matrix.makeTranslation(height/2+.15,0,z));
            for (let side=0; side<2; side++) {
                pads.setMatrixAt(2*i+side,matrix.makeTranslation(.56-height/2,(side-.5)*(width-1.6),z));
            }
        }
        glow.count = pixels.count = packages.count = count;
        pads.count = 2*count;
        for (const mesh of [pixels,packages,pads,glow]) mesh.instanceMatrix.needsUpdate = true;
    }

    function build(params, index) {
        const {ledWidth:width, ledHeight:height, ledSectionLen:length} = params;
        const group = new THREE.Group();
        const board = new THREE.Mesh(new THREE.BoxGeometry(.5,width,length),
            new THREE.MeshStandardMaterial({color:0x143c39,roughness:.65}));
        board.position.x = .25-height/2;
        const max = Math.max(1,Math.floor(length*.144));
        const packages = new THREE.InstancedMesh(new THREE.BoxGeometry(height-.7,5,5),
            new THREE.MeshStandardMaterial({color:0xe2e9dc}),max);
        const pixels = new THREE.InstancedMesh(new THREE.BoxGeometry(.2,3.8,3.8),
            new THREE.MeshBasicMaterial({toneMapped:false}),max);
        const pads = new THREE.InstancedMesh(new THREE.BoxGeometry(.12,1,2.2),
            new THREE.MeshStandardMaterial({color:0xd99646,metalness:.65}),max*2);
        // One camera-facing halo per LED, batched into one draw per strip.
        // Keep the depth test so the opaque rod masks the LEDs on the far side.
        const glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(32,32),
            new THREE.ShaderMaterial({
                transparent:true, depthWrite:false, toneMapped:false,
                // Screen blend with premultiplied alpha. A transparent canvas
                // must leave the CSS background untouched outside the glow.
                blending:THREE.CustomBlending,
                blendSrc:THREE.OneFactor, blendDst:THREE.OneMinusSrcColorFactor,
                blendSrcAlpha:THREE.OneFactor, blendDstAlpha:THREE.OneMinusSrcAlphaFactor,
                vertexShader:`
                    varying vec2 offset;
                    varying vec3 tint;
                    void main() {
                        tint = instanceColor;
                        offset = uv * 2.0 - 1.0;
                        vec4 center = modelViewMatrix * instanceMatrix[3];
                        center.xy += position.xy;
                        gl_Position = projectionMatrix * center;
                    }`,
                fragmentShader:`
                    varying vec2 offset;
                    varying vec3 tint;
                    void main() {
                        float r2 = dot(offset, offset);
                        if (r2 >= 1.0) discard;
                        float halo = exp(-4.8*r2) * (1.0-smoothstep(0.55,1.0,r2));
                        float core = exp(-48.0*r2);
                        float power = max(tint.r,max(tint.g,tint.b));
                        vec3 rgb = tint * (0.72*halo + 0.28*core);
                        rgb = mix(rgb,vec3(power),0.44*core);
                        gl_FragColor = vec4(rgb,max(rgb.r,max(rgb.g,rgb.b)));
                    }`
            }),max);
        glow.name = 'LED glow';
        glow.renderOrder = 10;
        // Three r147 uses the base geometry bounds for frustum tests.
        for (const mesh of [packages,pixels,pads]) mesh.frustumCulled = false;
        const light = new THREE.PointLight(0x39ffbe,1.5,Math.min(180,length*.48),1.5);
        light.position.set(height/2+2,0,((index+.5)/4-.5)*length);
        group.add(board,packages,pixels,pads,light,glow);
        const strip = {index,pixels,packages,pads,length,width,height,light,glow};
        strips.push(strip);
        layout(strip);
        return group;
    }

    function tick(now) {
        if (!strips.length) return;
        time = now / 1000;
        if (lit() && power > 0 && preset.value !== 'solid' && !doc.hidden) paint();
        if (doc.hidden || !start) {
            start = doc.hidden ? 0 : now;
            frames = slowWindows = 0;
            return;
        }
        frames++;
        if (now-start < 1000) return;
        fps = Math.round(frames*1000/(now-start));
        slowWindows = fps < 28 ? slowWindows+1 : 0;
        // Latch until the user reselects Auto to avoid repeated shader recompiles.
        if (mode.value === 'auto' && slowWindows >= 2) reduced = true;
        start = now;
        frames = 0;
        update();
    }
    return {
        build, tick, reset,
        clear(rendered) {
            strips.length = 0;
            settings.hidden = !rendered;
        }
    };
}
