"""Check encoded title placement, timing and picture continuity against v6."""
import cv2
import numpy as np
from finish7 import titles, duration, caption

def review():
    old = cv2.VideoCapture('Commercial-v6.mp4')
    new = cv2.VideoCapture('Commercial-v7.mp4')
    assert new.get(cv2.CAP_PROP_FRAME_COUNT) == 1560
    assert new.get(cv2.CAP_PROP_FPS) == 24
    shots, errors, offsets = [], [], []
    for n in range(1, 1561):
        ok, before = old.read()
        assert ok
        ok, after = new.read()
        assert ok
        errors.append(cv2.norm(before[:560], after[:560], cv2.NORM_L1)/(1280*560*3))
        for start, rgb, alpha in titles:
            age = n-start
            if age == 30:
                shots.append(cv2.resize(after[-160:], (640, 80)))
            if 5 <= age <= duration-6:
                for top, bottom in [(40, 67), (70, 124)]:
                    area = after[560+top:560+bottom]
                    mask = (alpha[top:bottom,:,0] == 1).astype(np.uint8)
                    match = cv2.matchTemplate(area, rgb[top:bottom], cv2.TM_SQDIFF, mask=mask)
                    assert match[0,0]/mask.sum()/3 < 1800, (n, top)
                    cols = np.where(mask)[1]
                    offsets.append(abs((int(cols.min())+int(cols.max()))/2 - 640))
    print('Maximum center offset', max(offsets), 'px. Worst upper picture difference',
          max(errors), 'at frame', np.argmax(errors)+1)
    cv2.imwrite('Captions-v7.jpg', np.vstack(shots))
    assert len(shots) == 8 and max(offsets) < 5
    assert max(errors) < 8
if __name__ == '__main__':
    review()
