// 3D 吉他场景：琴体、指板、琴弦振动、左手指位标记、右手拨片/指弹动画
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FINGER_COLORS, RH_COLORS } from './theory.js';
import { Hands } from './hands.js';
import { inlayGeometry, buildToucan, buildCrab, buildClothespin, buildClassicCapo, buildPrismCapo } from './looks.js';
import { buildFinish, loadWoods, labelTex, FINISH, METALS } from './finishes.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ---------- 尺寸（单位约为厘米）----------
// 坐标：x 沿琴颈（琴头在 -x，琴桥在 +x），1 弦在 +y、6 弦在 -y，琴面朝 +z。
// 这正是演奏者低头看琴时看到的方向，与六线谱"上面是 1 弦"一致。
const SCALE = 64.8;
const NUT_X = -44.8;
const BRIDGE_X = NUT_X + SCALE;
const FRETS = 20;
const FB_TOP = 1.0;
const FB_END = 0.2;
const PICK_X = 11;
// 拨片朝向：尖端朝下扎向琴弦；拨片面大致朝扫弦方向（±y）；面内横向 = 拇指方向（朝琴颈）
const PICK_N = new THREE.Vector3(0.48, 0.88, 0).normalize();
const PICK_UP = new THREE.Vector3(0, 0, 1);
const PICK_AX = new THREE.Vector3().crossVectors(PICK_UP, PICK_N);
const PICK_Q0 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(PICK_AX, PICK_UP, PICK_N));
const _pq = new THREE.Quaternion();
// a > 0：尖端往低音弦一侧（-y）倾，下扫时尖端拖在后面
const tiltPick = (pick, a) => pick.quaternion.copy(PICK_Q0).premultiply(_pq.setFromAxisAngle(PICK_AX, a));
const HOLE_X = 4.5;
const HOLE_R = 4.2;

export const fretX = (n) => (n <= 0 ? NUT_X : NUT_X + SCALE * (1 - Math.pow(2, -n / 12)));
const fbHalfW = (x) => THREE.MathUtils.lerp(2.2, 2.85, (x - NUT_X) / (FB_END - NUT_X));
const spread = (x) => THREE.MathUtils.lerp(3.6, 5.4, (x - NUT_X) / SCALE);
export const stringY = (s, x) => (spread(x) * (3.5 - s)) / 5;
const stringZ = (x) => THREE.MathUtils.lerp(1.22, 1.55, (x - NUT_X) / SCALE);
// 手指按在品丝稍后方
const fingerX = (f) => fretX(f - 1) + 0.72 * (fretX(f) - fretX(f - 1));
// 琴颈背面的半厚度（到琴身之后按琴身处理）
const neckR = (x) => (x > -9 ? 2.6 : THREE.MathUtils.lerp(2.2, 2.75, (x - (NUT_X - 0.5)) / (-9 - NUT_X + 1)) * 0.85);

const STRING_RADIUS = { 1: 0.06, 2: 0.07, 3: 0.09, 4: 0.11, 5: 0.13, 6: 0.15 };

// ---------- 画布贴图 ----------
const labelCache = new Map();
function labelTexture(text, { bg = null, fg = '#fff', size = 128, font = 'bold 72px system-ui', ring = null } = {}) {
  const key = [text, bg, fg, size, font, ring].join('|');
  if (labelCache.has(key)) return labelCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2); g.fill();
  }
  if (ring) {
    g.strokeStyle = ring; g.lineWidth = size * 0.08;
    g.beginPath(); g.arc(size / 2, size / 2, size / 2 - size * 0.1, 0, Math.PI * 2); g.stroke();
  }
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, size / 2, size / 2 + size * 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  labelCache.set(key, t);
  return t;
}

function textSprite(text, opts, scale = 1) {
  const m = new THREE.SpriteMaterial({ map: labelTexture(text, opts), depthTest: false, transparent: true });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(scale);
  s.renderOrder = 10;
  return s;
}

function wideTextSprite(text, color, height = 1.2) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = 'bold 56px system-ui, "Microsoft YaHei"';
  const w = Math.ceil(g.measureText(text).width) + 40;
  c.width = w; c.height = 80;
  g.font = 'bold 56px system-ui, "Microsoft YaHei"';
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, 44);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set((height * w) / 80, height, 1);
  s.renderOrder = 11;
  return s;
}

// 星空面板的星星一颗颗各自闪：自发光贴图（只有星星）× 按位置散列出来的相位，随时间明灭
function twinkle(mat, starTex, timeU) {
  mat.emissiveMap = starTex;
  mat.emissive = new THREE.Color(0xffffff);
  mat.emissiveIntensity = 1.5;
  mat.userData.twinkle = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.fragmentShader = 'uniform float uTime;\n' + sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `vec4 emC = texture2D( emissiveMap, vEmissiveMapUv );
       vec2 vUvT = vEmissiveMapUv; ${TWINKLE}
       totalEmissiveRadiance *= emC.rgb * tw;`
    );
  };
  mat.customProgramCacheKey = () => 'twinkle';
}

// 三渲二：卡通材质（三级明暗）+ 背面外扩的黑色描边
const TOON_GRAD = (() => {
  const t = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
function toToon(m) {
  if (!m || m.userData.glow) return m;
  const t = new THREE.MeshToonMaterial({ color: m.color ? m.color.clone() : 0xffffff, map: m.map || null, gradientMap: TOON_GRAD, side: m.side, transparent: m.transparent, depthWrite: m.depthWrite });
  if (m.emissive) { t.emissive.copy(m.emissive); t.emissiveIntensity = m.emissiveIntensity; }
  // 美漫三渲二：全部实时算（跟着灯光、阴影、镜头角度变），不靠贴图——
  //   暗部：屏幕空间的印刷网点，越暗点越大；最暗处叠斜排线（手的影子扫过去，网点跟着动）
  //   边缘光：视线掠过表面的地方出现一圈彩色网点（亮面青色、暗面品红），转镜头就会流动
  //   高光：硬边白色光斑 + 一圈渐小的网点，跟着镜头在琴面上滑
  t.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
      {
        vec3 Nv = normalize( normal );
        vec3 Vv = normalize( vViewPosition );
        float lumL = dot( outgoingLight, vec3( 0.299, 0.587, 0.114 ) );
        float lumB = max( dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ), 0.04 );
        float sh = clamp( lumL / lumB, 0.0, 1.5 );
        vec2 p = gl_FragCoord.xy;
        vec2 c = fract( mat2( 0.7071, -0.7071, 0.7071, 0.7071 ) * p / 7.0 ) - 0.5;
        float d = length( c );
        // 暗部网点 + 排线
        float r = clamp( ( 0.82 - sh ) * 1.1, 0.0, 0.52 );
        // 墨色：深墨蓝（线性空间）。网点和排线是印上去的墨，不是把底色压暗
        vec3 ink = vec3( 0.014, 0.023, 0.058 );
        outgoingLight = mix( outgoingLight, ink, 0.85 * ( 1.0 - smoothstep( r - 0.07, r + 0.07, d ) ) );
        float hatch = step( fract( ( p.x - p.y ) / 5.0 ), 0.38 ) * ( 1.0 - smoothstep( 0.42, 0.5, sh ) );
        outgoingLight = mix( outgoingLight, ink, 0.9 * hatch );
        // 边缘光网点
        float rim = 1.0 - max( dot( Nv, Vv ), 0.0 );
        float rr = clamp( ( rim - 0.45 ) * 1.4, 0.0, 0.55 );
        // 边缘光：亮面珊瑚红、暗面青绿（和面板配色同一套）
        vec3 rimCol = mix( vec3( 0.05, 0.48, 0.43 ), vec3( 1.0, 0.1, 0.076 ), smoothstep( 0.5, 0.9, sh ) );
        outgoingLight = mix( outgoingLight, rimCol, ( 1.0 - smoothstep( rr - 0.07, rr + 0.07, d ) ) * step( 0.01, rr ) );
        // 硬边高光
        #if NUM_DIR_LIGHTS > 0
          float spec = pow( max( dot( Nv, normalize( directionalLights[ 0 ].direction + Vv ) ), 0.0 ), 120.0 );
          float hr = clamp( ( spec - 0.45 ) * 1.3, 0.0, 0.55 );
          outgoingLight = mix( outgoingLight, vec3( 0.95, 0.92, 0.84 ), max( smoothstep( 0.88, 0.9, spec ), ( 1.0 - smoothstep( hr - 0.07, hr + 0.07, d ) ) * step( 0.01, hr ) ) );
        #endif
      }
      #include <opaque_fragment>`);
  };  t.customProgramCacheKey = () => 'comic';
  return t;
}
const NO_OUTLINE = new Set(['Interior', 'InteriorSides', 'Braces', 'Label', 'Logo', 'Purfling', 'Rosette', 'PinDots', 'PickupPoles', 'Glow', 'GlowTop', 'GlowSide', 'GlowHole', 'HeadVeneer', 'TrussCover', 'BindingTop', 'BindingBack']);

// 民谣琴头：3+3 弦钮（和 Blender 脚本里的一致）
const DEFAULT_HEAD = { o: [NUT_X - 0.45, 0, FB_TOP - 0.2], rot: -0.22, posts: { 4: [-4, -1.6], 5: [-9, -1.9], 6: [-14, -2.2], 3: [-4, 1.6], 2: [-9, 1.9], 1: [-14, 2.2] } };

