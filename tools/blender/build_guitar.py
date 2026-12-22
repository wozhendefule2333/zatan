# 用 Blender 生成吉他的静态部件（琴身、琴颈、琴头、琴桥、弦钮、音孔圈、护板）和木纹贴图。
# 运行：blender -b --factory-startup -P tools/blender/build_guitar.py -- public/models/guitar <琴型>
#   琴型：acoustic（民谣）/ cutaway（缺角）/ electric（电吉他），每种输出 guitar_<琴型>.glb
# 坐标和网页里完全一致（单位厘米）：x 沿琴颈（琴头在 -x），1 弦在 +y，面板朝 +z，面板表面 z=0。
# 导出时不做 Y-up 转换（export_yup=False），网页直接按原坐标用。
# 指板、品丝、琴弦、上弦枕留在网页里生成（它们要和手的位置精确对应）。
import bpy, bmesh, math, os, sys, json
import numpy as np
from mathutils import Vector, Matrix

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = ARGS[0] if ARGS else 'public/models/guitar'
SHAPE = ARGS[1] if len(ARGS) > 1 else 'acoustic'   # acoustic / cutaway / electric
os.makedirs(OUT, exist_ok=True)

# ---------- 和网页一致的尺寸 ----------
SCALE = 64.8
NUT_X = -44.8
BRIDGE_X = NUT_X + SCALE
HOLE_X, HOLE_R = 4.5, 4.2
HEAD_O = Vector((NUT_X - 0.45, 0, 1.0 - 0.2))  # 琴头局部坐标原点（和网页里的 head 组一致）
HEAD_ROT = -0.22  # 绕 y 轴
POSTS = {4: (-4, -1.6), 5: (-9, -1.9), 6: (-14, -2.2), 3: (-4, 1.6), 2: (-9, 1.9), 1: (-14, 2.2)}

def lerp(a, b, t): return a + (b - a) * t
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def smooth(a, b, x):
    t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)
def spread(x): return lerp(3.6, 5.4, (x - NUT_X) / SCALE)
def string_y(s, x): return spread(x) * (3.5 - s) / 5
def body_depth(x):
    if SHAPE in ('acoustic', 'cutaway'): return lerp(8.6, 10.0, clamp((x + 9.5) / 51))
    return 4.4
def neck_w(x): return lerp(2.2, 2.75, (x - (NUT_X - 0.5)) / (-9 - NUT_X + 1))

# ---------- 清空场景 ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- 小工具 ----------
def catmull_closed(pts, per=24):
    n = len(pts); out = []
    for i in range(n):
        p0, p1, p2, p3 = (Vector(pts[(i + k) % n]) for k in (-1, 0, 1, 2))
        for j in range(per):
            t = j / per; t2 = t * t; t3 = t2 * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    return out

def resample(poly, n):
    """闭合折线按弧长均匀取 n 个点"""
    pts = poly + [poly[0]]
    L = [0.0]
    for a, b in zip(pts, pts[1:]): L.append(L[-1] + (b - a).length)
    tot = L[-1]; out = []; k = 0
    for i in range(n):
        d = tot * i / n
        while L[k + 1] < d: k += 1
        t = (d - L[k]) / max(1e-9, L[k + 1] - L[k])
        out.append(pts[k].lerp(pts[k + 1], t))
    return out, tot

def ring_normals(pts):
    """闭合多边形每点的朝外法线（xy 平面）"""
    n = len(pts)
    area = sum(pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y for i in range(n))
    sgn = 1 if area < 0 else -1  # 顺时针时 (-dy, dx) 朝外
    out = []
    for i in range(n):
        a, b = pts[i - 1], pts[(i + 1) % n]
        d = (b - a).normalized()
        out.append(Vector((-d.y, d.x)) * sgn)
    return out

def make_obj(name, verts, faces, uvs=None, smooth=True, uv2=None, parent=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    if uvs is not None:
        lay = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                lay.data[li].uv = uvs[vi]
    for p in me.polygons: p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    if parent: ob.parent = parent
    return ob

def curve_obj(name, splines, extrude=0.0, bevel=0.0, bevel_res=3, z=0.0, parent=None):
    """2D 曲线（第一条是外轮廓，后面的是洞）→ 带厚度、圆角的网格"""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    cu.extrude = extrude
    cu.bevel_depth = bevel
    cu.bevel_resolution = bevel_res
    for pts in splines:
        sp = cu.splines.new('POLY')
        sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts): sp.points[i].co = (p[0], p[1], 0, 1)
        sp.use_cyclic_u = True
    tmp = bpy.data.objects.new(name + '_c', cu)
    scene.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp)
    me.name = name
    ob = bpy.data.objects.new(name, me)
    ob.location.z = z
    scene.collection.objects.link(ob)
    if parent: ob.parent = parent
    return ob

def set_sharp(ob, deg=40):
    try:
        ob.data.set_sharp_from_angle(angle=math.radians(deg))
    except Exception:
        for p in ob.data.polygons: p.use_smooth = True

def circle(cx, cy, r, n=64, rev=False):
    pts = [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
    return pts[::-1] if rev else pts

def add_prim(kind, name, parent=None, **kw):
    """用 bmesh 生成基本体，返回 bmesh；最后统一 merge 成一个对象"""
    bm = bmesh.new()
    if kind == 'cyl':
        bmesh.ops.create_cone(bm, cap_ends=True, segments=kw.get('seg', 24), radius1=kw['r'], radius2=kw.get('r2', kw['r']), depth=kw['h'])
    elif kind == 'sphere':
        bmesh.ops.create_uvsphere(bm, u_segments=kw.get('seg', 24), v_segments=kw.get('vseg', 14), radius=kw['r'])
    elif kind == 'box':
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=kw['size'], verts=bm.verts)
    return bm

