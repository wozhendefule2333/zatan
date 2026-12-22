import { drawLogo } from './logo.js';
// 吉他外观套装：不只是换颜色——每套是一整套搭配：
// 面板木料和涂装方式（原色 / 日落渐变 / 染色透出木纹 / 彩绘）、背侧板木料、指板木料、
// 包边、嵌线、音孔圈、护板、弦钮款式和金属色、旋钮材质、弦钉、品位镶嵌、琴头贴皮和商标、漆面光泽。
// 木纹图片由 tools/blender/build_textures.py 生成；这里在画布上叠染色、渐变和彩绘。
import * as THREE from 'three';

export const GUITAR_SHAPES = [
  { id: 'acoustic', name: '民谣' },
  { id: 'cutaway', name: '缺角' },
  { id: 'electric', name: '电吉他' },
];

export const GUITAR_THEMES = [
  { id: 'wood', name: '原木' },
  { id: 'sunburst', name: '日落' },
  { id: 'sakura', name: '樱花' },
  { id: 'galaxy', name: '星空' },
  { id: 'melon', name: '西瓜' },
  { id: 'cow', name: '奶牛' },
  { id: 'toon', name: '三渲二' },
];

// ---------- 图片 ----------
const BASE = import.meta.env.BASE_URL + 'models/guitar/';
const IMG = {};
const WOODS = ['spruce_top', 'maple_top', 'mahogany_back', 'mahogany_tile', 'maple_tile', 'rosewood_fb', 'ebony_fb', 'maple_fb', 'tortoise', 'abalone'];
function loadImage(name) {
  return (IMG[name] ||= new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => { delete IMG[name]; rej(new Error(`木纹图片 ${name} 没下载下来`)); }; // 失败的不留在缓存里，重试时重新下载
    im.src = BASE + name + '.jpg';
  }));
}
export const loadWoods = (onOne) => Promise.all(WOODS.map((n) => loadImage(n).then((im) => { onOne?.(1 / WOODS.length); return [n, im]; }))).then(Object.fromEntries);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(src, { wrap = false, repeat = null, offset = null, srgb = true } = {}) {
  const t = src instanceof THREE.Texture ? src : new THREE.Texture(src);
  t.needsUpdate = true;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(...repeat);
  if (offset) t.offset.set(...offset);
  return t;
}

// ---------- 面板/背板画布：直接用琴身坐标（厘米）画，x∈[-16,44]、y∈[-20,20]（电吉他和未来琴的琴角伸得更远） ----------
const PW = 2048, PH = 1024;
function plate(paint) {
  const c = canvas(PW, PH);
  const g = c.getContext('2d');
  g.setTransform(PW / 60, 0, 0, -PH / 40, (16 * PW) / 60, PH / 2);
  paint(g);
  // 面板/背板的 UV 就是琴身坐标（厘米）
  return tex(c, { repeat: [1 / 60, 1 / 40], offset: [16 / 60, 0.5] });
}
const drawWood = (g, img) => g.drawImage(img, -16, -20, 60, 40);
function outlinePath(g, ol) {
  g.beginPath();
  ol.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}
// 日落渐变：沿着琴身轮廓由外往里变浅（画一张模糊的轮廓遮罩，再按深浅逐像素上色）
function burstMask(ol, blurCm = 5.5) {
  const m = canvas(PW / 4, PH / 4);
  const g = m.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, m.width, m.height);
  g.setTransform(PW / 4 / 60, 0, 0, -PH / 4 / 40, (16 * PW) / 4 / 60, PH / 8);
  g.filter = `blur(${((blurCm * PW) / 4 / 60).toFixed(1)}px)`;
  g.fillStyle = '#fff';
  outlinePath(g, ol);
  g.fill();
  const out = canvas(PW, PH);
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  o.drawImage(m, 0, 0, PW, PH);
  return o.getImageData(0, 0, PW, PH).data; // R 通道：0 轮廓外 … 1 深入琴身
}
// 按遮罩深浅（0 边缘 → 1 中心）给木纹乘上一串颜色
function stain(g, mask, stops) {
  const c = g.canvas;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const ramp = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < stops.length - 2 && stops[k + 1][0] < t) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1];
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    for (let j = 0; j < 3; j++) ramp[i * 3 + j] = (c0[j] + (c1[j] - c0[j]) * u) / 255;
  }
  for (let p = 0; p < d.length; p += 4) {
    const v = mask[p];
    const s = Math.min(255, Math.max(0, (v - 128) * 2)); // 轮廓线处遮罩约 0.5
    d[p] *= ramp[s * 3]; d[p + 1] *= ramp[s * 3 + 1]; d[p + 2] *= ramp[s * 3 + 2];
  }
  g.putImageData(img, 0, 0);
  g.restore();
}