// 泛光那一遍用的材质
const BLOOM_BLACK = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
const BLOOM_SKIP = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
function bloomMaterial(m, timeU) {
  if (m.userData.glow) return m; // 灯带、光棱夹的光：本来就是纯发光
  if (m.emissive && m.emissiveIntensity > 0 && m.emissive.r + m.emissive.g + m.emissive.b > 0.02) {
    let b = m.userData.bloomMat;
    if (!b) {
      b = m.userData.bloomMat = new THREE.MeshBasicMaterial({ map: m.emissiveMap || null, side: m.side });
      if (m.userData.twinkle) twinkleBasic(b, timeU);
    }
    b.color.copy(m.emissive).multiplyScalar(m.emissiveIntensity);
    return b;
  }
  if (m.transparent && (m.opacity < 0.99 || !m.depthWrite)) return BLOOM_SKIP;
  return BLOOM_BLACK;
}
const TWINKLE = `vec2 cell = floor( vUvT * vec2( 820.0, 560.0 ) );
       float ph = fract( sin( dot( cell, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
       float tw = 0.3 + 0.7 * pow( 0.5 + 0.5 * sin( uTime * ( 1.3 + ph * 2.2 ) + ph * 6.2831 ), 2.0 );`;
function twinkleBasic(mat, timeU) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.fragmentShader = 'uniform float uTime;\n' + sh.fragmentShader.replace(
      '#include <map_fragment>',
      `vec2 vUvT = vMapUv; ${TWINKLE}
       diffuseColor *= vec4( texture2D( map, vMapUv ).rgb * tw, 1.0 );`
    );
  };
  mat.customProgramCacheKey = () => 'twinkleB';
}