class Builder:
    """把很多小零件合成一个网格对象（同一种材质）"""
    def __init__(self, name):
        self.name = name; self.bm = bmesh.new()
    def add(self, bm, mat=Matrix.Identity(4), bevel=0.0, seg=2):
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
        bmesh.ops.transform(bm, matrix=mat, verts=bm.verts)
        me = bpy.data.meshes.new('tmp'); bm.to_mesh(me); bm.free()
        self.bm.from_mesh(me); bpy.data.meshes.remove(me)
    def done(self, smooth=True, sharp=None, parent=None):
        me = bpy.data.meshes.new(self.name); self.bm.to_mesh(me); self.bm.free()
        for p in me.polygons: p.use_smooth = smooth
        ob = bpy.data.objects.new(self.name, me); scene.collection.objects.link(ob)
        if parent: ob.parent = parent
        if sharp: set_sharp(ob, sharp)
        return ob

def M(loc=(0, 0, 0), rot=None, scale=None):
    m = Matrix.Translation(Vector(loc))
    if rot: m = m @ rot
    if scale: m = m @ Matrix.Diagonal(Vector((*scale, 1)))
    return m
RX = lambda a: Matrix.Rotation(a, 4, 'X')
RY = lambda a: Matrix.Rotation(a, 4, 'Y')
RZ = lambda a: Matrix.Rotation(a, 4, 'Z')

# ============================================================
# 琴身：按琴型分别生成
#   acoustic  民谣（全角）      cutaway  缺角民谣（高音侧上琴箱挖掉一块，方便按高把位）
#   electric  电吉他（实心琴身、六连一侧的琴头、边缘灯带）
# ============================================================
def fillet_poly(pts, r, n=5):
    """多边形每个角倒成小圆角（二次贝塞尔）"""
    out = []
    m = len(pts)
    for i in range(m):
        p0, p1, p2 = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % m])
        a, b = p0 - p1, p2 - p1
        rr = min(r, a.length * 0.45, b.length * 0.45)
        s, e = p1 + a.normalized() * rr, p1 + b.normalized() * rr
        for k in range(n + 1):
            t = k / n
            out.append((1 - t) ** 2 * s + 2 * (1 - t) * t * p1 + t * t * e)
    return out

TOP = [(-9.5, 0), (-9, 5.5), (-6.5, 10.5), (-1, 13.6), (5, 13.8), (10, 12.3), (13.5, 12), (18, 14.5), (25, 18.6), (32, 19), (38, 15.5), (40.8, 8.5), (41.5, 0)]
BASS = [(x, -y) for (x, y) in reversed(TOP[1:-1])]
HOLES = []   # 琴身上的镂空（目前没有琴型用到）
if SHAPE == 'acoustic':
    outline, PERIM = resample(catmull_closed(TOP + BASS, 32), 320)
elif SHAPE == 'cutaway':
    # 威尼斯式圆角缺角：从琴颈根部顺着琴颈往琴身走，再兜出一个朝琴颈方向的圆角尖
    treble = [(-9.5, 0), (-9.4, 2.7), (-7.6, 3.4), (-4.2, 4.1), (-1.2, 5.6), (0.3, 8.0), (-0.6, 10.6), (-2.4, 12.1), (-3.5, 13.0),
              (-2.6, 13.8), (0.4, 14.1), (5, 13.8), (10, 12.3), (13.5, 12), (18, 14.5), (25, 18.6), (32, 19), (38, 15.5), (40.8, 8.5), (41.5, 0)]
    outline, PERIM = resample(catmull_closed(treble + BASS, 24), 360)
elif SHAPE == 'electric':
    # 常见的偏置双缺角电吉他：低音侧琴角更长，两只角圆润，腰线和下琴箱都是顺滑的弧
    E = [(-1.6, 3.0), (0.6, 4.2), (1.3, 6.0), (0.4, 7.9), (-1.6, 9.4), (-3.3, 10.6), (-3.6, 11.9), (-2.2, 13.0), (0.8, 13.6),
         (5.0, 13.6), (9.5, 13.0), (13.5, 13.1), (18.5, 14.6), (24.0, 16.0), (29.5, 15.6), (34.0, 13.0), (37.6, 8.6), (39.4, 3.2),
         (39.4, -3.2), (37.6, -8.8), (34.0, -13.2), (29.5, -15.8), (24.0, -16.2), (18.5, -14.8), (13.5, -13.4), (9.5, -13.4),
         (5.0, -14.5), (0.5, -15.0), (-4.0, -14.2), (-7.6, -12.6), (-9.4, -11.0), (-9.0, -9.6), (-6.6, -8.6), (-3.2, -7.6),
         (-0.4, -6.4), (1.1, -4.8), (0.4, -3.6), (-1.6, -3.0)]
    outline, PERIM = resample(catmull_closed(E, 20), 420)
ACOUSTIC = SHAPE in ('acoustic', 'cutaway')

NRM = ring_normals(outline)
N = len(outline)
arc = [0.0]
for i in range(1, N): arc.append(arc[-1] + (outline[i] - outline[i - 1]).length)

def offset_ring(off):
    return [p + n * off for p, n in zip(outline, NRM)]

def half_range_at(x):
    """琴身在 x 处的 y 范围"""
    ys = []
    for i in range(N):
        a, b = outline[i], outline[(i + 1) % N]
        if (a.x - x) * (b.x - x) <= 0 and a.x != b.x:
            ys.append(lerp(a.y, b.y, (x - a.x) / (b.x - a.x)))
    # 取包住 y=0 的那一段（缺角琴在缺角处会多穿过几次轮廓，不能直接取最小最大）
    lo = [y for y in ys if y < 0]; hi = [y for y in ys if y > 0]
    return (max(lo) if lo else 0, min(hi) if hi else 0)

