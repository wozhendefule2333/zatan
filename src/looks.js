// 外观：几种造型的变调夹 + 品位镶嵌的形状（吉他外观套装在 finishes.js）
import * as THREE from 'three';

export const CAPO_STYLES = [
  { id: 'croc', name: '鳄鱼' },
  { id: 'toucan', name: '巨嘴鸟' },
  { id: 'crab', name: '螃蟹' },
  { id: 'clip', name: '木夹子' },
  { id: 'classic', name: '经典' },
  { id: 'prism', name: '光棱' },
];

// ---------- 品位标记的形状 ----------
export function inlayGeometry(shape, r) {
  if (shape === 'dot') return new THREE.CircleGeometry(r, 24);
  const s = new THREE.Shape();
  if (shape === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i / 10) * Math.PI * 2, rr = i % 2 ? r * 0.45 : r * 1.25;
      i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
  } else if (shape === 'flower') {
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * Math.PI * 2, rr = r * (0.75 + 0.45 * Math.abs(Math.cos(a * 2.5)));
      i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
  } else if (shape === 'seed') {
    // 瓜子：尖朝琴头
    s.moveTo(-r * 1.3, 0);
    s.quadraticCurveTo(0, r * 0.95, r * 0.95, r * 0.5);
    s.quadraticCurveTo(r * 1.35, 0, r * 0.95, -r * 0.5);
    s.quadraticCurveTo(0, -r * 0.95, -r * 1.3, 0);
  }
  return new THREE.ShapeGeometry(s, 16);
}


// ---------- 变调夹通用：带圆头、会弯的长锥体（鸟喙、蟹钳的指节）----------
// 从 y=0（根部，粗）伸到 y=len（尖），rx/rz 是根部的横向/竖向半径；bend>0 尖端往 +z 弯
function beakGeo(len, rx, rz, { end = 0.3, bend = 0, color } = {}) {
  const pts = [];
  for (let k = 0; k <= 6; k++) {
    const a = (k / 6) * Math.PI / 2;
    pts.push(new THREE.Vector2(Math.sin(a), -0.35 * Math.cos(a)));
  }
  for (let k = 1; k <= 28; k++) {
    const t = k / 28;
    pts.push(new THREE.Vector2(THREE.MathUtils.lerp(1, end, t) * Math.sqrt(Math.max(0, 1 - Math.pow(t, 6))), t * len));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  const p = geo.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = THREE.MathUtils.clamp(p.getY(i) / len, 0, 1);
    const zn = p.getZ(i); // 缩放前：-1（下沿）…1（上沿）
    p.setX(i, p.getX(i) * rx);
    p.setZ(i, zn * rz + bend * t * t);
    if (color) { color(c, t, zn); cols.set([c.r, c.g, c.b], i * 3); }
  }
  if (color) geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}
