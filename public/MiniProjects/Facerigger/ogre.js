import * as T from 'three'

// Bracken, a woodland ogre. Shape the neutral mesh once, leaving the fitted
// expression deltas intact. All positions are in GNM head space (metres).
export function woodlandOgre(mesh){
  const attr=mesh.geometry.attributes.position
  const delta=new Float32Array(attr.array.length), colors=new Float32Array(delta.length)
  const green=new T.Color('#679b60'), blush=new T.Color('#b68a54')
  const color=new T.Color()
  for(let i=0;i<attr.count;i++){
    const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i)
    const ax=Math.abs(x)
    const spot=(cx,cy,cz,r,h,d)=>Math.exp(-(((ax-cx)/r)**2+((y-cy)/h)**2+((z-cz)/d)**2))
    const ear=spot(.089,.293,.031,.016,.022,.028)
    const jaw=spot(.047,.212,.1,.06,.053,.065)
    const nose=spot(0,.266,.141,.024,.019,.019)
    const ridge=spot(.032,.321,.12,.035,.01,.02)
    if(i<12466){
      delta[i*3]=x*(.12+.43*jaw+.62*nose)+Math.sign(x)*.042*ear
      delta[i*3+1]=ear*.039-.008*jaw-.004*nose
      delta[i*3+2]=.009*jaw+.008*nose+.011*ridge
      color.copy(green).lerp(blush,.65*nose+.4*spot(.053,.268,.109,.027,.018,.025))
      color.multiplyScalar(1-.5*ridge-.43*spot(0,.232,.133,.043,.008,.017))
    }else if(i<13236||i>=17049){
      delta[i*3]=x*.12
      color.setHex(z>.113?0x292015:0xffc84b)
    }else color.setHex(i>=14676&&i<15609?0xc16b63:0xffefcf)
    color.toArray(colors,i*3)
  }
  mesh.geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  mesh.material.color.setHex(0xffffff)
  mesh.material.vertexColors=true
  const shape=positions=>{
    for(let i=0;i<positions.length;i++)positions[i]+=delta[i]
  }
  shape(attr.array)
  mesh.geometry.computeVertexNormals()
  const anchors=[]
  function pin(obj,point){
    let best=Infinity,index=0
    for(let i=0;i<12466;i++){
      const d=(attr.getX(i)-point[0])**2+(attr.getY(i)-point[1])**2+(attr.getZ(i)-point[2])**2
      if(d<best){best=d;index=i}
    }
    mesh.add(obj)
    anchors.push(()=>obj.position.fromBufferAttribute(attr,index))
  }
  function horn(points,radius,shade){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    const geo=new T.TubeGeometry(path,24,radius,16,false)
    const pos=geo.attributes.position
    for(let i=0;i<pos.count;i++){
      const u=Math.floor(i/17)/24
      const v=new T.Vector3().fromBufferAttribute(pos,i).lerp(path.getPointAt(u),u**1.3)
      pos.setXYZ(i,v.x,v.y,v.z)
    }
    geo.computeVertexNormals()
    return new T.Mesh(geo,new T.MeshStandardMaterial({color:shade,side:T.DoubleSide}))
  }
  for(const s of [-1,1]){
    pin(horn([[-s*.006,-.009,-.009],[s*.014,.015,.003],[s*.026,.049,-.009],[s*.019,.073,-.035]],.021,0x684531),[s*.054,.366,.082])
    pin(horn([[0,-.006,-.007],[s*.003,.006,.005],[s*.005,.022,.009],[s*.002,.032,.005]],.0075,0xffe0a5),[s*.032,.21,.126])
    const ring=new T.Mesh(new T.TorusGeometry(.012,.0026,12,40),new T.MeshStandardMaterial({color:0xffae42,metalness:.55,roughness:.32}))
    ring.geometry.translate(0,-.009,.004)
    pin(ring,[s*.101,.255,.045])
  }
  mesh.follow=()=>anchors.forEach(update=>update())
  mesh.follow()
  mesh.shape=shape
}