def sweep(name, ring, nrm, profile, uv='arc', D=None):
    """沿闭合折线扫一条截面 profile：[(沿法线外移, z)]。nrm 指向"离开材料"的方向。
    uv='arc'：u 沿周长、v 沿截面；uv='xy'：琴身坐标（网页里按面板贴图映射）"""
    n = len(ring)
    L = [0.0]
    for i in range(1, n): L.append(L[-1] + (ring[i] - ring[i - 1]).length)
    plen = [0.0]
    for a, b in zip(profile, profile[1:]): plen.append(plen[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    K = len(profile)
    verts, faces, uvs = [], [], []
    for i in range(n):
        p, q = ring[i], nrm[i]
        for k, (o, z) in enumerate(profile):
            zz = z(p.x) if callable(z) else z
            v = (p.x + q.x * o, p.y + q.y * o, zz)
            verts.append(v)
            uvs.append((L[i], plen[k]) if uv == 'arc' else (v[0], v[1]))
    for i in range(n):
        i2 = (i + 1) % n
        for k in range(K - 1):
            faces.append((i * K + k, i2 * K + k, i2 * K + k + 1, i * K + k + 1))
    # 朝向检查：截面中间那个面的法线应当朝"离开材料"的方向
    k = (K - 1) // 2
    a, b, c = (Vector(verts[j]) for j in faces[k][:3])
    fn = (b - a).cross(c - a)
    if fn.x * nrm[0].x + fn.y * nrm[0].y + (0 if abs(fn.z) < 1e-9 else 0) < 0 or (abs(fn.x * nrm[0].x + fn.y * nrm[0].y) < 1e-9 and fn.z < 0):
        faces = [f[::-1] for f in faces]
    return make_obj(name, verts, faces, uvs)

def hole_normals(h):
    """镂空边缘的法线：指向洞里（离开材料）"""
    return [-v for v in ring_normals(h)]

if ACOUSTIC:
    BIND_W = 0.26   # 包边在面板上露出的宽度
    BIND_H = 0.62   # 包边在侧面的高度

    def edge_strip(name, profile, top=True):
        """沿琴身轮廓扫一条截面（profile：[(外移, 高度)]，高度相对面板/背板）"""
        verts, faces, uvs = [], [], []
        K = len(profile)
        plen = [0.0]
        for a, b in zip(profile, profile[1:]): plen.append(plen[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
        for i in range(N):
            p, n = outline[i], NRM[i]
            D = body_depth(p.x)
            for k, (o, h) in enumerate(profile):
                z = h if top else -D - h
                verts.append((p.x + n.x * o, p.y + n.y * o, z))
                uvs.append((arc[i], plen[k]))
        for i in range(N):
            i2 = (i + 1) % N
            for k in range(K - 1):
                a, b, c, d = i * K + k, i2 * K + k, i2 * K + k + 1, i * K + k + 1
                faces.append((a, b, c, d) if top else (a, d, c, b))
        return make_obj(name, verts, faces, uvs)

    # 包边：面板一侧露出 BIND_W，侧面露出 BIND_H，外角是小圆角
    r = 0.09
    corner = [(-r + r * math.sin(a), -r + r * math.cos(a)) for a in [i * math.pi / 2 / 6 for i in range(7)]]
    bind_prof = [(-BIND_W, 0.0)] + corner + [(0.0, -BIND_H)]
    edge_strip('BindingTop', bind_prof, top=True)
    edge_strip('BindingBack', bind_prof, top=False)

    # 嵌线（面板上包边内侧的一圈细线，花纹由网页的贴图决定）
    PURF_W = 0.2
    edge_strip('Purfling', [(-BIND_W - PURF_W, 0.0015), (-BIND_W + 0.01, 0.0015)], top=True)

    # 侧板：包边下沿到背板包边上沿
    ROWS = 8
    verts, faces, uvs = [], [], []
    for i in range(N):
        p = outline[i]; D = body_depth(p.x)
        for j in range(ROWS + 1):
            z = lerp(-BIND_H + 0.02, -D + BIND_H - 0.02, j / ROWS)
            verts.append((p.x, p.y, z)); uvs.append((arc[i], -z))
    for i in range(N):
        i2 = (i + 1) % N
        for j in range(ROWS):
            a, b, c, d = i * (ROWS + 1) + j, i2 * (ROWS + 1) + j, i2 * (ROWS + 1) + j + 1, i * (ROWS + 1) + j + 1
            faces.append((a, b, c, d))
    make_obj('Sides', verts, faces, uvs)

    # 面板：带音孔的平板（厚 0.3），外缘伸进包边下面一点
    inner = offset_ring(-BIND_W + 0.03)
    top_ob = curve_obj('Top', [[(p.x, p.y) for p in inner], circle(HOLE_X, 0, HOLE_R, 96, rev=True)], extrude=0.15, z=-0.152)
    me = top_ob.data
    lay = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            lay.data[li].uv = (v.x, v.y)
    for p in me.polygons: p.use_smooth = False

    # 背板：从琴身中心往外一圈圈放大轮廓，中间微微拱起
    def radial_plate(name, ring, zf, facing_down, center=(16.0, 0.0), K=12):
        c = Vector(center)
        verts = [(c.x, c.y, zf(c.x, c.y, 0.0))]
        for k in range(1, K + 1):
            s = k / K
            for p in ring:
                q = c.lerp(p, s)
                verts.append((q.x, q.y, zf(q.x, q.y, s)))
        faces = []
        n = len(ring)
        for i in range(n):
            i2 = (i + 1) % n
            f = (0, 1 + i, 1 + i2)
            faces.append(f[::-1] if not facing_down else f)
        for k in range(K - 1):
            b0, b1 = 1 + k * n, 1 + (k + 1) * n
            for i in range(n):
                i2 = (i + 1) % n
                f = (b0 + i, b0 + i2, b1 + i2, b1 + i)
                faces.append(f if not facing_down else f[::-1])
        uvs = [(v[0], v[1]) for v in verts]
        return make_obj(name, verts, faces, uvs)

    back_ring = offset_ring(-BIND_W + 0.03)
    radial_plate('Back', back_ring, lambda x, y, s: -body_depth(x) + 0.002 - 0.42 * (1 - s * s), facing_down=True)

    # 内腔：从音孔里能看到的背板内侧、侧板内侧、几根音梁和一张标签
    in_ring = offset_ring(-0.3)
    radial_plate('Interior', in_ring, lambda x, y, s: -body_depth(x) + 0.3 - 0.42 * (1 - s * s), facing_down=False)
    verts, faces = [], []
    for i in range(N):
        p = in_ring[i]; D = body_depth(outline[i].x)
        for j in range(3):
            verts.append((p.x, p.y, lerp(-0.3, -D + 0.3, j / 2)))
    for i in range(N):
        i2 = (i + 1) % N
        for j in range(2):
            a, b, c, d = i * 3 + j, i2 * 3 + j, i2 * 3 + j + 1, i * 3 + j + 1
            faces.append((a, d, c, b))
    make_obj('InteriorSides', verts, faces, [(v[0], v[2]) for v in verts])

    braces = Builder('Braces')
    for bx in (-3.0, 12.0, 27.0):   # 背板上的横向音梁
        y0, y1 = half_range_at(bx)
        y0, y1 = y0 + 0.5, y1 - 0.5
        z = -body_depth(bx) + 0.3 - 0.42 * 0.7 + 0.32
        braces.add(add_prim('box', 'b', size=(0.55, y1 - y0, 0.7)), M((bx, (y0 + y1) / 2, z)), bevel=0.15)
    for sx in (-1, 1):              # 面板下的 X 形音梁（从音孔斜着能看到一截）
        bm = add_prim('box', 'x', size=(30, 0.6, 1.0))
        braces.add(bm, M((21, 0, -0.8), RZ(sx * 0.42)), bevel=0.2)
    y0, y1 = half_range_at(-2.2)
    braces.add(add_prim('box', 't', size=(0.6, y1 - y0 - 1.0, 0.9)), M((-2.2, (y0 + y1) / 2, -0.75)), bevel=0.2)
    braces.done(smooth=True, sharp=35)

    lab = make_obj('Label', [(13.5, -2.2, 0), (19.5, -2.2, 0), (19.5, 2.2, 0), (13.5, 2.2, 0)], [(0, 1, 2, 3)],
                   [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=False)
    for v in lab.data.vertices: v.co.z = -body_depth(v.co.x) + 0.3 - 0.42 + 0.025

    # 音孔装饰圈：平环，UV u 绕一圈（0..1）、v 从内到外（0..1），花纹由网页贴图决定
    R0, R1, SEG = HOLE_R + 0.32, HOLE_R + 1.08, 256
    verts, faces, uvs = [], [], []
    for i in range(SEG + 1):
        a = 2 * math.pi * i / SEG
        for j, rr in enumerate((R0, (R0 + R1) / 2, R1)):
            verts.append((HOLE_X + rr * math.cos(a), rr * math.sin(a), 0.0008)); uvs.append((i / SEG, j / 2))
    for i in range(SEG):
        for j in range(2):
            a, b, c, d = i * 3 + j, (i + 1) * 3 + j, (i + 1) * 3 + j + 1, i * 3 + j + 1
            faces.append((a, d, c, b))
    make_obj('Rosette', verts, faces, uvs, smooth=False)

    # 护板（高音弦一侧，水滴形，带极细的倒角）
    def quad(p0, p1, p2, n=16):
        return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in [i / n for i in range(n)]]
    H = HOLE_X
    pg = quad((H + 2, HOLE_R + 1.45), (H + 4.6, HOLE_R + 0.45), (H + 5.7, 2.1)) + quad((H + 5.7, 2.1), (H + 12.3, 3.9), (H + 11.8, 9.7)) + quad((H + 11.8, 9.7), (H + 8.1, 12.8), (H + 2, HOLE_R + 1.45))
    pgo = curve_obj('Pickguard', [pg], extrude=0.012, bevel=0.012, bevel_res=2, z=0.016)
    for p in pgo.data.polygons: p.use_smooth = False

    # 琴桥（肚形琴桥 + 斜放的骨质下弦枕 + 6 个弦钉）
    br_half = [(18.95, 0), (18.95, 5.6), (19.2, 7.25), (19.8, 7.7), (20.8, 7.6), (21.6, 6.5), (22.5, 5.2), (23.15, 3.0), (23.35, 0)]
    br_ctrl = br_half + [(x, -y) for (x, y) in reversed(br_half[1:-1])]
    br_pts = [(p.x, p.y) for p in resample(catmull_closed(br_ctrl, 12), 140)[0]]
    bridge = curve_obj('Bridge', [br_pts], extrude=0.36, bevel=0.1, bevel_res=3, z=0.0)
    for v in bridge.data.vertices:
        v.co.z += 0.36   # 底面略微压进面板
        k = smooth(4.6, 7.8, abs(v.co.y))   # 两翼往外逐渐变薄
        if v.co.z > 0.2: v.co.z = lerp(v.co.z, 0.2 + (v.co.z - 0.2) * 0.45, k)
    set_sharp(bridge, 50)

    saddle = Builder('Saddle')
    saddle.add(add_prim('box', 's', size=(0.3, 7.6, 1.0)), M((BRIDGE_X, 0, 0.97), RZ(-0.045)), bevel=0.12, seg=3)
    saddle.done(smooth=True, sharp=50)

    pins = Builder('BridgePins')
    dots = Builder('PinDots')
    for s in range(1, 7):
        y = string_y(s, BRIDGE_X) * 1.02
        x = BRIDGE_X + 2.0 + 0.04 * (s - 3.5)
        pins.add(add_prim('cyl', 'c', r=0.3, h=0.16, seg=20), M((x, y, 0.79)))
        pins.add(add_prim('sphere', 'h', r=0.3, seg=20, vseg=10), M((x, y, 0.86), scale=(1, 1, 0.5)))
        dots.add(add_prim('cyl', 'd', r=0.1, h=0.02, seg=16), M((x, y, 1.008)))
    pins.done(); dots.done(smooth=False)

    # 尾钉
    endpin = Builder('EndPin')
    xe = max(p.x for p in outline)
    endpin.add(add_prim('cyl', 'a', r=0.55, h=0.16, seg=28), M((xe + 0.05, 0, -body_depth(xe) / 2), RY(math.pi / 2)))
    endpin.add(add_prim('sphere', 'b', r=0.42, seg=20), M((xe + 0.22, 0, -body_depth(xe) / 2), scale=(0.7, 1, 1)))
    endpin.done()
else:
    # ---------- 实心琴身：面板 / 圆角边 / 侧面 / 圆角边 / 背板，镂空一圈同样处理 ----------
    D = body_depth(0)
    RE = 1.0      # 边缘倒圆半径：大圆角看起来更流线
    q = 7
    top_round = [(-RE + RE * math.sin(a), -RE + RE * math.cos(a)) for a in [i * math.pi / 2 / q for i in range(q + 1)]]
    side_prof = [(0.0, lerp(-RE, -D + RE, j / 6)) for j in range(7)]
    back_round = [(-RE + RE * math.cos(a), -D + RE - RE * math.sin(a)) for a in [i * math.pi / 2 / q for i in range(q + 1)]]
    rings = [(outline, NRM)] + [(h, hole_normals(h)) for h in HOLES]
    for idx, (ring, nrm) in enumerate(rings):
        sfx = '' if idx == 0 else 'Hole'
        sweep('TopEdge' + sfx, ring, nrm, top_round, uv='xy')
        sweep('Sides' + sfx, ring, nrm, side_prof)
        sweep('BackEdge' + sfx, ring, nrm, back_round, uv='xy')
    flat = lambda ring, nrm, off: [(p.x + n.x * off, p.y + n.y * off) for p, n in zip(ring, nrm)]
    top_splines = [flat(outline, NRM, -RE)] + [flat(h, hole_normals(h), -RE)[::-1] for h in HOLES]
    top_ob = curve_obj('Top', top_splines, extrude=0.05, z=-0.05)
    back_ob = curve_obj('Back', top_splines, extrude=0.05, z=-D + 0.05)
    for ob in (top_ob, back_ob):
        for p in ob.data.polygons: p.use_smooth = False
        lay = ob.data.uv_layers.new(name='UVMap')
        for poly in ob.data.polygons:
            for li in poly.loop_indices:
                v = ob.data.vertices[ob.data.loops[li].vertex_index].co
                lay.data[li].uv = (v.x, v.y)

    hw = Builder('Hardware')         # 金属件：琴桥、开关、背板、背带扣、输出插孔
    knobs = Builder('Knobs')         # 旋钮（材质跟着外观走）
    covers = Builder('Pickups')      # 拾音器外壳
    poles = Builder('PickupPoles')   # 磁极
    pring = Builder('PickupRings')   # 拾音器框
    glow = Builder('Glow')           # 灯带（只有未来琴）

    # 琴桥：底板 + 后挡 + 两侧挡 + 6 个独立琴码（顶面高度和民谣的下弦枕一样）
    hw.add(add_prim('box', 'bp', size=(5.0, 9.2, 0.22)), M((21.1, 0, 0.11)), bevel=0.08)
    hw.add(add_prim('box', 'bw', size=(1.2, 9.2, 1.0)), M((23.0, 0, 0.5)), bevel=0.15, seg=3)
    for sy in (-1, 1):
        hw.add(add_prim('box', 'sw', size=(3.6, 0.25, 0.85)), M((21.0, sy * 4.48, 0.42)), bevel=0.08)
    for s in range(1, 7):
        y = string_y(s, BRIDGE_X)
        h = 1.47 - 0.22
        hw.add(add_prim('box', 'sd', size=(1.5, 0.82, h)), M((BRIDGE_X + 0.35, y, 0.22 + h / 2)), bevel=0.14, seg=3)
        hw.add(add_prim('cyl', 'sc', r=0.09, h=1.6, seg=10), M((BRIDGE_X + 1.6, y, 0.55), RY(math.pi / 2)))

    if SHAPE == 'electric':
        for px in (3.4, 16.2):
            pring.add(add_prim('box', 'r', size=(4.9, 8.6, 0.3)), M((px, 0, 0.15)), bevel=0.14, seg=3)
            covers.add(add_prim('box', 'c', size=(3.8, 7.0, 0.62)), M((px, 0, 0.56)), bevel=0.2, seg=3)
            for row in (-0.92, 0.92):
                for s in range(1, 7):
                    poles.add(add_prim('cyl', 'p', r=0.17, h=0.05, seg=12), M((px + row, string_y(s, px), 0.88)))
        for kx, ky in ((24.0, 8.6), (28.2, 9.8), (25.6, 12.2), (29.8, 13.0)):
            knobs.add(add_prim('cyl', 'k', r=0.95, r2=0.82, h=1.25, seg=24), M((kx, ky, 0.72)), bevel=0.12, seg=2)
            knobs.add(add_prim('cyl', 'ks', r=1.08, h=0.18, seg=24), M((kx, ky, 0.09)), bevel=0.05)
        # 三段拨档开关：在高音侧上琴箱
        hw.add(add_prim('cyl', 'sr', r=0.62, h=0.16, seg=20), M((6.5, 10.4, 0.08)), bevel=0.05)
        hw.add(add_prim('cyl', 'sl', r=0.09, h=1.7, seg=10), M((6.3, 10.4, 0.85), RY(-0.22)))
        knobs.add(add_prim('sphere', 'st', r=0.3, seg=14, vseg=8), M((6.1, 10.4, 1.68), scale=(1, 1, 1.3)))
        # 背面的琴颈固定板 + 4 颗螺丝
        plate = fillet_poly([(-3.4, -2.6), (2.0, -2.6), (2.0, 2.6), (-3.4, 2.6)], 0.8)
        npl = curve_obj('NeckPlate', [[(p.x, p.y) for p in plate]], extrude=0.04, bevel=0.02, bevel_res=2, z=-D - 0.03)
        for sx in (-2.5, 1.1):
            for sy in (-1.7, 1.7):
                hw.add(add_prim('sphere', 'sc', r=0.25, seg=12, vseg=6), M((sx, sy, -D - 0.09), scale=(1, 1, 0.4)))
        # 边缘灯带：面板上沿轮廓内侧一圈 + 侧面中线一圈（网页里很淡，配合泛光）
        line = [(-0.1, 0.006), (0.1, 0.006)]
        sweep('GlowTop', [p + n * (-RE - 0.6) for p, n in zip(outline, NRM)], NRM, line, uv='xy')
        sweep('GlowSide', outline, NRM, [(0.012, -D / 2 + 0.08), (0.012, -D / 2 - 0.08)])
    # 背带扣：琴尾一个，低音侧琴角上一个；输出插孔在琴尾高音侧
    xe = max(p.x for p in outline)
    hw.add(add_prim('cyl', 'sb', r=0.5, h=0.5, seg=16), M((xe + 0.2, 0, -D / 2), RY(math.pi / 2)), bevel=0.1)
    tip = min(outline, key=lambda p: p.x)
    hw.add(add_prim('cyl', 'sb2', r=0.5, h=0.5, seg=16), M((tip.x - 0.2, tip.y, -D / 2), RY(math.pi / 2)), bevel=0.1)
    j = min(range(N), key=lambda i: (outline[i] - Vector((31.0, 14.5))).length)
    jp, jn = outline[j], NRM[j]
    ang = math.atan2(jn.y, jn.x)
    hw.add(add_prim('cyl', 'jp', r=1.0, h=0.12, seg=24), M((jp.x + jn.x * 0.05, jp.y + jn.y * 0.05, -D / 2), RZ(ang) @ RY(math.pi / 2)), bevel=0.04)
    hw.add(add_prim('cyl', 'jc', r=0.45, h=0.3, seg=16), M((jp.x + jn.x * 0.2, jp.y + jn.y * 0.2, -D / 2), RZ(ang) @ RY(math.pi / 2)))

    for b in (hw, knobs, covers, poles, pring, glow):
        if len(b.bm.verts): b.done(sharp=55)
        else: b.bm.free()

# ============================================================
# 琴颈：C 形截面，琴跟长到背板，琴头那端带一点加厚（volute）
# 民谣琴跟在第 14 品附近开始变深；电吉他的琴颈一直到琴身里面才变深（螺丝固定的琴颈槽）
# ============================================================
if ACOUSTIC: HEEL_A, HEEL_B, NECK_END = -15.5, -10.0, -8.9
else: HEEL_A, HEEL_B, NECK_END = -6.0, -2.4, 0.0

def neck_profile(x):
    """返回闭合截面上的点 (y, z) 列表：先是背面的弧，再沿顶面回来"""
    W = neck_w(min(x, -9.0))
    zt = 0.06
    depth = 0.85 * W
    n_exp = 2.0
    wb = 1.0
    if x > HEEL_A:   # 琴跟：越靠近琴身越深，截面越方
        t = smooth(HEEL_A, HEEL_B, x)
        depth = lerp(depth, body_depth(-9.5) + zt - 0.05, t)
        n_exp = lerp(2.0, 2.7, t)
        wb = lerp(1.0, 0.72 if ACOUSTIC else 0.95, t)
    if x < NUT_X + 0.5:   # 过了上弦枕：先略微鼓起一点（volute），再收进琴头里
        bump = 0.22 * math.exp(-((x - (NUT_X - 0.7)) / 0.55) ** 2)
        depth = lerp(0.95, depth + bump, smooth(NUT_X - 1.8, NUT_X - 0.5, x))
    pts = []
    M_ = 40
    for i in range(M_ + 1):
        a = math.pi * i / M_
        c, s = math.cos(a), math.sin(a)
        e = 2.0 / n_exp
        y = W * math.copysign(abs(c) ** e, c)
        z = zt - depth * (abs(s) ** e)
        y *= lerp(1.0, wb, abs(s) ** 2)
        pts.append((y, z))
    for i in range(1, 6):
        pts.append((lerp(-W, W, i / 6), zt))
    return pts

xs = [NUT_X - 1.8 + i * 0.3 for i in range(7)] + [NUT_X + 0.4 + i * 0.9 for i in range(int((HEEL_A - NUT_X) / 0.9))] + \
     [HEEL_A + i * 0.35 for i in range(int((NECK_END - HEEL_A) / 0.35) + 2)]
xs = sorted(set(round(x, 3) for x in xs if x <= NECK_END))
verts, faces, uvs = [], [], []
P = None
for xi, x in enumerate(xs):
    prof = neck_profile(x)
    P = len(prof)
    L = 0.0
    for k, (y, z) in enumerate(prof):
        if k: L += math.hypot(y - prof[k - 1][0], z - prof[k - 1][1])
        verts.append((x, y, z)); uvs.append((x, L))
for xi in range(len(xs) - 1):
    for k in range(P):
        k2 = (k + 1) % P
        a, b, c, d = xi * P + k, xi * P + k2, (xi + 1) * P + k2, (xi + 1) * P + k
        faces.append((a, d, c, b))
neck = make_obj('Neck', verts, faces, uvs)
if ACOUSTIC:
    # 琴跟底部的跟帽
    zb = min(z for (_, z) in neck_profile(-9.6))
    cap = Builder('HeelCap')
    cap.add(add_prim('box', 'c', size=(1.5, 0.9, 0.12)), M((-9.95, 0, zb + 0.05)), bevel=0.04)
    cap.done(smooth=False)

# ============================================================
# 琴头（局部坐标，挂在 Head 空物体下，和网页的 head 组同样的位置和倾角）
# ============================================================
if SHAPE == 'electric':
    # 电吉他琴头：平的、几乎不后倾，六个弦钮排成一排在低音弦一侧，琴头往高音弦一侧展开
    HEAD_O = Vector((NUT_X - 0.45, 0, 0.72))
    HEAD_ROT = -0.06
    POSTS = {s: (-3.4 - (6 - s) * 2.55, -1.05 + (6 - s) * 0.1) for s in range(1, 7)}
head = bpy.data.objects.new('Head', None)
scene.collection.objects.link(head)
head.location = HEAD_O
head.rotation_euler = (0, HEAD_ROT, 0)

if SHAPE == 'electric':
    h_ctrl = [(0.7, 2.3), (-1.8, 2.45), (-5.0, 3.0), (-8.5, 3.7), (-12.0, 4.45), (-15.2, 5.0), (-17.6, 5.0), (-19.2, 4.2), (-19.8, 2.8),
              (-19.6, 1.2), (-18.9, -0.2), (-17.6, -1.1), (-14.0, -1.75), (-8.0, -2.05), (-3.0, -2.25), (0.7, -2.3)]
else:
    hh = [(0.7, 2.45), (-2.5, 2.52), (-7, 2.95), (-12, 3.45), (-16.4, 3.85), (-18.4, 3.72), (-19.25, 2.85), (-19.35, 1.55), (-19.0, 0.55)]
    h_ctrl = hh + [(-18.72, 0)] + [(x, -y) for (x, y) in reversed(hh)]
head_pts = [(p.x, p.y) for p in resample(catmull_closed(h_ctrl, 14), 220)[0]]
HEAD_T = 1.75 if ACOUSTIC else 1.45
hp = curve_obj('Headstock', [head_pts], extrude=HEAD_T / 2 - 0.12, bevel=0.12, bevel_res=3, z=0.1 - HEAD_T / 2, parent=head)
me = hp.data
lay = me.uv_layers.new(name='UVMap')
for poly in me.polygons:
    for li in poly.loop_indices:
        v = me.vertices[me.loops[li].vertex_index].co
        lay.data[li].uv = (-v.x, v.y)
set_sharp(hp, 55)

def head_half_w(lx, side=0):
    """琴头在 lx 处到某一侧边缘的距离（side=0 取两侧里大的那个）"""
    best = 0
    n = len(head_pts)
    for i in range(n):
        a, b = head_pts[i], head_pts[(i + 1) % n]
        if (a[0] - lx) * (b[0] - lx) <= 0 and a[0] != b[0]:
            t = (lx - a[0]) / (b[0] - a[0]); y = lerp(a[1], b[1], t)
            if side == 0 or y * side > 0: best = max(best, abs(y))
    return best

# 面板贴皮（换涂装时单独换材质）+ 商标贴片 + 调杆盖
ven_pts = [(x * 0.995 - 0.0, y * 0.97) for (x, y) in head_pts]
ven = curve_obj('HeadVeneer', [[(min(x, 0.2), y) for (x, y) in ven_pts]], extrude=0.012, z=0.112, parent=head)
for p in ven.data.polygons: p.use_smooth = False
lay = ven.data.uv_layers.new(name='UVMap')
for poly in ven.data.polygons:
    for li in poly.loop_indices:
        v = ven.data.vertices[ven.data.loops[li].vertex_index].co
        lay.data[li].uv = (-v.x, v.y)
LG = (-14.0, -17.1, -2.6, 2.6) if ACOUSTIC else (-12.4, -14.6, 0.55, 4.2)   # 商标贴片：x 范围、y 范围
logo = make_obj('Logo', [(LG[0], LG[2], 0.13), (LG[0], LG[3], 0.13), (LG[1], LG[3], 0.13), (LG[1], LG[2], 0.13)], [(0, 1, 2, 3)],
                [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=False, parent=head)
bell = [(-0.9, -0.55), (-0.9, 0.55)] + [(-1.0 - 2.6 * t, 0.55 + 0.55 * t * t) for t in [i / 10 for i in range(1, 11)]] + \
       [(-3.6 - 0.45 * math.sin(a), 1.1 * math.cos(a)) for a in [i * math.pi / 12 for i in range(1, 12)]] + \
       [(-1.0 - 2.6 * t, -0.55 - 0.55 * t * t) for t in [i / 10 for i in range(10, 0, -1)]]
if ACOUSTIC:   # 电吉他的调杆在琴颈根部，琴头上没有调杆盖
    tc = curve_obj('TrussCover', [bell[::-1]], extrude=0.02, bevel=0.015, bevel_res=2, z=0.15, parent=head)
    for p in tc.data.polygons: p.use_smooth = False

FACE_Z, BACK_Z = 0.124, 0.1 - HEAD_T   # 琴头正面（贴皮表面）、背面
metal = Builder('TunerPosts')       # 正面：轴套、垫圈、弦轴（两种弦钮共用）
for s, (lx, ly) in POSTS.items():
    metal.add(add_prim('cyl', 'w', r=0.52, h=0.05, seg=32), M((lx, ly, FACE_Z + 0.025)))
    metal.add(add_prim('cyl', 'n', r=0.46, h=0.16, seg=6), M((lx, ly, FACE_Z + 0.13)), bevel=0.03)
    metal.add(add_prim('cyl', 'p', r=0.27, h=1.15, seg=20), M((lx, ly, FACE_Z + 0.62)))
    metal.add(add_prim('sphere', 'c', r=0.27, seg=20, vseg=10), M((lx, ly, FACE_Z + 1.2), scale=(1, 1, 0.35)))
# 调杆盖的两颗小螺丝
for sx in ((-1.25, -3.45) if ACOUSTIC else ()):
    metal.add(add_prim('cyl', 's', r=0.09, h=0.04, seg=12), M((sx, 0, 0.19)))
if not ACOUSTIC:   # 压弦器：把 1、2 弦往下压一点
    metal.add(add_prim('cyl', 't', r=0.11, h=0.45, seg=12), M((-9.6, 0.75, FACE_Z + 0.22)))
    metal.add(add_prim('box', 'tb', size=(0.45, 1.3, 0.12)), M((-9.6, 0.75, FACE_Z + 0.48)), bevel=0.04)
metal.done(parent=head)

# 现代封闭式弦钮：背面一个圆角盒子 + 往外伸的轴 + 椭圆旋钮
mod = Builder('TunersModern')
mod_btn = Builder('TunersModernButton')
for s, (lx, ly) in POSTS.items():
    side = 1 if ly > 0 else -1
    zc = BACK_Z - 0.48
    edge = head_half_w(lx, side)
    mod.add(add_prim('box', 'h', size=(1.55, 2.0, 0.92)), M((lx, ly + side * 0.55, zc)), bevel=0.28, seg=3)
    mod.add(add_prim('cyl', 'g', r=0.8, h=0.92, seg=28), M((lx, ly, zc)), bevel=0.12)
    y0, y1 = ly + side * 1.5, side * (edge + 0.9)
    mod.add(add_prim('cyl', 'a', r=0.16, h=abs(y1 - y0), seg=14), M((lx, (y0 + y1) / 2, zc), RX(math.pi / 2)))
    mod_btn.add(add_prim('cyl', 'b', r=0.85, h=0.36, seg=22), M((lx, side * (edge + 1.25), zc), RX(math.pi / 2), scale=(1, 1, 0.72)), bevel=0.14, seg=3)
mod.done(parent=head, sharp=60)
mod_btn.done(parent=head, sharp=60)

if ACOUSTIC:
    # 复古三联板式：两条底板，露在外面的蜗轮蜗杆 + 豆形旋钮
    vin = Builder('TunersVintage')
    vin_btn = Builder('TunersVintageButton')
    for side in (-1, 1):
        ys = [ly for (lx, ly) in POSTS.values() if ly * side > 0]
        yb = side * (sum(abs(y) for y in ys) / 3 + 0.5)
        vin.add(add_prim('box', 'plate', size=(13.4, 1.5, 0.1)), M((-9.0, yb, BACK_Z - 0.05)), bevel=0.04)
    for s, (lx, ly) in POSTS.items():
        side = 1 if ly > 0 else -1
        zc = BACK_Z - 0.42
        edge = head_half_w(lx)
        # 蜗轮：边缘一圈齿
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=40, radius1=0.62, radius2=0.62, depth=0.26)
        for v in bm.verts:
            a = math.atan2(v.co.y, v.co.x)
            rr = math.hypot(v.co.x, v.co.y)
            if rr > 0.3:
                k = 0.62 + (0.07 if (round(a / (2 * math.pi) * 40) % 2 == 0) else -0.02)
                v.co.x, v.co.y = math.cos(a) * k, math.sin(a) * k
        vin.add(bm, M((lx, ly, zc)))
        vin.add(add_prim('cyl', 'hub', r=0.2, h=0.4, seg=12), M((lx, ly, zc - 0.1)))
        # 蜗杆：贴着蜗轮的一侧，沿 y 伸到琴头外面
        y0, y1 = ly - side * 0.5, side * (edge + 0.85)
        wx = lx + 0.78
        vin.add(add_prim('cyl', 'w', r=0.2, h=abs(y1 - y0), seg=14), M((wx, (y0 + y1) / 2, zc), RX(math.pi / 2)))
        for k in range(5):   # 蜗杆上的螺纹
            vin.add(add_prim('cyl', 'r', r=0.235, h=0.06, seg=14), M((wx, ly - side * 0.3 + side * k * 0.16, zc), RX(math.pi / 2)))
        vin.add(add_prim('cyl', 'col', r=0.3, h=0.25, seg=16), M((wx, side * (edge + 0.55), zc), RX(math.pi / 2)))
        vin_btn.add(add_prim('sphere', 'b', r=1.0, seg=28, vseg=16), M((wx, side * (edge + 1.45), zc), scale=(0.62, 0.3, 0.46)))
else:
    # 电吉他的复古款：单个的小壳弦钮 + 郁金香形旋钮
    vin = Builder('TunersVintage')
    vin_btn = Builder('TunersVintageButton')
    for s, (lx, ly) in POSTS.items():
        zc = BACK_Z - 0.4
        edge = head_half_w(lx, -1)
        vin.add(add_prim('box', 'h', size=(1.3, 1.8, 0.8)), M((lx, ly - 0.45, zc)), bevel=0.3, seg=3)
        y0, y1 = ly - 1.3, -(edge + 0.8)
        vin.add(add_prim('cyl', 'a', r=0.15, h=abs(y1 - y0), seg=14), M((lx, (y0 + y1) / 2, zc), RX(math.pi / 2)))
        vin_btn.add(add_prim('sphere', 'b', r=1.0, seg=24, vseg=14), M((lx, -(edge + 1.3), zc), scale=(0.55, 0.42, 0.48)))
vin.done(parent=head, sharp=50)
vin_btn.done(parent=head)

# ============================================================
# 导出
# ============================================================
for ob in list(scene.objects):
    if ob.type == 'MESH':
        ob.data.validate(clean_customdata=False)

path = os.path.join(OUT, f'guitar_{SHAPE}.glb')
kw = dict(filepath=path, export_format='GLB', export_yup=False, export_apply=True, export_materials='NONE', export_texcoords=True, export_normals=True)
try:
    bpy.ops.export_scene.gltf(**kw)
except TypeError as e:
    print('retry export without some options', e)
    kw.pop('export_materials')
    bpy.ops.export_scene.gltf(**kw)

with open(os.path.join(OUT, f'guitar_{SHAPE}.json'), 'w') as f:
    json.dump({'outline': [[round(p.x, 3), round(p.y, 3)] for p in outline[::4]], 'perimeter': PERIM,
               'head': {'o': [round(v, 3) for v in HEAD_O], 'rot': HEAD_ROT, 'posts': {str(s): list(p) for s, p in POSTS.items()}}}, f)
print('GLB OK', path, os.path.getsize(path))
