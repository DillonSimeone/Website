function babelRenderer(canvas) {
  const ctx = canvas.getContext('2d')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const colors = ['#5898fb','#bc72fb','#ff637a','#ffaf54','#69eed6','#68b2ff','#ed79ba','#ffa762','#848aff']
  const labels = ['SIGNAL','ORBIT','PULSE','BEACON','BABEL','VECTOR','PRISM','ECHO','NOVA']
  let frame, active, time = 0, last
  function paint(now) {
    if (last != null) time += Math.min(50,now-last)/1000
    last = now
    const scale = canvas.width / 400
    ctx.setTransform(scale,0,0,scale,0,0)
    ctx.fillStyle = '#050b19'
    ctx.fillRect(0,0,400,448)
    ctx.fillStyle = '#96d8ff80'
    for (let i=1;i<160;i++) ctx.fillRect((i*73)%400,(i*i*31)%448,1.4,1.4)
    ctx.save()
    ctx.translate(200,220)
    ctx.rotate(-0.16)
    ctx.fillStyle = '#549bbc'
    ctx.fillRect(-250,123,500,2)
    colors.forEach((color,i)=>{
      const lift = 18*(1+Math.sin(time*2-i*.9))
      const height = 180 + (i*43)%76
      ctx.save()
      ctx.translate((i-4)*45,117-lift)
      ctx.fillStyle = color
      ctx.shadowColor = color
      ctx.shadowBlur = 15*scale
      ctx.fillRect(-19,6+lift,38,3)
      ctx.shadowBlur = 0
      ctx.fillRect(-20,-height,40,height)
      const shade = ctx.createLinearGradient(-20,0,20,0)
      for (const [p,c] of [[0,'#000b'],[.22,'#fff2'],[.65,'#0003'],[1,'#000b']]) shade.addColorStop(p,c)
      ctx.fillStyle = shade
      ctx.fillRect(-20,-height,40,height)
      ctx.fillStyle = '#081022'
      for(const y of [-height+10,-height+15,-34,-30]) ctx.fillRect(-20,y,40,2)
      ctx.textAlign = 'center'
      ctx.font = 'bold 11px monospace'
      ctx.fillText('0'+(i+1),0,-12)
      ctx.rotate(-Math.PI/2)
      ctx.font = 'bold 16px monospace'
      ctx.fillText(labels[i],height/2+6,5)
      ctx.restore()
    })
    ctx.restore()
    if (active && !motion.matches) frame = requestAnimationFrame(paint)
  }
  function refresh() {
    cancelAnimationFrame(frame)
    last = null
    canvas.width = Math.min(1200, Math.round(canvas.clientWidth*devicePixelRatio))
    canvas.height = Math.round(canvas.width*1.12)
    if (canvas.width) paint(performance.now())
  }
  motion.addEventListener('change',refresh)
  return (_,__,playing) => { active = playing; refresh() }
}
