// 写实的程序化手部模型 + 解析式 IK。
// 每根手指三节"锥形胶囊"（粗细从指根到指尖逐渐变细，关节处自然衔接），指甲按手指颜色着色；
// 手掌是一块圆角、指根宽手腕窄的厚板，加指根关节凸起；拇指三节（含粗壮的掌骨/大鱼际）；手腕接前臂。
// 左手：指尖竖着压弦、拇指在琴颈背后、换把平滑移动、食指可伸直横按。
// 右手：指弹时 p i m a 各就各位并带拨弦动作；拨片时握拳、拇指和食指捏住拨片跟着扫弦。
import * as THREE from 'three';
import { FINGER_COLORS, RH_COLORS } from './theory.js';
import { RealHand } from './realhand.js';
import { makeSkin } from './skin.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V(), _b = V(), _c = V(), _d = V(), _e1 = V(), _e2 = V(), _e3 = V(), _u = V(), _w = V();
const _m4 = new THREE.Matrix4();

// ---------- 几何 ----------
// 沿 +y 从 0 到 len 的锥形胶囊：底端半径 r0、顶端半径 r1，两端是与锥面相切的半球
function taperedCapsule(r0, r1, len, radial = 20) {
  const s = THREE.MathUtils.clamp((r0 - r1) / len, -0.95, 0.95);
  const t0 = Math.asin(s);
  const pts = [];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = -Math.PI / 2 + ((t0 + Math.PI / 2) * i) / n;
    pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(t) * r0), Math.sin(t) * r0));
  }
  for (let i = 1; i <= n; i++) {
    const t = t0 + ((Math.PI / 2 - t0) * i) / n;
    pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(t) * r1), len + Math.sin(t) * r1));
  }
  const geo = new THREE.LatheGeometry(pts, radial);
  geo.scale(1.07, 1, 0.9); // 手指横截面略扁：左右宽、掌背薄
  return geo;
}

// 手掌：单位空间里 x∈[-1,1] 宽、y∈[0,1] 从指根到手腕、z∈[-1,1] 厚（+z 是手背）
function palmGeometry() {
  const geo = new THREE.SphereGeometry(1, 40, 28);
  const p = geo.attributes.position;
  const sp = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
  for (let i = 0; i < p.count; i++) {
    let x = sp(p.getX(i), 0.6), y = sp(p.getY(i), 0.75), z = sp(p.getZ(i), 0.8);
    const t = (y + 1) / 2; // 0 指根 → 1 手腕
    x *= THREE.MathUtils.lerp(1, 0.74, t);
    z *= THREE.MathUtils.lerp(0.8, 1.0, t);
    if (z > 0) z += 0.2 * (1 - x * x); // 手背微微拱起
    p.setXYZ(i, x, t, z);
  }
  geo.computeVertexNormals();
  return geo;
}

// 用"沿骨方向 e2、背侧方向 hint"摆放一个以 y 轴为长轴的网格
function orient(mesh, origin, dir, dorsalHint) {
  _e2.copy(dir).normalize();
  _e3.copy(dorsalHint).addScaledVector(_e2, -dorsalHint.dot(_e2));
  if (_e3.lengthSq() < 1e-6) _e3.set(0, 0, 1).addScaledVector(_e2, -_e2.z);
  _e3.normalize();
  _e1.crossVectors(_e2, _e3);
  _m4.makeBasis(_e1, _e2, _e3);
  mesh.quaternion.setFromRotationMatrix(_m4);
  mesh.position.copy(origin);
}

// 两骨 IK：根 B、末端 T、两节长 a b、弯曲朝向 pole → 中间关节 out；够不到返回 false
function twoBone(B, T, a, b, pole, out) {
  _u.subVectors(T, B);
  const d0 = _u.length();
  if (d0 > a + b - 1e-3) return false;
  const d = Math.max(Math.abs(a - b) + 1e-3, d0);
  _u.normalize();
  const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _w.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_w.lengthSq() < 1e-6) _w.set(0, 0, 1);
  _w.normalize();
  out.copy(B).addScaledVector(_u, a * cosA).addScaledVector(_w, a * sinA);
  return true;
}

function approach(cur, des, dt, speed) {
  return cur.lerp(des, 1 - Math.exp(-dt * speed));
}

