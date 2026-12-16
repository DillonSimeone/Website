"""Run with python 00-CommonParts/test_audit.py"""
import unittest
import numpy as np
from scipy.spatial import ConvexHull
from scipy.spatial.transform import Rotation
from audit import inspect,parts

def hull(points):
    hull=ConvexHull(points)
    faces=points[hull.simplices]
    for face,equation in zip(faces,hull.equations):
        normal=np.cross(face[1]-face[0],face[2]-face[0])
        if normal@equation[:3]<0:face[[1,2]]=face[[2,1]]
    return faces

class Audit(unittest.TestCase):
    def test_plate(self):
        cube=hull(np.indices((2,2,2)).reshape(3,-1).T.astype(float))
        shells=list(parts(np.concatenate([cube,cube+1])))
        self.assertEqual(len(shells),2) # touch only at a vertex
        self.assertFalse(inspect(shells[0])[0])
        self.assertTrue(inspect(shells[1]*300)[0])
    def test_orbit(self):
        # A broad face down is printable. The opposite orientation has shallow slopes.
        shape=hull(np.array([[0.,0,0],[10,0,0],[10,10,0],[0,10,0],[5,5,1]]))
        for degrees in [0,38,180]:
            r=Rotation.from_euler('x',degrees,degrees=True).as_matrix()
            failed,reason=inspect(shape@r.T)
            self.assertFalse(failed,reason)
            if degrees==180:self.assertIn(',-1]',reason)
    def test_invalid(self):
        with self.assertRaises(ValueError):inspect(np.zeros((1,3,3)))

if __name__=='__main__':unittest.main()
