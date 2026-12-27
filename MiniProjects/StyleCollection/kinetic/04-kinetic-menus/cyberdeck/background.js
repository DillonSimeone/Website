const shaders = {
  "./shaders/mobileShader.glsl": "precision highp float;\r\nvarying vec2 vUv;\r\nuniform float uTime;\r\nuniform float uVoltage;\r\nuniform float uSourceType; // 0: Solar, 1: Wind, 2: Grid\r\nuniform vec2 uResolution;\r\n\r\n// ── Lightweight Noise ──\r\nfloat hash(vec2 p) {\r\n    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);\r\n}\r\n\r\nfloat noise(in vec2 p) {\r\n    vec2 i = floor(p);\r\n    vec2 f = fract(p);\r\n    vec2 u = f * f * (3.0 - 2.0 * f);\r\n    return mix(mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),\r\n                mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);\r\n}\r\n\r\nvoid main() {\r\n    vec2 p = (vUv - 0.5) * 2.0;\r\n    p.x *= uResolution.x / uResolution.y;\r\n    float t = uTime * 0.5;\r\n\r\n    vec3 finalColor = vec3(0.0);\r\n\r\n    // Optimized Solar\r\n    float solarWeight = 1.0 - smoothstep(0.0, 1.0, uSourceType);\r\n    if (solarWeight > 0.01) {\r\n        float d = length(p - vec2(0.8, 0.5));\r\n        float g = 0.1 / (d + 0.1);\r\n        vec3 solar = vec3(1.0, 0.6, 0.1) * g;\r\n        solar += vec3(1.0, 0.3, 0.0) * noise(p * 2.0 + t) * 0.2;\r\n        finalColor += solar * solarWeight;\r\n    }\r\n\r\n    // Optimized Wind\r\n    float windWeight = 1.0 - abs(uSourceType - 1.0);\r\n    windWeight = clamp(windWeight, 0.0, 1.0);\r\n    if (windWeight > 0.01) {\r\n        float f = noise(p * 1.5 + vec2(t, t * 0.5));\r\n        vec3 wind = mix(vec3(0.2, 0.8, 0.7), vec3(0.1, 0.4, 0.6), f);\r\n        finalColor += wind * windWeight;\r\n    }\r\n\r\n    // Optimized Grid\r\n    float gridWeight = smoothstep(1.0, 2.0, uSourceType);\r\n    if (gridWeight > 0.01) {\r\n        float beam = abs(p.y - sin(p.x * 3.0 + t * 5.0) * 0.2);\r\n        vec3 grid = vec3(0.2, 0.4, 1.0) * (0.05 / (beam + 0.05));\r\n        finalColor += grid * gridWeight;\r\n    }\r\n\r\n    finalColor *= (0.7 + uVoltage * 0.3);\r\n    gl_FragColor = vec4(finalColor, 1.0);\r\n}\r\n",
  "./shaders/flow.glsl": "\r\nprecision highp float;\r\nvarying vec2 vUv;\r\nuniform float uTime;\r\nuniform float uVoltage;\r\nuniform float uSourceType; // 0: Solar, 1: Wind, 2: Grid\r\nuniform vec2 uResolution;\r\n\r\n#define PI 3.1415926536\r\n\r\n// ── Shared Utils ──\r\n#define UI0 1597334673U\r\n#define UI1 3812015801U\r\n#define UI2 uvec2(UI0, UI1)\r\n#define UIF (1.0 / float(0xffffffffU))\r\n\r\nfloat hash12(vec2 p) {\r\n    uvec2 q = uvec2(ivec2(p)) * UI2;\r\n    uint n = (q.x ^ q.y) * UI0;\r\n    return float(n) * UIF;\r\n}\r\n\r\nfloat noise(in vec2 p) {\r\n    vec2 i = floor(p);\r\n    vec2 f = fract(p);\r\n    vec2 u = f * f * (3.0 - 2.0 * f);\r\n    return mix(mix(hash12(i + vec2(0.0, 0.0)), hash12(i + vec2(1.0, 0.0)), u.x),\r\n                mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);\r\n}\r\n\r\nfloat mNoise(in vec2 pos) {\r\n    vec2 q = pos;\r\n    const mat2 m = mat2(0.36, 0.80, -0.80, 0.36);\r\n    float amplitude = 0.5;\r\n    float f = amplitude * noise(q);\r\n    float scale = 2.12;\r\n    for (int i = 0; i < 4; ++i) {\r\n        q = m * q * scale;\r\n        f += amplitude * noise(q);\r\n        amplitude *= 0.5;\r\n    }\r\n    return f;\r\n}\r\n\r\n// ── Grid Logic ──\r\nfloat hashG(float p) { p = fract(p * 0.011); p *= p + 7.5; p *= p + p; return fract(p); }\r\nfloat hashG(vec2 p) {vec3 p3 = fract(vec3(p.xyx) * 0.13); p3 += dot(p3, p3.yzx + 3.333); return fract((p3.x + p3.y) * p3.z); }\r\n\r\nfloat noise_grid(vec3 x) {\r\n    const vec3 step = vec3(110, 241, 171);\r\n    vec3 i = floor(x);\r\n    vec3 f = fract(x);\r\n    float n = dot(i, step);\r\n    vec3 u = f * f * (3.0 - 2.0 * f);\r\n    return mix(mix(mix( hashG(n + dot(step, vec3(0, 0, 0))), hashG(n + dot(step, vec3(1, 0, 0))), u.x),\r\n                   mix( hashG(n + dot(step, vec3(0, 1, 0))), hashG(n + dot(step, vec3(1, 1, 0))), u.x), u.y),\r\n               mix(mix( hashG(n + dot(step, vec3(0, 0, 1))), hashG(n + dot(step, vec3(1, 0, 1))), u.x),\r\n                   mix( hashG(n + dot(step, vec3(0, 1, 1))), hashG(n + dot(step, vec3(1, 1, 1))), u.x), u.y), u.z);\r\n}\r\n\r\n// ── Solar Utils ──\r\nvec4 hash4(vec4 n) { return fract(sin(n)*1399763.5453123); }\r\n\r\nfloat noise4q(vec4 x) {\r\n    vec4 n3 = vec4(0,0.25,0.5,0.75);\r\n    vec4 p2 = floor(x.wwww+n3);\r\n    vec4 b = floor(x.xxxx+n3) + floor(x.yyyy+n3)*157.0 + floor(x.zzzz +n3)*113.0;\r\n    vec4 p1 = b + fract(p2*0.00390625)*vec4(164352.0, -164352.0, 163840.0, -163840.0);\r\n    p2 = b + fract((p2+1.0)*0.00390625)*vec4(164352.0, -164352.0, 163840.0, -163840.0);\r\n    vec4 f1 = fract(x.xxxx+n3);\r\n    vec4 f2 = fract(x.yyyy+n3);\r\n    f1=f1*f1*(3.0-2.0*f1);\r\n    f2=f2*f2*(3.0-2.0*f2);\r\n    vec4 n1 = vec4(0,1.0,157.0,158.0);\r\n    vec4 n2 = vec4(113.0,114.0,270.0,271.0);    \r\n    vec4 vs1 = mix(hash4(p1), hash4(n1.yyyy+p1), f1);\r\n    vec4 vs2 = mix(hash4(n1.zzzz+p1), hash4(n1.wwww+p1), f1);\r\n    vec4 vs3 = mix(hash4(p2), hash4(n1.yyyy+p2), f1);\r\n    vec4 vs4 = mix(hash4(n1.zzzz+p2), hash4(n1.wwww+p2), f1);    \r\n    vs1 = mix(vs1, vs2, f2);\r\n    vs3 = mix(vs3, vs4, f2);\r\n    vs2 = mix(hash4(n2.xxxx+p1), hash4(n2.yyyy+p1), f1);\r\n    vs4 = mix(hash4(n2.zzzz+p1), hash4(n2.wwww+p1), f1);\r\n    vs2 = mix(vs2, vs4, f2);\r\n    vs4 = mix(hash4(n2.xxxx+p2), hash4(n2.yyyy+p2), f1);\r\n    vec4 vs5 = mix(hash4(n2.zzzz+p2), hash4(n2.wwww+p2), f1);\r\n    vs4 = mix(vs4, vs5, f2);\r\n    f1 = fract(x.zzzz+n3);\r\n    f2 = fract(x.wwww+n3);\r\n    f1=f1*f1*(3.0-2.0*f1);\r\n    f2=f2*f2*(3.0-2.0*f2);\r\n    vs1 = mix(vs1, vs2, f1);\r\n    vs3 = mix(vs3, vs4, f1);\r\n    vs1 = mix(vs1, vs3, f2);\r\n    float r=dot(vs1,vec4(0.25));\r\n    return r*r*(3.0-2.0*r);\r\n}\r\n\r\nfloat noiseSpere(vec3 ray,vec3 pos,float r,mat3 mr,float zoom,vec3 subnoise,float anim) {\r\n    float b = dot(ray,pos);\r\n    float c = dot(pos,pos) - b*b;\r\n    vec3 r1=vec3(0.0);\r\n    float s=0.0;\r\n    float d=0.03125;\r\n    float d2=zoom/(d*d); \r\n    float ar=5.0;\r\n    for (int i=0;i<3;i++) {\r\n        float rq=r*r;\r\n        if(c <rq) {\r\n            float l1=sqrt(rq-c);\r\n            r1= ray*(b-l1)-pos;\r\n            r1=r1*mr;\r\n            s+=abs(noise4q(vec4(r1*d2+subnoise*ar,anim*ar))*d);\r\n        }\r\n        ar-=2.0;\r\n        d*=4.0;\r\n        d2*=0.0625;\r\n        r=r-r*0.02;\r\n    }\r\n    return s;\r\n}\r\n\r\nfloat ring(vec3 ray,vec3 pos,float r,float size) {\r\n    float b = dot(ray,pos);\r\n    float c = dot(pos,pos) - b*b;\r\n    return max(0.0,(1.0-size*abs(r-sqrt(c))));\r\n}\r\n\r\nfloat ringRayNoise(vec3 ray,vec3 pos,float r,float size,mat3 mr,float anim) {\r\n    float b = dot(ray,pos);\r\n    vec3 pr=ray*b-pos;\r\n    float c=length(pr);\r\n    pr*=mr;\r\n    pr=normalize(pr);\r\n    float s=max(0.0,(1.0-size*abs(r-c)));\r\n    float nd=noise4q(vec4(pr*1.0,-anim+c))*2.0;\r\n    nd=pow(nd,2.0);\r\n    float n=0.4;\r\n    float ns=1.0;\r\n    if (c>r) {\r\n        n=noise4q(vec4(pr*10.0,-anim+c));\r\n        ns=noise4q(vec4(pr*50.0,-anim*2.5+c*2.0))*2.0;\r\n    }\r\n    n=n*n*nd*ns;\r\n    return pow(s,4.0)+s*s*n;\r\n}\r\n\r\nvoid main() {\r\n    vec2 p = (vUv - 0.5) * 2.0;\r\n    p.x *= uResolution.x / uResolution.y;\r\n\r\n    // ── SOLAR ──\r\n    vec3 solarColor = vec3(0.0);\r\n    {\r\n        float time = uTime * 1.0;\r\n        vec2 sunPos = vec2(sin(time * 0.1) * 1.5, 0.8 + cos(time * 0.2) * 0.4);\r\n        vec3 pos = vec3(sunPos, 4.0);\r\n        vec3 ray = normalize(vec3(p, 2.0));\r\n        mat3 mr = mat3(1.0);\r\n        float s1 = noiseSpere(ray, pos, 1.0, mr, 0.5, vec3(0.0), time);\r\n        s1 = pow(min(1.0, s1 * 2.4), 2.0);\r\n        float s2 = noiseSpere(ray, pos, 1.0, mr, 4.0, vec3(83.23, 34.34, 67.453), time);\r\n        s2 = min(1.0, s2 * 2.2);\r\n        vec3 sunCol = mix(vec3(1.0,1.0,0.0), vec3(1.0), pow(s1,60.0)) * s1;\r\n        sunCol += mix(mix(vec3(1.0,0.0,0.0), vec3(1.0,0.0,1.0), pow(s2,2.0)), vec3(1.0), pow(s2,10.0)) * s2;\r\n        sunCol -= vec3(ring(ray, pos, 1.03, 11.0)) * 2.0;\r\n        sunCol = max(vec3(0.0), sunCol);\r\n        float s3 = ringRayNoise(ray, pos, 0.96, 1.0, mr, time);\r\n        sunCol += mix(vec3(1.0,0.6,0.1), vec3(1.0,0.95,1.0), pow(s3,3.0)) * s3;\r\n        solarColor = sunCol * (0.5 + uVoltage * 1.5);\r\n    }\r\n\r\n    // ── WIND ──\r\n    vec3 windColor = vec3(0.0);\r\n    {\r\n        vec2 uv = p; uv.x += length(p - vec2(1.0));\r\n        float ny = p.y + 0.5; uv.y *= 1.1; uv.x *= 3.25;\r\n        float t = uTime * 0.725; uv.y += t;\r\n        float fval1 = mNoise(uv); uv.x *= 0.64;\r\n        float fval = 0.23 + (ny * 0.1); uv.x += 3.5 + (fval1 * fval);\r\n        uv.y -= t * 0.53;\r\n        float fval2 = mNoise(uv);\r\n        float cut = 0.45;\r\n        fval1 = smoothstep(cut - 0.1, 1.8, fval1);\r\n        fval2 = smoothstep(cut, 1.8, fval2);\r\n        fval1 = fval1 + fval2;\r\n        vec3 col1top = vec3(0.65, 1.0, 0.5); vec3 col1bot = vec3(0.55, 0.6, 0.75);\r\n        vec3 col2top = vec3(1.1, 0.75, 0.35) * 1.8; vec3 col2bot = vec3(1.0, 0.65, 0.3) * 1.8;\r\n        vec3 col1 = mix(col1bot, col1top, ny) * fval1;\r\n        vec3 col2 = mix(col2bot, col2top, ny) * fval2;\r\n        float blend = 0.5 + (sin(fval1 * 4.25 + fval2 * 1.75) * 0.25);\r\n        windColor = mix(col1, col2, blend) * 1.31;\r\n        windColor = clamp(windColor, vec3(0.0), vec3(1.0));\r\n        windColor *= 1.0 - 0.4 * dot(p, p);\r\n        windColor *= (0.6 + uVoltage * 0.4);\r\n    }\r\n\r\n    // ── GRID ──\r\n    vec3 gridColor = vec3(0.0);\r\n    {\r\n        vec2 uv = vUv;\r\n        vec3 col = vec3(0.0);\r\n        float pinch = uv.x * (1.0 - uv.x);\r\n        float masterheight = (uv.y - 0.5) * 15.0 - sin(uTime * 2.0 + uv.x * 10.0) - sin(uTime * 10.0 + uv.x * 25.0) * 0.8 - sin(uTime * 2.0 + uv.x * 45.0) * 0.6;\r\n        masterheight *= pow(abs(pinch), 0.1) * -0.02;\r\n        for(int i = 0; i < 3; i++) {\r\n            float noiseofs = noise_grid(vec3(uv.x * 35.0, uTime * 15.0, float(i) * 10.0)) * 2.0 - 1.0;\r\n            float offset = 0.5;\r\n            offset += noiseofs * 0.1 * pinch;\r\n            float invHeight = 15.0;\r\n            invHeight /= pow(max(pinch, 0.001), 3.0);\r\n            float func = (uv.y - offset + masterheight) * invHeight - sin(uTime * 6.0 + uv.x * 20.0 + float(i) * 4.0);\r\n            func *= 3.0;\r\n            float blue = 3.0 / (pow(abs(func), 0.4));\r\n            col.b += blue * 0.4;\r\n            col.g += blue * 0.2;\r\n        }\r\n        gridColor = col * (0.5 + uVoltage * 1.5);\r\n    }\r\n\r\n    // ── Crossfade ──\r\n    float solarWeight = 1.0 - smoothstep(0.0, 1.0, uSourceType);\r\n    float windWeight = 1.0 - abs(uSourceType - 1.0);\r\n    windWeight = clamp(windWeight, 0.0, 1.0);\r\n    float gridWeight = smoothstep(1.0, 2.0, uSourceType);\r\n    \r\n    // Normalize so they sum to 1 \r\n    float totalW = solarWeight + windWeight + gridWeight;\r\n    vec3 finalColor = (solarColor * solarWeight + windColor * windWeight + gridColor * gridWeight) / max(totalW, 0.001);\r\n\r\n    gl_FragColor = vec4(finalColor, 1.0);\r\n}\r\n\r\n",
  "./shaders/rainbow.glsl": "precision highp float;\r\nvarying vec2 vUv;\r\nvarying vec3 vWorldPos;\r\n\r\nuniform float uTime;\r\nuniform vec2 uResolution;\r\nuniform float uCameraSpeed;\r\nuniform float uScroll;\r\nuniform vec3 uMoodColor;\r\nuniform float uMoodIntensity;\r\nuniform float uFontSize;\r\n\r\n// https://iquilezles.org/articles/palettes/\r\nvec3 palette( float t ) {\r\n    vec3 a = vec3(0.5, 0.5, 0.5);\r\n    vec3 b = vec3(0.5, 0.5, 0.5);\r\n    vec3 c = vec3(1.0, 1.0, 1.0);\r\n    vec3 d = vec3(0.263,0.416,0.557);\r\n    return a + b*cos( 6.28318*(c*t+d) );\r\n}\r\n\r\nvoid main() {\r\n    // Map to the interior of the cube\r\n    vec3 p3d = vWorldPos * 0.02; \r\n    vec3 absPos = abs(p3d);\r\n    vec2 uv;\r\n    \r\n    if (absPos.x > absPos.y && absPos.x > absPos.z) {\r\n        uv = p3d.zy;\r\n    } else if (absPos.y > absPos.x && absPos.y > absPos.z) {\r\n        uv = p3d.xz;\r\n    } else {\r\n        uv = p3d.xy;\r\n    }\r\n\r\n    // Parallax hook using uScroll\r\n    uv += vec2(uScroll * 0.005, uScroll * 0.002);\r\n    \r\n    vec2 uv0 = uv;\r\n    vec3 finalColor = vec3(0.0);\r\n    \r\n    // Use uScroll for movement. \r\n    // We divide by a large number to ensure the fractal doesn't \"mud out\" too quickly\r\n    float time = uScroll * 0.15;\r\n    float zoom = 1.0 + (uFontSize * 0.3);\r\n\r\n    for (float i = 0.0; i < 3.0; i++) { // Reduced iterations to keep colors distinct (prevents mud)\r\n        uv = fract(uv * 1.6 * zoom) - 0.5;\r\n\r\n        float d = length(uv) * exp(-length(uv0));\r\n\r\n        vec3 col = palette(length(uv0) + i*.4 + time);\r\n\r\n        // High frequency pulsing with narrowed dark intervals\r\n        d = sin(d * 12.0 + time);\r\n        d = abs(d * 0.8 + 0.2); // Shift sine up to reduce darkness duration\r\n\r\n        // Maintain the delicate glow intensity\r\n        d = pow(0.003 / max(d, 0.0005), 1.1); \r\n\r\n        finalColor += col * d;\r\n    }\r\n    \r\n    // Lower global intensity to prevent saturation drowning\r\n    finalColor *= 0.4;\r\n    finalColor += uMoodColor * uMoodIntensity * 0.1;\r\n        \r\n    gl_FragColor = vec4(finalColor, 1.0);\r\n}"
};
// background.js — Reactive GLSL shader background with per-pose mood shifting.

