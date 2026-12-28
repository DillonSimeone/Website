"""Add opt-in dispatch batching to the pinned Facerigger runtime."""
from pathlib import Path


def batch_runtime(source):
    limit = 'this.maxDispatchNumber=16;'
    assert source.count(limit) == 1
    source = source.replace(limit, 'this.maxDispatchNumber=globalThis.gnmDispatchLimit||16;')
    start = source.index('let P=this.gpuDataManager.create(x,GPUBufferUsage.COPY_DST|GPUBufferUsage.UNIFORM)')
    end = source.index('}let m=this.programManager.normalizeDispatchGroupSize', start)
    original = source[start:end]
    code = Path('uniforms.js.in').read_text().replace('ORIGINAL', original)
    return source[:start] + 'if(globalThis.gnmUniformCache){' + code + '}else{' + original + '}' + source[end:]
