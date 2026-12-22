# 用 numpy 算出吉他的木纹和装饰贴图，存成 JPG（在 Blender 自带的 Python 里跑，借它存图片）
# 运行：blender -b --factory-startup -P tools/blender/build_textures.py -- public/models/guitar
# 坐标都是厘米；图片第 0 行是底边（v=0），和 three.js 默认的 flipY 对得上。
import bpy, os, sys, math
import numpy as np

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'public/models/guitar'
os.makedirs(OUT, exist_ok=True)

# ---------- 噪声 ----------
def _hash(ix, iy, seed):
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF) / float(0xFFFFFF)

def vnoise(x, y, seed=0, px=None):
    """值噪声；px：x 方向的周期（格子数），用来做左右无缝的贴图"""
    ix = np.floor(x); iy = np.floor(y)
    fx = x - ix; fy = y - iy
    ix = ix.astype(np.int64); iy = iy.astype(np.int64)
    ix1 = ix + 1
    if px:
        ix = np.mod(ix, px); ix1 = np.mod(ix1, px)
    u = fx * fx * (3 - 2 * fx); v = fy * fy * (3 - 2 * fy)
    a = _hash(ix, iy, seed); b = _hash(ix1, iy, seed)
    c = _hash(ix, iy + 1, seed); d = _hash(ix1, iy + 1, seed)
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v

def fbm(x, y, oct=4, seed=0, px=None, gain=0.5):
    s = 0.0; amp = 0.5; norm = 0.0; f = 1.0
    for o in range(oct):
        s = s + amp * vnoise(x * f, y * f, seed + o * 17, int(round(px * f)) if px else None)
        norm += amp; amp *= gain; f *= 2.0
    return s / norm

def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def mix(a, b, t):
    t = t[..., None] if np.ndim(t) else t
    return np.asarray(a) * (1 - t) + np.asarray(b) * t

def grid(W, H, x0, x1, y0, y1):
    xs = x0 + (x1 - x0) * (np.arange(W) + 0.5) / W
    ys = y0 + (y1 - y0) * (np.arange(H) + 0.5) / H
    return np.meshgrid(xs, ys)   # 形状 (H, W)，第 0 行 = y0（底边）