const addTo = (parent, geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
};
// 两点之间的一节胶囊（腿、弹簧臂）
function limb(parent, a, b, r, mat) {
  const len = a.distanceTo(b);
  const m = addTo(parent, new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 6, 12), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
// 夹上去的那一下：张开 → 合上 → 轻轻回弹，返回 -0.12…1
function biteCurve(u) {
  if (u < 0.45) return Math.sin((u / 0.45) * Math.PI * 0.5);
  if (u < 0.58) return 1 - (u - 0.45) / 0.13;
  if (u < 1) return -0.12 * Math.sin(((u - 0.58) / 0.42) * Math.PI);
  return 0;
}

// ---------- 变调夹：巨嘴鸟 ----------
// 和鳄鱼一个道理：大嘴天生就是夹子。上喙压在琴弦上，下喙托在琴颈背后，鸟站在低音弦一侧。
export function buildToucan(g, { w, sz, neckR }) {
  const M = {
    beak: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1d1d24, roughness: 0.75 }),
    white: new THREE.MeshStandardMaterial({ color: 0xfaf5e6, roughness: 0.7 }),
    bib: new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.6 }),
    ring: new THREE.MeshStandardMaterial({ color: 0x48a9f0, roughness: 0.4 }),
    eye: new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.1 }),
    shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    red: new THREE.MeshStandardMaterial({ color: 0xe0303a, roughness: 0.6 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x34343a, roughness: 0.9 }),
    feet: new THREE.MeshStandardMaterial({ color: 0x6d8fb0, roughness: 0.6 }),
  };
  const bird = { eyes: [] };
  const y0 = -w / 2 - 0.55; // 喙根（转轴）
  const zU = sz + 0.95, zL = -neckR - 0.5;
  addTo(g, new THREE.BoxGeometry(0.7, w, 0.24), M.pad, 0, 0, sz + 0.12); // 压弦的软垫
  addTo(g, new THREE.BoxGeometry(0.66, w * 0.85, 0.2), M.pad, 0, -w * 0.06, -neckR - 0.12);

  // 喙的颜色：根部黄绿 → 橙 → 红橙，尖端黑
  const beakColor = (c, t) => {
    if (t < 0.5) c.setHex(0xd7dc3a).lerp(new THREE.Color(0xff9a1f), THREE.MathUtils.smoothstep(t, 0.05, 0.5));
    else c.setHex(0xff9a1f).lerp(new THREE.Color(0xf0522a), THREE.MathUtils.smoothstep(t, 0.5, 0.85));
    if (t > 0.86) c.lerp(new THREE.Color(0x15110f), THREE.MathUtils.smoothstep(t, 0.86, 0.93));
  };
  const upper = new THREE.Group();
  upper.position.set(0, y0, zU);
  g.add(upper);
  addTo(upper, beakGeo(w + 1.5, 0.62, 0.8, { end: 0.22, bend: -0.55, color: beakColor }), M.beak);
  bird.upper = upper;
  const lower = new THREE.Group();
  lower.position.set(0, y0, zL);
  g.add(lower);
  addTo(lower, beakGeo(w + 1.0, 0.5, 0.42, { end: 0.25, bend: 0.4, color: beakColor }), M.beak);
  bird.lower = lower;
  // 喉咙（白色）把上下喙的根部连起来
  const throat = new THREE.CapsuleGeometry(0.62, Math.max(0.1, zU - zL - 1.0), 8, 16);
  throat.rotateX(Math.PI / 2);
  addTo(g, throat, M.white, 0, y0 - 0.35, (zU + zL) / 2).scale.set(1.1, 1, 1);

  // 头：黑色，两侧白脸颊、蓝眼圈
  const head = new THREE.Group();
  head.position.set(0, y0 - 0.75, zU + 0.15);
  g.add(head);
  addTo(head, new THREE.SphereGeometry(1.15, 28, 20), M.black).scale.set(1, 1.05, 1);
  for (const sx of [-1, 1]) {
    addTo(head, new THREE.SphereGeometry(0.62, 18, 14), M.white, sx * 0.62, 0.35, -0.2).scale.set(0.7, 1, 1);
    const eye = new THREE.Group();
    eye.position.set(sx * 0.98, 0.35, 0.2);
    eye.rotation.y = sx * Math.PI / 2;
    head.add(eye);
    addTo(eye, new THREE.TorusGeometry(0.26, 0.09, 10, 24), M.ring);
    addTo(eye, new THREE.SphereGeometry(0.2, 14, 10), M.eye).scale.z = 0.6;
    addTo(eye, new THREE.SphereGeometry(0.06, 8, 6), M.shine, 0.07, 0.07, 0.12);
    bird.eyes.push(eye);
  }
  bird.head = head;

  // 身体：黑色蛋形，胸前一片黄，尾下一点红
  const bodyY = y0 - 2.7, bodyZ = zU - 0.9;
  const body = addTo(g, new THREE.SphereGeometry(1, 28, 20), M.black, 0, bodyY, bodyZ);
  body.scale.set(1.25, 1.75, 1.3);
  addTo(g, new THREE.SphereGeometry(1, 20, 16), M.bib, 0, y0 - 1.55, zU - 0.75).scale.set(0.95, 0.6, 0.85);
  addTo(g, new THREE.SphereGeometry(0.45, 14, 10), M.red, 0, bodyY - 1.3, bodyZ - 0.9).scale.set(1.1, 0.8, 0.6);
  // 翅膀贴在两侧
  for (const sx of [-1, 1]) {
    const wing = addTo(g, new THREE.SphereGeometry(1, 18, 14), M.black, sx * 1.12, bodyY - 0.2, bodyZ + 0.2);
    wing.scale.set(0.3, 1.5, 0.85);
    wing.rotation.x = 0.25;
  }
  // 尾巴：一片长方的黑羽毛，往外往下
  const tail = new THREE.Group();
  tail.position.set(0, bodyY - 1.5, bodyZ - 0.2);
  g.add(tail);
  const tg = new THREE.BoxGeometry(1.0, 2.4, 0.25);
  tg.translate(0, -1.2, 0);
  addTo(tail, tg, M.black).rotation.x = -0.5;
  bird.tail = tail;
  // 脚抓在琴颈侧面
  for (const sx of [-1, 1]) {
    limb(g, new THREE.Vector3(sx * 0.45, bodyY + 0.6, bodyZ - 1.1), new THREE.Vector3(sx * 0.45, y0 + 0.05, bodyZ - 1.6), 0.12, M.feet);
  }

  bird.t0 = performance.now();
  bird.anim = (now) => {
    const open = biteCurve((now - bird.t0) / 700);
    upper.rotation.x = 0.45 * open;
    lower.rotation.x = -0.3 * Math.max(0, open);
    const blink = now % 3900 < 140 ? 0.12 : 1;
    for (const e of bird.eyes) e.scale.y = blink;
    head.rotation.y = Math.sin(now / 1500) * 0.12; // 歪头看
    tail.rotation.x = Math.sin(now / 800) * 0.12;
  };
  return bird;
}