// ---------- 无缝长条（侧板、琴颈、琴头）：UV 是厘米，贴图 32×16 厘米一块 ----------
const tile = (src) => tex(src, { wrap: true, repeat: [1 / 32, 1 / 16] });
function tileCanvas(paint, under) {
  const c = canvas(1024, 512);
  const g = c.getContext('2d');
  if (under) g.drawImage(under, 0, 0, 1024, 512);
  g.save(); g.scale(1024 / 32, 512 / 16); paint(g); g.restore();
  return tile(c);
}

// ---------- 音孔圈：u 绕一圈、v 从内到外；画布 2048×64 ----------
function rosetteTex(bands, extra) {
  const c = canvas(2048, 64);
  const g = c.getContext('2d');
  // bands：[[从 v, 到 v, 颜色]]，v 0=内圈 1=外圈；画布 y 向下，所以翻一下
  for (const [a, b, col] of bands) {
    g.fillStyle = col;
    g.fillRect(0, (1 - b) * 64, 2048, (b - a) * 64);
  }
  if (extra) extra(g, c);
  return tex(c, { wrap: true });
}
// 绳纹：斜着排的彩色小段
function ropeBand(g, v0, v1, cols) {
  const y0 = (1 - v1) * 64, h = (v1 - v0) * 64, step = 12;
  for (let x = -h; x < 2048 + h; x += step) {
    g.fillStyle = cols[Math.floor(x / step + 100) % cols.length];
    g.beginPath();
    g.moveTo(x, y0 + h); g.lineTo(x + step, y0 + h); g.lineTo(x + step + h, y0); g.lineTo(x + h, y0);
    g.fill();
  }
}

// ---------- 嵌线：v 横跨（0 内 → 1 外），u 沿轮廓 ----------
function purflingTex(cols) {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  cols.forEach((col, i) => { g.fillStyle = col; g.fillRect(0, (i * 64) / cols.length, 64, 64 / cols.length + 1); });
  return tex(c, { wrap: true, repeat: [1 / 4, 1 / 0.21] });
}

// ---------- 琴头商标 / 琴箱内标签 ----------
function logoTex(color, sub) {
  // 贴片 u 横跨琴头（宽 5.2）、v 顺着琴头长度（长 3.1），画布按同样的比例，图形才不会被压扁
  const c = canvas(1040, 620);
  const g = c.getContext('2d');
  // 贴片 UV 相对琴头是镜像的：画布向上 = 朝上弦枕，画布向右 = 朝 1 弦一侧
  g.setTransform(0, -1, -1, 0, 520, 310);
  // 和网页 Logo 同一个图形；拨片尖朝向上弦枕
  g.save();
  g.rotate(-Math.PI / 2);
  const s = 8.2;
  g.scale(s, s); g.translate(-32, -33);
  drawLogo(g, color, sub);  g.restore();
  return tex(c);
}
function labelTex() {
  const c = canvas(600, 440);
  const g = c.getContext('2d');
  g.fillStyle = '#efe4c8'; g.fillRect(0, 0, 600, 440);
  g.strokeStyle = '#8a6a3a'; g.lineWidth = 6; g.strokeRect(18, 18, 564, 404);
  g.lineWidth = 2; g.strokeRect(32, 32, 536, 376);
  g.fillStyle = '#3a2a18'; g.textAlign = 'center';
  g.font = '900 96px "Microsoft YaHei", system-ui'; g.fillText('咋弹？', 300, 170);
  g.font = '500 30px "Microsoft YaHei", system-ui'; g.fillText('一把在浏览器里做的吉他', 300, 240);
  g.font = '600 26px Georgia, serif'; g.fillText('No. 0001  ·  ZT-1', 300, 330);
  return tex(c, { srgb: true });
}