// 樱花外观：几十片花瓣在琴周围慢慢往"画面下方"飘落（跟着镜头的上方向走，竖屏也对）
function makePetals(count = 46) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.5);
  shape.bezierCurveTo(0.55, -0.2, 0.5, 0.45, 0.12, 0.55);
  shape.lineTo(0, 0.42);
  shape.lineTo(-0.12, 0.55);
  shape.bezierCurveTo(-0.5, 0.45, -0.55, -0.2, 0, -0.5);
  const geo = new THREE.ShapeGeometry(shape, 6);
  const mat = new THREE.MeshStandardMaterial({ color: 0xf7b6c6, roughness: 0.55, side: THREE.DoubleSide, emissive: 0x3a1018 });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  const rnd = Math.random;
  mesh.userData.p = Array.from({ length: count }, () => ({
    pos: new THREE.Vector3(-20 + rnd() * 66, -30 + rnd() * 60, 2 + rnd() * 22),
    spin: new THREE.Vector3(rnd() * 6, rnd() * 6, rnd() * 6),
    w: new THREE.Vector3(0.6 + rnd(), 0.4 + rnd(), 0.5 + rnd()),
    s: 0.7 + rnd() * 0.6,
    v: 2.2 + rnd() * 1.6,
    ph: rnd() * 6.28,
  }));
  return mesh;
}
const _pm = new THREE.Matrix4(), _pq2 = new THREE.Quaternion(), _pe = new THREE.Euler(), _ps = new THREE.Vector3(), _pd = new THREE.Vector3(), _pr = new THREE.Vector3();
// 反射用的“影棚”：深色四周 + 上方一条长柔光箱 + 侧面一块小的 + 暖色地面反光。
// 亮漆琴面会映出细长的高光带，而不是整块发白（RoomEnvironment 的灯箱太亮太大）。
function studioEnvironment() {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = mix(vec3(0.10,0.085,0.075), vec3(0.16,0.16,0.18), smoothstep(-0.4,0.6,h)); gl_FragColor = vec4(c,1.); }',
    })
  );
  env.add(sky);
  const box = (w, h, pos, k, tint = 0xffffff) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  box(70, 4, [0, 26, 36], 1.6);              // 正上方偏前：横跨琴身的长条高光
  box(4, 26, [-40, 4, 18], 0.9, 0xfff0dd);   // 左侧（琴头方向）一条竖的暖色窄光
  box(30, 30, [20, -30, 30], 0.35, 0xffd9b0); // 下方地面的暖色反光
  return env;
}
// ---------- 琴弦（可振动的自定义管体）----------
class GuitarString {
  constructor(s, scene) {
    this.s = s;
    this.seg = 160;
    this.radial = 6;
    const r = STRING_RADIUS[s];
    const pos = [], idx = [];
    for (let i = 0; i <= this.seg; i++) {
      const x = NUT_X + (SCALE * i) / this.seg;
      const y = stringY(s, x), z = stringZ(x);
      for (let k = 0; k < this.radial; k++) {
        const a = (k / this.radial) * Math.PI * 2;
        pos.push(x, y + Math.cos(a) * r, z + Math.sin(a) * r);
      }
    }
    for (let i = 0; i < this.seg; i++)
      for (let k = 0; k < this.radial; k++) {
        const a = i * this.radial + k, b = i * this.radial + ((k + 1) % this.radial);
        const c = a + this.radial, d = b + this.radial;
        idx.push(a, c, b, b, c, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    this.base = Float32Array.from(pos);
    this.geo = geo;
    const wound = s >= 3;
    this.mat = new THREE.MeshStandardMaterial({
      color: wound ? 0xc9a063 : 0xdfe4ea, metalness: 1, roughness: wound ? 0.38 : 0.25,
      emissive: 0x000000,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    scene.add(this.mesh);
    this.amp = 0;
    this.phase = 0;
    this.stopX = NUT_X;
    this.glow = new THREE.Color();
    this.glowAmt = 0;
  }
  pluck(fret, color) {
    this.amp = 0.22;
    this.stopX = fretX(fret);
    // 按亮度归一化：蓝色、红色这些暗色也能亮到泛光阈值以上
    this.glow.set(color);
    const L = 0.2126 * this.glow.r + 0.7152 * this.glow.g + 0.0722 * this.glow.b;
    this.glow.multiplyScalar(1 / Math.max(0.15, L));
    this.glowAmt = 1;
  }
  mute() { this.amp = Math.min(this.amp, 0.02); }
  update(dt) {
    if (this.glowAmt > 0) {
      this.glowAmt = Math.max(0, this.glowAmt - dt * 1.6);
      this.mat.emissive.copy(this.glow).multiplyScalar(this.glowAmt * this.glowAmt * 0.28);
    }
    if (this.amp < 0.002 && this.amp !== -1) {
      if (this.amp > 0) { this.amp = 0; this.geo.attributes.position.array.set(this.base); this.geo.attributes.position.needsUpdate = true; }
      return;
    }
    this.amp *= Math.exp(-dt * 2.2);
    this.phase += dt * Math.PI * 2 * (17 + this.s * 1.7);
    const arr = this.geo.attributes.position.array;
    const span = BRIDGE_X - this.stopX;
    const sinp = Math.sin(this.phase);
    for (let i = 0; i <= this.seg; i++) {
      const x = this.base[i * this.radial * 3];
      let d = 0;
      if (x > this.stopX) {
        const u = (x - this.stopX) / span;
        d = this.amp * Math.sin(Math.PI * u) * sinp;
      }
      for (let k = 0; k < this.radial; k++) {
        const o = (i * this.radial + k) * 3;
        arr[o + 1] = this.base[o + 1] + d;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

// ---------- 鳄鱼变调夹的建模 ----------
const SKIN_TOP = new THREE.Color(0x3b8a35);
const SKIN_BELLY = new THREE.Color(0xd3df8f);

// 按高度给顶点上色：上面深绿，下面浅黄（肚皮）
function skinColors(geo, zMin, zMax) {
  const p = geo.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const t = THREE.MathUtils.smoothstep((p.getZ(i) - zMin) / (zMax - zMin), 0.2, 0.7);
    c.copy(SKIN_BELLY).lerp(SKIN_TOP, t);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

// 沿 y 方向、从 -y 端到 +y 端逐渐变细的胶囊（用来做颚、身体）
function taperCapsule(r, len, { endScale = 0.6, sx = 1, sz = 1 } = {}) {
  const geo = new THREE.CapsuleGeometry(r, Math.max(0.01, len), 10, 20);
  const p = geo.attributes.position;
  const total = len + 2 * r;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + total / 2) / total;
    const s = THREE.MathUtils.lerp(1, endScale, t);
    p.setX(i, p.getX(i) * s * sx);
    p.setZ(i, p.getZ(i) * s * sz);
  }
  geo.computeVertexNormals();
  return geo;
}

// 一片凸起的菱形鳞甲
function scute(parent, M, x, y, z, size) {
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), M.scute);
  m.scale.set(0.9, 1.25, 0.55);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function buildCrocodile(g, M, { w, sz, neckR }) {
  const croc = { eyes: [], tailSegs: [] };
  const y0 = -w / 2 - 0.35; // 嘴角（上下颚的铰链）在低音弦一侧
  const zU = sz + 0.62; // 上颚中心高度
  const zL = -neckR - 0.5; // 下颚中心高度
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // 舌头 = 压弦垫；下面那条压在琴颈背后
  add(g, new THREE.BoxGeometry(0.72, w, 0.26), M.mouth, 0, 0, sz + 0.12);
  add(g, new THREE.BoxGeometry(0.66, w * 0.85, 0.2), M.mouth, 0, -w * 0.06, -neckR - 0.12);

  // ---- 上颚（绕嘴角转动，用来做咬合动画）----
  const upper = new THREE.Group();
  upper.position.set(0, y0, zU);
  g.add(upper);
  const spanU = w + 1.25;
  const rU = 0.5, jsx = 1.6, jsz = 0.7;
  const jawU = taperCapsule(rU, spanU - 2 * rU, { endScale: 0.6, sx: jsx, sz: jsz });
  skinColors(jawU, -rU * jsz, rU * jsz);
  add(upper, jawU, M.skin, 0, spanU / 2, 0);
  const sAt = (y, span) => THREE.MathUtils.lerp(1, 0.6, y / span);
  for (let y = 0.55; y < spanU - 0.35; y += 0.42) {
    const s = sAt(y, spanU);
    const big = y > spanU - 0.9; // 吻端的大獠牙
    for (const sx of [-1, 1]) {
      // 牙齿从嘴边露出来，朝下略向外，从上面也能看到一排白牙
      const tooth = add(upper, new THREE.ConeGeometry(big ? 0.11 : 0.08, big ? 0.42 : 0.3, 6), M.tooth, sx * (rU * jsx * s + 0.02), y, -rU * jsz * s * 0.35);
      tooth.rotation.set(-Math.PI / 2, sx * 0.45, 0);
    }
  }
  // 吻部背上一排小鳞脊
  for (let y = 0.9; y < spanU - 1.1; y += 0.6) {
    const s = sAt(y, spanU);
    scute(upper, M, 0, y, rU * jsz * s - 0.02, 0.12 * s + 0.04);
  }
  // 鼻孔
  for (const sx of [-1, 1]) {
    const yN = spanU - 0.5, s = sAt(yN, spanU);
    add(upper, new THREE.SphereGeometry(0.12, 12, 10), M.scute, sx * 0.16, yN, rU * jsz * s + 0.02);
    add(upper, new THREE.SphereGeometry(0.05, 8, 6), M.nostril, sx * 0.16, yN + 0.02, rU * jsz * s + 0.12);
  }
  croc.upper = upper;

  // ---- 下颚 ----
  const lower = new THREE.Group();
  lower.position.set(0, y0, zL);
  g.add(lower);
  const spanL = w + 0.55;
  const rL = 0.45;
  const jawL = taperCapsule(rL, spanL - 2 * rL, { endScale: 0.6, sx: 1.2, sz: 0.65 });
  skinColors(jawL, -rL * 0.65, rL * 0.65);
  add(lower, jawL, M.skin, 0, spanL / 2, 0);
  for (let y = 0.55; y < spanL - 0.35; y += 0.45) {
    const s = sAt(y, spanL);
    for (const sx of [-1, 1]) {
      const tooth = add(lower, new THREE.ConeGeometry(0.065, 0.22, 6), M.tooth, sx * rL * 1.2 * s * 0.8, y, rL * 0.65 * s + 0.07);
      tooth.rotation.x = Math.PI / 2; // 朝上
    }
  }
  croc.lower = lower;

  // ---- 嘴角（连接上下颚的腮帮）----
  const cheekLen = Math.max(0.1, zU - zL - 0.6);
  const cheekGeo = new THREE.CapsuleGeometry(0.55, cheekLen, 8, 16);
  cheekGeo.rotateX(Math.PI / 2);
  cheekGeo.scale(1.15, 1, 1);
  cheekGeo.translate(0, 0, (zU + zL) / 2);
  skinColors(cheekGeo, zL - 3, zL + 1.2); // 只有最下面一点是浅色
  cheekGeo.computeVertexNormals();
  add(g, cheekGeo, M.skin, 0, y0 - 0.1, 0);
  // 嘴里粉色的一片（从侧面能看到张开的嘴）
  const gum = add(g, new THREE.BoxGeometry(0.5, 0.5, cheekLen), M.mouth, 0, y0 + 0.25, (zU + zL) / 2);
  gum.scale.x = 0.9;

  // ---- 头顶和眼睛 ----
  const headGeo = new THREE.SphereGeometry(1, 24, 18);
  headGeo.scale(0.95, 1.15, 0.7);
  headGeo.translate(0, y0 - 0.55, zU + 0.05);
  skinColors(headGeo, zU - 0.65, zU + 0.75);
  add(g, headGeo, M.skin);
  for (const sx of [-1, 1]) {
    const ex = sx * 0.45, ey = y0 - 0.25, ez = zU + 0.6;
    add(g, new THREE.SphereGeometry(0.4, 18, 14), M.socket, ex, ey, ez); // 眼眶
    const eye = new THREE.Group();
    eye.position.set(ex + sx * 0.05, ey + 0.08, ez + 0.16);
    g.add(eye);
    add(eye, new THREE.SphereGeometry(0.31, 22, 16), M.eye);
    const pupil = add(eye, new THREE.SphereGeometry(0.12, 12, 10), M.pupil, 0, 0.04, 0.25);
    pupil.scale.set(0.32, 1.5, 0.45); // 竖着的细瞳孔
    add(eye, new THREE.SphereGeometry(0.055, 8, 6), M.shine, sx * 0.09, 0.12, 0.29);
    croc.eyes.push(eye);
  }

  // ---- 身体（伸出琴颈外，当把手）----
  const bodyR = 0.85, bodyLen = 3.0, bsx = 1.15, bsz = 0.62;
  const bodyGeo = taperCapsule(bodyR, bodyLen, { endScale: 0.62, sx: bsx, sz: bsz });
  bodyGeo.rotateZ(Math.PI); // 粗的一端朝头
  const bodyTotal = bodyLen + 2 * bodyR;
  const bodyFront = y0 - 0.9;
  const bodyCY = bodyFront - bodyTotal / 2 + 0.5;
  const bodyZ = zU - 0.35;
  skinColors(bodyGeo, -bodyR * bsz, bodyR * bsz);
  add(g, bodyGeo, M.skin, 0, bodyCY, bodyZ);
  const bodyTop = (yy) => {
    const t = (bodyCY + bodyTotal / 2 - yy) / bodyTotal;
    return bodyZ + bodyR * bsz * THREE.MathUtils.lerp(1, 0.62, t);
  };
  // 背甲：两排菱形鳞片
  for (let yy = bodyFront - 0.4; yy > bodyFront - bodyTotal + 0.9; yy -= 0.55) {
    for (const sx of [-0.3, 0.3]) scute(g, M, sx, yy, bodyTop(yy) - 0.05, 0.17);
  }
  // 四条短腿
  for (const ly of [bodyFront - 0.9, bodyFront - bodyTotal + 1.6]) {
    for (const sx of [-1, 1]) {
      const legGeo = new THREE.CapsuleGeometry(0.2, 0.55, 6, 12);
      legGeo.rotateZ(Math.PI / 2);
      skinColors(legGeo, -0.2, 0.2);
      const leg = add(g, legGeo, M.skin, sx * 1.0, ly, bodyZ - 0.25);
      leg.rotation.y = sx * 0.55;
      leg.rotation.z = sx * 0.25;
      const foot = add(g, new THREE.SphereGeometry(0.22, 12, 8), M.scute, sx * 1.45, ly + 0.15, bodyZ - 0.62);
      foot.scale.set(1.2, 1.4, 0.45);
    }
  }

  // ---- 尾巴：一节套一节，方便做摆动 ----
  const tail = new THREE.Group();
  tail.position.set(0, bodyFront - bodyTotal + 0.75, bodyZ - 0.05);
  g.add(tail);
  let parent = tail;
  const N = 9;
  for (let i = 0; i < N; i++) {
    const r = 0.5 * (1 - i / (N + 1));
    const seg = new THREE.Group();
    if (i > 0) seg.position.set(0, -r * 1.35, -0.02);
    parent.add(seg);
    const sg = new THREE.SphereGeometry(r, 16, 12);
    sg.scale(1.05, 1.45, 0.62);
    skinColors(sg, -r * 0.62, r * 0.62);
    add(seg, sg, M.skin);
    const ridge = add(seg, new THREE.ConeGeometry(r * 0.28, r * 0.6, 4), M.scute, 0, 0, r * 0.62 + r * 0.15);
    ridge.rotation.x = Math.PI / 2;
    croc.tailSegs.push(seg);
    parent = seg;
  }
  croc.tail = tail;
  return croc;
}

// 各琴型模型的大致体积（字节），只用来估算下载进度
const SHAPE_BYTES = { acoustic: 2.03e6, cutaway: 2.13e6, electric: 1.74e6 };

export class GuitarScene {
  constructor(container) {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    // 阴影：只有手投影，琴接收——手指在指板上的影子能看出按没按下去、离弦多高
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studioEnvironment(), 0.02).texture;
    scene.environmentIntensity = 0.5;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 600);
    this.camera = camera;
    // 泛光：只让很亮的东西（灯带、发光镶嵌、刚拨响的琴弦、星星）晕开；手机上省掉这一步
    this.fxTime = { value: 0 };
    this.useBloom = !matchMedia('(max-width: 720px)').matches;
    if (this.useBloom) {
      // 选择性泛光：先单独渲染一张"只有发光体"的图（其它东西涂黑，仍然挡光），做模糊，再叠回正常画面。
      // 这样金属、品丝、清漆的高光不会被晕开，只有灯带、星星、刚拨响的弦会发光。
      this.bloomComposer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
      this.bloomComposer.renderToScreen = false;
      this.bloomComposer.addPass(new RenderPass(scene, camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.5, 0.15);
      this.bloomComposer.addPass(this.bloom);
      this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
      this.composer.addPass(new RenderPass(scene, camera));
      this.composer.addPass(new ShaderPass(new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, bloomTexture: { value: this.bloomComposer.renderTarget2.texture } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // 背景是透明的：泛光落在背景上时要把 alpha 也抬起来，否则光晕出了琴身就看不见
        fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D bloomTexture; varying vec2 vUv;
          void main() { vec4 b = texture2D(tDiffuse, vUv); vec3 g = texture2D(bloomTexture, vUv).rgb;
            gl_FragColor = vec4(b.rgb + g, max(b.a, clamp(max(g.r, max(g.g, g.b)), 0.0, 1.0))); }`,
      }), 'tDiffuse'));
      this.composer.addPass(new OutputPass());
    }    this.makeControls(new THREE.Vector3());

    scene.add(new THREE.HemisphereLight(0xfff2e2, 0x2a1d17, 0.42));
    // 主光从手那一侧（高音弦上方）斜照下来：手指的影子落在手指下方、镜头看得见的地方；
    // 环境光压低一点，影子和皮肤的明暗才有对比
    const key = new THREE.DirectionalLight(0xfff1dd, 2.1);
    key.position.set(8, 30, 60);
    key.castShadow = true;
    const sm = matchMedia('(max-width: 720px)').matches ? 1024 : 2048;
    key.shadow.mapSize.set(sm, sm);
    // 正交阴影相机只框住整把琴（约 110×45 厘米），分辨率集中在用得到的地方
    Object.assign(key.shadow.camera, { left: -64, right: 64, top: 36, bottom: -36, near: 20, far: 120 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.04;
    key.shadow.radius = 3;
    scene.add(key);
    this.keyLight = key;
    const rim = new THREE.DirectionalLight(0x9fb6ff, 0.6);
    rim.position.set(40, 50, 20);
    scene.add(rim);

    this.buildGuitar();
    this.strings = {};
    for (let s = 1; s <= 6; s++) this.strings[s] = new GuitarString(s, scene);
    this.buildMarkers();
    this.buildRightHand();
    this.buildCapo();
    this.capo = 0;
    this.hands = new Hands(scene, { fretX, fingerX, stringY, stringZ, fbHalfW, neckR, PICK_X, FRETS, FB_TOP });

    this.setView('player', true);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(container);
    this.lastT = performance.now();
    this.rhAnim = null;
  }

  // OrbitControls 在创建时记住相机的 up 方向，切换视角改了 up 之后需要重建
  makeControls(target) {
    if (this.controls) this.controls.dispose();
    const controls = new OrbitControls(this.camera, this.renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 12;
    controls.maxDistance = 260;
    controls.target.copy(target);
    controls.update();
    controls.addEventListener('start', () => {
      if (this.camAnim) { this.camAnim = null; }
    });
    this.controls = controls;
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h);
      this.bloomComposer.setPixelRatio(1); this.bloomComposer.setSize(w, h);
    }
    const changed = Math.abs(this.camera.aspect - w / h) > 0.05;
    this.camera.aspect = w / h;
    // 画布铺满整行（右侧信息气泡浮在上面），但取景中心让到左边那块没被挡住的区域
    const inset = Math.min(w * 0.4, parseFloat(getComputedStyle(this.container).getPropertyValue('--frame-inset')) || 0);
    this.fitAspect = (w - inset) / h;
    if (inset) this.camera.setViewOffset(w, h, inset / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (changed && this.viewName) this.setView(this.viewName, true);
  }

  // ---------- 琴体 ----------
  // 琴身、琴颈、琴头、琴桥、弦钮等静态部件是 Blender 建的模型（tools/blender/build_guitar.py），异步加载；
  // 指板、品丝、上弦枕、琴弦要和手的位置精确对应，在这里按尺寸生成。
  buildGuitar() {
    const scene = this.scene;
    const g = new THREE.Group();
    scene.add(g);
    this.guitarGroup = g;

    // 指板：顶面微微拱起、两侧边缘倒圆（卷边），UV：u 沿长度（0..1 对应 46 厘米），v 横跨
    const fbLen = FB_END - NUT_X;
    const prof = [];
    const rr = 0.12;
    prof.push([-1, -0.9]);
    for (let i = 0; i <= 4; i++) { const a = Math.PI - (i / 4) * (Math.PI / 2); prof.push([-1, 0, Math.cos(a), Math.sin(a)]); }
    for (let i = 1; i < 10; i++) prof.push([-1 + (2 * i) / 10, 0, 0, 1, true]);
    for (let i = 0; i <= 4; i++) { const a = Math.PI / 2 - (i / 4) * (Math.PI / 2); prof.push([1, 0, Math.cos(a), Math.sin(a)]); }
    prof.push([1, -0.9]);
    const fbPos = [], fbUv = [], fbIdx = [];
    const RINGS = 48;
    for (let i = 0; i <= RINGS; i++) {
      const x = NUT_X + (fbLen * i) / RINGS, w = fbHalfW(x);
      for (const p of prof) {
        let y, z;
        if (p.length === 2) { y = p[0] * w; z = FB_TOP + p[1]; }
        else if (p[4]) { y = p[0] * w; z = FB_TOP - 0.025 * p[0] * p[0]; }
        else { y = p[0] * (w - rr) + p[2] * rr; z = FB_TOP - 0.025 - rr + p[3] * rr; }
        fbPos.push(x, y, z);
        fbUv.push((x - NUT_X) / 46, (y + 3.2) / 6.4);
      }
    }
    const PN = prof.length;
    for (let i = 0; i < RINGS; i++)
      for (let k = 0; k < PN - 1; k++) {
        const a = i * PN + k, b = a + 1, c = a + PN, d = c + 1;
        fbIdx.push(a, c, b, b, c, d);
      }
    const fbGeo = new THREE.BufferGeometry();
    fbGeo.setAttribute('position', new THREE.Float32BufferAttribute(fbPos, 3));
    fbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fbUv, 2));
    fbGeo.setIndex(fbIdx);
    fbGeo.computeVertexNormals();
    const fbMat = new THREE.MeshPhysicalMaterial({ color: 0x3a2016, roughness: 0.6 });
    const fb = new THREE.Mesh(fbGeo, fbMat);
    g.add(fb);
    this.fretboard = fb;
    // 指板包边（有的外观才有）：两条细边贴在指板两侧
    this.fbBinding = [-1, 1].map((sgn) => {
      const pos = [], idx = [];
      for (let i = 0; i <= RINGS; i++) {
        const x = NUT_X + (fbLen * i) / RINGS, w = fbHalfW(x) + 0.005;
        for (const [dy, z] of [[0, FB_TOP - 0.06], [0.14, FB_TOP - 0.1], [0.14, FB_TOP - 0.9], [0, FB_TOP - 0.9]]) pos.push(x, sgn * (w + dy), z);
      }
      for (let i = 0; i < RINGS; i++)
        for (let k = 0; k < 3; k++) {
          const a = i * 4 + k, b = a + 1, c = a + 4, d = c + 1;
          sgn > 0 ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, fbMat);
      m.visible = false;
      g.add(m);
      return m;
    });

    // 品丝：顶上是圆的，两头略收
    const fretMat = new THREE.MeshStandardMaterial({ color: 0xd9dde2, metalness: 1, roughness: 0.25 });
    this.fretMat = fretMat;
    for (let n = 1; n <= FRETS; n++) {
      const x = fretX(n);
      const geo = new THREE.CylinderGeometry(0.1, 0.1, fbHalfW(x) * 2 - 0.06, 12, 1);
      geo.scale(1, 1, 0.75);
      const fret = new THREE.Mesh(geo, fretMat);
      fret.position.set(x, 0, FB_TOP + 0.01);
      g.add(fret);
    }
    // 上弦枕（骨质，带弦槽的那一面朝指板）
    const bone = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.4 });
    const nutGeo = new THREE.BoxGeometry(0.45, 4.5, 0.55, 1, 1, 1);
    const nut = new THREE.Mesh(nutGeo, bone);
    nut.position.set(NUT_X - 0.22, 0, FB_TOP + 0.12);
    g.add(nut);

    // 品位标记点 + 指板侧面的小白点（低音弦一侧，演奏者低头能看到）+ 品号
    const pearl = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.3, metalness: 0.1 });
    const inlays = [];
    const sideDot = new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.35 });
    for (const n of [3, 5, 7, 9, 12, 15, 17, 19]) {
      const x = (fretX(n - 1) + fretX(n)) / 2;
      const ys = n === 12 ? [1.15, -1.15] : [0];
      for (const y of ys) {
        const dot = new THREE.Mesh(new THREE.CircleGeometry(n === 12 ? 0.3 : 0.36, 24), pearl);
        dot.position.set(x, y, FB_TOP - 0.025 * (y / fbHalfW(x)) ** 2 + 0.004);
        dot.userData = { r: n === 12 ? 0.3 : 0.36, n, x, y, shape: 'dot' };
        inlays.push(dot);
        g.add(dot);
      }
      for (const dx of n === 12 ? [-0.3, 0.3] : [0]) {
        const sd = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), sideDot);
        sd.position.set(x + dx, -fbHalfW(x) - 0.012, FB_TOP - 0.3);
        sd.rotation.x = Math.PI / 2;
        g.add(sd);
      }
    }
    this.inlays = inlays;
    this.inlayMat = pearl;
    for (let n = 1; n <= 15; n++) {
      const x = (fretX(n - 1) + fretX(n)) / 2;
      const lbl = textSprite(String(n), { fg: [3, 5, 7, 9, 12, 15].includes(n) ? '#e8e2d6' : '#8d8a84', font: 'bold 60px system-ui' }, 1.1);
      lbl.position.set(x, -fbHalfW(x) - 1.0, FB_TOP);
      g.add(lbl);
    }

    // 上弦枕到弦轴的几段弦（琴头本身是模型；换琴型时按模型里的弦轴位置重搭）
    const strMat = (s) => new THREE.MeshStandardMaterial({ color: s >= 3 ? 0xc9a063 : 0xdfe4ea, metalness: 1, roughness: 0.3 });
    this.strMat = strMat;
    this.buildHeadStrings(g, DEFAULT_HEAD);
    for (let s = 1; s <= 6; s++) {
      // 下弦枕到弦钉的一小段弦
      const pinX = BRIDGE_X + 2.0 + 0.04 * (s - 3.5);
      const a = new THREE.Vector3(BRIDGE_X, stringY(s, BRIDGE_X), stringZ(BRIDGE_X));
      const b = new THREE.Vector3(pinX, stringY(s, BRIDGE_X) * 1.02, 0.95);
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(STRING_RADIUS[s], STRING_RADIUS[s], a.distanceTo(b), 8), strMat(s));
      tail.position.copy(a).add(b).multiplyScalar(0.5);
      tail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(tail);
    }

    // 琴身轮廓（外观彩绘要用；模型加载后换成模型里的精确轮廓）
    const top = [[-9.5, 0], [-9, 5.5], [-6.5, 10.5], [-1, 13.6], [5, 13.8], [10, 12.3], [13.5, 12], [18, 14.5], [25, 18.6], [32, 19], [38, 15.5], [40.8, 8.5], [41.5, 0]];
    this.bodyOutline = [...top, ...top.slice(1, -1).reverse().map(([x, y]) => [x, -y])];
    this.themeId = 'wood';
    this.shapeId = 'acoustic';
    this.finishCache = {};
    // 弦号标签 + 空弦音名（琴桥后方），音名随调弦变化
    this.noteLabels = {};
    for (let s = 1; s <= 6; s++) {
      const lbl = textSprite(String(s), { fg: '#cfc8bb', bg: 'rgba(0,0,0,0.35)', font: 'bold 64px system-ui' }, 1.0);
      lbl.position.set(BRIDGE_X + 4.3, stringY(s, BRIDGE_X) * 1.05, 1.2);
      g.add(lbl);
      const nl = textSprite('E', { fg: '#cfc8bb', font: 'bold 60px system-ui' }, 1.1);
      nl.position.set(BRIDGE_X + 5.6, stringY(s, BRIDGE_X) * 1.05, 1.2);
      g.add(nl);
      this.noteLabels[s] = nl;
    }
  }

  setOutlines(on) {
    for (const o of this.outlines || []) o.parent?.remove(o);
    this.outlines = [];
    if (!on) return;
    if (!this.outlineMat) {
      const m = new THREE.MeshBasicMaterial({ color: 0x0b1020, side: THREE.BackSide });
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * 0.3;');
      };
      this.outlineMat = m;
    }
    const meshes = Object.entries(this.parts).filter(([n]) => !NO_OUTLINE.has(n)).map(([, m]) => m);
    meshes.push(this.fretboard);
    for (const m of meshes) {
      const o = new THREE.Mesh(m.geometry, this.outlineMat);
      m.add(o);
      this.outlines.push(o);
    }
  }

  buildHeadStrings(g, info) {
    if (this.headGroup) {
      this.headGroup.parent.remove(this.headGroup);
      this.headGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    }
    const hg = (this.headGroup = new THREE.Group());
    g.add(hg);
    const head = new THREE.Group();
    head.position.set(...info.o);
    head.rotation.y = info.rot;
    hg.add(head);
    head.updateMatrixWorld(true);
    for (let s = 1; s <= 6; s++) {
      const [lx, ly] = info.posts[s];
      const from = new THREE.Vector3(NUT_X, stringY(s, NUT_X), stringZ(NUT_X));
      const to = head.localToWorld(new THREE.Vector3(lx, ly, 0.85));
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(STRING_RADIUS[s], STRING_RADIUS[s], from.distanceTo(to), 8), this.strMat(s));
      seg.position.copy(from).add(to).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      hg.add(seg);
      // 弦在弦轴上绕几圈
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.3, STRING_RADIUS[s] * 0.9, 6, 20), this.strMat(s));
      coil.position.set(lx, ly, 0.7);
      head.add(coil);
    }
  }

  // ---------- 变调夹 ----------
  // 鳄鱼变调夹：张大嘴咬住琴颈——上颚压在琴弦上（粉色舌头当压弦垫），下颚咬在琴颈背后，
  // 头和眼睛在低音弦一侧，身体和尾巴伸出琴颈外当把手。
  buildCapo() {
    const g = new THREE.Group();
    g.visible = false;
    this.scene.add(g);
    this.capoGroup = g;
    // 皮肤用顶点色：背上深绿、肚皮浅黄绿
    this.crocMats = {
      skin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 }),
      scute: new THREE.MeshStandardMaterial({ color: 0x347d2f, roughness: 0.65, flatShading: true }),
      socket: new THREE.MeshStandardMaterial({ color: 0x3b8a35, roughness: 0.6 }),
      tooth: new THREE.MeshStandardMaterial({ color: 0xfffbea, roughness: 0.35 }),
      mouth: new THREE.MeshStandardMaterial({ color: 0xe0626c, roughness: 0.75 }),
      eye: new THREE.MeshStandardMaterial({ color: 0xf6d743, roughness: 0.25, emissive: 0x4a3a00, emissiveIntensity: 0.4 }),
      pupil: new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.2 }),
      nostril: new THREE.MeshStandardMaterial({ color: 0x163315, roughness: 0.8 }),
      shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    };
    this.croc = null;
  }

  placeCapo(capo) {
    const g = this.capoGroup;
    // 重新搭一只（琴颈宽度随品位变化，尺寸要跟着变）
    const shared = new Set(Object.values(this.crocMats));
    for (const c of [...g.children]) {
      g.remove(c);
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && !shared.has(o.material)) o.material.dispose();
      });
    }
    g.visible = capo > 0;
    if (!capo) { this.croc = null; return; }
    const x = fretX(capo) - 0.6; // 紧贴品丝后方
    const hw = fbHalfW(x);
    const w = hw * 2 + 0.8; // 需要覆盖的宽度
    const sz = stringZ(x);
    const neckR = THREE.MathUtils.lerp(2.2, 2.75, (x - (NUT_X - 0.5)) / (-9 - NUT_X + 1)) * 0.85;
    g.position.set(x, 0, 0);
    const dims = { w, sz, neckR, metal: this.capoMetal, glow: this.capoGlow };
    const style = this.capoStyle || 'croc';
    if (style === 'toucan') this.croc = buildToucan(g, dims);
    else if (style === 'crab') this.croc = buildCrab(g, dims);
    else if (style === 'clip') this.croc = buildClothespin(g, dims);
    else if (style === 'classic') this.croc = buildClassicCapo(g, dims);
    else if (style === 'prism') this.croc = buildPrismCapo(g, dims);
    else {
      this.croc = buildCrocodile(g, this.crocMats, dims);
      this.croc.biteT0 = performance.now(); // 夹上去时咬一口
    }
  }

  // 换一种变调夹造型（已经夹着的话当场换一只）
  setCapoStyle(id) {
    if (this.capoStyle === id) return;
    this.capoStyle = id;
    if (this.capo > 0) this.placeCapo(this.capo);
  }

  // ---------- Blender 模型（四种琴型）+ 外观套装 ----------
  // 琴型模型按需加载、加载过的留在缓存里；外观套装对每种琴型都能用（彩绘按各自的琴身轮廓画）
  fetchShape(id, onProgress) {
    this.shapeCache ||= {};
    if (this.shapeCache[id]) return this.shapeCache[id];
    const base = import.meta.env.BASE_URL + 'models/guitar/';
    return (this.shapeCache[id] = Promise.all([
      // 服务器压缩传输时拿不到总大小，按模型的大致体积估算进度
      new GLTFLoader().loadAsync(base + `guitar_${id}.glb`, (e) => onProgress?.(Math.min(1, e.loaded / SHAPE_BYTES[id]))),
      fetch(base + `guitar_${id}.json`).then((r) => { if (!r.ok) throw new Error(`guitar_${id}.json ${r.status}`); return r.json(); }),
    ]).then(([gltf, info]) => {
      const parts = {};
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        parts[o.name] = o;
        o.receiveShadow = true;
      });
      // 平面类零件的 UV 直接用琴身坐标（厘米）：面板、背板、护板、实心琴身的圆角边；琴桥让木纹顺着琴桥长边
      const planar = (m, swap) => {
        if (!m) return;
        const p = m.geometry.attributes.position, uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          uv[i * 2] = swap ? p.getY(i) : p.getX(i);
          uv[i * 2 + 1] = swap ? p.getX(i) : p.getY(i);
        }
        m.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      };
      for (const n of ['Top', 'Back', 'Pickguard', 'TopEdge', 'BackEdge', 'TopEdgeHole', 'BackEdgeHole']) planar(parts[n]);
      planar(parts.Bridge, true);
      return { scene: gltf.scene, parts, outline: info.outline, head: info.head || DEFAULT_HEAD };
    }));
  }

  // 加载过程通过 onLoad({ state: 'loading' | 'ready' | 'error', p, first, id }) 告诉界面
  async setGuitarShape(id) {
    const prev = this.shapeId, first = !this.model;
    const req = (this._shapeReq = (this._shapeReq || 0) + 1);
    let shape, woods, a = 0, b = this.woods ? 1 : 0, over = false;
    const report = () => { if (!over && req === this._shapeReq) this.onLoad?.({ state: 'loading', p: a * 0.75 + b * 0.25, first, id }); };
    if (!this.shapeCache?.[id]) report();
    try {
      [shape, woods] = await Promise.all([
        this.fetchShape(id, (p) => { a = p; report(); }),
        this.woodsP ||= loadWoods((d) => { b = Math.min(1, b + d); report(); }),
      ]);
    } catch (e) {
      over = true; // 一处失败后，还在下的图片不再报进度，免得盖掉重试提示
      console.warn('吉他模型加载失败：', e);
      // 失败的下载不能留在缓存里，否则重试永远拿到同一个错误
      delete this.shapeCache[id];
      if (!this.woods) this.woodsP = null;
      if (req === this._shapeReq) this.onLoad?.({ state: 'error', first, id, prev });
      return;
    }
    if (req !== this._shapeReq) return; // 加载期间又换了别的琴型
    this.shapeId = id; // 模型真的到手了才算换琴型，外观套装按它来选
    this.woods = woods;
    if (!this.interiorMat) {
      const t = new THREE.Texture(woods.spruce_top);
      t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1 / 60, 1 / 40); t.offset.set(16 / 60, 0.5);
      this.interiorMat = new THREE.MeshStandardMaterial({ map: t, color: 0x3a2a1e, roughness: 0.95, envMapIntensity: 0.25 });
      this.labelMat = new THREE.MeshStandardMaterial({ map: labelTex(), roughness: 0.85 });
    }
    if (this.model) this.guitarGroup.remove(this.model);
    this.model = shape.scene;
    this.parts = shape.parts;
    this.bodyOutline = shape.outline;
    this.buildHeadStrings(this.guitarGroup, shape.head);
    this.guitarGroup.add(shape.scene);
    this.applyFinish(this.themeId);
    this.onLoad?.({ state: 'ready', p: 1, first, id });
  }

  // 换一套外观（模型还没加载好就先记下，加载好再换）
  setGuitarTheme(id) {
    this.themeId = id;
    if (this.parts) this.applyFinish(id);
  }

  applyFinish(id) {
    const P = this.parts;
    const solid = this.shapeId === 'electric';
    const key = `${this.shapeId}|${id}`;
    let th = this.finishCache[key];
    if (!th) th = this.finishCache[key] = buildFinish(id, this.woods, this.bodyOutline, { solid });
    if (!th.mats) {
      const fin = FINISH[th.finish];
      const metal = new THREE.MeshPhysicalMaterial({ ...METALS[th.metal] });
      const fbTex = new THREE.Texture(th.fbImg);
      fbTex.needsUpdate = true;
      fbTex.colorSpace = THREE.SRGBColorSpace;
      fbTex.anisotropy = 8;
      const brTex = fbTex.clone();
      brTex.wrapS = brTex.wrapT = THREE.RepeatWrapping;
      brTex.repeat.set(1 / 46, 1 / 6.4);
      brTex.needsUpdate = true;
      if (th.binding) th.binding.side = THREE.DoubleSide;
      const top = new THREE.MeshPhysicalMaterial({ map: th.top, ...fin });
      if (th.stars) twinkle(top, th.stars, this.fxTime);
      const back = new THREE.MeshPhysicalMaterial({ map: th.back, ...fin });
      const plastic = (c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.5, clearcoat: 0.15, clearcoatRoughness: 0.4, envMapIntensity: 0.5 });
      // 拾音器金属罩是拉丝的：粗糙一点，免得正对灯光的平顶亮成一片
      const brushed = new THREE.MeshPhysicalMaterial({ ...METALS[th.metal], roughness: Math.max(0.42, METALS[th.metal].roughness ?? 0) });
      const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(th.glow ?? 0xffffff), side: THREE.DoubleSide });
      glow.userData.glow = true;
      { const c = new THREE.Color(th.glow ?? 0xffffff); glow.userData.base = c.multiplyScalar(1 / (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b)); }
      th.mats = {
        Top: top, TopEdge: top, TopEdgeHole: top,
        Back: back, BackEdge: back, BackEdgeHole: back,
        Sides: th.side, SidesHole: th.side, Neck: th.neck, Headstock: th.neck,
        HeelCap: th.binding, BindingTop: th.binding, BindingBack: th.binding,
        Purfling: new THREE.MeshPhysicalMaterial({ map: th.purfling, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.1 }),
        Rosette: th.rosette,
        Pickguard: th.pickguard,
        Bridge: new THREE.MeshPhysicalMaterial({ map: brTex, color: th.fbTint ?? 0xffffff, roughness: 0.62, envMapIntensity: 0.5 }),
        Saddle: th.saddle, BridgePins: th.pins, EndPin: th.pins, PinDots: th.pinDots,
        HeadVeneer: th.veneer, TrussCover: th.truss,
        Logo: new THREE.MeshPhysicalMaterial({ map: th.logo, transparent: true, roughness: 0.3, clearcoat: 1, depthWrite: false }),
        TunerPosts: metal, TunersModern: metal, TunersVintage: metal,
        TunersModernButton: th.buttons || metal, TunersVintageButton: th.buttons || metal,
        Interior: this.interiorMat, InteriorSides: this.interiorMat, Braces: this.interiorMat, Label: this.labelMat,
        // 电吉他 / 未来琴的零件
        Hardware: new THREE.MeshPhysicalMaterial({ ...METALS[th.metal], roughness: 0.5 }), PickupPoles: metal,
        Pickups: th.pickup === 'metal' ? brushed : plastic(th.pickup ?? 0x121212), NeckPlate: brushed,
        PickupRings: plastic(th.ring ?? 0x141414),
        Knobs: th.knobs || th.buttons || plastic(0x161616),
        ...Object.fromEntries(['Glow', 'GlowTop', 'GlowHole', 'GlowSide'].map((k) => [k, th.glow ? glow : null])),
        fb: new THREE.MeshPhysicalMaterial({ map: fbTex, color: th.fbTint ?? 0xffffff, roughness: 0.55, clearcoat: th.fbTint ? 0.6 : 0.12, clearcoatRoughness: 0.3 }),
        frets: new THREE.MeshPhysicalMaterial({ ...METALS[th.frets || 'nickel'], roughness: 0.2 }),
      };
      if (th.rosetteTint && th.rosette.color) th.rosette.color.setHex(th.rosetteTint);
      if (th.toon) {
        const cache = new Map();
        for (const [k, m] of Object.entries(th.mats)) {
          if (!m || k === 'frets' || m === this.interiorMat || m === this.labelMat) continue;
          if (!cache.has(m)) cache.set(m, toToon(m));
          th.mats[k] = cache.get(m);
        }
        th.inlay.mat = toToon(th.inlay.mat);
      }
    }
    this.setOutlines(!!th.toon);
    this.glowMat = th.mats.Glow || null;
    // 经典夹的金属、光棱夹的光色跟着外观走
    const cm = METALS[th.metal], cg = th.glow;
    if (cm !== this.capoMetal || cg !== this.capoGlow) {
      this.capoMetal = cm; this.capoGlow = cg;
      if (this.capo > 0 && (this.capoStyle === 'classic' || this.capoStyle === 'prism')) this.placeCapo(this.capo);
    }
    this.setPetals(th.petals);
    const mats = th.mats;
    for (const [name, m] of Object.entries(P)) {
      const mat = mats[name];
      if (mat === undefined) continue;
      m.visible = !!mat;
      if (mat) m.material = mat;
    }
    const modern = th.tuners !== 'vintage';
    for (const n of ['TunersModern', 'TunersModernButton']) if (P[n]) P[n].visible = modern;
    for (const n of ['TunersVintage', 'TunersVintageButton']) if (P[n]) P[n].visible = !modern;
    // 指板、指板包边、品丝、品位镶嵌
    this.fretboard.material = mats.fb;
    for (const b of this.fbBinding) { b.visible = !!th.fbBinding; if (th.fbBinding) b.material = th.fbBinding; }
    this.fretMat.copy(mats.frets);
    const shape = th.inlay.shape;
    for (const dot of this.inlays) {
      dot.material = th.inlay.mat;
      if (dot.userData.shape === shape) continue;
      dot.geometry.dispose();
      const { n, r } = dot.userData;
      if (shape === 'block') {
        // 方块镶嵌：占品格宽度的六成、指板宽度的六成；12 品两块并成一块大的
        const w = (fretX(n) - fretX(n - 1)) * 0.56, h = fbHalfW(dot.userData.x) * 2 * 0.62;
        dot.geometry = n === 12 ? (dot.userData.y > 0 ? new THREE.PlaneGeometry(w, h) : new THREE.PlaneGeometry(0.001, 0.001)) : new THREE.PlaneGeometry(w, h);
        dot.position.y = 0;
      } else {
        dot.geometry = inlayGeometry(shape, r);
        dot.position.y = dot.userData.y;
      }
      dot.userData.shape = shape;
    }
  }
  animateCapo(now) {
    const c = this.croc;
    if (!c) return;
    if (c.anim) return c.anim(now);
    // 咬合：张开嘴 → "咔"地合上 → 轻轻回弹
    const u = (now - c.biteT0) / 700;
    let open = 0;
    if (u < 0.45) open = Math.sin((u / 0.45) * Math.PI * 0.5);
    else if (u < 0.58) open = 1 - (u - 0.45) / 0.13;
    else if (u < 1) open = -0.12 * Math.sin(((u - 0.58) / 0.42) * Math.PI);
    c.upper.rotation.x = 0.6 * open;
    c.lower.rotation.x = -0.35 * Math.max(0, open);
    // 眨眼：每隔几秒眼睛眯一下
    const blink = now % 4200 < 140 ? 0.15 : 1;
    for (const e of c.eyes) e.scale.set(1, blink, blink);
    // 尾巴慢慢摆，越往后摆得越多
    c.tail.rotation.z = Math.sin(now / 900) * 0.15;
    c.tailSegs.forEach((seg, i) => (seg.rotation.z = 0.06 + Math.sin(now / 700 - i * 0.5) * 0.07));
  }

  // 切换调弦 / 变调夹
  setTuningCapo(tuning, capo, deviant = new Set()) {
    this.capo = capo || 0;
    // 只有变调夹位置变了才重新夹（并咬一口）
    if (this._capoPlaced !== this.capo) {
      this._capoPlaced = this.capo;
      this.placeCapo(this.capo);
    }
    const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
    for (let s = 1; s <= 6; s++) {
      const n = names[tuning[s] % 12];
      // 与标准调弦关系不同的弦用橙色标出（例如 Drop D 的 6 弦）
      this.noteLabels[s].material.map = labelTexture(n, { fg: deviant.has(s) ? '#ffb020' : '#cfc8bb', font: `bold ${n.length > 1 ? 50 : 60}px system-ui` });
      const x = this.capo ? fretX(this.capo) - 1.6 : NUT_X - 1.4;
      this.openMarks[s].position.set(x, stringY(s, x), stringZ(x) + 0.3);
    }
    this._lhKey = undefined;
    this._bandP = undefined;
  }

  // ---------- 左手标记 ----------
  buildMarkers() {
    const g = new THREE.Group();
    this.scene.add(g);
    this.markerGroup = g;
    const sphere = new THREE.SphereGeometry(0.62, 32, 16);
    this.markers = [];
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.1, emissive: 0x000000, transparent: true });
      const mesh = new THREE.Mesh(sphere, mat);
      const label = textSprite('1', {}, 1.0);
      mesh.add(label);
      label.position.z = 0.05;
      mesh.visible = false;
      g.add(mesh);
      this.markers.push({ mesh, label, mat });
    }
    // 横按
    this.barres = [];
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, transparent: true, opacity: 0.85 });
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1, 8, 16), mat);
      const label = textSprite('1', {}, 1.0);
      label.position.z = 0.4;
      mesh.add(label);
      mesh.visible = false;
      g.add(mesh);
      this.barres.push({ mesh, mat, label });
    }
    // 下一个指位预告（半透明）
    this.ghosts = [];
    const ring = new THREE.TorusGeometry(0.55, 0.09, 8, 32);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthTest: false });
      const mesh = new THREE.Mesh(ring, mat);
      mesh.renderOrder = 5;
      mesh.visible = false;
      g.add(mesh);
      this.ghosts.push({ mesh, mat });
    }
    // 空弦 / 不弹 标记
    this.openMarks = {};
    for (let s = 1; s <= 6; s++) {
      const sp = textSprite('○', { fg: '#ffffff', font: 'bold 90px system-ui' }, 1.1);
      sp.position.set(NUT_X - 1.4, stringY(s, NUT_X), stringZ(NUT_X) + 0.3);
      sp.visible = false;
      g.add(sp);
      this.openMarks[s] = sp;
    }
    // 把位指示带
    const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x7fb4ff, transparent: true, opacity: 0.12, depthWrite: false }));
    band.position.z = FB_TOP + 0.03;
    band.renderOrder = 2;
    g.add(band);
    this.band = band;
    this.bandLabel = null;
  }

  // ---------- 右手 ----------
  buildRightHand() {
    const g = new THREE.Group();
    this.scene.add(g);
    this.rhGroup = g;
    // 拨片
    const ps = new THREE.Shape();
    ps.moveTo(0, -1.2);
    ps.quadraticCurveTo(1.25, 0.1, 0.9, 0.85);
    ps.quadraticCurveTo(0, 1.45, -0.9, 0.85);
    ps.quadraticCurveTo(-1.25, 0.1, 0, -1.2);
    const pick = new THREE.Mesh(
      new THREE.ExtrudeGeometry(ps, { depth: 0.1, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.04 }),
      new THREE.MeshPhysicalMaterial({ color: 0xff7a1a, roughness: 0.35, clearcoat: 1, transparent: true, opacity: 0.95 }),
    );
    // 拨片夹在拇指指腹和弯曲的食指侧面之间，尖端朝下对着琴弦
    tiltPick(pick, 0);
    pick.position.set(PICK_X + 1.6, 0, 2.5);
    pick.renderOrder = 6;
    g.add(pick);
    this.pick = pick;
    // 扫弦方向箭头
    this.arrows = {
      down: wideTextSprite('↑ 下扫', '#ffb36b', 1.8),
      up: wideTextSprite('↓ 上扫', '#7fd6ff', 1.8),
    };
    for (const a of Object.values(this.arrows)) {
      a.position.set(PICK_X + 6.5, 0, 2.5);
      a.visible = false;
      g.add(a);
    }
    this.pickLabel = { down: wideTextSprite('下拨 ⊓', '#ffb36b', 1.2), up: wideTextSprite('上拨 V', '#7fd6ff', 1.2) };
    for (const a of Object.values(this.pickLabel)) { a.visible = false; g.add(a); }
    // 指弹：p i m a
    this.fingerSprites = {};
    for (const f of ['p', 'i', 'm', 'a']) {
      const sp = textSprite(f, { bg: RH_COLORS[f], fg: '#111', font: 'bold 78px system-ui' }, 1.25);
      sp.visible = false;
      g.add(sp);
      this.fingerSprites[f] = sp;
    }
  }

  // 根据当前事件刷新左手显示
  showLeftHand(ev, next, mode) {
    const key = ev ? ev.id : -1;
    const nextKey = next ? next.id : -1;
    if (this._lhKey === key && this._nextKey === nextKey) return;
    this._lhKey = key;
    this._nextKey = nextKey;
    for (const m of this.markers) m.mesh.visible = false;
    for (const b of this.barres) b.mesh.visible = false;
    for (const gh of this.ghosts) gh.mesh.visible = false;
    for (const s in this.openMarks) this.openMarks[s].visible = false;
    // 透明手：还没开始弹时先摆到第一个音的位置
    this.hands.setLeft(ev && ev.lh ? ev : next, this.capo);
    if (!ev || !ev.lh) { this.band.visible = false; return; }

    const lh = ev.lh;
    const playing = new Set(ev.notes.map((n) => n.s + ':' + n.f));
    // 横按：同一手指同一品按多根弦
    const byFinger = {};
    for (const h of lh.held) (byFinger[h.finger + '@' + h.f] ||= []).push(h);
    let mi = 0, bi = 0;
    for (const k in byFinger) {
      const hs = byFinger[k];
      const { finger, f } = hs[0];
      const color = FINGER_COLORS[finger];
      const active = hs.some((h) => playing.has(h.s + ':' + h.f));
      if (hs.length > 1 && bi < this.barres.length) {
        const smin = Math.min(...hs.map((h) => h.s)), smax = Math.max(...hs.map((h) => h.s));
        const x = fingerX(f + this.capo);
        const y1 = stringY(smin, x), y2 = stringY(smax, x);
        const b = this.barres[bi++];
        b.mesh.geometry.dispose();
        b.mesh.geometry = new THREE.CapsuleGeometry(0.42, Math.abs(y1 - y2), 8, 16);
        b.mesh.position.set(x, (y1 + y2) / 2, stringZ(x) + 0.2);
        b.mat.color.set(color);
        b.mat.opacity = active ? 0.95 : 0.6;
        b.label.material.map = labelTexture(String(finger), {});
        b.label.position.set(0, y1 - (y1 + y2) / 2, 0.4);
        b.mesh.visible = true;
        continue;
      }
      for (const h of hs) {
        if (mi >= this.markers.length) break;
        const m = this.markers[mi++];
        const x = fingerX(h.f + this.capo);
        m.mesh.position.set(x, stringY(h.s, x), stringZ(x) + 0.25);
        m.mat.color.set(color);
        const on = playing.has(h.s + ':' + h.f);
        m.mat.emissive.set(color).multiplyScalar(on ? 0.45 : 0.05);
        m.mat.opacity = on ? 1 : 0.7;
        m.mesh.scale.setScalar(on ? 1.15 : 0.85);
        m.label.material.map = labelTexture(String(h.finger), {});
        m.mesh.visible = true;
      }
    }
    // 空弦与不弹的弦
    const shownOpen = new Set();
    for (const n of ev.notes) if (n.f === 0) shownOpen.add(n.s);
    if (lh.chord) {
      for (const s in lh.chord.shape) if (lh.chord.shape[s].f === 0) shownOpen.add(+s);
      for (const s of lh.chord.muted) {
        const sp = this.openMarks[s];
        sp.material.map = labelTexture('×', { fg: '#ff6b6b', font: 'bold 96px system-ui' });
        sp.visible = true;
      }
    }
    for (const s of shownOpen) {
      const sp = this.openMarks[s];
      const on = ev.notes.some((n) => n.s === s && n.f === 0);
      sp.material.map = labelTexture('○', { fg: on ? '#ffffff' : '#9aa0a6', font: 'bold 90px system-ui' });
      sp.visible = true;
    }

    // 把位带
    const p = lh.position;
    const x0 = fretX(p - 1 + this.capo), x1 = fretX(Math.min(FRETS, p + 3 + this.capo));
    this.band.visible = lh.held.length > 0;
    this.band.position.x = (x0 + x1) / 2;
    this.band.scale.set(x1 - x0, fbHalfW((x0 + x1) / 2) * 2 + 0.2, 1);
    if (this._bandP !== p) {
      this._bandP = p;
      if (this.bandLabel) this.markerGroup.remove(this.bandLabel);
      this.bandLabel = wideTextSprite(p === 1 ? '开放把位' : `第 ${p} 把位`, '#9cc4ff', 1.1);
      this.markerGroup.add(this.bandLabel);
    }
    if (this.bandLabel) {
      this.bandLabel.visible = this.band.visible;
      this.bandLabel.position.set((x0 + x1) / 2, fbHalfW(x0) + 1.3, FB_TOP);
    }

    // 下一步预告
    if (next && next.lh) {
      const same = (a, b) => a.length === b.length && a.every((h) => b.some((k) => k.s === h.s && k.f === h.f && k.finger === h.finger));
      if (!same(next.lh.held, lh.held)) {
        next.lh.held.slice(0, 6).forEach((h, i) => {
          const gh = this.ghosts[i];
          const x = fingerX(h.f + this.capo);
          gh.mesh.position.set(x, stringY(h.s, x), stringZ(x) + 0.3);
          gh.mat.color.set(FINGER_COLORS[h.finger]);
          gh.mesh.visible = true;
        });
      }
    }
  }

  // 弹奏一个事件：琴弦振动 + 右手动画
  pluck(ev, secPerBeat) {
    if (!ev || !ev.rh) return;
    const rh = ev.rh;
    // 新音会让同一根弦之前的振动停止
    for (const n of ev.notes) {
      const color = rh.type === 'finger' ? RH_COLORS[rh.fingers.find((x) => x.s === n.s)?.finger || 'i'] : n.f > 0 ? FINGER_COLORS[n.finger] || '#ffffff' : '#ffffff';
      this.strings[n.s].pluck(n.f + this.capo, color);
    }
    this.rhAnim = { ev, t: 0 };
    this.hands.pluck(ev);
    for (const f in this.fingerSprites) this.fingerSprites[f].visible = false;
    for (const a of Object.values(this.arrows)) a.visible = false;
    for (const a of Object.values(this.pickLabel)) a.visible = false;
    this.pick.visible = rh.type !== 'finger';
    if (rh.type === 'strum') {
      const ss = ev.notes.map((n) => n.s);
      this.rhAnim.from = rh.dir === 'down' ? Math.max(...ss) : Math.min(...ss);
      this.rhAnim.to = rh.dir === 'down' ? Math.min(...ss) : Math.max(...ss);
      this.rhAnim.dur = 0.12;
      this.arrows[rh.dir].visible = true;
    } else if (rh.type === 'pick') {
      const s = ev.notes[0].s;
      // 下拨：拨片从 6 弦一侧划向 1 弦一侧
      const dy = 0.45;
      this.rhAnim.fromY = stringY(s, PICK_X) + (rh.dir === 'down' ? -dy : dy);
      this.rhAnim.toY = stringY(s, PICK_X) + (rh.dir === 'down' ? dy : -dy);
      this.rhAnim.dur = 0.09;
      const lbl = this.pickLabel[rh.dir];
      lbl.position.set(PICK_X + 5.5, stringY(s, PICK_X), 2.4);
      lbl.visible = true;
    } else {
      for (const { s, finger } of rh.fingers) {
        const sp = this.fingerSprites[finger];
        sp.position.set(PICK_X + 1.5, stringY(s, PICK_X), 2.3);
        sp.visible = true;
      }
      this.rhAnim.dur = 0.25;
    }
  }

  clearRightHand() {
    for (const f in this.fingerSprites) this.fingerSprites[f].visible = false;
    for (const a of Object.values(this.arrows)) a.visible = false;
    for (const a of Object.values(this.pickLabel)) a.visible = false;
    for (let s = 1; s <= 6; s++) this.strings[s].mute();
  }

  // ---------- 视角 ----------
  setView(name, instant = false) {
    // dir = 镜头方向，halfW/halfH = 需要装进画面的半宽/半高
    const views = {
      player: { dir: [0, -0.32, 1], target: [-19, 0, 0], up: [0, 1, 0], halfW: 47, halfH: 16 },
      teacher: { dir: [0, 0.32, 1], target: [-19, 0, 0], up: [0, -1, 0], halfW: 47, halfH: 16 },
      neck: { dir: [0, -0.3, 1], target: [-27, 0, 0], up: [0, 1, 0], halfW: 21, halfH: 7 },
      body: { dir: [0, -0.35, 1], target: [12, 0, 0], up: [0, 1, 0], halfW: 17, halfH: 15 },
      angled: { dir: [-0.55, -0.75, 0.6], target: [-14, 0, -2], up: [0, 0, 1], halfW: 50, halfH: 24 },
    };
    this.viewName = name;
    let v = views[name] || views.player;
    // 竖屏（手机）：把吉他竖过来——琴头朝上，取景的宽高互换，竖长的屏幕正好装下整把琴
    const portrait = (this.fitAspect || this.camera.aspect || 1.8) < (this.container.clientWidth <= 720 ? 1.2 : 0.85);
    this.portrait = portrait;
    if (portrait && name !== 'angled') v = { ...v, up: [-1, 0, 0], halfW: v.halfH * 1.15, halfH: v.halfW };
    const target = new THREE.Vector3(...v.target);
    // 根据窗口宽高比算出镜头距离，保证目标区域完整入镜
    const aspect = this.fitAspect || this.camera.aspect || 1.8;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max(v.halfW / (t * aspect), v.halfH / t);
    const pos = new THREE.Vector3(...v.dir).normalize().multiplyScalar(dist).add(target);
    const to = { pos, target, up: new THREE.Vector3(...v.up) };
    if (instant) {
      this.camAnim = null;
      this.camera.position.copy(to.pos);
      this.camera.up.copy(to.up);
      this.makeControls(to.target);
      return;
    }
    this.camAnim = {
      t0: performance.now(),
      from: { pos: this.camera.position.clone(), target: this.controls.target.clone(), up: this.camera.up.clone() },
      to,
    };
    this.controls.enabled = false;
  }

  // ---------- 每帧 ----------
  render() {
    const nowT = performance.now();
    const dt = Math.min(0.05, (nowT - this.lastT) / 1000);
    this.lastT = nowT;
    for (let s = 1; s <= 6; s++) this.strings[s].update(dt);

    if (this.camAnim) {
      const a = this.camAnim;
      const u = Math.min(1, (performance.now() - a.t0) / 700);
      const k = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      this.camera.position.lerpVectors(a.from.pos, a.to.pos, k);
      const target = new THREE.Vector3().lerpVectors(a.from.target, a.to.target, k);
      this.camera.up.lerpVectors(a.from.up, a.to.up, k);
      if (this.camera.up.lengthSq() < 1e-4) this.camera.up.set(0, 0, 1); // 上下翻转的中途
      this.camera.up.normalize();
      this.camera.lookAt(target);
      if (u >= 1) {
        this.camAnim = null;
        this.camera.up.copy(a.to.up);
        this.makeControls(a.to.target);
      }
    } else {
      this.controls.update();
    }

    // 右手动画
    const r = this.rhAnim;
    if (r) {
      r.t += dt;
      const u = Math.min(1, r.t / r.dur);
      const rh = r.ev.rh;
      if (rh.type === 'strum') {
        const y0 = stringY(r.from, PICK_X) + (r.from > r.to ? -0.8 : 0.8);
        const y1 = stringY(r.to, PICK_X) + (r.from > r.to ? 0.8 : -0.8);
        this.pick.position.y = THREE.MathUtils.lerp(y0, y1, u);
        tiltPick(this.pick, (rh.dir === 'down' ? 0.3 : -0.3) * (1 - u));
      } else if (rh.type === 'pick') {
        this.pick.position.y = THREE.MathUtils.lerp(r.fromY, r.toY, u);
      } else {
        const pop = 1.25 + 0.35 * Math.sin(Math.min(1, u) * Math.PI);
        for (const { finger } of rh.fingers) this.fingerSprites[finger].scale.setScalar(pop);
      }
    }
    this.animateCapo(performance.now());
    this.hands.update(dt, this.pick);
    // 标记轻微呼吸
    const t = performance.now() / 1000;
    for (const m of this.markers) if (m.mesh.visible) m.label.scale.setScalar(1.0 + 0.04 * Math.sin(t * 6));
    for (const gh of this.ghosts) if (gh.mesh.visible) gh.mat.opacity = 0.35 + 0.25 * Math.sin(t * 5);

    // 光效：灯带常亮，星星闪，花瓣飘
    this.fxTime.value = t;
    if (this.glowMat) {
      // 电吉他边缘灯带：常亮、很淡，不跟着拨弦闪
      this.glowMat.color.copy(this.glowMat.userData.base).multiplyScalar(0.26);
    }
    if (this.petals && this.petals.visible) this.updatePetals(dt, t);

    if (this.composer) {
      this.bloomSwap(true);
      const sm = this.renderer.shadowMap.autoUpdate;
      this.renderer.shadowMap.autoUpdate = false;
      this.bloomComposer.render();
      this.renderer.shadowMap.autoUpdate = sm;
      this.bloomSwap(false);
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }

  // 泛光那一遍：发光体换成只画自发光颜色的材质，其它换成黑色（仍然写深度、能挡住后面的光），文字标签先藏起来
  bloomSwap(on) {
    this.scene.traverse((o) => {
      if (!on) {
        if (o.userData._hid) { o.visible = true; o.userData._hid = false; }
        if (o.userData._mat) { o.material = o.userData._mat; o.userData._mat = null; }
        return;
      }
      if (o.isSprite) { if (o.visible) { o.visible = false; o.userData._hid = true; } return; }
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      o.userData._mat = o.material;
      o.material = bloomMaterial(o.material, this.fxTime);
    });
  }

  setPetals(on) {
    if (on && !this.petals) { this.petals = makePetals(); this.scene.add(this.petals); }
    if (this.petals) this.petals.visible = !!on;
  }

  updatePetals(dt, t) {
    const m = this.petals;
    const down = _pd.copy(this.camera.up).negate();
    const right = _pr.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const H = 64;
    m.userData.p.forEach((p, i) => {
      p.pos.addScaledVector(down, p.v * dt).addScaledVector(right, Math.sin(t * 0.9 + p.ph) * 1.2 * dt);
      // 飘出下边就从上边重新落下来
      const along = p.pos.dot(down) - _ps.set(12, 0, 6).dot(down);
      if (along > H / 2) p.pos.addScaledVector(down, -H);
      _pe.set(p.spin.x + t * p.w.x, p.spin.y + t * p.w.y, p.spin.z + t * p.w.z);
      _pq2.setFromEuler(_pe);
      m.setMatrixAt(i, _pm.compose(p.pos, _pq2, _ps.setScalar(p.s)));
    });
    m.instanceMatrix.needsUpdate = true;
  }
}
