// Shared world coordinates are relative to the player's horizontal position.
export const source=/* wgsl */`
struct Frame {
 eye:vec4f, right:vec4f, up:vec4f, front:vec4f,
 sun:vec4f, env:vec4f, paint:vec4f, player:vec4f,
 lamps:array<vec4f,8>, tiles:array<vec4f,25>,
}
struct Instance { pos:vec4f, attitude:vec4f, paint:vec4f }
struct Patch { base:vec4f, slope:vec4f }
struct Draw { count:u32, instances:atomic<u32>, first:u32, start:u32 }
@group(0) @binding(0) var<uniform> f:Frame;
@group(0) @binding(1) var<storage,read> heights:array<f32>;
@group(0) @binding(2) var<storage,read> objects:array<Instance>;
@group(1) @binding(0) var<storage,read_write> visible:array<Patch>;
@group(1) @binding(1) var<storage,read_write> args:Draw;
@group(2) @binding(0) var<storage,read> patches:array<Patch>;
@group(3) @binding(0) var lightMap:texture_2d<f32>;
@group(3) @binding(1) var lightFilter:sampler;
@group(3) @binding(2) var shadow:texture_depth_2d;
@group(3) @binding(3) var compare:sampler_comparison;

fn rand(n:u32)->f32{
 var x=n*747796405u+2891336453u;
 x=((x>>((x>>28u)+4u))^x)*277803737u;
 return f32((x>>22u)^x)/4294967296.;
}
fn curve(u:f32,k:f32)->f32{
 let a=u*.0245436926;
 return k*sin(a*2.)*cos(a)*cos(a);
}
fn dist(p:vec2f,t:vec4f)->vec2f{
 return p-vec2f(curve(p.y,t.z),curve(p.x,t.w));
}
fn project(p:vec3f)->vec4f{
 let v=p-f.eye.xyz;
 let d=dot(v,f.front.xyz);
 return vec4f(dot(v,f.right.xyz)*f.right.w/f.eye.w+f.player.y*d,dot(v,f.up.xyz)*f.right.w+f.player.z*d,d-.09,d);
}
fn light(p:vec3f)->vec4f{
 let s=p-vec3f(0,f.player.x,0);
 let uv=(s.xz-s.y*f.sun.xz/f.sun.y)/48.;
 return vec4f(uv,(52.-s.y)/100.,1.);
}
fn illumination(p:vec3f,h:f32)->vec3f{
 let q=light(p);
 let uv=q.xy*vec2f(.5,-.5)+.5;
 let fade=1.-smoothstep(.78,1.,max(abs(q.x),abs(q.y)));
 let lit=textureSampleCompareLevel(shadow,compare,uv,q.z-.002);
 let tau=textureSampleLevel(lightMap,lightFilter,uv,0.).rgb;
 let direct=mix(vec3f(1),exp(-tau*max(0.,1.-h)*3.)*(.36+.64*lit),fade);
 var c=mix(vec3f(.12,.18,.32),vec3f(1.08,1.02,.9)*(.25+.8*direct),f.front.w);
 if(f.front.w<.85){
  for(var i=0;i<8;i++){
   let v=p-f.lamps[i].xyz;
   c+=vec3f(1.,.7,.32)*45.*(1.-f.front.w)/(1.+dot(v,v));
  }
 }
 return c;
}
fn fog()->vec3f{
 return mix(vec3f(.022,.039,.11),mix(vec3f(.95,.65,.39),vec3f(.63,.84,.95),f.front.w),f.front.w);
}
fn finish(col:vec3f,p:vec3f)->vec4f{
 var c=mix(col,fog(),smoothstep(32.,178.,length(p-f.eye.xyz)));
 if(f.env.y==1.){c=c.brg*vec3f(.84,.72,1.35);}
 if(f.env.y==2.){c=floor(c*6.+.45)/6.;}
 if(f.env.y==3.){c=c*vec3f(1.43,.94,.53);}
 if(f.env.y==4.){c=mix(c,c.bgr,.6)+vec3f(.04,.13,.24);}
 return vec4f(sqrt(max(c,vec3f(0))),1);
}
struct V {
 @builtin(position) clip:vec4f,
 @location(0) p:vec3f,
 @location(1) col:vec3f,
 @location(2) info:vec3f,
}
@vertex fn sky(@builtin(vertex_index) i:u32)->V{
 let xy=vec2f(f32(i%2u)*4.-1.,f32(i/2u)*4.-1.);
 let ray=f.front.xyz+((xy.x-f.player.y)*f.eye.w*f.right.xyz+(xy.y-f.player.z)*f.up.xyz)/f.right.w;
 return V(vec4f(xy,.99999,1),ray,vec3f(0),vec3f(0));
}
@fragment fn atmosphere(v:V)->@location(0) vec4f{
 let d=normalize(v.p);
 let t=f.up.w;
 let s=dot(d,normalize(f.sun.xyz));
 var c=mix(fog(),mix(vec3f(.004,.008,.034),vec3f(.075,.4,.87),f.front.w),smoothstep(0.,.5,d.y));
 let uv=d.xz/max(.08,d.y+.09);
 let q=sin(uv.x*2.+t*.14+sin(uv.y*2.))+sin(uv.y*3.+sin(uv.x*3.+t*.16));
 c=mix(c,vec3f(.8,.87,.93)*(.12+.88*f.front.w),smoothstep(.6,1.8,q)*smoothstep(0.,.23,d.y)*.65);
 c+=vec3f(1,.72,.38)*pow(max(0.,s),180.)*f.front.w;
 let star=fract(vec2f(atan2(d.x,d.z),d.y)*230.);
 if(length(star-.5)<.046&&q>1.1){c+=.6*(1.-f.front.w);}
 let ridge=.018+.023*sin(d.x*16.+d.z*7.)+.017*sin(d.z*40.);
 if(d.y<ridge){c=fog()*(.89+.11*smoothstep(-.055,ridge,d.y));}
 return vec4f(sqrt(c*(1.-f.env.x*.45)),1);
}
@vertex fn ground(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->V{
 let tile=f.tiles[i];
 let local=vec2f(f32(v%65u),f32(v/65u))*2.-64.;
 let p=vec3f(local.x+tile.x,heights[i*4225u+v],local.y+tile.y);
 return V(project(p),p,vec3f(local,0),vec3f(dist(local,tile),0));
}
@fragment fn land(v:V)->@location(0) vec4f{
 let d=min(abs(v.info.x),abs(v.info.y));
 let edge=max(abs(v.info.x),abs(v.info.y));
 let along=select(v.col.x,v.col.y,abs(v.info.x)<abs(v.info.y));
 let grain=fract(sin(dot(floor(v.col.xy*19.),vec2f(42.,67.)))*3981.);
 var pavement=vec3f(.095,.106,.114)*(.78+.32*grain);
 if(edge>6.&&abs(d-4.68)<.12){pavement=vec3f(.88,.84,.7);}
 if(edge>6.&&d<.095&&fract(along/8.)<.52){pavement=vec3f(.98,.63,.14);}
 let meadow=vec3f(.115,.235,.036)*(.86+grain*.15+.17*sin(v.col.x*.32+sin(v.col.y*.46)));
 let material=mix(pavement,meadow,smoothstep(5.,5.65,d));
 let n=normalize(cross(dpdx(v.p),dpdy(v.p)));
 let shade=.6+.4*abs(dot(n,normalize(f.sun.xyz)));
 return finish(material*illumination(v.p,0.)*shade,v.p);
}
fn objectVertex(pos:vec4f,i:u32)->V{
 let obj=objects[i];
 let yaw=obj.attitude.x;
 let pitch=obj.attitude.y;
 let roll=obj.attitude.z;
 var p=pos.xyz*obj.pos.w;
 p=vec3f(p.x*cos(roll)-p.y*sin(roll),p.x*sin(roll)+p.y*cos(roll),p.z);
 p=vec3f(p.x,p.y*cos(pitch)+p.z*sin(pitch),p.z*cos(pitch)-p.y*sin(pitch));
 p=vec3f(p.x*cos(yaw)+p.z*sin(yaw),p.y,p.z*cos(yaw)-p.x*sin(yaw));
 if(pos.w==6.||pos.w==7.){p.x+=sin(f.up.w*2.+obj.pos.z)*p.y*.019;}
 p+=obj.pos.xyz;
 if(obj.attitude.w>0.){
  let offset=f.tiles[u32(obj.attitude.w)-1u].xy;
  p+=vec3f(offset.x,0.,offset.y);
 }
 return V(project(p),p,obj.paint.xyz,vec3f(pos.w,pos.z,obj.paint.w));
}
@vertex fn solid(@location(0) pos:vec4f,@builtin(instance_index) i:u32)->V{return objectVertex(pos,i);}
@vertex fn caster(@location(0) pos:vec4f,@builtin(instance_index) i:u32)->@builtin(position) vec4f{
 return light(objectVertex(pos,i).p);
}
@fragment fn material(v:V)->@location(0) vec4f{
 let n=normalize(cross(dpdx(v.p),dpdy(v.p)));
 let m=i32(round(v.info.x));
 var c=v.col;
 switch m {
 case 0: {
  if(v.info.z>0.&&fract(v.info.y*2.+select(0.,f.up.w,v.info.z>1.))<.23){c=vec3f(.99,.95,.73);}
 }
 case 1:{c=vec3f(.018,.028,.042);}
 case 2:{return finish(vec3f(1,.022,.012),v.p);}
 case 3:{return finish(vec3f(1,.91,.65),v.p);}
 case 4:{c=vec3f(.48);}
 case 5:{c=vec3f(.18,.073,.027);}
 case 6:{c=vec3f(.032,.17,.064);}
 case 7:{c=vec3f(.16,.34,.038);}
 case 8:{c=vec3f(.28,.26,.22);}
 case 9:{c=vec3f(.095,.126,.145);}
 default:{return finish(vec3f(.09,.94,.95),v.p);}
 }
 let diffuse=.32+.73*abs(dot(n,normalize(f.sun.xyz)));
 let shine=pow(1.-abs(dot(n,normalize(f.eye.xyz-v.p))),3.);
 return finish((c*diffuse+select(0.,.24*shine,m<=1))*illumination(v.p,1.),v.p);
}
// One invocation per 2 m patch in the nine central tiles. Compact visible
// patches directly into the indirect instance list, without CPU readback.
@compute @workgroup_size(64) fn cull(@builtin(global_invocation_id) id:vec3u){
 let n=id.x/4096u;
 let i=6u+(n/3u)*5u+n%3u;
 let j=id.x%4096u;
 let tile=f.tiles[i];
 let local=vec2f(f32(j%64u),f32(j/64u))*2.-63.;
 let p=local+tile.xy;
 let k=i*4225u+(j/64u)*65u+j%64u;
 let root=vec3f(p.x,heights[k],p.y);
 let d=distance(f.eye.xyz,root);
 let rd=abs(dist(local,tile));
 if(d>f.env.z||min(rd.x,rd.y)<3.5||dot(root-f.eye.xyz,f.front.xyz)<-3.){return;}
 let clip=project(root);
 if(abs(clip.x)>clip.w+7.||abs(clip.y)>clip.w+10.){return;}
 let slot=atomicAdd(&args.instances,1u);
 visible[slot]=Patch(vec4f(p,f32(j),f32(i)),vec4f(heights[k],heights[k+1u],heights[k+65u],heights[k+66u]));
}
fn plant(v:u32,instance:u32)->V{
 let patchData=patches[instance];
 let count=u32(f.env.w);
 let blade=v/12u;
 let id=u32(patchData.base.z)*80u+blade;
 let uv=vec2f(rand(id*7u),rand(id*7u+1u));
 let g=patchData.slope;
 let h=select(g.w*(uv.x+uv.y-1.)+g.y*(1.-uv.y)+g.z*(1.-uv.x),
   g.x*(1.-uv.x-uv.y)+g.y*uv.x+g.z*uv.y,uv.x+uv.y<1.);
 let base=patchData.base.xy+uv*2.-1.;
 let tile=f.tiles[u32(patchData.base.w)];
 let r=abs(dist(base-tile.xy,tile));
 let rd=min(r.x,r.y);
 let seg=v%6u;
 let side=select(-1.,1.,seg==1u||seg==4u||seg==5u);
 let t=(f32((v%12u)/6u)+select(0.,1.,seg==2u||seg==3u||seg==5u))*.5;
 let seed=rand(id*7u+2u);
 let flower=seed>.965;
 let a=rand(id*7u+3u)*6.283;
 let facing=vec2f(cos(a),sin(a));
 let wind=sin(dot(base-tile.xy,vec2f(.66,.52))-f.up.w*2.6+sin(a)*.31);
 let push=1.-smoothstep(.3,2.7,length(base));
 let fade=smoothstep(5.25,6.1,rd)*(1.-smoothstep(f.env.z*.72,f.env.z,distance(base,f.eye.xz)));
 let height=(.21+.34*seed+select(0.,.22,flower))*fade;
 let bend=(facing*.32+vec2f(.27*wind,.11)+base*push)*t*t*height;
 let width=select(.06*(1.-t*t),select(.011,.063,t>0.75),flower)*sqrt(44./f.env.w);
 let xz=base+bend+vec2f(-facing.y,facing.x)*side*width*fade;
 let p=vec3f(xz.x,h+height*t*(1.-push*.88),xz.y);
 var pigment=mix(vec3f(.047,.23,.053),vec3f(.52,.67,.091),rand(id*7u+4u));
 if(flower&&t>.75){pigment=select(vec3f(1,.31,.086),vec3f(1,.92,.65),seed>.98);}
 return V(project(p),p,pigment,vec3f(t,seed,0.));
}
@vertex fn grass(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->V{return plant(v,i);}
@vertex fn filterLight(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->V{
 var b=plant(v,i); b.clip=light(b.p); return b;
}
@fragment fn absorb(v:V)->@location(0) vec4f{
 return vec4f((vec3f(1.1)-v.col)*.118,0.);
}
@fragment fn leaf(v:V)->@location(0) vec4f{
 let glow=pow(max(0.,dot(normalize(v.p-f.eye.xyz),normalize(f.sun.xyz))),3.);
 return finish(v.col*(.23+v.info.x*(.85+.75*glow))*illumination(v.p,v.info.x),v.p);
}
@fragment fn rain(v:V)->@location(0) vec4f{
 let uv=v.clip.xy;
 let col=floor(uv.x/9.+uv.y*.029);
 let drop=fract((uv.y-f.up.w*730.)/165.+sin(col*713.));
 let a=select(0.,.35*f.env.x,drop<.16&&fract(uv.x/9.+uv.y*.029)<.1);
 return vec4f(.78,.88,1.,a);
}
`;
