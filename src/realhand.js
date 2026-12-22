// 写实手：加载带骨骼的手部模型（WebXR generic-hand，MIT 许可），
// 把 hands.js 里 IK 算好的关节位置直接写进模型的骨骼，皮肤跟着骨骼平滑变形。
// 模型约定：每个关节的 -Z 沿骨头指向下一个关节，+Y 指向手背；所有关节都是 Armature 的直接子节点。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { paintSkin } from './skin.js';

const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
const PH = ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'];
const THUMB = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'];

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _p = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class RealHand {
  // S：模型单位（米）→ 场景单位（约厘米）的缩放
  constructor(parent, url, skin, nailMats, thumbNailMat, S = 104, onReady) {
    this.S = S;
    this.ready = false;
    this.root = new THREE.Group();
    this.root.visible = false;
    parent.add(this.root);
    new GLTFLoader().load(
      url,
      (g) => { this.init(g.scene, skin, nailMats, thumbNailMat); onReady && onReady(); },
      undefined,
      (e) => console.warn('写实手模型加载失败：', e),
    );
  }

  init(scene, skin, nailMats, thumbNailMat) {
    const S = this.S;
    scene.scale.setScalar(S);
    this.root.add(scene);
    const bones = (this.bones = {});
    scene.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isSkinnedMesh) {
        o.material = skin;
        o.frustumCulled = false; // 骨骼会把手挪到很远的地方，静止姿势的包围盒不准
        this.mesh = o;
      }
    });
    paintSkin(this.mesh); // 分区肤色：指节偏红、指尖偏粉、掌心偏浅
    const P = (n) => bones[n].position.clone();
    const dist = (a, b) => P(a).distanceTo(P(b)) * S;

    // 量一下每个指尖的真实形状：模型的 tip 关节并不在指尖最末端，指尖网格还要往外伸约 1 厘米
    const tipShape = (distalName, tipName) => this.measureTip(distalName, tipName);
    this.tips = FINGERS.map((f) => tipShape(`${f}-phalanx-distal`, `${f}-tip`));
    this.thumbTip = tipShape('thumb-phalanx-distal', 'thumb-tip');

    // 各节长度：IK 用模型自己的比例；最后一节量到"指肚中心"（IK 的指尖目标就是指肚中心），指尖才能准确落在弦上
    this.lens = FINGERS.map((f, i) => [dist(`${f}-${PH[0]}`, `${f}-${PH[1]}`), dist(`${f}-${PH[1]}`, `${f}-${PH[2]}`), this.tips[i].padLen * S]);
    this.thumbLens = [dist(THUMB[0], THUMB[1]), dist(THUMB[1], THUMB[2]), this.thumbTip.padLen * S];
    // tip 关节到远端指节的真实距离（摆骨骼时用）
    this.tipJointLen = FINGERS.map((f) => P(`${f}-${PH[2]}`).distanceTo(P(`${f}-tip`)) * S);
    this.thumbTipJointLen = P(THUMB[2]).distanceTo(P(THUMB[3])) * S;

    // 手腕和掌骨相对指根一排的位置（在手掌坐标系里），换算到当前姿势时手掌形状不变
    const K = FINGERS.map((f) => P(`${f}-${PH[0]}`));
    const kMid = K.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(0.25);
    const e2 = P('wrist').sub(kMid).normalize();
    const e1 = K[3].clone().sub(K[0]);
    e1.addScaledVector(e2, -e1.dot(e2)).normalize();
    const e3 = new THREE.Vector3().crossVectors(e1, e2).normalize();
    if (e3.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(bones.wrist.quaternion)) < 0) e3.negate();
    const local = (n) => { const v = P(n).sub(kMid); return [v.dot(e1) * S, v.dot(e2) * S, v.dot(e3) * S]; };
    this.palmOffsets = { wrist: local('wrist') };
    for (const f of FINGERS) this.palmOffsets[`${f}-metacarpal`] = local(`${f}-metacarpal`);

    // 指甲上的颜色标记：按量出来的指尖形状，贴在指尖那一节手背一侧的表面上（骨骼本地单位是米）
    const nailGeo = new THREE.SphereGeometry(1, 20, 12);
    const addNail = (boneName, mat, t) => {
      const nail = new THREE.Mesh(nailGeo, mat);
      nail.scale.set(t.halfW * 0.62, 0.0011, t.end * 0.2);
      nail.position.set(t.cx, t.dorsalY - 0.0006, -t.end * 0.64);
      nail.rotation.x = 0.08; // 顺着指尖往下收的弧度
      bones[boneName].add(nail);
    };
    FINGERS.forEach((f, i) => addNail(`${f}-phalanx-distal`, nailMats[i], this.tips[i]));
    addNail('thumb-phalanx-distal', thumbNailMat, this.thumbTip);
    this.ready = true;
  }

  // 在远端指节的本地坐标里量指尖：末端有多远、指肚中心在哪、手背一侧表面的高度、宽度
  measureTip(distalName, tipName) {
    const mesh = this.mesh, sk = mesh.skeleton, g = mesh.geometry;
    const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const bi = sk.bones.indexOf(this.bones[distalName]), ti = sk.bones.indexOf(this.bones[tipName]);
    const inv = sk.boneInverses[bi];
    const pts = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) { const j = si.getComponent(i, k); if (j === bi || j === ti) w += sw.getComponent(i, k); }
      if (w < 0.6) continue;
      pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(inv).clone());
    }
    const end = -Math.min(...pts.map((p) => p.z)); // 指尖末端离远端指节多远
    const r = (Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))) / 2; // 指尖粗细（半径）
    // 指甲所在的那一段（指尖往回 25%–50% 处）的手背表面高度、左右宽度
    const band = pts.filter((p) => -p.z > end * 0.5 && -p.z < end * 0.78);
    const xs = band.map((p) => p.x);
    return {
      end,
      padLen: Math.max(end - r, 0.004), // 远端指节 → 指肚中心
      dorsalY: Math.max(...band.map((p) => p.y)),
      halfW: (Math.max(...xs) - Math.min(...xs)) / 2,
      cx: (Math.max(...xs) + Math.min(...xs)) / 2,
    };
  }

  setJoint(name, pos, toward, dorsal) {
    const b = this.bones[name];
    if (!b) return;
    _z.subVectors(pos, toward).normalize(); // -Z 指向下一个关节
    _y.copy(dorsal).addScaledVector(_z, -dorsal.dot(_z));
    if (_y.lengthSq() < 1e-8) _y.set(0, 1, 0).addScaledVector(_z, -_z.y);
    _y.normalize();
    _x.crossVectors(_y, _z);
    _m.makeBasis(_x, _y, _z);
    b.quaternion.setFromRotationMatrix(_m);
    b.position.copy(pos).divideScalar(this.S);
  }

  // 按 HandModel 当前的关节点摆骨骼；返回模型手腕的位置（前臂从这里接出去）
  sync(H) {
    if (!this.ready) return null;
    const { e1, e2, e3, kMid } = H.F;
    const at = (off, out) => out.copy(kMid).addScaledVector(e1, off[0]).addScaledVector(e2, off[1]).addScaledVector(e3, off[2]);
    const wrist = at(this.palmOffsets.wrist, this.wristPos || (this.wristPos = new THREE.Vector3()));
    // 手腕关节顺着前臂的轴线（肘→手腕）摆：手和前臂之间的弯折落在模型手掌的蒙皮里，平滑过渡，接口处截面与前臂对齐
    const fwd = (this._fwd ||= new THREE.Vector3()).subVectors(wrist, H.elbow).normalize().add(wrist);
    this.setJoint('wrist', wrist, fwd, e3);
    const dorsal = new THREE.Vector3();
    H.fingers.forEach((fg, i) => {
      const f = FINGERS[i];
      const meta = at(this.palmOffsets[`${f}-metacarpal`], _p.clone());
      this.setJoint(`${f}-metacarpal`, meta, fg.pts[0], e3);
      this.syncChain(fg, PH.map((s) => `${f}-${s}`), this.tipJointLen[i], dorsal);
    });
    this.syncChain(H.thumb, THUMB, this.thumbTipJointLen, dorsal);
    return wrist;
  }

  // 一根手指的四个关节；tip 关节放在模型里原本的位置（远端指节往前 tipLen），而不是 IK 的指肚中心
  syncChain(fg, names, tipLen, dorsal) {
    const tip = this._tip || (this._tip = new THREE.Vector3());
    for (let j = 0; j < 4; j++) {
      const a = fg.pts[Math.min(j, 2)], b = fg.pts[Math.min(j, 2) + 1];
      _x.subVectors(b, a).normalize();
      dorsal.crossVectors(_x, fg.hinge);
      if (j < 3) this.setJoint(names[j], fg.pts[j], fg.pts[j + 1], dorsal);
      else {
        tip.copy(fg.pts[2]).addScaledVector(_x, tipLen);
        this.setJoint(names[j], tip, _p.copy(tip).add(_x), dorsal);
      }
    }
  }
}
