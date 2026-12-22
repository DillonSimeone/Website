import * as T from 'three';
import {paths} from './patch-paths.js';
const black=0x171923, charcoal=0x323440, metal=0x999da7, ivory=0xeeeade, amber=0xff9243, aqua=0x4edace;
const colors=[0xf15136,0xffc42c,0x1761ac,0x24b580,0xf1ead5,0xd54f85,black];
const pi=Math.PI;
const [board,board2,carpet,bounce]=await Promise.all(['board.webp','board2.webp','carpet.webp','bounce.png'].map(async src=>{
 const img=new Image();img.src=new URL(src,import.meta.url);await img.decode();return img;
}));
const atlas=document.createElement('canvas');atlas.width=100;atlas.height=1280;
const ac=atlas.getContext('2d');ac.drawImage(bounce,0,0);
const flux=ac.getImageData(0,0,100,1280).data;
// Derive tangent normals from local photo contrast, keeping broad colour
// changes out of the relief. Green stores glTF perceptual roughness.
function finish(material,ctx,fabric){
 const {width:w,height:h}=ctx.canvas;
 const pixels=ctx.getImageData(0,0,w,h).data;
 const height=new Uint8Array(w*h);
 for(let i=0;i<height.length;i++)height[i]=(pixels[i*4]+2*pixels[i*4+1]+pixels[i*4+2])/4;
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const paint=canvas.getContext('2d'),image=paint.createImageData(w,h),data=image.data;
 const strength=fabric?.032:.006;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x;
   const dx=strength*(height[x?i-1:i]-height[x<w-1?i+1:i]);
   const dy=strength*(height[y<h-1?i+w:i]-height[y?i-w:i]);
   const k=127/Math.sqrt(1+dx*dx+dy*dy);
   data[4*i]=128+k*dx;data[4*i+1]=128+k*dy;data[4*i+2]=128+k;data[4*i+3]=255;
 }
 paint.putImageData(image,0,0);
 material.normalMap=new T.CanvasTexture(canvas);
 material.normalMap.anisotropy=4;
 // Lower frequency gloss variation, downsampled to save texture memory.
 for(let i=0;i<height.length;i++){
   const rough=fabric?246-height[i]*.21:222-height[i]*.38;
   data[4*i]=data[4*i+1]=data[4*i+2]=rough;
 }
 const rough=canvas.cloneNode();
 rough.getContext('2d').putImageData(image,0,0);
 const small=document.createElement('canvas');small.width=w>>2;small.height=h>>2;
 small.getContext('2d').drawImage(rough,0,0,small.width,small.height);
 material.roughnessMap=new T.CanvasTexture(small);material.roughness=1;
}
// Sample the offline diffuse bake once. Vertex colours also survive GLB export.
function illuminate(room){
 const p=new T.Vector3();room.updateMatrixWorld(true);
 room.traverse(m=>{
   if(!m.isMesh||!m.parent.name.match(/shell|shaft|lining/))return;
   const g=m.geometry,pos=g.attributes.position;
   if(!g.attributes.color){
     if(m.material.isMeshBasicMaterial)return;
     g.setAttribute('color',new T.BufferAttribute(new Float32Array(pos.count*3).fill(1),3));
     m.material.vertexColors=true;
   }
   const col=g.attributes.color;
   for(let i=0;i<pos.count;i++){
     p.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld);
     const {x,y,z}=p;
     const face=y<.04?0:Math.abs(x)>2.42?(x<0?1:2):z>4.89?5:z< -2.89?6:y>4.64?4:y>2.93?7:3;
     const u=face===1||face===2?(z+3)/8:(x+2.5)/5;
     const v=[0,3,4].includes(face)?(z+3)/8:1-y/4.8;
     const a=4*(face*16000+100*T.MathUtils.clamp(Math.floor(v*160),0,159)+T.MathUtils.clamp(Math.floor(u*100),0,99));
     for(let k=0;k<3;k++)col.array[3*i+k]*=.22+flux[a+k]/199;
   }
 });
}
export function build(interactive=false){
 const room=new T.Group(); room.name='UMD Studio';
 let seed=753, host, chunks;
 const rnd=()=>((seed=seed*16807%2147483647)/2147483647);
 const paint=new T.MeshStandardMaterial({vertexColors:true,roughness:.51,metalness:.025});
 const steel=new T.MeshStandardMaterial({vertexColors:true,roughness:.29,metalness:.84});
 const enamel=new T.MeshStandardMaterial({vertexColors:true,roughness:.24,metalness:.04});
 const matte=new T.MeshStandardMaterial({vertexColors:true,roughness:.89});
 // Batch each instrument separately to limit draw calls without losing object pivots.
 // Record vertex spans before batching so motion adds no per-control draw calls.
 const actions=[];
 const batch=()=>({position:[],normal:[],color:[],index:[],steel:[],gloss:[]});
 let animated;
 room.motion=actions;
 function moving(kind,x,y,z,id,draw){
   const fixed=chunks;
   chunks=animated;
   const start=chunks.position.length;
   draw();
   actions.push({kind,x,y,z,id,start,end:chunks.position.length,host});
   chunks=fixed;
 }
 function object(name,x,y,z,yaw=0,tilt=0){
   flush();
   host=new T.Group();host.name=name;host.position.set(x,y,z);host.rotation.set(tilt,yaw,0,'YXZ');room.add(host);
   chunks=batch();animated=batch();
 }
 function flush(){
   if(!chunks)return;
   // A single contiguous animated prefix lets each instrument upload only
   // moving vertices while retaining the same material groups and draw calls.
   const offset=animated.position.length/3;
   if(offset){
     for(const key of ['position','normal','color'])chunks[key]=animated[key].concat(chunks[key]);
     for(const key of ['index','steel','gloss'])chunks[key]=animated[key].concat(chunks[key].map(i=>i+offset));
   }
   if(!chunks.position.length)return;
   const g=new T.BufferGeometry();
   for(const key of ['position','normal','color'])g.setAttribute(key,new T.Float32BufferAttribute(chunks[key],3));
   if(offset)g.attributes.position.setUsage(T.DynamicDrawUsage);
   const materials=[],indices=[];
   const dry=/shell|shaft|chair|seat|door|absorbers/.test(host.name);
   for(const [part,material] of [[chunks.index,dry?matte:paint],[chunks.steel,steel],[chunks.gloss,enamel]]){
     if(!part.length)continue;
     g.addGroup(indices.length,part.length,materials.length);
     materials.push(material);
     for(const i of part)indices.push(i);
   }
   g.setIndex(indices);
   const m=new T.Mesh(g,materials);m.name=host.name+' body';m.receiveShadow=true;m.castShadow=!/shell|shaft/.test(host.name);host.add(m);
 }
 function add(g,c,x,y,z,rx=0,ry=0,rz=0){
   g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z);
   const offset=chunks.position.length/3, col=new T.Color(c);
   for(const k of ['position','normal'])for(const v of g.attributes[k].array)chunks[k].push(v);
   for(let i=0;i<g.attributes.position.count;i++)chunks.color.push(col.r,col.g,col.b);
   const target=c===metal?chunks.steel:c===ivory||c===0xee5727?chunks.gloss:chunks.index;
   for(const v of g.index.array)target.push(v+offset);
   g.dispose();
 }
 const box=(x,y,z,w,h,d,c,rx,ry,rz)=>add(new T.BoxGeometry(w,h,d,...[w,h,d].map(size=>/shell|shaft/.test(host.name)&&size>1.8?Math.ceil(size*8):1)),c,x,y,z,rx,ry,rz);
 const cyl=(x,y,z,r,h,c,front=false,n=12)=>add(new T.CylinderGeometry(r,r,h,n),c,x,y,z,front?pi/2:0);
 function cord(points,c,r=.004,n=26,sides=6){
   const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
   add(new T.TubeGeometry(path,n,r,sides,false),c,0,0,0);
 }
 function surface(x,y,z,w,h,draw,rx=0,lit=false){
   const el=document.createElement('canvas');el.width=h===.328&&w>1?2048:w<.45?512:draw===strands?640:1024;el.height=Math.max(64,Math.round(el.width*h/w));
   const ctx=el.getContext('2d');draw(ctx,el.width,el.height);
   const map=new T.CanvasTexture(el);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
   const mat=lit?new T.MeshBasicMaterial({map}):new T.MeshStandardMaterial({map,roughness:draw===grain?.43:rx===-pi/2&&w<1.4?.38:.88});
   if(draw===strands||w===5&&h===8)finish(mat,ctx,draw!==strands);
   const m=new T.Mesh(new T.PlaneGeometry(w,h,...(w>1.3?[24,24]:[1,1])),mat);m.position.set(x,y,z);m.rotation.x=rx;m.receiveShadow=true;host.add(m);
 }
 function label(x,y,z,w,h,text,bg='#1a1d26',fg='#eee9db',rx=0){
   surface(x,y,z,w,h,(c,W,H)=>{c.fillStyle=bg;c.fillRect(0,0,W,H);c.fillStyle=fg;c.font='bold '+H*.68+'px Arial';c.textAlign='center';c.fillText(text,W/2,H*.75,W*.94)},rx);
 }
 function grain(c,W,H){
   c.fillStyle='#ac754a';c.fillRect(0,0,W,H);
   for(let j=0;j<4500;j++){c.fillStyle=rnd()<.5?'#41170020':'#ffe4ad21';c.fillRect(rnd()*W,rnd()*H,rnd()*240,rnd()*2)}
 }
 function strands(c,W,H){
   for(let i=0;i<5;i++)for(let j=0;j<5;j++){
     const source=rnd()>.32?board:board2;
     c.save();c.translate((i+.5)*W/5,(j+.5)*H/5);c.rotate(Math.floor(rnd()*4)*pi/2);
     c.drawImage(source,0,0,source===board?305:210,source.height,-W/10-1,-W/10-1,W/5+2,W/5+2);c.restore();
   }
 }
 object('Studio shell',0,0,0);
 box(0,1.4,4.96,5,2.8,.1,0x36363b);
 box(0,-.03,1,5,.06,8,black);
 surface(0,.002,1,5,8,(c,W,H)=>{
   for(let i=0;i<6;i++)for(let j=0;j<10;j++){
     c.save();c.translate((i+i%2)*W/6,(j+j%2)*H/10);c.scale(i%2?-1:1,j%2?-1:1);
     c.drawImage(carpet,0,0,W/6+1,H/10+1);c.restore();
   }
 },-pi/2);
 box(0,2.86,-.7,5,.12,4.6,0x414049);
 for(const s of [-1,1]){
   box(s*2.49,1.4,1,.1,2.8,8,0x303039);
   box(s*1.94,1.4,-2.95,1.1,2.8,.1,0x343339);
   for(let j=0;j<18;j++)cyl(s*1.37+(j-9)*.026,1.4,-2.72,.028,2.8,charcoal);
 }
 object('Clerestory shaft',0,0,0);
 for(const s of [-1,1])box(s*2.49,3.73,3.255,.1,1.86,3.31,0x716e72);
 box(0,3.35,4.96,5,1.1,.1,0x36363b);
 box(0,4.71,3.25,5,.1,3.5,0xb3b2b8);
 box(0,3.79,1.55,5,1.74,.1,0x545458);
 for(const y of [3.89,4.63])box(0,y,4.87,4.88,.065,.13,black);
 for(let j=-2;j<=2;j++)box(j*1.208,4.26,4.86,.045,.72,.08,black);
 surface(0,4.26,4.918,4.88,.75,(c,W,H)=>{
   const g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#83acdf');g.addColorStop(1,'#effaff');c.fillStyle=g;c.fillRect(0,0,W,H);
 },0,true);
 host.children.at(-1).rotation.y=pi;
 for(const s of [-1,1]){
   for(let i=0;i<3;i++){
     const x=s*(.81+i*.56);
     box(x,3.73,1.645,.536,1.16,.09,black);
     for(let j=0;j<16;j++)box(x-.25+j*.033,3.73,1.7,.019,1.15,.066,charcoal);
   }
   for(let i=0;i<12;i++)box(2.28*s,2.96+i*.143,1.755,.4,.138,.23,black,0,-s*pi/4);
 }
 box(0,3.73,1.658,.864,.54,.104,metal);
 box(0,3.73,1.716,.808,.48,.02,black);
 for(let j=0;j<14;j++)box(0,3.52+j*.032,1.734,.785,.014,.033,metal,-.43);
 box(0,2.79,-.85,.46,.025,.36,metal);
 for(let j=0;j<16;j++)box(0,2.77,-1+j*.02,.42,.02,.015,black);
 for(const x of [-1.55,1.55]){
   cyl(x,2.78,-.24,.143,.045,metal,false,40);
   cyl(x,2.751,-.24,.125,.02,0xfff3d2,false,40);
 }
 surface(0,1.4,-2.94,2.95,2.8,(c,W,H)=>{
   const grad=c.createLinearGradient(0,0,0,H);grad.addColorStop(0,'#91b8d7');grad.addColorStop(.5,'#fff7de');grad.addColorStop(1,'#bba783');c.fillStyle=grad;c.fillRect(0,0,W,H);
   for(let x=0;x<W;x+=6){c.fillStyle='rgba(255,255,255,'+(.16+.13*Math.sin(x*.1))+')';c.fillRect(x,0,6,H)}
 },0,true);
 for(const x of [-1.18,0,1.18])box(x,1.4,-2.86,.04,2.8,.06,charcoal);
 for(const s of [-1,1]){
   object('Strand board lining',s*2.438,0,1,-s*pi/2);
   for(let j=0;j<5;j++)surface(-3.13+j*1.565,1.64,0,1.558,1.37,strands);
   box(0,.065,.022,7.8,.13,.04,black);
 }
 object('Casio warning placard',-2.426,2.065,-.64,pi/2);
 box(0,0,0,.324,.412,.016,0xf9c530);
 label(0,.126,.01,.29,.093,'위험  DANGER','#ba211f');
 label(0,.018,.01,.29,.123,'개구부주의','#fffcea','#17171d');
 label(0,-.074,.01,.29,.062,'CAUTION • HOLE','#fffcea','#17171d');
 for(const x of [-.14,.14])cyl(x,.186,.011,.006,.006,metal,true);
 object('Acoustic door',1.22,0,4.89,pi);
 box(0,1.09,0,1.14,2.18,.075,black);
 for(let i=0;i<4;i++)for(let j=0;j<8;j++){
   const x=(i-1.5)*.249,y=.163+j*.259;
   box(x,y,.056,.248,.258,.04,0x292932);
   for(let k=-7;k<=7;k++)box(x+(j+i)%2*k*.016,y+(1-(j+i)%2)*k*.016,.086,(j+i)%2?.009:.246,(j+i)%2?.25:.01,.02,charcoal);
 }
 box(.39,1,.105,.21,.38,.02,black);
 for(const y of [.94,1.09])cyl(.4,y,.144,.047,.079,metal,true,32);
 box(.32,.947,.19,.19,.026,.028,metal);
 object('Faceted absorbers',-.43,0,4.88,pi);
 for(let i=0;i<8;i++)for(let j=0;j<2;j++)
   add(new T.ConeGeometry(.171,.105,4),i%2?charcoal:0x474751,(i-3.5)*.244,2.24+j*.244,0,pi/2,0,pi/4);
 object('Woojer vest storage',-.47,0,4.53,pi);
 for(const s of [-1,1])for(const t of [-1,1])cyl(s*.935,.937,t*.267,.019,1.87,black);
 for(const y of [.09,.91,1.79]){
   for(let j=0;j<44;j++)box(-.926+j*.043,y,0,.01,.012,.55,black);
   for(const z of [-.27,.27])box(0,y,z,1.89,.035,.022,black);
 }
 // Folded neoprene layers. Each sheet keeps its creases while the actuators pulse.
 for(let j=0;j<6;j++){
   const x=(j%3-1)*.584,y=.113+Math.floor(j/3)*.82;
   moving("vest",x,y,0,j,()=>{
   for(let k=0;k<3+(j%2);k++){
     const a=.22*Math.sin(j*8+k*3),cx=x+.033*Math.cos(k*4+j),cy=y+.066+k*.132;
     const sheet=new T.BoxGeometry(.472,.088,.398,18,3,14);
     const p=sheet.attributes.position;
     for(let i=0;i<p.count;i++){
       const u=p.getX(i),v=p.getZ(i);
       p.setY(i,p.getY(i)+.022*Math.sin(u*29+v*7+j)+.013*Math.cos(v*32+k)+.022*Math.cos(12*u));
       p.setZ(i,v+.014*Math.sin(24*u+k));
     }
     sheet.computeVertexNormals();
     add(sheet,k%2?0x272932:0x171923,cx,cy,0,0,a);
     for(const s of [-1,1]){
       cushion(cx+s*.114,cy+.055,.02,.127,.052,.361,0x393a40);
       cyl(cx+s*.121,cy+.087,.113,.046,.018,black,false,24);
       cyl(cx+s*.121,cy+.098,.113,.028,.007,0x555661,false,20);
     }
     box(cx,cy,.216,.12,.036,.017,black);
     box(cx+.036,cy,.226,.015,.007,.003,aqua);
   }
   });
 }
 object('Folding ladder',-2.137,0,4.724,0);
 for(const s of [-1,1])box(.233*s,1.105,0,.058,2.225,.078,metal,.13);
 for(let i=0;i<8;i++)box(0,.17+.274*i,(.17+.274*i-1.105)*.131,.433,.042,.097,metal,.13);
 object('Corner floor lamp',2.09,0,4.46);
 cyl(0,.026,0,.21,.049,black,false,48);
 cyl(0,.82,0,.017,1.62,0xb48749);
 add(new T.CylinderGeometry(.165,.255,.34,56),0xffdfab,0,1.61,0);
 for(let i=0;i<60;i++)add(new T.CylinderGeometry(.002,.003,.35,5),0xd1a573,.21*Math.sin(i*pi/30),1.61,.21*Math.cos(i*pi/30),-.256,i*pi/30,0);
 // Low wall outlet below the OSB. Local X points towards the side wall.
 box(.338,.263,-.202,.021,.151,.091,ivory);
 for(const y of [.229,.296]){
   box(.325,y,-.202,.007,.048,.052,0xccc7bb);
   for(const z of [-.211,-.193])box(.321,y,z,.003,.017,.004,black);
 }
 box(.296,.229,-.202,.056,.038,.036,black);
 cord([[.272,.229,-.202],[.24,.205,-.202],[.223,.039,-.214],[.208,.01,-.256],
   [.125,.009,-.303],[.082,.01,-.265],[.093,.021,-.176]],black,.005,36);
 object('Production desk',0,0,-2.17);
 box(0,.77,0,2.04,.075,.88,0x97502e);surface(0,.809,0,2.04,.88,grain,-pi/2);
 for(const s of [-1,1])box(s*.94,.38,0,.09,.76,.78,0x874827);
 for(const s of [-1,1]){
   object(s<0?'Left monitor':'Right monitor',s<0?-1.39:1.71,0,-2.35,-s*.12);
   for(const a of [-.208,.208])box(a,.48,0,.027,.96,.45,black);
   for(const y of [.04,.405,.935])box(0,y,0,.416,.043,.45,black);
   box(0,.21,0,.362,.282,.4,0x896347);
   box(0,.285,.202,.114,.028,.006,black);
   for(let i=0;i<15;i++)box((i-7)*.024,.621,0,.023,.39,.352,i%5===0?ivory:charcoal);
   box(0,1.33,0,.45,.74,.42,0x66341f);
   surface(0,1.33,.211,.436,.728,grain);
   for(const [y,r] of [[1.2,.173],[1.537,.08]]){
     cyl(0,y,.218,r,.014,black,true,48);
     moving('speaker',0,y,0,r,()=>{
       for(const [i,k] of [.89,.78,.38,.29].entries())cyl(0,y,.227+i*.009,r*k,.014,[0x494748,0x242329,black,charcoal][i],true,48);
     });
     for(let j=0;j<8;j++)cyl(Math.sin(j*pi/4)*r*.96,y+Math.cos(j*pi/4)*r*.96,.23,.005,.005,metal,true);
   }
   box(0,1.81,0,.37,.22,.36,black);
   cyl(0,1.81,.19,.084,.024,charcoal,true,32);
 }
 object('Monitor bridge',0,0,-2.466);
 box(0,1.109,0,1.968,.039,.283,0xab703c);
 surface(0,1.129,0,1.968,.283,grain,-pi/2);
 for(const s of [-1,1])box(s*.948,.95,0,.034,.282,.261,black);
 object('Phone tripod',.629,1.13,-2.449);
 for(let i=0;i<3;i++){
   const a=i*2*pi/3;
   add(new T.CylinderGeometry(.009,.014,.182,12),black,.04*Math.sin(a),.083,.04*Math.cos(a),-.46,a);
 }
 cyl(0,.205,0,.012,.105,black);
 box(0,.286,0,.085,.124,.032,charcoal);
 for(const s of [-1,1])box(s*.046,.287,.024,.012,.087,.042,black);
 object('Notebook riser',.65,0,-1.997);
 for(const s of [-1,1]){
   box(s*.247,.954,-.113,.018,.289,.022,black);
   box(s*.247,.818,.013,.023,.018,.294,black);
   box(s*.167,1.105,.017,.036,.018,.302,black);
 }
 box(0,1.086,-.11,.514,.023,.033,black);
 object('Arrangement display',0,.317,-2.466);
 box(0,.825,0,.38,.025,.22,black);box(0,1.04,-.056,.068,.43,.065,charcoal);
 box(0,1.32,0,1.04,.585,.05,black);
 surface(0,1.32,.026,1,.54,(c,W,H)=>{
   c.fillStyle='#111723';c.fillRect(0,0,W,H);c.fillStyle='#c8f676';c.font='bold 24px monospace';c.fillText('Universal Music Design     /     CymaSpace',23,32);
   for(let i=0;i<10;i++){
     const y=58+i*48;c.fillStyle=['#66dfc4','#f99257','#739fe0','#d590e3'][i%4];c.fillText(['KEYS','LEAD','BASS','KICK','SNARE','CLAP','PAD','ARP','FX','ROOM'][i],22,y+23);
     for(let j=0;j<8;j++)if(rnd()>.17){let x=126+j*110;c.globalAlpha=.33;c.fillRect(x,y,107,41);c.globalAlpha=1;for(let a=1;a<106;a+=2){let b=rnd()*17;c.fillRect(x+a,y+20-b,1,b*2)}}
   }c.fillStyle='white';c.fillRect(526,49,2,488);
 },0,true);
 object('Apple laptop',.65,1.122,-1.977,0);
 const alloy=0xc4c6ca;
 box(0,0,0,.352,.016,.245,alloy);
 box(0,.009,.073,.147,.002,.083,metal);
 for(let i=0;i<14;i++)for(let j=0;j<6;j++)
   box((i-6.5)*.021,.011,-.099+j*.021,.019,.005,.018,black);
 box(0,.012,.022,.124,.005,.014,black);
 box(0,.118,-.139,.352,.226,.009,alloy,-.18);
 box(0,.118,-.133,.348,.222,.003,black,-.18);
 surface(0,.12,-.13,.331,.201,(c,W,H)=>{
   const g=c.createLinearGradient(0,0,W,H);g.addColorStop(0,'#10132a');g.addColorStop(.58,'#385481');g.addColorStop(1,'#f3896c');
   c.fillStyle=g;c.fillRect(0,0,W,H);c.fillStyle='#ffffff70';c.fillRect(0,0,W,22);
   for(let i=0;i<15;i++){c.fillStyle=['#79aff9','#ff8972','#fafafa','#84c87e'][i%4];c.fillRect(206+i*42,H-50,35,35)}
 },-.18,true);
 for(const x of [-.009,.009])cyl(x,.12,-.149,.015,.005,ivory,true,30);
 box(.005,.14,-.15,.012,.006,.006,ivory,0,0,.7);
 object('Keyboard tray',0,.678,-1.589);
 for(const x of [-.525,.525])box(x,.026,-.16,.026,.058,.61,metal);
 box(0,0,0,1.08,.033,.425,0xb47a43);
 box(0,.027,0,.49,.022,.16,ivory);
 for(let j=0;j<5;j++)for(let i=0;i<15;i++)box(-.218+i*.031,.041,-.056+j*.028,.028,.01,.025,0xccc6b8);
 cushion(.389,.045,.036,.085,.056,.132,charcoal);
 box(0,.028,-.136,.5,.021,.078,metal);
 for(let i=0;i<16;i++)box((i-7.5)*.029,.045,-.136,.024,.012,.052,ivory);
 function keyboard(name,x,y,z,yaw,tilt,n){
   object(name,x,y,z,yaw,tilt);
   const w=n*.025+.17;
   box(0,0,0,w,.115,.385,black);
   for(const s of [-1,1])box(s*(w/2-.015),.023,0,.032,.145,.393,0x663720);
   for(let i=0;i<n;i++){
     const x=(i-n/2+.5)*.025+.028;
     moving('key',x,0,0,i,()=>box(x,.074,.109,.024,.032,.18,ivory));
     if(i<n-1&&[0,1,3,4,5].includes(i%7))box(x+.0125,.099,.074,.014,.028,.11,black);
   }
   box(0,.06,-.089,.159,.012,.072,0x295253);
   box(0,.067,-.089,.143,.004,.054,aqua);
   for(const s of [-1,1]){
     for(let j=0;j<10;j++){
       const a=s*(.11+j*(w/2-.14)/10);
       cyl(a,.077,-.126,.012,.04,charcoal);
       moving('dial',a,0,-.126,j,()=>box(a,.098,-.131,.003,.002,.012,ivory));
       for(let k=0;k<2;k++)box(a,.064,-.064+k*.032,.029,.013,.019,j===3?amber:k?0x68738d:metal);
     }
   }
   for(let j=0;j<13;j++)cyl(.04+.032*j,0,-.198,.009,.015,metal,true);
   surface(0,.058,-.093,w-.064,.188,(c,W,H)=>{
     c.fillStyle=name.startsWith('CASIO')?'#20252b':'#232334';c.fillRect(0,0,W,H);
     c.fillStyle='#d3dbdc';c.font='italic bold 16px Arial';c.fillText(name,12,19);
     c.fillStyle='#78b4c2';c.fillRect(8,25,W-16,2);
     c.font='bold 7px monospace';c.textAlign='center';
     for(const s of [-1,1])for(let j=0;j<10;j++){
       const x=W*(.5+s*(.11+j*(w/2-.14)/10)/(w-.064));
       c.fillText(['BANK','VOICE','FREQ','EDIT','LEVEL','DATA','MOD','TUNE','ENV','MIX'][j],x,H*.45);
       c.fillStyle='#deddd3';c.fillText(String(j+1).padStart(2,'0'),x,H*.98);
     }
     c.fillStyle='#a64c44';c.fillRect(25,H*.74,W-50,2);
   },-pi/2);
   label(0,.0692,-.089,.14,.051,'01   POLY   120','#70c4b5','#10363a',-pi/2);
   host.rotation.order='YXZ';
   const m=host.children.length;
   label(-.31,0,-.194,.39,.07,name);host.children[m].rotation.y=pi;
 }
 keyboard('YAMAHA   SY77',-.56,.98,.57,pi-.13,0,36);
 object('Double X stand',-.56,0,.57,-.13);
 for(let z of [-.14,.14])for(const s of [-1,1])box(0,.475,z,.04,1.21,.044,black,0,0,s*.74);
 for(const s of [-1,1]){
   box(s*.41,.042,0,.05,.052,.62,black);
   box(s*.41,.906,0,.05,.04,.49,black);
   box(s*.35,1.1,.235,.026,.42,.031,black,0,0,s*.19);
 }
 box(0,1.31,.23,.66,.072,.21,charcoal);
 for(let i=0;i<13;i++){cyl(-.27+i*.043,1.31,.342,.012,.016,black,true);cyl(-.27+i*.043,1.365,.25,.009,.044,metal)}
 // Rear output to the fifth SY77 input, in the stand's local coordinates.
 for(const [x,y,z] of [[-.141,1.31,.374],[-.168,.98,.228]])cyl(x,y,z,.009,.054,black,true);
 cord([[-.141,1.31,.398],[-.136,1.283,.436],[-.122,1.115,.409],[-.157,.966,.32],[-.168,.98,.25]],aqua,.0045);
 // Lead from the upper keyboard interface to the side of the modular rack.
 const start=host.localToWorld(new T.Vector3(.031,1.31,.35));
 object('Keyboard signal lead',0,0,0);
 cyl(start.x,1.31,start.z+.026,.01,.062,black,true);
 cord([[start.x,1.31,start.z+.055],[-.84,1.194,.96],[-1.163,.845,.934],
   [-1.21,.34,.78],[-1.52,.38,.43],[-1.68,.73,.19],[-1.73,.9,.112],[-1.73,.9,.066]],0xea5928,.006,54);
 box(-1.73,.798,.018,.034,.16,.03,black);
 box(-1.73,.9,.018,.076,.077,.049,charcoal);
 cyl(-1.73,.9,.055,.012,.05,metal,true);
 keyboard('CASIO   CZ',-1.97,1.61,-.64,pi/2,.42,36);
 object('Modular rack',-2,0,-.64,pi/2);
 for(const x of [-.68,.68]){box(x,.89,-.11,.044,1.78,.045,black);for(const y of [.77,1.15,1.49])box(x,y,.06,.04,.04,.46,black)}
 for(const [y,z,t] of [[.8,.12,.35],[1.19,.07,.48],[1.52,.03,.42]]){
   box(0,y,z,1.4,.043,.36,black,t);
   box(0,y+.06,z-.172,1.4,.044,.044,black);
 }
 function synth(name,x,y,z,angle,tilt,count,patch){
   object(name,x,y,z,angle,tilt);
   const width=count*.105;
   box(0,0,0,width+.04,.09,.344,black);
   for(const s of [-1,1])box(s*(width/2+.011),.006,0,.022,.114,.35,0x72391e);
   // One printed faceplate per bank, aligned to the physical controls.
   surface(0,.05265,0,width,.328,(c,W,H)=>{
     c.scale(W/width,H/.328);c.translate(0,.164);
     const names=['VCO 1','VCO 2','MIX','VCF','LFO','ENV','VCA','CLOCK','DELAY','REVERB','PAN','OUT'];
     for(let j=0;j<count;j++){
       c.save();c.translate(.0525+j*.105,0);
       const silver=j%4===1||j%5===0;
       c.fillStyle=silver?'#bfc0bc':'#252831';c.fillRect(-.052,-.164,.104,.328);
       c.fillStyle=silver?'#171925':'#f2ecd6';c.strokeStyle=c.fillStyle;c.lineWidth=.001;
       c.textAlign='center';c.font='bold 0.009px monospace';
       c.fillText(patch?names[j]:name==='Drum machine'?['KICK','SNARE','HATS','PERC'][j]:'CH  0'+(j+1),0,-.15);
       c.font='bold 0.006px monospace';
       for(let k=0;k<3;k++)for(let l=0;l<3;l++){
         const X=(k-1)*.032,Z=-.124+l*.056;
         c.fillText(['RATE','FINE','MOD','FREQ','RES','CV','ATK','DEC','MIX'][l*3+k],X,Z+.023);
         for(let i=0;i<=10;i++){
           const a=i*pi*.15+.75*pi;c.beginPath();c.moveTo(X+.014*Math.cos(a),Z+.014*Math.sin(a));c.lineTo(X+.016*Math.cos(a),Z+.016*Math.sin(a));c.stroke();
         }
       }
       for(let k=0;k<4;k++){
         const X=(k-1.5)*.024;
         c.fillText(['IN','CV','TRIG','OUT'][k],X,.065);
         c.fillText(['A','B','C','D'][k],X,.115);
       }
       c.fillRect(-.044,.15,.088,.001);c.restore();
     }
   },-pi/2);

   for(let j=0;j<count;j++){
     let a=(j-(count-1)/2)*.105;
     box(a,.048,0,.103,.009,.329,j%4===1||j%5===0?0xb5b6b4:charcoal);
     for(let k=0;k<3;k++)for(let l=0;l<3;l++){
       const X=a+(k-1)*.032,Z=-.124+l*.056;
       cyl(X,.056,Z,.014,.006,metal);
       cyl(X,.071,Z,.011,.026,(l===0&&k===1)?[amber,aqua,ivory][j%3]:black);
       moving('dial',X,0,Z,j*3+k+l,()=>box(X,.085,Z-.005,.003,.002,.01,ivory));
     }
     for(let k=0;k<4;k++){
       const X=a+(k-1.5)*.024;
       box(X,.055,.036,.017,.008,.016,k===j%4?amber:black);
       for(const Z of [.083,.132]){
         cyl(X,.058,Z,.009,.012,metal);cyl(X,.065,Z,.005,.003,black);

       }
     }
   }
   if(!patch)return;
   paths[count].forEach((path,j)=>{
     const c=colors[j%7];
     for(const p of [path[0],path.at(-1)])cyl(p[0],.088,p[2],.007,.046,c);
     cord(path,c,.0035,Math.max(30,path.length));
   });
 }
 synth('Eurorack',-1.88,.89,-.64,pi/2,.35,12,true);
 synth('Analog sequencer',-1.93,1.28,-1.03,pi/2,.48,5,false);
 synth('Patch synthesizer',-1.93,1.28,-.34,pi/2,.48,6,true);
 function sampler(name,x,y,z,yaw,tilt,light){
   object(name,x,y,z,yaw,tilt);
   box(0,0,0,.45,.068,.308,light?0xc4c6be:charcoal);
   box(-.105,.036,-.054,.186,.008,.103,black);
   label(-.105,.041,-.054,.146,.064,'BANK  04    112','#234143','#a6edc5',-pi/2);
   for(let i=0;i<4;i++)for(let j=0;j<4;j++)
     box(.036+i*.049,.044,-.055+j*.049,.044,.019,.044,i===2&&j===1?amber:light?charcoal:0x686772);
   for(let i=0;i<8;i++){
     cyl(-.19+i*.054,.054,-.128,.012,.039,black);
     box(-.19+i*.054,.074,-.134,.002,.002,.009,ivory);
     if(i<4)for(let j=0;j<3;j++)box(-.187+i*.053,.04,.033+j*.043,.042,.013,.022,i===0?0xc44c31:metal);
   }
 }
 sampler('Desk pad sampler',-.697,.844,-1.961,0,0,false);
 object('Desktop sequencer',-.084,.843,-1.962);
 box(0,0,0,.574,.066,.294,0x434348);
 for(let j=0;j<8;j++){
   const x=(j-3.5)*.066;
   box(x,.035,-.052,.008,.005,.112,black);
   moving('slider',x,0,-.052,j,()=>box(x,.045,-.052,.046,.019,.017,metal));
   for(let k=0;k<2;k++)box(x-.014+k*.03,.04,.094,.026,.013,.041,(j+k)%3?ivory:amber);
   cyl(x,.048,.039,.014,.031,black);
 }
 object('Audio interface',-.43,.855,-2.353);
 box(0,0,0,.661,.091,.28,black);
 for(let i=0;i<12;i++)cyl(-.291+i*.052,0,.152,.016,.024,i%3?metal:amber,true);
 object('Waveform monitor',-.553,.979,-2.344);
 box(0,0,0,.276,.154,.059,0xe1d6bd);
 box(-.026,0,.032,.195,.117,.006,black);
 for(const x of [-.102,.102])box(x,-.076,0,.03,.006,.054,black);
 for(let j=0;j<4;j++)cyl(.104,-.044+j*.03,.039,.009,.02,metal,true);
 synth('Drum machine',.65,.876,-2.014,0,.12,4,false);
 // Keep full geometry in exported scenes. Build the reduced alternative
 // only for the interactive viewer, using identical hook positions and colours.
 room.cableBanks=[];
 function cableBank(name,x,z,draw){
   object(name,x,0,z,pi/2);
   const initial=seed;
   draw(false);
   if(!interactive)return;
   flush();
   const mesh=host.children.at(-1),near=mesh.geometry;
   chunks=batch();seed=initial;draw(true);flush();
   const low=host.children.at(-1);
   host.remove(low);
   room.cableBanks.push({mesh,near,far:low.geometry});
   chunks=batch();
 }
 cableBank('Patch cable library',-2.31,.91,far=>{
 // Coiled leads looped over the longer patch cords.
 for(let i=0;i<4;i++)for(let j=0;j<9;j++){
   const x=(-4.5+i*3)*.106,r=.117+rnd()*.04;
   add(new T.TorusGeometry(r,.004,far?4:6,far?20:40),j%3?black:colors[(j+i)%7],x,2.196-r,.207+j*.009,0,0,0);
 }
 box(0,2.19,0,1.35,.064,.1,black);
 for(let i=0;i<12;i++){
   const x=(i-5.5)*.106;
   cyl(x,2.18,.162,.012,.312,metal,true);
   for(let j=0;j<6;j++){
     const z=.06+j*.025,c=colors[(i+Math.floor(j/3))%7],l=1.97-rnd()*.58-i*.012;
     const a=.025+rnd()*.06;
     cord([[x-a,l,z],[x-.05,1.94,z],[x-.025,2.18,z],[x,2.196,z],[x+.025,2.18,z],[x+.056,1.94,z],[x+a,l+.035,z]],c,.004,far?18:34,far?4:6);
     for(const s of [-1,1]){
       const y=l+(s===1?.035:0);
       cyl(x+s*a,y-.021,z,.008,.045,black,false,far?6:12);
       cyl(x+s*a,y-.05,z,.003,.02,metal,false,far?6:12);
     }
   }
 }
 });
 // Back work area and seating.
 object('Corner flight rack',-1.923,0,-1.739,pi/2);
 for(const y of [.283,.811]){
   box(0,y,0,.563,.517,.551,black);
   for(const s of [-1,1])box(s*.266,y,.278,.019,.499,.019,metal);
   for(let i=0;i<4;i++){
     const h=y-.181+i*.12;
     box(0,h,.28,.502,.113,.024,i%2?0x212129:charcoal);
     for(let j=0;j<10;j++){
       const x=-.208+j*.046;
       cyl(x,h,.301,.014,.021,metal,true);
       cyl(x,h,.313,.01,.007,black,true);
       if(i===1&&j%2===0){
         const low=y-.181,bottom=low-.047-.009*(j%5),reach=.415+.012*Math.sin(j+y);
         for(const [a,b] of [[x,h],[x+.046,low]])cyl(a,b,.333,.009,.04,black,true);
         cord([[x,h,.35],[x,h-.023,reach],[x-.008,bottom+.043,reach+.026],
           [x+.014,bottom,reach+.019],[x+.05,bottom+.012,reach-.013],
           [x+.046,low-.008,.375],[x+.046,low,.35]],colors[(j/2+2)%7],.004,36);
       }
     }
   }
 }
 box(0,1.094,0,.53,.052,.406,black,.22);
 sampler('Silver rhythm workstation',-1.92,1.161,-1.739,pi/2,.22,true);
 object('Corner step synthesizer',-2.229,1.368,-1.739,pi/2,.37);
 box(0,0,0,.55,.071,.214,ivory);
 for(let i=0;i<16;i++){
   box(-.241+i*.032,.041,.06,.027,.015,.044,i%4?charcoal:amber);
   cyl(-.241+i*.032,.054,-.035,.01,.038,black);
 }
 for(const s of [-1,1])box(.24*s,-.164,.045,.027,.271,.034,black,-.37);
 for(const [z,n] of [[-1.78,2],[1.957,4]]){
   cableBank('Wall leads '+z,-2.397,z,far=>{
   for(let j=0;j<n;j++){
     const x=(j-(n-1)/2)*.282;
     cyl(x,2.108,.084,.012,.276,metal,true);
     for(let i=0;i<7;i++){
       const r=.105+i*.004;
       add(new T.TorusGeometry(r,.006,far?4:6,far?18:32),i<4?black:colors[(i+j)%7],x,2.126-r,.069+i*.019,0,0);
     }
     // Free tail tangent to the outer winding, terminated above the gear.
     const end=1.61+.074*(j%3);
     cord([[x+.129,1.997,.183],[x+.127,1.883,.183],[x+.076,end+.086,.162],[x+.071,end,.162]],black);
     cyl(x+.071,end-.019,.162,.008,.041,black);
     cyl(x+.071,end-.048,.162,.003,.018,metal);
   }
   });
 }
 object('Floor effects',-1.537,0,-.624,pi/2);
 for(let i=0;i<4;i++){
   const x=(i-1.5)*.259;
   box(x,.04,0,.228,.074,.171,[ivory,charcoal,0xcd3829,black][i]);
   if(i===2)label(x,.079,.072,.164,.016,'LOOP STATION','#a12b21','#fff9cd',-pi/2);
   if(i<2)for(const k of [-1,1])cyl(x+.063*k,.087,.028,.013,.025,metal);
   if(i>1)box(x-.02,.093,.012,.137,.037,.121,charcoal,-.12);
   for(let j=0;j<(i>1?1:5);j++)cyl(x+.086-j*.042,.092,-.055,.011,.029,metal);
   const socket=(i<2?-.313:.313)+(i%2?1.5:-1.5)*.059;
   cyl(socket,.439,-.274,.01,.052,black,true);
   cyl(x,.05,-.104,.009,.042,black,true);
   cord([[x,.05,-.122],[x,.034,-.153],[x+.028,.024,-.212],[socket,.177,-.243],
     [socket,.406,-.207],[socket,.439,-.247]],i%2?black:ivory,.005);
 }
 for(const s of [-1,1]){
   box(s*.313,.37,-.495,.589,.651,.264,charcoal);
   box(s*.313,.37,-.352,.565,.612,.026,metal);
   box(s*.313,.518,-.33,.53,.257,.019,black);
   label(s*.313,.592,-.318,.164,.056,s<0?'MIDI   /   CV':'CLOCK   /   DIV','#282a30','#f7d6a4');
   for(let j=0;j<8;j++){
     const x=.313*s+(j-3.5)*.059;
     cyl(x,.511,-.301,.018,.04,j===0?amber:charcoal,true);
     moving('frontDial',x,.511,-.28,j+s*2,()=>box(x,.52,-.279,.004,.015,.003,ivory));
     cyl(x,.439,-.311,.014,.021,metal,true);
     cyl(x,.439,-.298,.008,.006,black,true);
     for(let k=0;k<3;k++)box(x,.214+k*.025,-.338,.049,.008,.005,charcoal);
   }
 }
 object('Chrome record rack',-2.066,0,.999,pi/2);
 for(const s of [-1,1])for(const t of [-1,1])cyl(.594*s,.46,.273*t,.017,.916,metal);
 for(const y of [.09,.45,.878]){
   for(let i=0;i<43;i++)box(-.59+i*.0281,y,0,.008,.009,.542,metal);
   for(const s of [-1,1])box(0,y,s*.271,1.2,.036,.021,metal);
 }
 for(let i=0;i<29;i++)box(-.526+i*.013,.279,.032,.012,.326,.325,i%6?black:metal);
 for(const s of [-1,1])for(const t of [-1,1]){
   cyl(-.272+s*.19,.89,.042+t*.141,.018,.021,black);
   cyl(.262+s*.176,.891,.03+t*.109,.018,.023,black);
 }
 object('Vinyl deck',-2.024,.94,1.271,pi/2);
 box(0,0,0,.524,.085,.416,metal);
 cyl(-.036,.052,0,.172,.024,black,false,64);
 for(let i=0;i<14;i++)add(new T.TorusGeometry(.069+i*.007,.00085,4,56),0x414149,-.036,.065,0,pi/2);
 moving('record',-.036,0,0,0,()=>{
   cyl(-.036,.066,0,.054,.004,0xb64424,false,40);
   box(-.036,.069,-.027,.057,.001,.012,ivory);
   for(const a of [.31,3.47]){
     for(let j=0;j<10;j++){
       const r=.076+j*.008,t=a+j*.013;
       box(-.036+r*Math.sin(t),.066,r*Math.cos(t),.012+j*.001,.001,.002,0x646877,0,t);
     }
   }
   for(let i=0;i<7;i++)box(-.036+i*.004,.069,.025,.002,.001,.008,black);
   for(let i=0;i<21;i++)box(-.036+.165*Math.sin(i*.26),.066,.165*Math.cos(i*.26),.006,.001,.003,metal,0,i*.26);
 });
 cyl(-.036,.074,0,.004,.017,metal);
 cyl(.19,.081,-.136,.039,.077,black);
 moving('needle',.19,.118,-.136,0,()=>{
 cord([[.19,.118,-.136],[.176,.118,-.083],[.094,.089,.043],[.073,.082,.067]],metal,.005);
 box(.076,.081,.068,.024,.022,.039,black);
 box(.076,.071,.079,.015,.008,.012,amber);
 });
 for(let j=0;j<3;j++)cyl(-.227,.053,-.074+j*.071,.017,.022,black);
 sampler('Record mixer',-2.036,.935,.737,pi/2,0,false);
 object('Theremini table',-.56,0,1.121,-.13);
 box(0,.791,0,1.058,.045,.349,0x252228);
 for(const s of [-1,1]){
   box(.496*s,.391,0,.032,.769,.035,black);
   box(.496*s,.023,0,.044,.038,.351,black);
 }
 object('Theremini',-.56,.875,1.121,-.13);
 cushion(0,0,0,.612,.122,.156,ivory);
 box(0,.041,.054,.304,.06,.054,black);
 label(0,.041,.082,.115,.039,'01   CLASSIC','#224355','#b5e6fb');
 for(const s of [-1,1])cyl(s*.115,.044,.089,.018,.02,metal,true);
 cyl(.26,.282,0,.007,.547,metal);
 cyl(.26,.054,0,.015,.028,black);
 cyl(.26,.557,0,.009,.013,black);
 cord([[-.265,0,-.046],[-.404,.01,-.084],[-.473,.01,0],[-.401,.01,.081],[-.265,0,.046]],metal,.006);
 // Stereo outputs pass behind the Theremini, around the table leg and into the rack side.
 const outputs=[-.186,-.146].map(x=>{
   cyl(x,0,-.1,.009,.062,black,true);
   return host.localToWorld(new T.Vector3(x,0,-.129)).toArray();
 });
 object('Theremini stereo pair',0,0,0);
 outputs.forEach((p,i)=>{
   const d=.032*i,x=-1.93+d;
   box(x,.877,.031,.031,.05,.062,charcoal);
   cyl(x,.877,.083,.009,.05,metal,true);
   cord([p,[p[0],.86,.881],[-.95,.829,.855],[-1.144,.622,.841+d],
     [-1.38,.145+d,.652],[-1.63,.13,.348+d],[x,.592,.205+d],[x,.852,.151],[x,.877,.106]],i?black:ivory,.0045,60);
 });
 object('Rear work table',-2.06,0,2.537,pi/2);
 box(0,.744,0,1.666,.048,.646,black);
 for(const s of [-1,1]){
   box(.765*s,.37,0,.046,.712,.05,black);
   box(.765*s,.022,0,.061,.041,.61,black);
 }
 box(0,.803,-.15,.55,.066,.21,black);
 for(let i=0;i<12;i++)cyl(-.22+i*.04,.804,-.033,.013,.025,i%3?metal:amber,true);
 box(-.32,.78,.109,.39,.02,.136,black);
 for(let i=0;i<16;i++)for(let j=0;j<5;j++)box(-.495+i*.023,.793,.058+j*.024,.02,.008,.02,metal);
 function cushion(x,y,z,w,h,d,color){
   const g=new T.SphereGeometry(1,32,18),p=g.attributes.position;
   const round=v=>Math.sign(v)*Math.pow(Math.abs(v),.43);
   for(let i=0;i<p.count;i++)p.setXYZ(i,round(p.getX(i))*w/2,round(p.getY(i))*h/2,round(p.getZ(i))*d/2);
   g.computeVertexNormals();
   const normals=g.attributes.normal;
   for(let i=0;i<p.count;i++)if(Math.abs(p.getY(i))>h*.4999)normals.setXYZ(i,0,Math.sign(p.getY(i)),0);
   add(g,color,x,y,z);
 }
 function rollingChair(name,x,z,yaw,back){
   object(name,x,0,z,yaw);
   cushion(0,.506,0,.51,.099,.446,back?0x282631:0x395b91);
   cyl(0,.235,0,.034,.312,black);cyl(0,.392,0,.022,.13,metal);
   cyl(0,.443,0,.122,.04,black);
   for(let i=0;i<5;i++){
     const a=i*2*pi/5,X=Math.sin(a),Z=Math.cos(a);
     box(.148*X,.096,.148*Z,.041,.036,.309,black,0,a);
     cyl(.288*X,.067,.288*Z,.014,.042,metal);
     for(const t of [-1,1])cyl(.288*X,.036,.288*Z+t*.017,.033,.022,black,true,20);
   }
   if(back){
     box(0,.685,-.245,.074,.52,.038,black);
     cushion(0,.887,-.237,.482,.44,.099,0x302f39);
     for(const s of [-1,1]){
       box(s*.26,.584,0,.028,.241,.06,metal);
       cushion(s*.26,.706,0,.064,.036,.28,black);
     }
   }
 }
 rollingChair('Blue rolling seat',.48,-.94,2.83,false);

 for(const [name,x,z] of [['Piano stool',-.61,1.727],['Work stool',-1.37,2.537]]){
 object(name,x,0,z);
 cyl(0,.557,0,.204,.086,black,false,48);
 add(new T.TorusGeometry(.204,.003,6,48),0x726660,0,.57,0,pi/2);
 cyl(0,.512,0,.173,.025,black,false,36);
 for(let i=0;i<4;i++){
   const a=i*pi/2+pi/4;
   add(new T.CylinderGeometry(.013,.014,.504,14),metal,.16*Math.sin(a),.265,.16*Math.cos(a),-.092,a);
   cyl(.183*Math.sin(a),.013,.183*Math.cos(a),.019,.022,black);
 }
 add(new T.TorusGeometry(.166,.012,8,36),metal,0,.2,0,pi/2);
 }
 object('Amber globe',2.205,0,-2.32);
 cyl(0,.036,0,.113,.063,black,false,32);
 const globe=new T.Mesh(new T.IcosahedronGeometry(.204,2),new T.MeshStandardMaterial({
   color:0xff882f,emissive:0xff5212,emissiveIntensity:.29,roughness:.48,flatShading:true
 }));
 globe.position.y=.233;host.add(globe);
 object('Desk wiring',0,0,0);
 // The strip is screwed to the underside of the top. Leads loop around
 // the rear edge (-2.61), staying forward of the moving curtains (-2.76).
 box(0,.697,-2.497,1.565,.07,.085,charcoal);
 for(const x of [-.71,-.33,0,.33,.71]){
   box(x,.697,-2.542,.074,.05,.009,ivory);
   box(x,.697,-2.563,.043,.04,.041,black);
 }
 // Display power, interface power and powered USB hub supply.
 for(const [x,y,z,end] of [[-.14,1.515,-2.491,-.33],[-.62,.855,-2.493,-.71],[.32,.843,-2.217,.33]]){
   box(x,y,z-.017,.028,.025,.039,black);
   cord([[x,y,z-.034],[x,y,-2.579],...(y>1?[[x,1.29,-2.657]]:[]),[x,.847,-2.647],[end,.746,-2.68],
     [end,.696,-2.653],[end,.697,-2.58]],black,.005,40);
 }
 // AC feed drops beside the right desk leg to a low side-wall socket.
 box(2.424,.25,-1.715,.027,.134,.084,ivory);
 box(2.386,.245,-1.715,.065,.046,.038,black);
 cord([[.71,.697,-2.58],[.72,.666,-2.624],[.832,.485,-2.589],[.853,.075,-2.54],
   [.867,.012,-2.435],[.856,.01,-1.822],[.916,.011,-1.71],[1.28,.009,-1.654],
   [1.96,.01,-1.64],[2.254,.013,-1.72],[2.314,.219,-1.715],[2.36,.245,-1.715]],black,.006,80);
 // Laptop charger on the right, video and hub on the left.
 for(const [x,z,c] of [[.845,-2.034,ivory],[.455,-2.045,charcoal],[.455,-1.983,metal]])
   box(x,1.122,z,.043,.012,.021,c);
 box(0,.697,-2.591,.124,.058,.08,ivory);
 cord([[.863,1.122,-2.034],[.914,1.105,-2.038],[.932,.873,-2.113],[.877,.822,-2.299],
   [.61,.82,-2.517],[.209,.821,-2.57],[.043,.805,-2.647],[0,.732,-2.667],[0,.697,-2.627]],ivory,.004,54);
 box(.14,1.515,-2.509,.031,.02,.043,charcoal);
 cord([[.436,1.122,-2.045],[.383,1.101,-2.077],[.345,1.038,-2.182],[.321,1.169,-2.353],
   [.276,1.213,-2.567],[.19,1.375,-2.61],[.14,1.505,-2.568],[.14,1.515,-2.526]],black,.005,44);
 box(.32,.835,-2.15,.143,.05,.134,0x414550);
 box(.32,.861,-2.15,.122,.003,.113,metal);
 cord([[.436,1.122,-1.983],[.341,1.08,-1.997],[.284,.904,-2.012],[.322,.837,-2.058],[.322,.837,-2.087]],black,.004,28);
 // Sampler, sequencer and drum machine to separate inputs on the hub.
 for(const [x,y,z,port,c] of [[-.695,.846,-2.115,-2.166,0x3368a1],[-.127,.842,-2.109,-2.126,black],[.586,.891,-2.184,-2.152,0xb6532b]]){
   const side=x<0?-1:1,tip=.32+side*.089;
   box(x,y,z-.009,.019,.014,.023,black);
   box(tip,.835,port,.038,.015,.02,black);
   cord([[x,y,z-.018],[x,y-.009,Math.min(port,z-.033)],[x-side*.063,.829,side>0?-2.23:port-.01],
     [tip+side*.061,.819,port-.012],[tip+side*.016,.835,port]],c,.0038,32);
 }
  object('Vermilion open shelving',2.195,0,-.48,-pi/2);
 const lacquer=0xee5727;
 for(const x of [-.677,.677])box(x,.38,0,.036,.76,.45,lacquer);
 for(const y of [.045,.395,.75])box(0,y,0,1.39,.036,.45,lacquer);
 box(0,.39,-.213,1.35,.69,.02,0xac381a);
 box(-.55,.855,0,.163,.172,.158,ivory);
 let displayed='';
 surface(-.55,.86,.081,.139,.125,(c,W,H)=>{
   room.updateClock=()=>{
     const time=new Date().toTimeString().slice(0,5);
     if(time===displayed)return;
     displayed=time;
     c.fillStyle='#21131a';c.fillRect(0,0,W,H);
     c.fillStyle='#ff4251';c.textAlign='center';c.font='bold 274px monospace';
     c.fillText(time,W/2,H*.71,W*.92);
     return true;
   };
   room.updateClock();
 },0,true);
 room.clockMap=host.children.at(-1).material.map;
 for(let j=0;j<8;j++)box(-.55,.943,-.052+j*.013,.096,.003,.004,metal);
 for(let j=0;j<3;j++)box(-.075,.79+j*.04,0,.64,.039,.054,j===0?black:metal);
 for(let j=0;j<7;j++){
   cyl(.046*j+.22,.103,.08,.021,.077,ivory,true,30);
   cyl(.046*j+.22,.103,.12,.014,.002,0x956439,true,30);
   box(-.45,.075+j*.017,.04,.29,.016,.22,colors[j]);
 }
 box(.31,.459,.02,.31,.09,.26,amber);
 for(let j=0;j<6;j++)for(let k=0;k<4;k++)cyl(.19+j*.045,.52,k*.057-.06,.013,.034,black);
 for(let j=0;j<6;j++)add(new T.TorusGeometry(.107,.007,6,32),black,-.32,.425+j*.016,.02,pi/2);
 box(-.89,.345,-.21,.083,.125,.032,black);
 cord([[-.89,.345,-.18],[-.91,.03,.08],[-1.04,.018,.18],[-.91,.016,.27],[-.74,.023,.17],[-.72,.74,-.13],[-.55,.79,-.1]],ivory,.006);
 flush();
 // Soft contact beneath the furniture. These travel with the room in GLB exports.
 const shadow=document.createElement('canvas');shadow.width=shadow.height=128;
 const ctx=shadow.getContext('2d'),grad=ctx.createRadialGradient(64,64,0,64,64,64);
 grad.addColorStop(0,'#080509bc');grad.addColorStop(.6,'#0a070945');grad.addColorStop(1,'#08050900');
 ctx.fillStyle=grad;ctx.fillRect(0,0,128,128);
 const shade=new T.MeshBasicMaterial({map:new T.CanvasTexture(shadow),transparent:true,depthWrite:false});
 for(const [x,y,z,w,d] of [[-2.06,.008,2.54,1.25,2.22],[-1.37,.009,2.54,.83,.83],[-.61,.008,1.727,.81,.78],[2.205,.007,-2.32,.72,.72],[-.47,.007,4.53,2.56,1.26],[-1.93,.006,-1.74,1.1,1.05],[-2,.007,1,1.3,1.63],[-.56,.022,.57,1.95,1.27],[.48,.022,-.94,.96,.96],[0,.022,-2.1,4.5,1.57],[-1.96,.023,-.64,1.5,2.55],[1.94,.024,-.48,1.44,2.26],[-.696,.811,-1.961,.93,.66],[.64,.811,-2.02,.88,.66],[0,.812,-2.41,1.99,.6]]){
   const m=new T.Mesh(new T.PlaneGeometry(w,d),shade);m.rotation.x=-pi/2;m.position.set(x,y,z);room.add(m);
 }
 for(const side of [-1,1]){
   const g=new T.PlaneGeometry(1.38,2.75,96,12);
   const v=g.attributes.position;
   for(let i=0;i<v.count;i++){
     const x=v.getX(i),y=v.getY(i);
     v.setZ(i,.032*Math.sin(55*x+.24*y)+.006*Math.sin(110*x));
     v.setY(i,y+.008*Math.sin(55*x));
   }
   g.computeVertexNormals();
   const cloth=new T.Mesh(g,new T.MeshStandardMaterial({color:0xb3afad,roughness:.99,side:T.DoubleSide}));
   cloth.name='Curtain '+side;cloth.position.set(side*.69,1.409,-2.794);room.add(cloth);
 }
 illuminate(room);
 return room;
}