// ---------- 一根手指（或拇指）----------
class Finger {
  // lens：三节长度；radii：四个半径（指根、两个关节、指尖）
  constructor(parent, skin, nailMat, lens, radii) {
    this.lens = lens;
    this.radii = radii;
    this.pts = [V(), V(), V(), V()];
    this.hinge = V(1, 0, 0);
    this.bones = lens.map((L, i) => {
      const m = new THREE.Mesh(taperedCapsule(radii[i], radii[i + 1], L), skin);
      parent.add(m);
      return m;
    });
    // 指甲：贴在最后一节的背侧
    if (nailMat) {
      const L = lens[2], r = (radii[2] + radii[3]) / 2;
      const nail = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), nailMat);
      nail.scale.set(r * 0.72, L * 0.34, r * 0.24);
      nail.position.set(0, L * 0.66, r * 0.86);
      nail.rotation.x = -0.12;
      this.bones[2].add(nail);
      this.nail = nail;
    }
  }

  // 让指尖到 tip，最后一节沿 lastDir（从指尖指向远端指节）；够不到时逐渐放平指尖
  reach(base, tip, lastDir, pole, defHinge) {
    const [a, b, c] = this.lens;
    _d.subVectors(base, tip).normalize();
    let ok = false;
    for (let t = 0; t <= 1.001 && !ok; t += 0.125) {
      _c.copy(lastDir).lerp(_d, t).normalize();
      this.pts[2].copy(tip).addScaledVector(_c, c);
      ok = twoBone(base, this.pts[2], a, b, pole, this.pts[1]);
    }
    if (!ok) return this.straight(base, tip, defHinge);
    this.pts[0].copy(base);
    this.pts[3].copy(tip);
    this.pose(defHinge);
  }

  // 第一节固定（拇指掌骨），后两节 IK 到指尖
  reachFrom2(root, mcp, tip, pole, defHinge) {
    this.pts[0].copy(root);
    this.pts[1].copy(mcp);
    if (!twoBone(mcp, tip, this.lens[1], this.lens[2], pole, this.pts[2])) {
      _a.subVectors(tip, mcp).normalize();
      this.pts[2].copy(mcp).addScaledVector(_a, this.lens[1]);
      this.pts[3].copy(this.pts[2]).addScaledVector(_a, this.lens[2]);
    } else {
      _a.subVectors(tip, this.pts[2]).normalize();
      this.pts[3].copy(this.pts[2]).addScaledVector(_a, this.lens[2]);
    }
    this.pose(defHinge);
  }

  // 三节连成一条平缓的弧从 root 到 tip：各关节按权重 w 分摊弯曲（拇指：掌指关节弯得多、指间关节弯得少）
  arc(root, tip, w, pole, defHinge) {
    const L = this.lens;
    _u.subVectors(tip, root);
    const d = _u.length();
    if (d >= (L[0] + L[1] + L[2]) * 0.999) return this.straight(root, tip, defHinge);
    _u.normalize();
    const chain = (phi, out) => {
      let a = 0, x = 0, y = 0;
      out[0] = 0; out[1] = 0;
      for (let i = 0; i < 3; i++) {
        if (i > 0) a += w[i - 1] * phi;
        x += L[i] * Math.cos(a);
        y += L[i] * Math.sin(a);
        out[2 * i + 2] = x;
        out[2 * i + 3] = y;
      }
      return Math.hypot(x, y);
    };
    const P = this._arcBuf || (this._arcBuf = new Array(8));
    let lo = 0, hi = 2.4;
    for (let it = 0; it < 24; it++) {
      const mid = (lo + hi) / 2;
      if (chain(mid, P) > d) lo = mid; else hi = mid;
    }
    chain((lo + hi) / 2, P);
    const beta = Math.atan2(P[7], P[6]);
    const cb = Math.cos(beta), sb = Math.sin(beta);
    // 弧向 pole 一侧拱起
    _w.copy(pole).addScaledVector(_u, -pole.dot(_u));
    if (_w.lengthSq() < 1e-6) _w.set(0, 0, 1);
    _w.normalize();
    for (let i = 0; i < 4; i++) {
      const x = P[2 * i] * cb + P[2 * i + 1] * sb;
      const y = -P[2 * i] * sb + P[2 * i + 1] * cb;
      this.pts[i].copy(root).addScaledVector(_u, x).addScaledVector(_w, -y);
    }
    this.pts[3].copy(tip);
    this.pose(defHinge);
  }

  straight(base, target, defHinge) {
    _a.subVectors(target, base).normalize();
    let acc = 0;
    this.pts[0].copy(base);
    for (let i = 1; i < 4; i++) {
      acc += this.lens[i - 1];
      this.pts[i].copy(base).addScaledVector(_a, acc);
    }
    this.pose(defHinge);
  }

  // 按关节点摆放三节；背侧方向 = 骨方向 × 弯曲轴（弯曲轴与默认方向保持同号，指甲不会翻面）
  pose(defHinge) {
    const p = this.pts;
    _a.subVectors(p[1], p[0]).normalize();
    _b.subVectors(p[3], p[1]).normalize();
    _c.crossVectors(_a, _b);
    if (_c.lengthSq() > 0.01) {
      _c.normalize();
      if (_c.dot(defHinge) < 0) _c.negate();
      this.hinge.lerp(_c, 0.5).normalize();
    } else this.hinge.copy(defHinge);
    for (let i = 0; i < 3; i++) {
      _a.subVectors(p[i + 1], p[i]).normalize();
      _d.crossVectors(_a, this.hinge);
      orient(this.bones[i], p[i], _a, _d);
    }
  }
}

