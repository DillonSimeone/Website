import * as THREE from 'three';
import { Floor, SubFloor, Wall, Ceiling, WaterBlock, Fixture, WorldObject } from './subfloor.js';
import { getSharedBoxGeometry } from './sharedAssets.js';

const _rtDummy = new THREE.Object3D();

import { PropObject } from './propSpawner.js';
import { elevation } from './layout.js';

export class RoomTemplates {
  constructor() {
    this.stairMat = new THREE.MeshStandardMaterial({color:0x584735, roughness:0.8});
  }

  generatePerimeterWalls(chunk, origin, biome, roomH, connectivity) {
    const V = chunk.voxelSize;
    const W = chunk.gridWidth;
    const wallMat = biome.getWallMaterial();

    const doorWidth = 2;
    const doorHeight = Math.min(roomH, 2.5);
    const doorStart = Math.floor((W - doorWidth) / 2);
    const doorEnd = doorStart + doorWidth;
    const thick = 0.25;

    // Batch N/S full walls, E/W full walls, N/S transoms, E/W transoms into up to 4 InstancedMeshes
    const nsFullGeo = getSharedBoxGeometry(V, roomH, thick);
    const ewFullGeo = getSharedBoxGeometry(thick, roomH, V);
    const hasTransom = roomH > doorHeight + 0.3;
    const transomH = hasTransom ? roomH - doorHeight : 0;
    const nsTransGeo = hasTransom ? getSharedBoxGeometry(V, transomH, thick) : null;
    const ewTransGeo = hasTransom ? getSharedBoxGeometry(thick, transomH, V) : null;

    const nsFullList = [];
    const ewFullList = [];
    const nsTransList = [];
    const ewTransList = [];

    const collectEdge = (direction, hasOpening) => {
      const isNS = (direction === 'north' || direction === 'south');
      for (let i = 0; i < W; i++) {
        const wide = direction === 'west' && chunk.plan.wideWest;
        const isInDoorway = hasOpening && (wide ? i>0 && i<W-1 : i>=doorStart && i<doorEnd);
        let wx, wz;
        if (direction === 'north') {
          wx = origin.x + (i * V) + (V / 2);
          wz = origin.z;
        } else if (direction === 'south') {
          wx = origin.x + (i * V) + (V / 2);
          wz = origin.z + (W * V);
        } else if (direction === 'west') {
          wx = origin.x;
          wz = origin.z + (i * V) + (V / 2);
        } else {
          wx = origin.x + (W * V);
          wz = origin.z + (i * V) + (V / 2);
        }

        if (isInDoorway) {
          if (hasTransom) {
            const pos = new THREE.Vector3(wx, origin.y + doorHeight + (transomH / 2), wz);
            (isNS ? nsTransList : ewTransList).push(pos);
          }
        } else {
          const pos = new THREE.Vector3(wx, origin.y + (roomH / 2), wz);
          (isNS ? nsFullList : ewFullList).push(pos);
        }
      }
    };

    // Single-owner perimeter walls: each chunk owns ONLY its North (z-) and West (x-) boundaries.
    // South and East boundaries are owned by the adjacent (cz+1) and (cx+1) chunks,
    // eliminating 100% of overlapping duplicate walls, Z-fighting, and blocked passages.
    collectEdge('north', connectivity.north);
    collectEdge('west', connectivity.west);

    const buildWallBatch = (positions, geo, halfX, halfY, halfZ, title) => {
      if (positions.length === 0) return;
      const inst = new THREE.InstancedMesh(geo, wallMat, positions.length);
      for (let i = 0; i < positions.length; i++) {
        const p = positions[i];
        _rtDummy.position.copy(p);
        _rtDummy.scale.set(1, 1, 1);
        _rtDummy.updateMatrix();
        inst.setMatrixAt(i, _rtDummy.matrix);

        const bbox = new THREE.Box3(
          new THREE.Vector3(p.x - halfX, p.y - halfY, p.z - halfZ),
          new THREE.Vector3(p.x + halfX, p.y + halfY, p.z + halfZ)
        );
        const wallObj = new Wall(null, {
          instancedMesh: inst,
          instanceId: i,
          position: p,
          bbox,
          title,
          hp: 28,
          drops: biome.getDropTable('wall')
        });
        chunk.objects.push(wallObj);
        chunk.collidables.push({
          position: wallObj.position,
          userData: { bbox },
          worldObject: wallObj
        });
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      chunk.group.add(inst);
    };

    buildWallBatch(nsFullList, nsFullGeo, V * 0.5, roomH * 0.5, thick * 0.5, 'Drywall Partition');
    buildWallBatch(ewFullList, ewFullGeo, thick * 0.5, roomH * 0.5, V * 0.5, 'Drywall Partition');
    if (hasTransom) {
      buildWallBatch(nsTransList, nsTransGeo, V * 0.5, transomH * 0.5, thick * 0.5, 'Doorway Transom Wall');
      buildWallBatch(ewTransList, ewTransGeo, thick * 0.5, transomH * 0.5, V * 0.5, 'Doorway Transom Wall');
    }
  }

  // ─────────────────────────────────────────────────────────────
  // FLOOR / CEILING ENVELOPE BUILDER
  // Generates the horizontal surfaces for any room height.
  // ─────────────────────────────────────────────────────────────

  generateEnvelope(chunk, origin, biome, roomH, options = {}) {
    const V = chunk.voxelSize;
    const W = chunk.gridWidth;
    const maxCells = W * W;

    const floorMat = biome.getFloorMaterial();
    const subFloorMat = biome.getSubFloorMaterial();
    const ceilMat = biome.getCeilingMaterial();
    const fixMat = biome.getFixtureMaterial();
    const lightConfig = biome.getLightingStyle();

    const floorGeo = getSharedBoxGeometry(V, 0.1, V);
    const subFloorGeo = getSharedBoxGeometry(V, 0.14, V);
    const ceilGeo = getSharedBoxGeometry(V, 0.08, V);

    const floorInst = new THREE.InstancedMesh(floorGeo, floorMat, maxCells);
    const subFloorInst = new THREE.InstancedMesh(subFloorGeo, subFloorMat, maxCells);
    const ceilInst = new THREE.InstancedMesh(ceilGeo, ceilMat, maxCells);
    const fixInst = new THREE.InstancedMesh(ceilGeo, fixMat, 16);

    let fIdx = 0;
    let sfIdx = 0;
    let cIdx = 0;
    let fixIdx = 0;

    const skipFloor = options.skipFloor || null;
    const skipCeiling = options.skipCeiling || null;
    const fixtureFreq = options.fixtureFreq || 3;
    // Recess only the finish. Its bottom still meets the backing.
    const basin = chunk.plan.purpose==='basin' ? new THREE.InstancedMesh(getSharedBoxGeometry(V,0.02,V),floorMat,16) : null;
    let wet = 0;

    for (let gx = 0; gx < W; gx++) {
      for (let gz = 0; gz < W; gz++) {
        const px = origin.x + (gx * V) + (V / 2);
        const pz = origin.z + (gz * V) + (V / 2);
        const cellKey = `${gx},${gz}`;

        // Floor
        if (!skipFloor || !skipFloor.has(cellKey)) {
          const water = chunk.plan.purpose==='basin' && gx>=2 && gx<=5 && gz>=2 && gz<=5;
          const surface = water ? basin : floorInst;
          const index = water ? wet++ : fIdx++;
          const tileY = origin.y - (water ? 0.04 : 0);
          _rtDummy.position.set(px, tileY, pz);
          _rtDummy.scale.set(1, 1, 1);
          _rtDummy.updateMatrix();
          surface.setMatrixAt(index, _rtDummy.matrix);
          const fObj = new (water ? WaterBlock : Floor)(null, {
            instancedMesh: surface,
            instanceId: index,
            position: new THREE.Vector3(px, tileY, pz),
            title: `${biome.name} Floor`,
            drops: biome.getDropTable('floor')
          });
          chunk.objects.push(fObj);


          // Subfloor
          _rtDummy.position.set(px, origin.y - 0.12, pz);
          _rtDummy.updateMatrix();
          subFloorInst.setMatrixAt(sfIdx, _rtDummy.matrix);
          const sfObj = new SubFloor(null, {
            instancedMesh: subFloorInst,
            instanceId: sfIdx,
            position: new THREE.Vector3(px, origin.y - 0.12, pz),
            title: `${biome.name} Sub-Floor`,
            drops: biome.getDropTable('subfloor')
          });
          chunk.objects.push(sfObj);
          sfIdx++;
        }

        // Ceiling
        if (!skipCeiling || !skipCeiling.has(cellKey)) {
          const isFixture = (gx % fixtureFreq === 1 && gz % fixtureFreq === 1);
          if (isFixture && fixIdx < 16) {
            _rtDummy.position.set(px, origin.y + roomH, pz);
            _rtDummy.scale.set(1, 1, 1);
            _rtDummy.updateMatrix();
            fixInst.setMatrixAt(fixIdx, _rtDummy.matrix);

            const fixObj = new Fixture(null, lightConfig, {
              instancedMesh: fixInst,
              instanceId: fixIdx,
              position: new THREE.Vector3(px, origin.y + roomH, pz),
              lightPos: new THREE.Vector3(px, origin.y + roomH - 0.25, pz),
              title: `${biome.name} Luminaire`,
              drops: biome.getDropTable('fixture')
            });
            chunk.objects.push(fixObj);
            chunk.lights.push(fixObj);
            fixIdx++;
          } else {
            _rtDummy.position.set(px, origin.y + roomH, pz);
            _rtDummy.scale.set(1, 1, 1);
            _rtDummy.updateMatrix();
            ceilInst.setMatrixAt(cIdx, _rtDummy.matrix);
            const cObj = new Ceiling(null, {
              instancedMesh: ceilInst,
              instanceId: cIdx,
              position: new THREE.Vector3(px, origin.y + roomH, pz),
              title: `${biome.name} Ceiling`,
              drops: biome.getDropTable('ceiling')
            });
            chunk.objects.push(cObj);
            cIdx++;
          }
        }
      }
    }

    if (wet) { basin.count=wet; chunk.group.add(basin); }
    if (fIdx > 0) {
      floorInst.count = fIdx;
      floorInst.instanceMatrix.needsUpdate = true;
      floorInst.computeBoundingSphere();
      chunk.group.add(floorInst);
    }
    if (sfIdx > 0) {
      subFloorInst.count = sfIdx;
      subFloorInst.instanceMatrix.needsUpdate = true;
      subFloorInst.computeBoundingSphere();
      chunk.group.add(subFloorInst);
    }
    if (cIdx > 0) {
      ceilInst.count = cIdx;
      ceilInst.instanceMatrix.needsUpdate = true;
      ceilInst.computeBoundingSphere();
      chunk.group.add(ceilInst);
    }
    if (fixIdx > 0) {
      fixInst.count = fixIdx;
      fixInst.instanceMatrix.needsUpdate = true;
      fixInst.computeBoundingSphere();
      chunk.group.add(fixInst);
    }
  }

  generate(chunk, origin) {
    const {plan, biome, roomHeight:h, voxelSize:v} = chunk;
    const shaft = i => new Set([2,3,4,5].map(j=>[i,j].join()));
    this.generateEnvelope(chunk,origin,biome,h,{
      skipFloor:shaft(plan.down), skipCeiling:shaft(plan.up),
      fixtureFreq:plan.condition==='dim'?8:3
    });
    this.generatePerimeterWalls(chunk,origin,biome,h,plan.openings);
    const add = (obj,solid=true) => {
      const mesh=obj.mesh;
      chunk.group.add(mesh);
      chunk.objects.push(obj);
      if (solid) {
        mesh.userData.bbox=new THREE.Box3().setFromObject(mesh);
        chunk.collidables.push(mesh);
      }
    };
    const box = (x,y,z,w,height,d,mat) => {
      const mesh=new THREE.Mesh(getSharedBoxGeometry(w,height,d),mat);
      mesh.position.set(x,y,z);
      return mesh;
    };
    const chair = (x,z,angle,inverted=false) => {
      const {prop}=chunk.propSpawner.spawnChair(x,origin.y+(inverted?h-0.04:0.05),z,
        inverted?'ceiling_inverted':'normal',angle);
      add(prop);
    };
    for (const {kind,i,j,w,d} of plan.pieces) {
      const x=origin.x+(i+w/2)*v, z=origin.z+(j+d/2)*v;
      if (kind==='chair' || kind==='inverted') {
        chair(x,z,chunk.pseudoRandom(x,chunk.cy,z,'chair-angle')*Math.PI*2,kind==='inverted');
      } else if (kind==='painting') {
        add(chunk.propSpawner.spawnPainting(x,origin.y+1.55,origin.z+0.17).prop,false);
      } else if (kind==='sink') {
        add(chunk.propSpawner.spawnSink(x,origin.y+0.95,origin.z+0.38).prop);
      } else if (kind==='hanging') {
        const length=h*(0.22+i*0.09);
        const block=box(x,origin.y+h-0.04-length/2,z,v,length,v,biome.getWallMaterial());
        add(new Wall(block,{title:'Inverted Stair',drops:biome.getDropTable('wall')}));
      } else if (kind.startsWith('table')) {
        const alongX=kind==='tableX';
        const table=new THREE.Group();
        table.position.set(x,origin.y+0.05,z);
        table.rotation.y=alongX?Math.PI/2:0;
        table.add(box(0,0.74,0,0.92,0.09,2.3,this.stairMat));
        for (const offset of [-0.84,0.84])
          table.add(box(0,0.35,offset,0.68,0.7,0.12,this.stairMat));
        add(new PropObject(table,{title:'Conference Table',drops:{wood:5,scrap:1}}));
        for (const side of [-1,1]) for (const seat of [-0.6,0.6])
          chair(x+(alongX?seat:side),z+(alongX?side:seat),alongX?(side>0?Math.PI:0):-side*Math.PI/2);
      } else {
        const width=kind==='column'?0.8:kind==='vertical'?0.18:v;
        const depth=kind==='column'?0.8:kind==='horizontal'?0.18:v;
        const mesh=box(x,origin.y+h/2,z,width,h,depth,biome.getWallMaterial());
        add(new Wall(mesh,{title:kind==='column'?'Gallery Column':'Partition',drops:biome.getDropTable('wall')}));
      }
    }
    if (plan.up!==null) {
      const rise=elevation(chunk.cy+1)-origin.y;
      const count=Math.ceil(rise/0.25), run=4*v/count;
      chunk.treadCount=count;
      for(let k=0;k<count;k++) {
        const mesh=box(origin.x+(plan.up+0.5)*v,origin.y+rise*(k+1)/count,
          origin.z+2*v+(k+0.5)*run,v,0.1,run,this.stairMat);
        add(new WorldObject(mesh,{type:'stair',title:'Service Stair',drops:{wood:1}}),false);
      }
    }
  }
}