def save(name, rgb, quality=88):
    H, W = rgb.shape[:2]
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(rgb, 0, 1)
    img = bpy.data.images.new(name, W, H, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(OUT, name + '.jpg')
    img.filepath_raw = path
    img.file_format = 'JPEG'
    try:
        img.save(filepath=path, quality=quality)
    except TypeError:
        img.save()
    print('saved', path, os.path.getsize(path))

# ---------- 面板/背板的映射：x∈[-12,44]、y∈[-20,20]（对拼：以 y=0 为中线左右镜像） ----------
TOP_W, TOP_H = 2048, 1024
X, Y = grid(TOP_W, TOP_H, -12, 44, -20, 20)
AY = np.abs(Y)

def spruce():
    w1 = fbm(X * 0.02, AY * 0.12, 3, 11)
    w2 = fbm(X * 0.25, AY * 0.9, 3, 12)
    # 年轮间距不均匀：中缝附近密、往外逐渐变疏，局部还有疏密变化
    sp = AY ** 0.9 * 6.4 + (fbm(X * 0.01, AY * 0.35, 2, 17) - 0.5) * 6
    p = sp + (w1 - 0.5) * 5.0 + (w2 - 0.5) * 0.7 + X * 0.018
    t = np.mod(p, 1.0)
    # 一圈年轮：早材往晚材逐渐变深，到晚材边缘陡然变回浅色
    late = smoothstep(0.3, 0.88, t) ** 2 * (1 - smoothstep(0.88, 0.96, t))
    strength = 0.35 + 0.65 * fbm(X * 0.04, AY * 0.5, 3, 13)
    silk = smoothstep(0.6, 0.78, fbm(X * 3.5, AY * 0.22, 3, 14)) * smoothstep(0.35, 0.7, fbm(X * 0.15, AY * 0.15, 2, 15))
    tone = 1 + (fbm(X * 0.02, AY * 0.07, 2, 16) - 0.5) * 0.14
    soft = (fbm(X * 0.015, AY * 0.6, 3, 18) - 0.5) * 0.16   # 宽一点的明暗带
    col = mix((0.94, 0.83, 0.64), (0.7, 0.49, 0.28), late * strength * 0.85) * (tone + soft)[..., None]
    col = col + silk[..., None] * 0.055
    col = col * (1 - 0.04 * np.exp(-(AY / 0.04) ** 2))[..., None]   # 对拼的中缝
    return col

def mahogany(Xc, Yc, px=None, bookmatch=True):
    A = np.abs(Yc) if bookmatch else Yc
    w1 = fbm(Xc * 0.03125, A * 0.25, 3, 21, px * 0.03125 if px else None)
    p = A * 3.2 + (w1 - 0.5) * 2.6
    t = np.mod(p, 1.0)
    lines = np.exp(-((t - 0.5) / 0.12) ** 2) * 0.32
    rib = 0.5 + 0.5 * np.sin(A * 2.3 + (fbm(Xc * 0.0625, A * 0.3, 3, 22, px * 0.0625 if px else None) - 0.5) * 6)
    pores = smoothstep(0.74, 0.92, vnoise(Xc * 3.0, A * 26, 23, int(px * 3) if px else None)) * 0.35
    tone = 1 + (fbm(Xc * 0.03125, A * 0.08, 2, 24, px * 0.03125 if px else None) - 0.5) * 0.12
    col = mix((0.45, 0.2, 0.11), (0.25, 0.1, 0.055), np.clip(lines + pores, 0, 1))
    return col * ((0.92 + 0.15 * rib) * tone)[..., None]

def flame_maple(Xc, Yc, px=None, bookmatch=True):
    A = np.abs(Yc) if bookmatch else Yc
    pp = (lambda f: px * f) if px else (lambda f: None)
    grain = np.exp(-((np.mod(A * 6 + (fbm(Xc * 0.03125, A * 0.3, 2, 31, pp(0.03125)) - 0.5) * 2, 1) - 0.5) / 0.15) ** 2) * 0.07
    k = 2.2 if not px else 2 * math.pi * round(2.2 * px / (2 * math.pi)) / px   # 无缝贴图里条纹频率按周期取整
    phase = Xc * k + (fbm(Xc * 0.0625, A * 0.15, 3, 32, pp(0.0625)) - 0.5) * 8 + (fbm(Xc * 0.25, A * 0.9, 2, 35, pp(0.25)) - 0.5) * 0.6 + A * 0.4
    flame = 0.5 + 0.5 * np.sin(phase)
    flame = smoothstep(0.1, 0.9, flame)
    present = smoothstep(0.3, 0.75, fbm(Xc * 0.375, A * 0.35, 3, 36, pp(0.375)))   # 条纹时隐时现、深浅不一
    c = smoothstep(0.2, 0.7, fbm(Xc * 0.0625, A * 0.12, 2, 33, pp(0.0625)))
    tone = 1 + (fbm(Xc * 0.03125, A * 0.06, 2, 34, pp(0.03125)) - 0.5) * 0.1
    c = c * (0.35 + 0.65 * present)
    bright = (1 + (flame - 0.5) * 0.3 * c) * tone - grain
    base = mix((0.9, 0.8, 0.62), (0.8, 0.63, 0.41), (1 - flame) * 0.4 * c)
    return base * bright[..., None]

save('spruce_top', spruce())
save('mahogany_back', mahogany(X, Y))
save('maple_top', flame_maple(X, Y))

# ---------- 侧板/琴颈用的无缝长条：u∈[0,32) 左右无缝，v∈[0,16) ----------
TW, TH = 1024, 512
U, V = grid(TW, TH, 0, 32, 0, 16)
save('mahogany_tile', mahogany(U, V, px=32, bookmatch=False))
save('maple_tile', flame_maple(U, V, px=32, bookmatch=False))

# ---------- 指板：x∈[0,46]（从上弦枕往琴身）、y∈[0,6.4]（横跨） ----------
FW, FH = 2048, 288
FX, FY = grid(FW, FH, 0, 46, 0, 6.4)

def rosewood():
    streak = fbm(FX * 0.06, FY * 1.2, 4, 41)
    p = FY * 4 + (fbm(FX * 0.05, FY * 0.6, 3, 42) - 0.5) * 3
    lines = np.exp(-((np.mod(p, 1) - 0.5) / 0.18) ** 2)
    col = mix((0.31, 0.165, 0.1), (0.12, 0.065, 0.04), np.clip(smoothstep(0.45, 0.7, streak) * 0.85 + lines * 0.25, 0, 1))
    col = mix(col, (0.45, 0.26, 0.15), smoothstep(0.62, 0.82, fbm(FX * 0.1 + 5, FY * 1.5, 3, 43)) * 0.35)
    pores = smoothstep(0.78, 0.95, vnoise(FX * 4, FY * 40, 44)) * 0.4
    return col * (1 - pores)[..., None]

def ebony():
    s = fbm(FX * 0.05, FY * 1.0, 4, 51)
    col = mix((0.075, 0.058, 0.052), (0.15, 0.11, 0.09), smoothstep(0.6, 0.85, s) * 0.6)
    pores = smoothstep(0.8, 0.96, vnoise(FX * 5, FY * 45, 52)) * 0.3
    return col * (1 - pores)[..., None]

def maple_fb():
    p = FY * 6 + (fbm(FX * 0.05, FY * 0.5, 3, 61) - 0.5) * 2
    lines = np.exp(-((np.mod(p, 1) - 0.6) / 0.1) ** 2) * 0.12
    mineral = smoothstep(0.72, 0.9, fbm(FX * 0.15, FY * 2.5, 3, 62)) * 0.18
    col = mix((0.9, 0.79, 0.58), (0.55, 0.42, 0.28), np.clip(lines + mineral, 0, 1))
    return col

save('rosewood_fb', rosewood())
save('ebony_fb', ebony())
save('maple_fb', maple_fb())

# ---------- 玳瑁（护板）：14×14 厘米 ----------
PX_, PY_ = grid(512, 512, 0, 14, 0, 14)
warp = fbm(PX_ * 0.3, PY_ * 0.3, 3, 71)
f = fbm(PX_ * 0.45 + warp * 2.5, PY_ * 0.3 + warp * 1.5, 5, 72)
col = mix((0.07, 0.025, 0.01), (0.33, 0.11, 0.035), smoothstep(0.4, 0.55, f))
col = mix(col, (0.72, 0.4, 0.12), smoothstep(0.58, 0.7, f))
save('tortoise', col)

# ---------- 鲍鱼贝（音孔圈、包边）：左右无缝 ----------
AU, AV = grid(1024, 128, 0, 32, 0, 4)
h = fbm(AU * 0.5, AV * 0.8, 4, 81, px=16)
h2 = fbm(AU * 1.5 + 3, AV * 2.0, 3, 82, px=48)
pal = np.array([(0.12, 0.55, 0.52), (0.16, 0.32, 0.72), (0.48, 0.28, 0.62), (0.24, 0.62, 0.32), (0.72, 0.45, 0.6), (0.12, 0.55, 0.52)])
k = np.clip(h * 1.3 - 0.15, 0, 0.999) * (len(pal) - 1)
i0 = np.floor(k).astype(int); fr = (k - i0)[..., None]
col = pal[i0] * (1 - fr) + pal[i0 + 1] * fr
ridge = (1 - np.abs(2 * h2 - 1)) ** 7
col = col * (0.75 + 0.5 * h2[..., None]) + ridge[..., None] * 0.55
save('abalone', col)