const vertexShader = `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
}
`;

const fragmentShader = `
precision highp float;
varying vec2 vUv;
void main() {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
}
`;

const MOOD_COLORS = {
    calm: new THREE.Color(0.0, 0.6, 0.8),
    electric: new THREE.Color(0.9, 0.1, 0.3),
    chaotic: new THREE.Color(0.9, 0.5, 0.0),
};

class ShaderBackground {
    constructor() {
        this.uniforms = {
            uTime: { value: 0 },
            uCameraSpeed: { value: 0 },
            uScroll: { value: 0 },
            uMoodColor: { value: MOOD_COLORS.calm.clone() },
            uMoodIntensity: { value: 0.5 },
            uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
            uFontSize: { value: 0.5 },
            uVoltage: { value: 0.0 },
            uSourceType: { value: 0.0 },
        };

        this.targetMoodColor = MOOD_COLORS.calm.clone();
        this.isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

        const geo = new THREE.PlaneGeometry(2, 2);
        this.material = new THREE.ShaderMaterial({
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = vec4(position.xy, 1.0, 1.0);
                }
            `,
            fragmentShader,
            uniforms: this.uniforms,
            depthWrite: false,
            depthTest: false,
        });

        this.mesh = new THREE.Mesh(geo, this.material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = -1000;

        // Load the appropriate shader
        const shaderPath = this.isMobile ? './shaders/mobileShader.glsl' : './shaders/flow.glsl';
        this.loadShader(shaderPath);
    }

    setGeometry(type) {
        if (type === 'sphere') {
            this.mesh.geometry = new THREE.IcosahedronGeometry(100, 4);
        } else {
            this.mesh.geometry = new THREE.BoxGeometry(100, 100, 100);
        }
    }

    loadShader(url) {
        this.material.fragmentShader = shaders[url];
        this.material.needsUpdate = true;
    }

    setMood(moodName) {
        const color = MOOD_COLORS[moodName];
        if (color) this.targetMoodColor.copy(color);
    }

    setUniform(name, value) {
        if (this.uniforms[name]) {
            this.uniforms[name].value = value;
        }
    }

    update(dt, cameraSpeed, camera) {
        this.uniforms.uTime.value += dt;
        this.uniforms.uCameraSpeed.value += (cameraSpeed - this.uniforms.uCameraSpeed.value) * 0.1;

        if (this.uniforms.uCameraSpeed.value > 2.0) {
            this.uniforms.uScroll.value += cameraSpeed * dt;
            // Wrap to maintain precision
            this.uniforms.uScroll.value %= 1000.0;
        }

        this.uniforms.uMoodColor.value.lerp(this.targetMoodColor, dt * 2.0);
    }
}
