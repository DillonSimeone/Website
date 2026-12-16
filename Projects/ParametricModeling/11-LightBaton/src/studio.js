import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as THREE from 'three';

export function studio(renderer,scene,camera,controls,group,container) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room,.04).texture;
    room.dispose?.();
    pmrem.dispose();
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .95;
    const bar = document.createElement('div');
    bar.style.cssText='position:absolute;bottom:48px;left:50%;transform:translateX(-50%);display:flex;gap:6px;z-index:8;white-space:nowrap';
    container.append(bar);
    function button(label,click){
        const btn=document.createElement('button');
        btn.className='btn btn-accent';
        btn.textContent=label;
        btn.onclick=click;
        bar.append(btn);
    }
    button('Fit assembly',()=>{
        const sphere=new THREE.Box3().setFromObject(group).getBoundingSphere(new THREE.Sphere());
        const angle=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(1,camera.aspect));
        camera.position.sub(controls.target).setLength(1.08*sphere.radius/Math.sin(angle)).add(sphere.center);
        controls.target.copy(sphere.center);
        controls.update();
    });
    let enabled=false;
    function outline(){
        group.traverse(o=>{
            if(!o.isMesh)return;
            let edge=o.children.find(c=>c.name==='Contour');
            if(enabled && !edge){
                edge=new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry,32),
                    new THREE.LineBasicMaterial({color:0x92eeff,transparent:true,opacity:.48}));
                edge.name='Contour';
                o.add(edge);
            }
            if(edge)edge.visible=enabled;
        });
    }
    button('Edges',()=>{enabled=!enabled;outline()});
    return outline;
}
