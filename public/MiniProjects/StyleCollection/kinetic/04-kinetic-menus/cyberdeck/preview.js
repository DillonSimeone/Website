function cyberDeckRenderer(canvas) {
    const ctx = canvas.getContext('2d')
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let frame, last, time = 0, active = false

    function paint(now) {
        if (last != null) time += Math.min(now - last, 50) / 1000
        last = now
        const w = canvas.width, h = canvas.height
        ctx.setTransform(w / 400, 0, 0, w / 400, w / 2, h / 2)
        const glow = ctx.createRadialGradient(0,0,0,0,0,245)
        glow.addColorStop(0,'#075539')
        glow.addColorStop(1,'#020806')
        ctx.fillStyle = glow
        ctx.fillRect(-200,-225,400,450)
        ctx.fillStyle = '#51ffac55'
        for (let x=-192; x<=192; x+=24)
            for (let y=-216; y<=216; y+=24) ctx.fillRect(x,y,1.5,1.5)

        // Project a hollow lattice, sorting its exposed faces from back to front.
        const a = .62 + time * .42, c = Math.cos(a), s = Math.sin(a)
        function project(x,y,z) {
            const depth = z*c + x*s
            return [x*c-z*s, .866*y-.5*depth, .5*y+.866*depth]
        }
        const faces = []
        for (let x=-2; x<=2; x++)
        for (let y=-2; y<=2; y++)
        for (let z=-2; z<=2; z++) {
            if ([x,y,z].filter(v=>Math.abs(v)===2).length < 2) continue
            const gap = 40 + 5*Math.sin(time*2 + y*.6)
            for (let axis=0; axis<3; axis++) {
                const sign = Math.sign([s,1,c][axis]) || 1
                const points = [[1,1],[-1,1],[-1,-1],[1,-1]].map(pair=>{
                    pair.splice(axis,0,sign)
                    return project(...pair.map((v,i)=>[x,y,z][i]*gap + v*16))
                })
                faces.push({points, depth:points.reduce((sum,p)=>sum+p[2],0), axis})
            }
        }
        faces.sort((a,b)=>a.depth-b.depth)
        for (const {points,depth,axis} of faces) {
            ctx.beginPath()
            for (const [x,y] of points) ctx.lineTo(x,y)
            ctx.closePath()
            ctx.fillStyle = 'hsl(157 90% '+([34,65,19][axis]+depth*.019)+'%)'
            ctx.fill()
            ctx.strokeStyle = '#86ffce'
            ctx.stroke()
        }
        ctx.fillStyle = '#0002'
        for(let y=-224;y<225;y+=4) ctx.fillRect(-200,y,400,1)
        ctx.fillStyle = '#86ffce'
        ctx.font = 'bold 13px monospace'
        ctx.fillText('●  APOCALYPSE_OS',-177,-188)
        ctx.fillText('V1.0',145,-188)
        if (active && !motion.matches) frame = requestAnimationFrame(paint)
    }

    function refresh() {
        cancelAnimationFrame(frame)
        last = null
        canvas.width = Math.min(1200, Math.round(canvas.clientWidth * devicePixelRatio))
        canvas.height = Math.round(canvas.width * 1.12)
        if (canvas.width) paint(performance.now())
    }
    motion.addEventListener('change', refresh)
    return (_, __, playing) => {
        active = playing
        refresh()
    }
}
