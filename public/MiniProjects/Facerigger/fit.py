# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["google-gnm[jax] @ https://github.com/google/GNM/archive/2852a9917f9e50d3a92c683c710119e34c30dd26.zip"]
# ///
"""Fit one exported frame using the official differentiable GNM head."""
import argparse
import json
from pathlib import Path

import jax
import jax.numpy as jnp
import numpy as np
from scipy.optimize import minimize
from scipy.spatial.transform import Rotation
from gnm.shape import gnm_data_loader, gnm_jax

ROOT = Path(__file__).resolve().parent

def fit(frame, head, steps):
    def read(key, n):
        a = np.asarray(frame[key], dtype=np.float32)
        if a.shape != (n,) or not np.isfinite(a).all():
            raise ValueError(f'Invalid {key}')
        return a

    model = gnm_jax.GNM._from_model_data(gnm_data_loader.load_model_from_custom_file(head))
    meta = json.loads((ROOT / 'glr-metadata.json').read_text())
    indices = jnp.array(meta['signatures'][0]['tasks'][0]['landmarks']['landmark_indices'])
    targets = jnp.array(read('points',1458).reshape(-1,2))
    precision = 1 / jnp.clip(read('variances',729), 4, 4096)
    precision /= precision.sum()
    identity = jnp.asarray(read('identity',253))
    expr = jnp.asarray(read('expression',383))
    rotation = Rotation.from_matrix(read('rotations',36).reshape(4,3,3))
    angles = jnp.asarray(rotation.as_rotvec(),dtype=jnp.float32)
    translation = jnp.asarray(read('translation',3))

    # Optimize in normalized units, keeping the seed identity fixed.
    def decode(d):
        return (expr + d[:383], angles + .05*d[383:395].reshape(4,3),
                translation + .01*d[395:398], 448*jnp.exp(.15*d[398]))

    def distance(d):
        e,r,t,f = decode(d)
        xyz = model(identity,e,r,t)[indices]
        uv = 224 + f * xyz[:,:2] / jnp.maximum(.01,xyz[:,2:])
        return jnp.sum((uv-targets)**2,axis=1)

    def loss(d):
        robust = 32*(jnp.sqrt(1+distance(d)/16)-1)
        return precision @ robust + .025*jnp.sum(d[:383]**2) + .08*jnp.sum(d[383:]**2)

    evaluate = jax.jit(jax.value_and_grad(loss))
    def value_grad(d):
        value, grad = evaluate(jnp.asarray(d,dtype=jnp.float32))
        return float(value),np.asarray(grad,dtype=np.float64)

    start = np.zeros(399)
    result = minimize(value_grad,start,jac=True,method='L-BFGS-B',bounds=[(-4,4)]*399,
                      options={'maxiter':steps})
    if not np.isfinite(result.fun) or result.fun > value_grad(start)[0]:
        raise RuntimeError('Fit failed to improve the initial objective')
    e,r,t,f = decode(jnp.asarray(result.x,dtype=jnp.float32))
    rms = [float(jnp.sqrt(precision @ distance(jnp.asarray(d,dtype=jnp.float32)))) for d in [start,result.x]]
    print(f'Weighted error in 448px crop: {rms[0]:.2f} -> {rms[1]:.2f}px ({result.nit} steps)')
    return dict(frame, expression=e.tolist(), rotations=Rotation.from_rotvec(np.array(r)).as_matrix().flatten().tolist(),
                translation=t.tolist(), focal=float(f), rms=rms)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('frame',type=Path)
    parser.add_argument('--head',type=Path,default=ROOT/'gnm_head.npz')
    parser.add_argument('--steps',type=int,default=50)
    args = parser.parse_args()
    data = fit(json.loads(args.frame.read_text()),args.head,args.steps)
    args.frame.with_suffix('.fit.json').write_text(json.dumps(data,allow_nan=False))

