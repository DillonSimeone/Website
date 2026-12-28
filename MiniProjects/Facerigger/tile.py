"""Rebuild the Facerigger ONNX Runtime Web bundle from the pinned npm release."""
from pathlib import Path
import hashlib
import sys
from batch import batch_runtime

src = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(src).hexdigest() != 'e44fc98db73050fc984be63b5babb208bb8219c2f1b08f7c23084c81281536fc':
    raise ValueError('Expected onnxruntime-web@1.24.3/dist/ort.all.min.js')
s = src.decode('utf8')
i = s.index('name:"MatMulNBits"')
start = s.rindex('return`',0,i)
end = s.index('`};return{name:"MatMulNBits"',start)
s = s[:start]+'return`'+Path('gmr-tile.wgsl.in').read_text()+s[end:]
s = s.replace('name:"MatMulNBits",shaderCache:{hint:`','name:"MatMulNBits",shaderCache:{hint:`${a};${i};${o*u};')
s = s.replace('dispatchGroup:{x:g},programUniforms:x}),getShaderSource:P}},','dispatchGroup:{x:Math.ceil(o*u/32)*a/32},programUniforms:x}),getShaderSource:P}},',1)
# The GLR FP32 graph never uses the custom Q4 kernel.
s = batch_runtime(s)
Path('ort-gmr.js').write_text('// Modified for Facerigger GMR Q4 and GLR FP32. See ort-license.txt and tile.py.\n'+s,encoding='utf8')