// ---------- 变调夹：螃蟹 ----------
// 一只红螃蟹蹲在琴颈旁边，用大钳子夹住琴颈：上面的活动指压琴弦，下面的固定指托琴颈背；另一只小钳子空着，时不时夹两下。
export function buildCrab(g, { w, sz, neckR }) {
  const M = {
    shell: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
    red: new THREE.MeshStandardMaterial({ color: 0xe0452c, roughness: 0.42 }),
    belly: new THREE.MeshStandardMaterial({ color: 0xf6caa2, roughness: 0.6 }),
    eye: new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.1 }),
    shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    tooth: new THREE.MeshStandardMaterial({ color: 0xfbe6cf, roughness: 0.5 }),
  };
  const RED = new THREE.Color(0xe0452c), CREAM = new THREE.Color(0xf6caa2), TIP = new THREE.Color(0x3a1c14);
  const clawColor = (c, t, zn) => {
    c.copy(CREAM).lerp(RED, THREE.MathUtils.smoothstep(zn, -0.6, 0.1));
    c.lerp(TIP, THREE.MathUtils.smoothstep(t, 0.82, 0.95));
  };
  const crab = { stalks: [], legs: [] };
  const y0 = -w / 2 - 0.5;
  const zU = sz + 0.62, zL = -neckR - 0.45, midZ = (zU + zL) / 2;
  addTo(g, new THREE.BoxGeometry(0.66, w, 0.22), M.belly, 0, 0, sz + 0.12);
  addTo(g, new THREE.BoxGeometry(0.62, w * 0.85, 0.2), M.belly, 0, -w * 0.06, -neckR - 0.12);

  // 大钳子：活动指（上）+ 固定指（下），内侧一排小齿
  const upper = new THREE.Group();
  upper.position.set(0, y0, zU);
  g.add(upper);
  const lenU = w + 1.0;
  addTo(upper, beakGeo(lenU, 0.5, 0.42, { end: 0.22, bend: -0.5, color: clawColor }), M.shell);
  for (let y = 0.7; y < lenU - 0.7; y += 0.5) addTo(upper, new THREE.SphereGeometry(0.1, 8, 6), M.tooth, 0, y, -0.38 - 0.5 * (y / lenU) ** 2);
  crab.upper = upper;
  const lower = new THREE.Group();
  lower.position.set(0, y0, zL);
  g.add(lower);
  const lenL = w + 0.6;
  addTo(lower, beakGeo(lenL, 0.5, 0.4, { end: 0.22, bend: 0.45, color: (c, t, zn) => clawColor(c, t, -zn) }), M.shell);
  for (let y = 0.7; y < lenL - 0.7; y += 0.5) addTo(lower, new THREE.SphereGeometry(0.1, 8, 6), M.tooth, 0, y, 0.36 + 0.45 * (y / lenL) ** 2);
  crab.lower = lower;
  // 钳掌：鼓鼓的一块，把两指连起来
  const palm = addTo(g, new THREE.SphereGeometry(1, 24, 18), M.red, 0, y0 - 0.55, midZ);
  palm.scale.set(0.95, 1.0, (zU - zL) / 2 + 0.45);

  // 身体：扁扁的蟹壳，前沿两排小刺
  const bodyY = y0 - 2.75, bodyZ = midZ + 0.5;
  const shellGeo = new THREE.SphereGeometry(1, 32, 20);
  shellGeo.scale(1.95, 1.4, 0.8);
  addTo(g, shellGeo, M.red, 0, bodyY, bodyZ);
  addTo(g, new THREE.SphereGeometry(1, 24, 16), M.belly, 0, bodyY, bodyZ - 0.22).scale.set(1.8, 1.25, 0.62);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const a = 0.35 + k * 0.3;
      const sp = addTo(g, new THREE.ConeGeometry(0.1, 0.3, 6), M.red, sx * Math.sin(a) * 1.92, bodyY + Math.cos(a) * 1.3, bodyZ + 0.1);
      sp.rotation.z = -sx * a;
    }
  }
  // 小臂：钳掌接到蟹壳
  limb(g, new THREE.Vector3(0, y0 - 1.2, midZ + 0.2), new THREE.Vector3(0, bodyY + 1.0, bodyZ), 0.42, M.red);

  // 眼柄（会晃）
  for (const sx of [-1, 1]) {
    const st = new THREE.Group();
    st.position.set(sx * 0.5, bodyY + 1.05, bodyZ + 0.45);
    g.add(st);
    addTo(st, new THREE.CylinderGeometry(0.08, 0.1, 0.75, 8), M.red, 0, 0, 0.37).rotation.x = Math.PI / 2;
    addTo(st, new THREE.SphereGeometry(0.2, 14, 10), M.eye, 0, 0, 0.82);
    addTo(st, new THREE.SphereGeometry(0.06, 8, 6), M.shine, sx * 0.06, 0.1, 0.92);
    crab.stalks.push(st);
  }

  // 小钳子（朝琴桥那边）
  const small = new THREE.Group();
  small.position.set(1.9, bodyY + 0.9, bodyZ + 0.1);
  small.rotation.z = -0.5;
  g.add(small);
  limb(small, new THREE.Vector3(-0.6, -0.5, 0), new THREE.Vector3(0, 0, 0), 0.2, M.red);
  addTo(small, new THREE.SphereGeometry(0.42, 16, 12), M.red, 0, 0.2, 0).scale.set(0.8, 1, 0.75);
  const sU = new THREE.Group();
  sU.position.set(0, 0.45, 0.12);
  small.add(sU);
  addTo(sU, beakGeo(0.9, 0.18, 0.15, { end: 0.3, bend: -0.12, color: clawColor }), M.shell);
  addTo(small, beakGeo(0.8, 0.17, 0.14, { end: 0.3, bend: 0.12, color: clawColor }), M.shell, 0, 0.45, -0.12);
  crab.small = sU;

  // 腿：两边各三条，向外撑开再往下
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const leg = new THREE.Group();
      leg.position.set(sx * 1.55, bodyY + 0.3 - k * 0.6, bodyZ - 0.1);
      g.add(leg);
      const knee = new THREE.Vector3(sx * 1.0, -0.15, 0.55);
      limb(leg, new THREE.Vector3(0, 0, 0), knee, 0.15, M.red);
      limb(leg, knee, new THREE.Vector3(sx * 1.45, -0.3, -0.9), 0.12, M.red);
      crab.legs.push(leg);
    }
  }

  crab.t0 = performance.now();
  crab.anim = (now) => {
    const open = biteCurve((now - crab.t0) / 650);
    upper.rotation.x = 0.5 * open;
    lower.rotation.x = -0.25 * Math.max(0, open);
    crab.stalks.forEach((s, i) => (s.rotation.y = Math.sin(now / 600 + i * 1.7) * 0.18));
    // 小钳子每 3 秒"咔咔"夹两下
    const ph = now % 3000;
    crab.small.rotation.x = ph < 500 ? Math.abs(Math.sin((ph / 500) * Math.PI * 2)) * 0.6 : 0;
    crab.legs.forEach((l, i) => (l.rotation.x = Math.sin(now / 260 + i * 1.3) * (ph > 2200 ? 0.08 : 0.015)));
  };
  return crab;
}

