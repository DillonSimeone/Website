"""Pack Google GNM v4 head and the GLR landmark subset as little-endian arrays."""
import json
import numpy as np

a = np.load('gnm_head.npz')
idx = json.load(open('glr-metadata.json'))['signatures'][0]['tasks'][0]['landmarks']['landmark_indices']
assert len(idx)==729 and a['template_vertex_positions'].shape==(17821,3)
with open('fit.bin','wb') as f:
    for part in [a['template_joint_positions'], a['joint_identity_basis'],
                 a['skinning_weights'][:,idx].T, a['template_vertex_positions'][idx],
                 a['vertex_identity_basis'][:,idx], a['expression_basis'][:,idx],
                 a['pose_correctives_regressor'].reshape(36,-1,3)[:,idx]]:
        part.astype('<f4').tofile(f)
with open('surface.bin','wb') as f:
    a['triangles'].astype('<u2').tofile(f)
    a['template_vertex_positions'].astype('<f4').tofile(f)
    for k in ['vertex_identity_basis','expression_basis']:
        basis=a[k]
        scale=np.max(np.abs(basis),axis=(1,2))/127
        scale[scale==0]=1
        f.write(bytes(-f.tell()%4))
        scale.astype('<f4').tofile(f)
        np.rint(basis/scale[:,None,None]).astype('i1').tofile(f)