// ---------- 一只完整的手 ----------
const FINGER_LENS = [[4.0, 2.4, 1.95], [4.5, 2.8, 2.1], [4.2, 2.65, 2.0], [3.3, 2.0, 1.8]];
const FINGER_RADII = [[0.88, 0.8, 0.72, 0.64], [0.9, 0.82, 0.74, 0.66], [0.85, 0.77, 0.7, 0.62], [0.75, 0.68, 0.62, 0.55]];
const THUMB_LENS = [3.8, 3.1, 2.6];
const THUMB_RADII = [1.3, 0.98, 0.88, 0.76];

class HandModel {
  constructor(parent, skin, nailMats, thumbNail) {
    this.group = new THREE.Group();
    parent.add(this.group);
    const g = this.group;
    this.fingers = FINGER_LENS.map((l, i) => new Finger(g, skin, nailMats[i], l, FINGER_RADII[i]));
    this.thumb = new Finger(g, skin, thumbNail, THUMB_LENS, THUMB_RADII);
    this.palm = new THREE.Mesh(palmGeometry(), skin);
    g.add(this.palm);
    this.knuckles = FINGER_RADII.map((r) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r[0] * 1.02, 20, 14), skin);
      m.scale.set(1, 1, 0.85);
      g.add(m);
      return m;
    });
    const fa = taperedCapsule(1.45, 2.25, 10, 24);
    fa.scale(1.22, 1, 0.82);
    this.forearm = new THREE.Mesh(fa, skin);
    g.add(this.forearm);
    // 写实手用的前臂：手腕一端的截面比模型手腕略大一圈（约 5.6 × 4 厘米），把模型手腕的开口边缘包住，往肘部逐渐变粗
    // 截面沿长度变化：手腕一端和手模型腕口一样扁（约 5.5 × 3.9 厘米，量出来的），往肘部逐渐变圆变粗，接口处不起台阶
    const fr = taperedCapsule(2.2, 2.85, 10, 32);
    {
      const a = fr.attributes.position.array;
      for (let i = 0; i < a.length; i += 3) {
        const t = Math.min(1, Math.max(0, a[i + 1] / 10));
        const s = t * t * (3 - 2 * t);
        a[i] *= 1.3 + 0.01 * s;
        a[i + 2] = a[i + 2] * (1.02 + 0.07 * s) - 0.06 * (1 - s); // 比腕口略大一圈把开口边缘包住；掌心一侧略长，往掌心偏一点
      }
      fr.computeVertexNormals();
    }
    this.forearmReal = new THREE.Mesh(fr, skin);
    this.forearmReal.visible = false;
    this.forearmReal.frustumCulled = false;
    // 记下原始顶点：换前臂长度时只拉长中间的圆柱段，手腕那头的圆头保持原尺寸（整体缩放会把圆头拉成一根"鼻子"戳出手腕）
    this.frBase = fr.attributes.position.array.slice();
    this.frLen = 10;
    g.add(this.forearmReal);
    this.K = [V(), V(), V(), V()];
  }

  // 摆手掌、指根关节、前臂。dorsalHint：手背大致朝向。返回手掌坐标系 { e1(食指→小指), e2(指根→手腕), e3(手背) , kMid, halfW }
  posePalm(wrist, elbow, dorsalHint) {
    const K = this.K;
    const kMid = this.kMid || (this.kMid = V());
    kMid.copy(K[0]).add(K[1]).add(K[2]).add(K[3]).multiplyScalar(0.25);
    const e2 = (this.e2 ||= V()).subVectors(wrist, kMid);
    const len = e2.length();
    e2.normalize();
    const e1 = (this.e1 ||= V()).subVectors(K[3], K[0]);
    e1.addScaledVector(e2, -e1.dot(e2)).normalize();
    const e3 = (this.e3 ||= V()).crossVectors(e1, e2).normalize();
    let mirror = 1;
    if (e3.dot(dorsalHint) < 0) { e3.negate(); mirror = -1; }
    const halfW = K[0].distanceTo(K[3]) / 2 + 0.95;
    // 掌心比指根关节略靠掌侧
    _m4.makeBasis(_a.copy(e1).multiplyScalar(mirror), e2, e3);
    this.palm.quaternion.setFromRotationMatrix(_m4);
    this.palm.position.copy(kMid).addScaledVector(e3, -0.35);
    this.palm.scale.set(halfW, len, 1.05);
    // 指根关节凸起
    K.forEach((k, i) => {
      this.knuckles[i].position.copy(k).addScaledVector(e3, 0.12);
      this.knuckles[i].quaternion.copy(this.palm.quaternion);
    });
    this.placeForearm(wrist, elbow, e2, e3);
    this.halfW = halfW;
    this.elbow = (this.elbow || V()).copy(elbow);
    this.F = { e1, e2, e3, kMid, halfW };
    return this.F;
  }

  // 前臂：从手腕伸向肘部（略深入手掌，盖住接缝）
  placeForearm(wrist, elbow, e2, e3) {
    _b.subVectors(elbow, wrist);
    const fl = _b.length();
    _c.copy(wrist).addScaledVector(e2, -1.2).addScaledVector(e3, -0.2);
    _b.subVectors(elbow, _c);
    orient(this.forearm, _c, _b, e3);
    this.forearm.scale.set(1, (fl + 1.2) / 10, 1);
  }

  // 写实手的前臂：沿 肘→手腕 的轴线，从手腕关节稍往肘部一点开始（起点的圆头藏在模型手腕里面）
  placeForearmReal(wrist, elbow, dorsal) {
    _b.subVectors(elbow, wrist);
    const fl = _b.length();
    _b.normalize();
    _c.copy(wrist).addScaledVector(_b, 0.35);
    orient(this.forearmReal, _c, _b, dorsal);
    this.setForearmRealLength(fl - 0.35);
  }

  setForearmRealLength(L) {
    if (Math.abs(L - this.frLen) < 0.02) return;
    this.frLen = L;
    const base = this.frBase, pos = this.forearmReal.geometry.attributes.position, a = pos.array;
    for (let i = 1; i < a.length; i += 3) {
      const y = base[i];
      a[i] = y <= 0 ? y : y >= 10 ? y - 10 + L : (y * L) / 10;
    }
    pos.needsUpdate = true;
  }

  // 写实手模式下隐藏拼出来的手指、手掌和前臂，换成写实前臂
  setProcVisible(on) {
    this.forearm.visible = on;
    this.forearmReal.visible = !on;
    for (const fg of [...this.fingers, this.thumb]) fg.bones.forEach((b) => (b.visible = on));
    this.palm.visible = on;
    this.knuckles.forEach((k) => (k.visible = on));
  }

  // IK 用哪套指节长度：写实手按模型自己的比例
  useLens(fingerLens, thumbLens) {
    this.fingers.forEach((fg, i) => (fg.lens = fingerLens[i]));
    this.thumb.lens = thumbLens;
  }
}