// ---------- 变调夹通用：沿 (y,z) 平面里一条光滑曲线扫出来的"臂"，沿 x 方向有宽度、四周倒圆 ----------
// path：控制点 [y,z]；T：厚度（数字或 t→厚度）；D：沿琴颈方向的宽度
function armGeo(path, T, D, bevel = 0.14, n = 48) {
  const pts = new THREE.SplineCurve(path.map(([y, z]) => new THREE.Vector2(y, z))).getSpacedPoints(n);
  const top = [], bot = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dy = b.x - a.x, dz = b.y - a.y, L = Math.hypot(dy, dz) || 1;
    const th = (typeof T === 'function' ? T(i / (pts.length - 1)) : T) / 2 - bevel;
    top.push([pts[i].x - (dz / L) * th, pts[i].y + (dy / L) * th]);
    bot.push([pts[i].x + (dz / L) * th, pts[i].y - (dy / L) * th]);
  }
  const s = new THREE.Shape();
  [...top, ...bot.reverse()].forEach(([u, v], i) => (i ? s.lineTo(u, v) : s.moveTo(u, v)));
  const depth = Math.max(0.01, D - 2 * bevel);
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 4 });
  geo.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, -depth / 2, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  geo.computeVertexNormals();
  return geo;
}
// 沿 x 绕的一卷弹簧钢丝
function coilGeo(r, len, turns, wire) {
  const pts = [];
  for (let i = 0; i <= turns * 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    pts.push(new THREE.Vector3(-len / 2 + (len * i) / (turns * 24), Math.cos(a) * r, Math.sin(a) * r));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 24, wire, 8, false);
}
// 琴颈背面的椭圆（中心在指板面附近）：φ=0 在正下方，φ>0 往高音弦一侧
const neckBack = (A, B, phi) => [A * Math.sin(phi), 0.06 - B * Math.cos(phi)];
const arc = (A, B, p0, p1, n = 9) => Array.from({ length: n }, (_, i) => neckBack(A, B, p0 + ((p1 - p0) * i) / (n - 1)));

