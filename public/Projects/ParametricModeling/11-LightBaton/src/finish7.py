"""Caption the clean Version6 scene on the final 24 fps timeline."""
import subprocess
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# One-based master frames, including the extra second at scene frame 394.
chapters = [
    (11, 'CONFIGURE', 'Built your way.'),
    (125, 'CORE', 'Steel. PVC. Wood. Bamboo.'),
    (267, 'BAYONET', 'Twist. Lock. Go.'),
    (354, 'MOTION', 'Motion becomes light.'),
    (747, 'MIRROR', 'In sync.'),
    (1008, 'DELTA', 'Stop. Flash.'),
    (1103, 'DUEL', 'Every impact counts.'),
    (1260, 'PURCHASE', 'Get your baton.'),
]
duration, fade = 60, 6

def title(label, headline):
    card = Image.new('RGBA', (1280, 160))
    draw = ImageDraw.Draw(card)
    for y in range(160):
        draw.line((0, y, 1279, y), fill=(4, 9, 21, int(210*(y/160)**.9)))
    for line, size, top, color in [(label, 19, 44, '#74f3fa'), (headline, 46, 74, '#f4faff')]:
        font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', size)
        left, _, right, _ = draw.textbbox((0, 0), line, font=font, anchor='lt')
        draw.text((640-(left+right)/2, top), line, font=font, fill=color, anchor='lt')
    a = np.array(card)
    return a[:, :, 2::-1].copy(), a[:, :, 3:4].astype(np.float32)/255

titles = [(start, *title(f'{i:02}    /    {name}', line))
          for i, (start, name, line) in enumerate(chapters, 1)]

def caption(frame, number):
    for start, rgb, alpha in titles:
        age = number-start
        if 0 <= age < duration:
            weight = alpha * min(1, (age+1)/fade, (duration-age)/fade)
            frame[-160:] = frame[-160:]*(1-weight) + rgb*weight
            break
    return frame

def picture(frame, f, previous):
    if not 348 <= f < 1255:
        return frame
    small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA)
    bright = cv2.subtract(small, (155, 155, 155, 0))
    glow = cv2.addWeighted(cv2.GaussianBlur(bright, (9, 9), 2), .64,
                           cv2.GaussianBlur(bright, (31, 31), 7), .49, 0)
    out = cv2.add(frame, cv2.resize(glow, (1280, 720)))
    if 625 <= f < 710:
        out = cv2.addWeighted(out, .87, previous, .13, 0)
    return out

def main():
    cv2.setNumThreads(3)
    cap = cv2.VideoCapture('Clean7.mp4')
    assert int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) == 1296
    cmd = ['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','bgr24',
           '-s','1280x720','-r','24','-i','-','-i','Commercial-v6.mp4',
           '-map','0:v','-map','1:a','-vf','tpad=stop_mode=clone:stop_duration=10',
           '-t','65','-c:v','libx264','-preset','fast','-crf','15','-pix_fmt','yuv420p',
           '-c:a','copy','-movflags','+faststart','Commercial-v7.mp4']
    previous = None
    number = 0
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
        for f in range(1, 1297):
            ok, raw = cap.read()
            assert ok
            image = picture(raw, f, previous)
            previous = raw
            for _ in range(25 if f == 394 else 1):
                number += 1
                proc.stdin.write(caption(image.copy(), number).tobytes())
        proc.stdin.close()
        assert proc.wait() == 0 and number == 1320

if __name__ == '__main__':
    main()