// ---------- 材质小工具 ----------
const M = (o) => new THREE.MeshPhysicalMaterial(o);
const FINISH = {
  gloss: { roughness: 0.6, clearcoat: 0.7, clearcoatRoughness: 0.12, envMapIntensity: 0.6 },
  satin: { roughness: 0.66, clearcoat: 0.3, clearcoatRoughness: 0.45, envMapIntensity: 0.6 },
};
const METALS = {
  chrome: { color: 0xeef0f2, metalness: 1, roughness: 0.14 },
  nickel: { color: 0xd9d3c2, metalness: 1, roughness: 0.28 },
  gold: { color: 0xf0c878, metalness: 1, roughness: 0.2 },
  black: { color: 0x1d1d20, metalness: 0.7, roughness: 0.32 },
  rosegold: { color: 0xf0b8a4, metalness: 1, roughness: 0.2 },
};
const solid = (color, o = {}) => M({ color, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, ...o });
const pearl = (color = 0xf6f0e8, o = {}) => M({ color, roughness: 0.25, clearcoat: 1, iridescence: 0.7, iridescenceIOR: 1.6, iridescenceThicknessRange: [200, 600], ...o });

// ---------- 各套外观 ----------
// 返回 { top, back, sideTile, neckTile, fbImg, veneer, binding, purfling, rosette, pickguard, tuners, metal, buttons, pins, pinDots, saddle,
//        inlay:{shape, mat}, finish, logo, truss, frets, fbBinding }
// opts.solid：电吉他 / 未来琴（实心琴身，面板用枫木而不是云杉）
export function buildFinish(id, W, outline, opts = {}) {
  const solidBody = !!opts.solid;
  const topWood = solidBody ? W.maple_top : W.spruce_top;
  const r = rng(7 + id.length * 31);
  const ivory = solid(0xefe3c6, { roughness: 0.3 });
  const bone = M({ color: 0xf1e8d4, roughness: 0.45 });
  const black = solid(0x050505, { roughness: 0.3, clearcoat: 0.5, envMapIntensity: 0.4 });
  const abalone = (rep = 32) => pearl(0xffffff, { map: tex(W.abalone, { wrap: true, repeat: [1 / rep, 1] }), iridescence: 0.9, roughness: 0.18 });
  const tortoise = () => solid(0xffffff, { map: tex(W.tortoise, { wrap: true, repeat: [1 / 14, 1 / 14] }), roughness: 0.4, clearcoat: 0.45, clearcoatRoughness: 0.18, envMapIntensity: 0.45 });
  const woodTile = (img, color = 0xffffff, fin = 'gloss') => M({ map: tile(img), color, ...FINISH[fin] });
  const fbBlack = '#111', fbWhite = '#f4efe4';

  if (id === 'sunburst') {
    const mask = burstMask(outline);
    return {
      top: plate((g) => { drawWood(g, topWood); stain(g, mask, [[0, [16, 6, 3]], [0.16, [52, 16, 6]], [0.32, [140, 44, 12]], [0.5, [214, 110, 32]], [0.72, [240, 168, 70]], [1, [246, 186, 92]]]); }),
      back: plate((g) => { drawWood(g, W.maple_top); stain(g, mask, [[0, [30, 10, 4]], [0.3, [120, 40, 12]], [0.6, [205, 110, 40]], [1, [232, 150, 70]]]); }),
      side: woodTile(W.maple_tile, 0xa8551e), neck: woodTile(W.mahogany_tile, 0xd8b090),
      fbImg: W.rosewood_fb, veneer: black, logo: logoTex('#f1d9a0'), truss: black,
      binding: ivory, purfling: purflingTex([fbBlack, fbWhite, fbBlack, fbWhite, fbBlack]),
      rosette: M({ map: rosetteTex([[0, 1, '#f1e6cc'], [0.12, 0.22, '#111'], [0.3, 0.7, '#111'], [0.78, 0.88, '#111']], (g) => ropeBand(g, 0.36, 0.64, ['#f1e6cc', '#111'])), roughness: 0.3, clearcoat: 1 }),
      pickguard: solid(0x060606, { roughness: 0.55, clearcoat: 0, envMapIntensity: 0.35 }), tuners: 'vintage', metal: 'gold', buttons: solid(0xf0e2bf, { roughness: 0.3 }),
      pins: solid(0x141010), pinDots: pearl(), saddle: bone,
      inlay: { shape: 'block', mat: pearl(0xf3ece2) }, finish: 'gloss', fbBinding: ivory, frets: 'nickel',
      pickup: 'metal', ring: 0xefe3c6, glow: 0xff8a3d,
    };
  }
  if (id === 'sakura') {
    const pink = '#f6c2cf';
    return {
      top: plate((g) => {
        drawWood(g, W.spruce_top);
        g.fillStyle = 'rgba(255,240,244,0.55)'; g.fillRect(-16, -20, 60, 40);   // 白色擦色：木纹透出来
        // 一枝从琴腰伸进来的樱花，枝干像烙出来的（深色线 + 一侧浅色高光）
        const branch = (w, pts) => {
          for (const [dx, col, lw] of [[0.06, 'rgba(255,255,255,0.5)', w], [0, '#5a2e22', w]]) {
            g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round';
            g.beginPath(); g.moveTo(pts[0] + dx, pts[1] - dx);
            g.bezierCurveTo(pts[2] + dx, pts[3] - dx, pts[4] + dx, pts[5] - dx, pts[6] + dx, pts[7] - dx);
            g.stroke();
          }
        };
        branch(0.42, [44, 18, 36, 13, 30, 15, 22, 12.5]);
        branch(0.24, [32, 14.2, 29, 10, 27, 9, 24, 8.4]);
        branch(0.2, [26, 13, 23, 15, 20, 15.6, 17.5, 15]);
        branch(0.16, [36, 13.6, 37, 10, 38, 9, 39.5, 8]);
        for (const [x, y, s] of [[22, 12.5, 1.05], [24, 8.4, 0.95], [27.2, 10.6, 0.8], [17.5, 15, 0.9], [20.4, 15.4, 0.7], [30.5, 14.3, 0.75], [39.5, 8, 0.85], [37.4, 11, 0.7], [34, 13, 0.6]]) blossom(g, x, y, s);
        for (let i = 0; i < 46; i++) {
          const x = 6 + Math.pow(r(), 0.8) * 36, y = -17 + r() * 26;
          if (Math.hypot(x - 4.5, y) < 6) continue;
          petal(g, x, y, 0.32 + r() * 0.32, r() * Math.PI * 2, r() < 0.5 ? '#f08aa6' : '#f7b3c4');
        }
      }),
      back: plate((g) => { drawWood(g, W.maple_top); g.fillStyle = 'rgba(255,226,234,0.45)'; g.fillRect(-16, -20, 60, 40); }),
      side: woodTile(W.maple_tile, 0xffdfe6), neck: woodTile(W.maple_tile, 0xfff1ea),
      fbImg: W.maple_fb, veneer: pearl(0xfbe3ea), logo: logoTex('#c2496c'), truss: pearl(0xf7c9d5),
      binding: solid(0xfaf6f2, { roughness: 0.25 }), purfling: purflingTex(['#f08aa6', '#fff', '#f08aa6']),
      rosette: abalone(8), rosetteTint: 0xffc6d6,
      pickguard: pearl(0xf5c6d2, { roughness: 0.2 }), tuners: 'modern', metal: 'rosegold', buttons: pearl(0xfbe3ea),
      pins: solid(0xfaf6f2), pinDots: solid(0xe0567c), saddle: bone,
      inlay: { shape: 'flower', mat: pearl(0xf29ab4, { iridescence: 0.5 }) }, finish: 'gloss', frets: 'rosegold',
      pickup: 0xfaf3f0, ring: 0xf6c9d4, glow: 0xff8fb7, petals: true,
    };
  }
  if (id === 'galaxy') {
    const mask = burstMask(outline, 7);
    // 星星先算好位置，面板贴图和自发光贴图（一颗颗闪）用同一批
    const starList = (n, big) => {
      const small = [], large = [];
      for (let i = 0; i < n; i++) small.push([-16 + r() * 60, -20 + r() * 40, Math.pow(r(), 3) * 0.13 + 0.025, 0.3 + r() * 0.7]);
      for (let i = 0; i < big; i++) {
        const x = -6 + r() * 48, y = -17 + r() * 34, s = 0.6 + r() * 0.6;
        if (Math.hypot(x - 4.5, y) >= 6.5) large.push([x, y, s]);
      }
      return { small, large };
    };
    const stars = (g, L, k = 1) => {
      g.globalCompositeOperation = 'lighter';
      for (const [x, y, s, a] of L.small) {
        g.fillStyle = `rgba(255,255,255,${a * k})`;
        g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
      }
      for (const [x, y, s] of L.large) {
        const grd = g.createRadialGradient(x, y, 0, x, y, 1.1);
        grd.addColorStop(0, `rgba(255,250,230,${0.9 * k})`); grd.addColorStop(1, 'rgba(255,250,230,0)');
        g.fillStyle = grd; g.beginPath(); g.arc(x, y, 1.1, 0, Math.PI * 2); g.fill();
        g.globalAlpha = k; sparkle(g, x, y, s); g.globalAlpha = 1;
      }
      g.globalCompositeOperation = 'source-over';
    };
    const topStars = starList(520, 12), backStars = starList(160, 0);    return {
      top: plate((g) => {
        drawWood(g, W.maple_top);
        // 透明蓝紫色染色：虎纹透出来，边缘深到接近黑
        stain(g, mask, [[0, [6, 6, 20]], [0.25, [22, 20, 80]], [0.55, [70, 60, 190]], [0.8, [120, 95, 235]], [1, [140, 110, 245]]]);
        g.globalCompositeOperation = 'screen';
        for (const [x, y, rad, col] of [[26, -6, 14, 'rgba(160,70,200,0.45)'], [12, 8, 11, 'rgba(40,150,200,0.4)'], [33, 9, 9, 'rgba(240,80,160,0.3)']]) {
          const grd = g.createRadialGradient(x, y, 0, x, y, rad);
          grd.addColorStop(0, col); grd.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grd; g.fillRect(-16, -20, 60, 40);
        }
        g.globalCompositeOperation = 'source-over';
        stars(g, topStars, 0.55);
      }),
      stars: plate((g) => { g.fillStyle = '#000'; g.fillRect(-16, -20, 60, 40); stars(g, topStars); }),
      back: plate((g) => { drawWood(g, W.maple_top); stain(g, mask, [[0, [5, 5, 18]], [0.4, [30, 28, 100]], [1, [90, 75, 210]]]); stars(g, backStars); }),
      side: woodTile(W.maple_tile, 0x2c2c78), neck: woodTile(W.maple_tile, 0x1c1c40),
      fbImg: W.ebony_fb, veneer: solid(0x0a0b1c, { roughness: 0.15, clearcoat: 1 }), logo: logoTex('#cfe3ff', '#ffd46b'), truss: black,
      binding: abalone(32), purfling: purflingTex(['#000', '#9fd3ff', '#000']),
      rosette: abalone(8),
      pickguard: null, tuners: 'modern', metal: 'black', buttons: M({ color: 0x15151a, metalness: 0.6, roughness: 0.3 }),
      pins: black, pinDots: abalone(4), saddle: bone,
      inlay: { shape: 'star', mat: M({ color: 0xffe9a8, emissive: 0xffd46b, emissiveIntensity: 1.3, roughness: 0.3 }) }, finish: 'gloss', fbBinding: abalone(32), frets: 'gold',
      ring: 0x0c0c14, glow: 0x6fd8ff,
    };
  }
  if (id === 'melon') {
    return {
      top: plate((g) => {
        const grd = g.createRadialGradient(18, 0, 2, 18, 0, 26);
        grd.addColorStop(0, '#ff5a64'); grd.addColorStop(1, '#e2323f');
        g.fillStyle = grd; g.fillRect(-16, -20, 60, 40);
        outlinePath(g, outline);
        g.lineJoin = 'round';
        g.strokeStyle = '#bfe39a'; g.lineWidth = 2.2; g.stroke();
        g.strokeStyle = '#fbf3dc'; g.lineWidth = 1.4; g.stroke();
        for (let ring = 0; ring < 4; ring++) {
          const n = 10 + ring * 6;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + ring * 0.4 + r() * 0.2;
            const rr = 7 + ring * 3.4 + r() * 0.8;
            const x = 19 + Math.cos(a) * rr * 1.25, y = Math.sin(a) * rr * 0.8;
            if (Math.hypot(x - 4.5, y) < 6.2 || Math.abs(y) > 16 || x < -6 || x > 38) continue;
            seed(g, x, y, a + Math.PI);
          }
        }
        // 薄漆：底下的木纹隐约透出来一点
        g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.22; drawWood(g, W.spruce_top);
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      }),
      back: plate((g) => { g.fillStyle = '#3f9a3a'; g.fillRect(-16, -20, 60, 40); melonStripes(g); }),
      side: M({ map: tileCanvas((g) => { g.fillStyle = '#3f9a3a'; g.fillRect(0, 0, 32, 16); g.fillStyle = '#1f5d22'; for (let x = 0; x < 32; x += 4) { g.beginPath(); for (let y = 0; y <= 16; y += 0.5) g.lineTo(x + 0.9 + Math.sin(y * 1.3 + x) * 0.5, y); for (let y = 16; y >= 0; y -= 0.5) g.lineTo(x + 2 + Math.sin(y * 1.3 + x + 1) * 0.5, y); g.fill(); } }), ...FINISH.gloss }),
      neck: woodTile(W.maple_tile, 0x8fd07a, 'satin'),
      fbImg: W.maple_fb, fbTint: 0x9be07f, veneer: solid(0x2f7d32), logo: logoTex('#fbf3dc'), truss: solid(0xfbf3dc),
      binding: solid(0xfbf3dc), purfling: purflingTex(['#bfe39a', '#fbf3dc']),
      rosette: M({ map: rosetteTex([[0, 0.3, '#e2323f'], [0.3, 0.55, '#fbf3dc'], [0.55, 0.75, '#bfe39a'], [0.75, 1, '#2f7d32']]), roughness: 0.3, clearcoat: 1 }),
      pickguard: solid(0x3c8a3a, { roughness: 0.25 }), tuners: 'modern', metal: 'chrome', buttons: solid(0x3f9a3a),
      pins: solid(0x1b1210), pinDots: solid(0xfbf3dc), saddle: bone,
      inlay: { shape: 'seed', mat: solid(0x1b1210, { roughness: 0.2 }) }, finish: 'gloss', frets: 'nickel',
      ring: 0x2f7d32, glow: 0x6dff7a,
    };
  }
  if (id === 'cow') {
    const blobs = (g, n, x0, x1, y0, y1, scale) => {
      g.fillStyle = '#141414';
      for (let i = 0; i < n; i++) {
        const cx = x0 + r() * (x1 - x0), cy = y0 + r() * (y1 - y0), R = (0.5 + r()) * scale;
        g.beginPath();
        for (let j = 0; j <= 11; j++) {
          const a = (j / 11) * Math.PI * 2, rr = R * (0.65 + r() * 0.5);
          j ? g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8) : g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8);
        }
        g.closePath(); g.fill();
      }
    };
    const thin = (g) => { g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.18; drawWood(g, W.spruce_top); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; };
    return {
      top: plate((g) => { g.fillStyle = '#f7f4ec'; g.fillRect(-16, -20, 60, 40); blobs(g, 9, -8, 40, -18, 18, 4.2); thin(g); }),
      back: plate((g) => { g.fillStyle = '#f7f4ec'; g.fillRect(-16, -20, 60, 40); blobs(g, 8, -8, 40, -18, 18, 5); }),
      side: M({ map: tileCanvas((g) => { g.fillStyle = '#f7f4ec'; g.fillRect(0, 0, 32, 16); blobs(g, 5, 0, 32, 0, 16, 3); }), ...FINISH.satin }),
      neck: woodTile(W.maple_tile, 0xffffff, 'satin'),
      fbImg: W.ebony_fb, veneer: solid(0xf7f4ec), logo: logoTex('#141414', '#f2a3b3'), truss: solid(0xf2a3b3),
      binding: black, purfling: purflingTex(['#141414', '#f7f4ec', '#141414']),
      rosette: M({ map: rosetteTex([[0, 1, '#f7f4ec'], [0.15, 0.3, '#141414'], [0.42, 0.58, '#f2a3b3'], [0.7, 0.85, '#141414']]), roughness: 0.35, clearcoat: 0.6 }),
      pickguard: solid(0xf2a3b3, { roughness: 0.3 }), tuners: 'vintage', metal: 'nickel', buttons: solid(0xf7f4ec),
      pins: solid(0x141414), pinDots: solid(0xf2a3b3), saddle: bone,
      inlay: { shape: 'dot', mat: solid(0xf2a3b3) }, finish: 'satin', frets: 'nickel',
      pickup: 0xf7f4ec, ring: 0x141414, glow: 0xff9ec0,
    };
  }
  // 三渲二（美漫风）：大块平涂的红、蓝侧板、黄包边，网页里换成网点+排线的卡通材质和粗黑描边，网页里换成卡通材质（两三级明暗）+ 黑色描边
  if (id === 'toon') {
    // 贴图只是平涂底色；网点、排线、边缘光、高光都在网页的着色器里按光照和视角实时算
    const flat = (c) => plate((g) => { g.fillStyle = c; g.fillRect(-16, -20, 60, 40); });
    const fb = canvas(512, 64);
    { const g = fb.getContext('2d'); g.fillStyle = '#5c3626'; g.fillRect(0, 0, 512, 64); }
    // 配色像丝网/孔版印刷：米白纸色面板、深墨蓝背侧板，珊瑚红只用在护板、包边这些点睛处；
    // 阴影是墨蓝色网点印在纸色上，而不是把颜色压暗
    const PAPER = 0xefe6d4, INK = 0x1f2a44, CORAL = 0xff5a4e;
    return {
      toon: true,
      top: flat('#efe6d4'), back: flat('#1f2a44'),
      side: M({ color: INK }), neck: M({ color: 0xe9d9b8 }),
      fbImg: fb, veneer: M({ color: INK }), logo: logoTex('#efe6d4', '#ff5a4e'), truss: M({ color: PAPER }),
      binding: M({ color: CORAL }), purfling: purflingTex(['#1f2a44', '#efe6d4', '#1f2a44']),
      rosette: M({ map: rosetteTex([[0, 1, '#efe6d4'], [0.18, 0.4, '#1f2a44'], [0.55, 0.7, '#ff5a4e'], [0.82, 0.9, '#1f2a44']]) }),
      pickguard: M({ color: CORAL }), tuners: 'modern', metal: 'nickel', buttons: M({ color: PAPER }),
      pins: M({ color: INK }), pinDots: M({ color: CORAL }), saddle: M({ color: PAPER }),
      inlay: { shape: 'dot', mat: M({ color: PAPER }) }, finish: 'satin', frets: 'nickel',
      pickup: INK, ring: PAPER, knobs: M({ color: PAPER }), glow: null,   // 印刷风不配霓虹灯带
    };
  }  // 原木：云杉面板（略带陈年的琥珀色）、桃花心木背侧板、玫瑰木指板、象牙色包边、绳纹音孔圈、玳瑁护板、镀铬封闭弦钮
  return {
    top: plate((g) => { drawWood(g, topWood); g.globalCompositeOperation = 'multiply'; g.fillStyle = solidBody ? '#f0c98c' : '#f6dfb4'; g.fillRect(-16, -20, 60, 40); g.globalCompositeOperation = 'source-over'; }),
    back: plate((g) => drawWood(g, W.mahogany_back)),
    side: woodTile(W.mahogany_tile), neck: woodTile(W.mahogany_tile, 0xf0d8c4),
    fbImg: W.rosewood_fb, veneer: M({ map: tile(W.mahogany_tile), color: 0x3a2014, ...FINISH.gloss }), logo: logoTex('#ead9b4'), truss: black,
    binding: ivory, purfling: purflingTex([fbBlack, fbWhite, fbBlack]),
    rosette: M({ map: rosetteTex([[0, 1, '#efe3c6'], [0.1, 0.17, '#141414'], [0.24, 0.76, '#141414'], [0.83, 0.9, '#141414']], (g) => ropeBand(g, 0.3, 0.7, ['#b8322a', '#efe3c6', '#2d6b3a', '#efe3c6', '#141414', '#efe3c6'])), roughness: 0.3, clearcoat: 1 }),
    pickguard: tortoise(), tuners: 'modern', metal: 'chrome', buttons: null,
    pins: bone, pinDots: solid(0x141414), saddle: bone,
    inlay: { shape: 'dot', mat: pearl(0xf4efe6, { iridescence: 0.4 }) }, finish: 'gloss', frets: 'nickel',
    ring: 0xefe3c6, glow: 0xffb469,
  };
}
export { FINISH, METALS };