// ---------- 变调夹：木夹子 ----------
// 一只放大的晾衣木夹：两片圆润的木条在弹簧处交叉，前端夹住琴颈，后端是捏手。
export function buildClothespin(g, { w, sz, neckR }) {
  const wood = new THREE.MeshPhysicalMaterial({ color: 0xe2bd86, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 });
  const wood2 = new THREE.MeshPhysicalMaterial({ color: 0xd6ab70, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 1, roughness: 0.3 });
  const felt = new THREE.MeshStandardMaterial({ color: 0x2f3a33, roughness: 0.95 });
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x5fb592, roughness: 0.45, clearcoat: 0.6 });
  const zU = sz + 0.62, zL = -neckR - 0.55;
  const yP = -w / 2 - 1.5, zP = (zU + zL) / 2; // 弹簧（转轴）
  const tip = w / 2 + 0.25;
  const mk = (sign) => { const grp = new THREE.Group(); grp.position.set(0, yP, zP); g.add(grp); return grp; };
  const up = mk(1), lo = mk(-1);
  const rel = (pts) => pts.map(([y, z]) => [y - yP, z - zP]);
  // 上片：夹口压弦，到弹簧处收窄（有个半圆凹槽卡弹簧），往外翘成捏手，末端加厚
  up.add(new THREE.Mesh(armGeo(rel([[tip, zU], [0, zU], [-w / 2, zU - 0.05], [yP + 0.6, zP + 0.62], [yP - 0.6, zP + 0.62], [yP - 3.6, zP + 1.55]]), (t) => 0.62 + 0.25 * Math.max(0, t - 0.75) * 4 - 0.12 * Math.exp(-(((t - 0.6) / 0.06) ** 2)), 1.35, 0.2), wood));
  lo.add(new THREE.Mesh(armGeo(rel([[tip - 0.4, zL + 0.25], ...arc(w / 2 - 0.1, neckR + 0.55, 0.75, -0.6, 5).slice(1), [yP + 0.6, zP - 0.62], [yP - 0.6, zP - 0.62], [yP - 3.6, zP - 1.55]]), (t) => 0.62 + 0.25 * Math.max(0, t - 0.75) * 4 - 0.12 * Math.exp(-(((t - 0.6) / 0.06) ** 2)), 1.35, 0.2), wood2));
  // 捏手末端刷一圈漆
  up.add(new THREE.Mesh(armGeo(rel([[yP - 2.7, zP + 1.17], [yP - 3.6, zP + 1.55]]), 0.98, 1.42, 0.22, 8), paint));
  lo.add(new THREE.Mesh(armGeo(rel([[yP - 2.7, zP - 1.17], [yP - 3.6, zP - 1.55]]), 0.98, 1.42, 0.22, 8), paint));
  // 夹口内侧的毛毡垫
  up.add(new THREE.Mesh(armGeo(rel([[tip - 0.1, sz + 0.2], [-w / 2 + 0.1, sz + 0.2]]), 0.24, 1.0, 0.08, 6), felt));
  lo.add(new THREE.Mesh(armGeo(rel(arc(w / 2 - 0.25, neckR + 0.12, 0.7, -0.7, 9)), 0.24, 1.0, 0.08, 16), felt));
  // 弹簧：一卷钢丝 + 两条压在木条上的弹簧臂
  const coil = new THREE.Mesh(coilGeo(0.5, 1.0, 5, 0.075), steel);
  coil.position.set(0, yP, zP);
  g.add(coil);
  for (const sgn of [1, -1]) limb(g, new THREE.Vector3(0.5, yP - 0.2, zP + sgn * 0.45), new THREE.Vector3(0.5, yP - 2.0, zP + sgn * 1.0), 0.07, steel);

  const pin = { t0: performance.now() };
  pin.anim = (now) => {
    // 夹上去：捏开 → 松手弹回
    const u = (now - pin.t0) / 600;
    const open = u < 0.35 ? Math.sin((u / 0.35) * Math.PI / 2) : u < 0.5 ? 1 - (u - 0.35) / 0.15 : u < 0.8 ? -0.08 * Math.sin(((u - 0.5) / 0.3) * Math.PI) : 0;
    up.rotation.x = 0.2 * open;
    lo.rotation.x = -0.2 * open;
  };
  return pin;
}

