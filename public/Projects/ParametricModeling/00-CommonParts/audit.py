"""A1 mesh audit. Rotate connected shells independently, preserving input files."""
from pathlib import Path
import itertools, json, subprocess, sys
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

def stl(path):
    data = path.read_bytes()
    count = int.from_bytes(data[80:84], "little")
    if count and len(data) == 84 + 50*count:
        return np.ndarray((count,3,3), "<f4", data, 96, (50,12,4))
    return np.array([line.split()[1:] for line in data.decode().splitlines()
                     if line.strip().lower().startswith("vertex ")], float).reshape(-1,3,3)

def parts(faces):
    if not faces.size or not np.isfinite(faces).all():
        raise ValueError("invalid vertices")
    # Weld STL triangle soup, then connect triangles sharing a full edge.
    vertices,ids=np.unique(faces.reshape(-1,3).round(5),axis=0,return_inverse=True)
    tri=ids.reshape(-1,3)
    edges=np.sort(tri[:,[0,1,1,2,2,0]].reshape(-1,2),axis=1)
    codes=edges[:,0]*np.int64(len(vertices))+edges[:,1]
    order=np.argsort(codes)
    same=np.diff(codes[order])==0
    a,b=order[:-1][same]//3,order[1:][same]//3
    graph=coo_matrix((np.ones(len(a)),(a,b)),shape=(len(tri),len(tri)))
    count,labels=connected_components(graph,directed=False)
    for group in np.split(np.argsort(labels),np.cumsum(np.bincount(labels))[:-1]):
        yield faces[group].astype(float)

def directions(n,area):
    # Largest planar patches make good bed candidates, including oblique bases.
    unit=-n/area[:,None]
    _,first,ids=np.unique(unit.round(4),axis=0,return_index=True,return_inverse=True)
    ranks=np.argsort(-np.bincount(ids.ravel(),weights=area))[:32]
    seen=set()
    for axis in itertools.chain([(0,0,1)],itertools.product([-1,0,1],repeat=3),unit[first[ranks]]):
        if not any(axis):continue
        up=np.asarray(axis)/np.linalg.norm(axis)
        code=tuple(up.round(5))
        if code not in seen:
            yield up
            seen.add(code)

def inspect(faces):
    n=np.cross(faces[:,1]-faces[:,0],faces[:,2]-faces[:,0])
    area=np.linalg.norm(n,axis=1)
    valid=area>1e-10
    if not valid.any():raise ValueError('empty surface')
    faces,n,area=faces[valid],n[valid],area[valid]
    if np.einsum('ij,ij->',faces[:,0]-faces[0,0],n)<0:n=-n
    points=faces.reshape(-1,3)
    best=None
    for up in directions(n,area):
        z=(points@up).reshape(-1,3)
        bed=z.max(axis=1)<=z.min()+.001
        contact=area[bed].sum()/2
        if contact<.001:continue
        bad=(~bed)&(n@up < -.70711*area)
        excess=area[bad].sum()/2
        x=np.cross(up,np.eye(3)[np.argmin(abs(up))])
        x/=np.linalg.norm(x)
        y=np.cross(up,x)
        size=np.ptp(points@np.array([x,y,up]).T,axis=0)
        fits=max(size)<=256.001
        if not fits and size[2]<=256.001:
            for angle in np.deg2rad(np.arange(5,90,5)):
                u=x*np.cos(angle)+y*np.sin(angle)
                if np.ptp(points@np.array([u,np.cross(up,u)]).T,axis=0).max()<=256.001:
                    fits=True
                    break
        score=(not fits,round(excess,6),-contact)
        if best is None or score<best[0]:
            best=score,up,excess,bad.sum()
    if best is None:raise ValueError('no flat bed contact found')
    score,up,area,count=best
    direction=','.join(f'{x:.4g}' for x in up)
    reason=('A1 oversize | ' if score[0] else '')+f'up [{direction}] | {count} faces >45 deg ({area:.4f} mm2)'
    return score[0] or count>0,reason

def run(copy=True,material='PETG'):
    files=sorted(Path('.').rglob('*.stl'))
    failures=[]
    passed=[]
    def audit(label,faces):
        for i,part in enumerate(parts(faces),1):
            try:
                failed,detail=inspect(part)
            except Exception as err:
                failed,detail=True,str(err)
            (failures if failed else passed).append(f'{label} / part {i} | {detail}')
    for path in files:
        try:audit(path,stl(path))
        except Exception as err:failures.append(f'{path} | {err}')
    try:
        result=subprocess.run(['node','11-Lightbaton/src/check.mjs','--meshes'],capture_output=True,text=True)
        if result.returncode:failures.append('Baton CAD | '+result.stderr[-300:])
        for line in result.stdout.splitlines():
            name,vertices,indices=json.loads(line)
            audit('11-Lightbaton / '+name,np.array(vertices).reshape(-1,3)[np.array(indices).reshape(-1,3)])
    except Exception as err:failures.append('Baton CAD unavailable | '+str(err))
    header=f'A1 / 0.6 mm / {material} / 45 deg / {len(files)} STL files + baton CAD / {len(passed)} passed / {len(failures)} failures'
    report='\n'.join([header,*failures])
    print(report)
    Path('OverhangReport.txt').write_text(report+'\n\nPASS / recommended orientations\n'+'\n'.join(passed),encoding='utf8')
    if copy:subprocess.run(['clip.exe'],input=report.encode('utf-16le'),check=True)
    return int(bool(failures) or not files)

if __name__=='__main__':
    sys.exit(run('--no-copy' not in sys.argv,'PLA' if 'PLA' in sys.argv else 'PETG'))