function melonStripes(g) {
  g.fillStyle = '#1f5d22';
  for (let y = -20; y < 20; y += 4) {
    g.beginPath();
    for (let x = -16; x <= 44; x += 0.5) g.lineTo(x, y + 0.9 + Math.sin(x * 0.4 + y) * 0.5);
    for (let x = 44; x >= -16; x -= 0.5) g.lineTo(x, y + 2.1 + Math.sin(x * 0.4 + y + 1) * 0.5);
    g.fill();
  }
}
function petal(g, x, y, s, a, color) {
  g.save();
  g.translate(x, y); g.rotate(a); g.scale(s, s);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, -0.1);
  g.bezierCurveTo(0.7, 0.2, 0.6, 1.0, 0.15, 1.15);
  g.lineTo(0, 0.95);
  g.lineTo(-0.15, 1.15);
  g.bezierCurveTo(-0.6, 1.0, -0.7, 0.2, 0, -0.1);
  g.fill();
  g.restore();
}
function blossom(g, x, y, s) {
  for (let i = 0; i < 5; i++) petal(g, x, y, s, (i / 5) * Math.PI * 2 + x, i % 2 ? '#f7a8bc' : '#f9bccb');
  g.fillStyle = '#fff0b0';
  g.beginPath(); g.arc(x, y, s * 0.22, 0, Math.PI * 2); g.fill();
}
function sparkle(g, x, y, s) {
  g.fillStyle = 'rgba(255,255,240,0.95)';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, rr = i % 2 ? s * 0.18 : s;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.fill();
}
function seed(g, x, y, a) {
  g.save();
  g.translate(x, y); g.rotate(a);
  g.fillStyle = '#1b1210';
  g.beginPath();
  g.moveTo(0.42, 0);
  g.quadraticCurveTo(0, 0.3, -0.32, 0.17);
  g.quadraticCurveTo(-0.45, 0, -0.32, -0.17);
  g.quadraticCurveTo(0, -0.3, 0.42, 0);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath(); g.ellipse(-0.12, 0.06, 0.1, 0.05, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}
export { labelTex };