// ---------- 变调夹：经典扳机夹 ----------
// 上臂一根压弦横杆，下臂顺着琴颈背面弯成弧，两臂在低音弦外侧的转轴处交叉、往外伸成捏手。
// 金属颜色跟着吉他的五金走（金色、玫瑰金、黑……）
export function buildClassicCapo(g, { w, sz, neckR, metal }) {
  const body = new THREE.MeshPhysicalMaterial({ color: 0xd9dde2, metalness: 1, roughness: 0.3, ...(metal || {}), clearcoat: 0.5, clearcoatRoughness: 0.3 });
  body.roughness = Math.max(0.3, body.roughness);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 1, roughness: 0.3 });
  const zU = sz + 0.68, A = w / 2 + 0.25, B = neckR + 0.62;
  const yP = -w / 2 - 1.25, zP = (zU + 0.06 - B) / 2;
  const mk = () => { const grp = new THREE.Group(); grp.position.set(0, yP, zP); g.add(grp); return grp; };
  const up = mk(), lo = mk();
  const rel = (pts) => pts.map(([y, z]) => [y - yP, z - zP]);
  // 上臂：压弦横杆（末端微微上翘）→ 折到转轴 → 捏手
  up.add(new THREE.Mesh(armGeo(rel([[w / 2 + 0.45, zU + 0.12], [w / 2 - 0.4, zU], [-w / 2 + 0.2, zU], [yP + 0.55, zP + 0.55], [yP - 0.8, zP + 0.75], [yP - 4.2, zP + 2.3]]), 0.56, 1.3, 0.16), body));
  // 下臂：顺着琴颈背面的弧 → 转轴 → 捏手
  lo.add(new THREE.Mesh(armGeo(rel([...arc(A - 0.35, B, 0.85, -0.75, 7), [yP + 0.55, zP - 0.55], [yP - 0.8, zP - 0.75], [yP - 4.2, zP - 2.3]]), 0.5, 1.3, 0.16), body));
  // 橡胶：压弦垫、琴颈垫、两只捏手套
  up.add(new THREE.Mesh(armGeo(rel([[w / 2 + 0.1, sz + 0.24], [-w / 2 + 0.1, sz + 0.24]]), 0.34, 1.05, 0.12, 6), rubber));
  lo.add(new THREE.Mesh(armGeo(rel(arc(w / 2 - 0.2, neckR + 0.2, 0.75, -0.7, 9)), 0.32, 1.05, 0.12, 16), rubber));
  up.add(new THREE.Mesh(armGeo(rel([[yP - 2.0, zP + 1.12], [yP - 4.25, zP + 2.33]]), 0.78, 1.42, 0.3, 12), rubber));
  lo.add(new THREE.Mesh(armGeo(rel([[yP - 2.0, zP - 1.12], [yP - 4.25, zP - 2.33]]), 0.78, 1.42, 0.3, 12), rubber));
  // 转轴 + 弹簧
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.6, 20), body);
  axle.rotation.z = Math.PI / 2;
  axle.position.set(0, yP, zP);
  g.add(axle);
  for (const sx of [-1, 1]) {
    const capM = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 16), steel);
    capM.rotation.z = Math.PI / 2;
    capM.position.set(sx * 0.82, yP, zP);
    g.add(capM);
  }
  const coil = new THREE.Mesh(coilGeo(0.5, 0.9, 4, 0.08), steel);
  coil.position.set(0, yP, zP);
  g.add(coil);

  const capo = { t0: performance.now() };
  capo.anim = (now) => {
    const u = Math.min(1, (now - capo.t0) / 450);
    const open = u < 1 ? (1 - u) * (1 - u) : 0; // 松手：弹簧把夹子合上
    up.rotation.x = 0.4 * open;
    lo.rotation.x = -0.25 * open;
  };
  return capo;
}

