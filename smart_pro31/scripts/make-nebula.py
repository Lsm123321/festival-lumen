"""离线美术工具：从参考片的低频亮度包络生成新的尘埃纹理，不把视频或画面截图打包进网页。
python -I scripts/make-nebula.py <ffmpeg> <reference.mp4> <output-directory>
依赖本地 numpy / Pillow；正常运行网页不需要 Python。
"""
import sys
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ffmpeg, source, destination = sys.argv[1:]
out = Path(destination)
out.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(7803)
w, h = 1280, 720

def field(n, m):
    grid = Image.fromarray(rng.random((m, n)).astype('float32'))
    return np.asarray(grid.resize((w, h), Image.Resampling.BICUBIC))

def density(t):
    # 只保留不含界面与字幕的中心区域，降为 24×14；这些数值不足以保留原图细节。
    raw = subprocess.check_output([ffmpeg, '-loglevel', 'error', '-ss', str(t), '-i', source,
        '-vf', 'crop=800:440:80:120,scale=24:14:flags=area', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    rgb = np.frombuffer(raw, np.uint8).reshape(14, 24, 3)
    lum = rgb @ [.2126, .7152, .0722]
    lo, hi = np.percentile(lum, [10, 97])
    return np.asarray(Image.fromarray(np.clip((lum-lo)/(hi-lo),0,1).astype('float32')).resize((w,h), Image.Resampling.BICUBIC))

y,x=np.mgrid[-1:1:complex(h),-1:1:complex(w)]
# 参考片后半的亮带轴线约 -23°。中心线轻微弯曲，保留不规则的消光带和前景暗空。
a=x*.94-y*.19
b=y*.91+x*.62 + .12*np.sin(x*4.4) - .05
mask=np.maximum(0,1-x*x)**1.7*np.maximum(0,1-y*y)**1.4
coarse=field(9,6)-.5
fine=.46*field(22,13)+.26*field(56,31)+.17*field(125,70)+.11*field(315,177)
warp=b + .22*coarse + .16*(fine-.5)
sheet=np.exp(-((warp+.13*np.sin(4*a))/.41)**2)
outer=np.exp(-((warp-.09)/.68)**2)
# 一组不闭合的薄云褶皱；用多尺度扰动打断直线，而非绘制一圈规则光环。
fold=np.zeros_like(b)
for i in range(12):
    center=(i-5.5)*.078 + .085*np.sin(a*(2+i*.14)+i*.63)+ .08*np.cos(a*7+i*.22)
    dist=warp-center + .07*(field(30,16)-.5)
    fold += np.exp(-(dist/(.014+i%3*.007))**2) * np.maximum(0,field(8,5)-.18)
map13=.57*density(13)+.43*density(16)
map10=density(10)
structure=(.25+.97*np.clip(map13,0,1))*(.4+.86*fine)*mask
cloud=structure*(.32*outer+.62*sheet+.58*fold*sheet)
dark=np.exp(-((warp-.03-.10*np.sin(a*6)+.13*coarse)/.047)**2)
cloud=np.maximum(cloud*(1-.85*dark),0)
hot=np.clip((cloud-.29)*1.8,0,1)
cool=.22+np.clip(map10,0,1)*.48 + .33*np.exp(-((warp+.24)/.21)**2)
# 黑底通过 screen 叠加，云边严格衰减到零，不产生矩形边框。
base=np.array([79,98,145])[None,None,:]*cool[:,:,None]+np.array([167,88,52])[None,None,:]*(1-cool[:,:,None])
rgb=base*cloud[:,:,None]+(hot**1.55)[:,:,None]*np.array([153,121,75])
grain=(.84+rng.random((h,w,1))*.31)
Image.fromarray(np.uint8(np.clip(rgb*grain,0,255))).save(out/'dust-band.webp',quality=92,method=5)
# 独立的亮尘只沿密集处生成。演出时只提高这一层的高频亮度，不整屏闪烁。
dust=np.zeros((h,w,3),dtype=np.float32)
prob=np.maximum(cloud**1.7 * (.45+fold),0).ravel(); prob/=prob.sum()
idx=rng.choice(w*h, 54000,p=prob)
energy=rng.power(.60,len(idx))*135+12
for c,k in enumerate([1,.82,.65]):
    np.add.at(dust[:,:,c].reshape(-1),idx,energy*k)
points=Image.fromarray(np.uint8(np.clip(dust,0,255)))
bloom=np.asarray(points.filter(ImageFilter.GaussianBlur(1.2)),dtype=float)*.75+np.asarray(points,dtype=float)
Image.fromarray(np.uint8(np.clip(bloom,0,255))).save(out/'lit-grains.webp',quality=93,method=5)
print('已生成云带、亮尘两层，各 1280 × 720。')