// ---------- 对外：左右两只手 ----------
export class Hands {
  // G：吉他几何工具 { fretX, fingerX, stringY, stringZ, fbHalfW, neckR, PICK_X, FRETS }
  constructor(scene, G) {
    this.G = G;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.rim = { value: 0.12 };
    this.rimA = { value: 1 };
    this.sss = { value: 1 };
    const shared = { rim: this.rim, rimA: this.rimA, sss: this.sss };
    this.skin = makeSkin(shared); // 拼出来的手 + 前臂
    this.skinReal = makeSkin(shared, { real: true }); // 写实手：多了分区肤色和皮肤细纹
    const nail = (hex) => new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xf6d6cc).lerp(new THREE.Color(hex), 0.8), roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.15,
    });
    this.nailMats = [];
    const mk = (hex) => { const m = nail(hex); this.nailMats.push(m); return m; };
    const plainNail = mk(0xf3cfc4);

    const leftNails = [1, 2, 3, 4].map((k) => mk(FINGER_COLORS[k]));
    const rightNails = [mk(RH_COLORS.i), mk(RH_COLORS.m), mk(RH_COLORS.a), plainNail];
    const pNail = mk(RH_COLORS.p);
    this.left = new HandModel(this.group, this.skin, leftNails, plainNail);
    this.right = new HandModel(this.group, this.skin, rightNails, pNail);

    // 写实手模型（异步加载；加载好之前先显示拼出来的手）
    const base = import.meta.env.BASE_URL + 'models/hand/';
    const ready = () => this.setMode(this.mode);
    this.realL = new RealHand(this.group, base + 'left.glb', this.skinReal, leftNails, plainNail, 104, ready);
    this.realR = new RealHand(this.group, base + 'right.glb', this.skinReal, rightNails, pNail, 104, ready);

    this.L = {
      anchor: V(-30, 0, 0), anchorDes: V(-30, 0, 0),
      tips: [0, 1, 2, 3].map(() => V(-30, 3, 3)), tipsDes: [0, 1, 2, 3].map(() => V(-30, 3, 3)),
      dirs: [0, 1, 2, 3].map(() => V(0, 0.4, 0.9).normalize()), dirsDes: [0, 1, 2, 3].map(() => V(0, 0.4, 0.9).normalize()),
      barre: 0, barreDes: 0, barreIndex: false,
      thumbTip: V(-30, 0, -3), thumbDes: V(-30, 0, -3),
    };
    this.R = { plucks: {}, tips: [V(), V(), V(), V()], thumbTip: V() };
    this.rightMode = 'pick';
    this.capo = 0;
    this.started = false;
    this.buildContactShadows();
    this.setMode('solid');
  }

  // real 写实 / solid 实体 / ghost 半透明 / off 隐藏
  setMode(mode) {
    this.mode = mode;
    this.group.visible = mode !== 'off';
    const real = mode === 'real' && this.realL.ready && this.realR.ready;
    this.real = real;
    for (const [H, R] of [[this.left, this.realL], [this.right, this.realR]]) {
      H.setProcVisible(!real);
      R.root.visible = real;
      if (real) H.useLens(R.lens, R.thumbLens);
      else H.useLens(FINGER_LENS, THUMB_LENS);
    }
    const ghost = mode === 'ghost';
    for (const m of [this.skin, this.skinReal, ...this.nailMats]) {
      m.transparent = ghost;
      m.opacity = ghost ? (m === this.skin || m === this.skinReal ? 0.36 : 0.75) : 1;
      m.depthWrite = !ghost;
      m.needsUpdate = true;
    }
    this.rim.value = ghost ? 0.55 : 0.12;
    this.rimA.value = ghost ? 0.85 : 1;
    this.sss.value = ghost ? 0 : 1;
    // 实体手才投影（半透明的手投出实心的影子会很怪）；手指之间也互相投影
    this.group.traverse((o) => {
      if (!o.isMesh || o.userData.contact) return;
      o.renderOrder = ghost ? 8 : 0;
      o.castShadow = !ghost;
      o.receiveShadow = !ghost;
    });
    this.ghost = ghost;
  }

  // 指尖接触阴影：按弦的指尖正下方指板上一小团柔和的暗影，指尖越贴近指板越深
  // （平行光的影子是斜着投出去的，正下方贴合处反而没有暗部，补上这一块才有"压上去"的感觉）
  buildContactShadows() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,1)');
    grd.addColorStop(0.45, 'rgba(0,0,0,0.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(1, 1);
    this.contacts = [0, 1, 2, 3].map(() => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        map: tex, transparent: true, depthWrite: false, opacity: 0,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      m.userData.contact = true;
      m.renderOrder = 2;
      this.group.add(m);
      return m;
    });
  }

  updateContactShadows() {
    const G = this.G, H = this.left, L = this.L;
    H.fingers.forEach((fg, i) => {
      const m = this.contacts[i];
      const tip = fg.pts[3];
      const r = FINGER_RADII[i][3];
      const gap = tip.z - r - G.FB_TOP; // 指肚离指板多高
      let k = THREE.MathUtils.clamp(1 - gap / 1.4, 0, 1);
      k = k * k * (this.ghost ? 0.3 : 0.6);
      m.material.opacity = k;
      m.visible = k > 0.01;
      if (!m.visible) return;
      if (i === 0 && L.barreIndex && L.barre > 0.5) {
        // 横按：整根食指平压在指板上，影子沿着手指铺开
        const a = fg.pts[1], b = tip;
        m.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, G.FB_TOP + 0.02);
        m.scale.set(1.5, Math.abs(b.y - a.y) + 1.6, 1);
      } else {
        m.position.set(tip.x, tip.y, G.FB_TOP + 0.02);
        m.scale.set(1.25, 1.55, 1);
      }
    });
  }
  setVisible(on) { this.setMode(on ? 'solid' : 'off'); }
  setRightMode(mode) { this.rightMode = mode === 'finger' ? 'finger' : 'pick'; }

  // ---------- 左手目标 ----------
  setLeft(ev, capo) {
    const G = this.G, L = this.L;
    this.capo = capo || 0;
    if (!ev || !ev.lh) return;
    if (ev.rh) this.setRightMode(ev.rh.type);
    const lh = ev.lh;
    const p = Math.max(1, Math.min(G.FRETS - 3, lh.position));
    const x1 = G.fingerX(p + this.capo), x4 = G.fingerX(p + 3 + this.capo);
    L.anchorDes.set((x1 + x4) / 2, 0, 0);
    const byFinger = {};
    for (const h of lh.held) (byFinger[h.finger] ||= []).push(h);
    const usedS = lh.held.map((h) => h.s);
    L.barreDes = 0;
    L.barreIndex = false;
    for (let k = 1; k <= 4; k++) {
      const hs = byFinger[k];
      const des = L.tipsDes[k - 1];
      const dir = L.dirsDes[k - 1];
      const rTip = FINGER_RADII[k - 1][3];
      if (hs && hs.length) {
        const x = G.fingerX(hs[0].f + this.capo);
        const smax = Math.max(...hs.map((h) => h.s));
        if (hs.length > 1 && k === 1) {
          // 食指大横按：整根伸直平压，指尖伸出最粗那根弦外侧
          des.set(x, G.stringY(smax, x) - 0.3, G.stringZ(x) + rTip * 0.8);
          dir.set(0, 1, 0.05).normalize();
          L.barreDes = 1;
          L.barreIndex = true;
        } else if (hs.length > 1) {
          // 其他手指的小横按：指尖那一节放平一些
          des.set(x, G.stringY(smax, x) - 0.1, G.stringZ(x) + rTip * 0.85);
          dir.set(0, 0.85, 0.5).normalize();
        } else {
          // 普通按弦：指尖竖着压在弦上，略向高音弦一侧倾斜
          des.set(x, G.stringY(hs[0].s, x) + 0.05, G.stringZ(x) + rTip * 0.9);
          dir.set(0, 0.32, 0.95).normalize();
        }
      } else {
        // 没用到的手指：悬在自己负责的品格上方，随时准备按下去
        const x = G.fingerX(Math.min(G.FRETS, p + k - 1 + this.capo));
        const near = usedS.length ? Math.round(usedS.reduce((a, b) => a + b, 0) / usedS.length) : 3;
        const s = Math.max(1, Math.min(6, k === 4 ? Math.min(near, 2) : near));
        des.set(x, G.stringY(s, x) + 0.4, G.stringZ(x) + rTip + 1.2);
        dir.set(0, 0.5, 0.87).normalize();
      }
    }
    // 拇指在琴颈背后，斜着指向琴头方向，指腹大约在食指后面
    const tx = (G.fingerX(p + this.capo) + G.fingerX(p + 1 + this.capo)) / 2 - 0.6;
    L.thumbDes.set(tx, 0.2, -G.neckR(tx) - THUMB_RADII[3] * 0.85);
    if (!this.started) {
      this.started = true;
      L.anchor.copy(L.anchorDes);
      L.tips.forEach((t, i) => t.copy(L.tipsDes[i]));
      L.dirs.forEach((d, i) => d.copy(L.dirsDes[i]));
      L.barre = L.barreDes;
      L.thumbTip.copy(L.thumbDes);
    }
  }

  // ---------- 右手：记录哪根手指什么时候拨了哪根弦 ----------
  pluck(ev) {
    if (!ev || !ev.rh || ev.rh.type !== 'finger') return;
    const now = performance.now();
    for (const { s, finger } of ev.rh.fingers) this.R.plucks[finger] = { s, t0: now };
  }

  update(dt, pick) {
    if (!this.group.visible) return;
    this.updateLeft(dt);
    if (this.rightMode === 'finger') this.updateRightFinger();
    else this.updateRightPick(pick);
    this.updateContactShadows();
    if (this.real) {
      for (const [H, R] of [[this.left, this.realL], [this.right, this.realR]]) {
        const w = R.sync(H);
        if (w) H.placeForearmReal(w, H.elbow, H.F.e3);
      }
    }
  }

  updateLeft(dt) {
    const G = this.G, L = this.L, H = this.left;
    approach(L.anchor, L.anchorDes, dt, 10);
    L.tips.forEach((t, i) => approach(t, L.tipsDes[i], dt, 16));
    L.dirs.forEach((d, i) => approach(d, L.dirsDes[i], dt, 16).normalize());
    L.barre += (L.barreDes - L.barre) * (1 - Math.exp(-dt * 10));
    approach(L.thumbTip, L.thumbDes, dt, 10);
    const cx = L.anchor.x;
    const hw = G.fbHalfW(Math.min(cx, 0));
    const B = L.barre;

    // 指根关节排成一排：在指板高音弦一侧边缘外、略高于指板；越往小指越远、越低。横按时整只手往外放低
    const K = H.K;
    for (let i = 0; i < 4; i++) {
      K[i].set(cx + (i - 1.5) * 1.95, hw + 1.35 + i * 0.25 + B * 1.3, 1.7 - i * 0.3 - B * 0.4);
    }
    const wrist = _w2.set(cx + 1.4, hw + 3.2 + B, -5.0 + B * 0.4);
    const elbow = _el.set(cx + 6, hw + 12, -17);
    const F = H.posePalm(wrist, elbow, _hint.set(0, 1, 0.3));

    const pole = _pole.set(0, 0.15, 1).normalize();
    const hinge = _hinge.set(1, 0, 0);
    H.fingers.forEach((fg, i) => {
      if (i === 0 && B > 0.5 && L.barreIndex) fg.straight(K[0], L.tips[0], hinge);
      else fg.reach(K[i], L.tips[i], L.dirs[i], pole, hinge);
    });

    // 拇指：掌骨从掌根（大鱼际）伸出，后两节绕到琴颈背后
    // 拇指根部固定在手掌食指一侧的边缘、靠近手腕（大鱼际的位置），不随把位挪动
    const root = _r.copy(F.kMid).lerp(wrist, 0.8).addScaledVector(F.e1, -F.halfW * 0.92).addScaledVector(F.e3, -0.45);
    // 指腹贴在琴颈背面靠低音弦一侧（琴颈背面是圆弧，越靠边越浅），大约在食指和中指之间的后面；
    // 位置只跟手的中心走，换把时和手一起平滑移动
    const rT = THUMB_RADII[3];
    const tip = L.thumbTip;
    tip.x = Math.max(cx - 2.2, G.fretX(0) + 1.2);
    tip.y = -1.9;
    tip.z = -G.neckR(tip.x) * Math.sqrt(1 - (tip.y / 2.6) ** 2) - rT * 0.85;
    // 整根拇指是一条朝外（离开琴颈）拱起的平缓弧线：掌指关节弯得多、指间关节弯得少
    H.thumb.arc(root, tip, [1, 0.5], _pole2.set(0, 0.35, -1).normalize(), _hinge2.set(-1, 0, 0));
  }

  updateRightFinger() {
    const G = this.G, R = this.R, H = this.right;
    const X = G.PICK_X;
    const now = performance.now();
    // 古典持法：前臂斜搭在琴身下侧边缘，手腕略拱，手背朝外；
    // 手指朝地面方向（+y）自然弯曲落在 1~3 弦上，指根一排大致顺着琴弦；拇指伸向琴颈、搭在低音弦上
    const f = _f.set(-0.4, 0.92, 0).normalize(); // 手指大致朝向（俯视）
    const e1 = _n1.set(f.y, -f.x, 0); // 食指 → 小指
    const up = _up.set(0, 0, 1);
    const K = H.K;
    const KF = [0, 0.3, 0.12, -0.45]; // 中指指根最突出
    const KZ = [0, 0.1, 0, -0.35];
    // 指根离弦要留够距离（约 0.85 倍指长），手指才是自然的弧形；离得太近手指只能蜷成钩子
    for (let i = 0; i < 4; i++) {
      K[i].set(X - 1.4, -3.3, 7.9).addScaledVector(e1, 1.95 * i).addScaledVector(f, KF[i]).addScaledVector(up, KZ[i]);
    }
    const kMid = _km.copy(K[0]).add(K[1]).add(K[2]).add(K[3]).multiplyScalar(0.25);
    const wrist = _w2.copy(kMid).addScaledVector(f, -6.5).addScaledVector(up, 1.6);
    // 前臂压在琴身边缘上，再往外伸向肘部
    // 前臂顺着手的长轴斜搭在下琴箱边缘（琴桥附近），手腕只微微拱起，不侧拐
    const elbow = _el.subVectors(_ct.set(23, -21, 1.5), wrist).normalize().multiplyScalar(26).add(wrist);
    const F = H.posePalm(wrist, elbow, _hint.set(0, -0.3, 1));

    const pluckE = (pl) => {
      if (!pl || now - pl.t0 >= 420) return -1;
      const u = (now - pl.t0) / 420;
      return u < 0.2 ? 0 : Math.sin(Math.min(1, (u - 0.2) / 0.5) * Math.PI * 0.5) * (u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1);
    };
    const home = [3, 2, 1];
    const names = ['i', 'm', 'a'];
    const pole = _pole.copy(f).add(up).normalize();
    const hinge = _hinge.copy(e1).negate();
    H.fingers.forEach((fg, k) => {
      const tip = R.tips[k];
      const rTip = FINGER_RADII[k][3];
      if (k === 3) {
        // 小指放松，跟着无名指弯着，悬在 1 弦外侧、离面板一点距离
        tip.copy(K[3]).addScaledVector(f, 4.6).addScaledVector(up, -4.2);
      } else {
        const pl = R.plucks[names[k]];
        const e = pluckE(pl);
        const s = e >= 0 ? pl.s : home[k];
        // 顺着手指方向落到目标弦上
        const y = G.stringY(s, K[k].x) + 0.35;
        const x = K[k].x + (f.x / f.y) * (y - K[k].y) * 0.7;
        tip.set(x, G.stringY(s, x) + 0.35, G.stringZ(x) + rTip * 0.9);
        if (e > 0) {
          // 拨弦：指尖朝掌心方向带过琴弦
          tip.addScaledVector(f, -1.2 * e).addScaledVector(up, 0.9 * e);
        }
      }
      // 三个关节一起弯成一道弧：近端指间关节弯得最多，远端指间关节稍少（真实手指的联动比例）
      fg.arc(K[k], tip, [1, 0.7], pole, hinge);
    });
    // 拇指：比食指更靠琴颈，几乎伸直，指尖搭在低音弦上；拨弦时朝地面方向推过去
    const pl = R.plucks.p;
    const e = pluckE(pl);
    const ts = e >= 0 ? pl.s : 5;
    const tx = K[0].x - 3.4;
    R.thumbTip.set(tx, G.stringY(ts, tx) - 0.35, G.stringZ(tx) + THUMB_RADII[3] * 0.9);
    if (e > 0) {
      R.thumbTip.y += 1.0 * e;
      R.thumbTip.z += 0.25 * e;
    }
    const root = _r.copy(F.kMid).lerp(wrist, 0.78).addScaledVector(F.e1, -F.halfW * 0.85).addScaledVector(F.e3, -0.45);
    H.thumb.arc(root, R.thumbTip, [0.55, 0.35], _pole2.set(0, -0.55, 0.85).normalize(), _hinge2.set(0, -0.8, -0.6));
  }

  updateRightPick(pick) {
    const R = this.R, H = this.right;
    const P = pick.position;
    // 标准握法：拨片夹在拇指指腹和弯曲食指的最后一节侧面之间，尖端朝下；
    // 手的坐标系跟着拨片走：n = 拨片面法线（指向小指一侧），f = 拇指方向（朝琴颈），u = 手背方向
    const n0 = _n0.set(0, 0, 1).applyQuaternion(pick.quaternion);
    const f0 = _f0.set(1, 0, 0).applyQuaternion(pick.quaternion);
    const u = _up.set(0, 1, 0).applyQuaternion(pick.quaternion);
    // 手掌绕手背轴往琴尾方向转一点：手的长轴和斜搭过来的前臂顺成一条线，手腕不用侧着硬拐；
    // 指尖（捏拨片的位置）仍按拨片本身的朝向算，由手指去够
    const TW = -0.3;
    const n = _n1.copy(n0).applyAxisAngle(u, TW);
    const f = _f.copy(f0).applyAxisAngle(u, TW);
    const K = H.K;
    const KF = [0, -0.25, -0.65, -1.2]; // 握拳时指根一排向小指一侧往后收
    const KU = [0, -0.1, -0.3, -0.6];
    for (let i = 0; i < 4; i++) {
      K[i].copy(P).addScaledVector(n, 0.75 + 1.9 * i).addScaledVector(f, 0.6 + KF[i]).addScaledVector(u, 4.9 + KU[i]);
    }
    const kMid = _km.copy(K[0]).add(K[1]).add(K[2]).add(K[3]).multiplyScalar(0.25);
    const wrist = _w2.copy(kMid).addScaledVector(f, -6.4).addScaledVector(u, 0.9);
    // 前臂从琴尾那边斜搭在下琴箱最宽处的边缘上（不是从正下方伸过来），手和前臂基本顺成一条线，手腕只微微弯
    const elbow = _el.subVectors(_ct.set(33, -20.5, 3), wrist).normalize().multiplyScalar(26).add(wrist);
    const F = H.posePalm(wrist, elbow, u);
    const hinge = _hinge.copy(n).negate();
    // 食指：弯回来，最后一节的侧面垫在拨片背面
    const it = R.tips[0].copy(P).addScaledVector(n0, 0.78).addScaledVector(f0, -0.7).addScaledVector(u, 1.0);
    H.fingers[0].reach(K[0], it, _dir.copy(f).addScaledVector(u, 0.45).normalize(), _pole.copy(f).add(u).normalize(), hinge);
    // 中指、无名指、小指：松松地弯着，一个比一个更收
    const FT = [[-0.3, -3.2], [-0.8, -2.9], [-1.1, -2.5]];
    for (let i = 1; i < 4; i++) {
      const t = R.tips[i].copy(K[i]).addScaledVector(f, FT[i - 1][0]).addScaledVector(u, FT[i - 1][1]);
      H.fingers[i].reach(K[i], t, _dir.copy(f).multiplyScalar(0.9).addScaledVector(u, 0.45).normalize(), _pole.copy(f).add(u).normalize(), hinge);
    }
    // 拇指：指腹压在拨片正面，指尖只比拨片多出一点点；末节微微弯，整根拇指贴着食指侧面，不单独支出去
    R.thumbTip.copy(P).addScaledVector(n0, -(THUMB_RADII[3] * 0.82 + 0.08)).addScaledVector(f0, 0.55).addScaledVector(u, 0.55);
    const root = _r.copy(F.kMid).lerp(wrist, 0.72).addScaledVector(F.e1, -F.halfW * 0.6).addScaledVector(F.e3, -0.25);
    H.thumb.arc(root, R.thumbTip, [0.85, 0.5], _pole2.copy(n).negate().addScaledVector(u, 1.3).normalize(), _hinge2.copy(u).negate());
  }
}

const _w2 = V(), _el = V(), _hint = V(), _pole = V(), _pole2 = V(), _hinge = V(), _hinge2 = V(), _r = V(), _dir = V();
const _f = V(), _n1 = V(), _up = V(), _km = V(), _ct = V(), _n0 = V(), _f0 = V();