// ---------- 变调夹：光棱（未来风）----------
// 一根深色晶体横杆压在弦上，底面一条光带；一圈细环绕过琴颈背面，在低音弦一侧的圆形枢纽处合上。
// 夹上去时光环从枢纽开始"画"一圈，之后光带随呼吸慢慢明暗。光的颜色跟着吉他外观走。
export function buildPrismCapo(g, { w, sz, neckR, glow = 0x6fd8ff }) {
  const base = new THREE.Color(glow);
  base.multiplyScalar(1 / Math.max(0.15, 0.2126 * base.r + 0.7152 * base.g + 0.0722 * base.b));
  const light = new THREE.MeshBasicMaterial({ color: base.clone() });
  light.userData.glow = true;
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x10131c, metalness: 0.4, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.6, iridescenceIOR: 1.5 });
  const frame = new THREE.MeshPhysicalMaterial({ color: 0x23262e, metalness: 0.85, roughness: 0.32 });
  const zU = sz + 0.5, A = w / 2 + 0.2, B = neckR + 0.4;
  const yH = -w / 2 - 0.75;
  // 横杆：截面是扁的六边形，两端削尖
  const bar = new THREE.Mesh(armGeo([[w / 2 + 0.7, zU + 0.05], [0, zU], [yH, zU]], (t) => 0.62 - 0.3 * Math.max(0, 1 - t * 6), 0.95, 0.12), glass);
  g.add(bar);
  // 横杆顶面两条细光线（从正上方看也能看见）+ 底面一条压弦的光带
  for (const sx of [-1, 1]) {
    const ln = new THREE.Mesh(new THREE.BoxGeometry(0.07, w / 2 + 0.3 - yH, 0.05), light);
    ln.position.set(sx * 0.3, (w / 2 + 0.3 + yH) / 2, zU + 0.3);
    g.add(ln);
  }
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, w + 0.3, 0.06), light);
  strip.position.set(0, 0.15, zU - 0.33);
  g.add(strip);
  // 背面细环：从横杆高音端绕过琴颈背面回到枢纽
  const ringPts = [[w / 2 + 0.55, zU - 0.1], [A + 0.1, 0.06 - B * 0.2], ...arc(A, B, 1.1, -1.25, 13), [yH, zU - 0.5]].map(([y, z]) => new THREE.Vector3(0, y, z));
  const curve = new THREE.CatmullRomCurve3(ringPts);
  const ringGeo = new THREE.TubeGeometry(curve, 120, 0.2, 10, false);
  const ring = new THREE.Mesh(ringGeo, frame);
  g.add(ring);
  const lineGeo = new THREE.TubeGeometry(curve, 120, 0.075, 8, false);
  const line = new THREE.Mesh(lineGeo, light);
  line.position.x = 0.17;
  g.add(line);
  const line2 = new THREE.Mesh(lineGeo, light);
  line2.position.x = -0.17;
  g.add(line2);
  // 枢纽：圆盘 + 发光圈
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 1.15, 32), frame);
  hub.rotation.z = Math.PI / 2;
  hub.position.set(0, yH, zU - 0.25);
  g.add(hub);
  for (const sx of [-1, 1]) {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 8, 40), light);
    halo.rotation.y = Math.PI / 2;
    halo.position.set(sx * 0.6, yH, zU - 0.25);
    g.add(halo);
  }
  const capo = { t0: performance.now() };
  const N = lineGeo.index.count;
  capo.anim = (now) => {
    const u = (now - capo.t0) / 700;
    // 光环从枢纽那头画出来（反着画：曲线终点在枢纽）
    const k = Math.min(1, Math.max(0, u));
    const cnt = Math.floor(N * (1 - Math.pow(1 - k, 3)) / 6) * 6;
    lineGeo.setDrawRange(N - cnt, cnt);
    const flash = u < 1.4 ? Math.max(0, 1 - Math.abs(u - 1) * 2.5) : 0;
    light.color.copy(base).multiplyScalar(1.0 + 0.15 * Math.sin(now / 600) + 1.2 * flash);
  };
  return capo;
}