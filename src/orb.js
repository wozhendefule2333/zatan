// 失重水滴：气泡边缘缓缓起伏，像太空里漂着的一颗水珠。
// 形状 = 圆 + 几个表面振动模态（n=2…5）的叠加；每次换内容"碰"它一下，振动按水滴的
// 固有频率（Rayleigh：ω ∝ √(n(n−1)(n+2))）衰减回去。形状同时写进 clip-path 和 SVG 边缘线。
const SVGNS = 'http://www.w3.org/2000/svg';
const MODES = [2, 3, 4, 5].map((n, i) => ({
  n,
  base: [0.016, 0.011, 0.007, 0.004][i], // 平时的起伏幅度（相对半径）
  spin: [0.11, -0.17, 0.23, -0.31][i], // 起伏图案慢慢绕着转（弧度/秒）
  breathe: [0.21, 0.29, 0.37, 0.43][i], // 幅度自身的呼吸频率
  w: Math.sqrt(n * (n - 1) * (n + 2)) * 4.9, // 固有角频率（n=2 时约 2.2 Hz）
  ph: Math.random() * Math.PI * 2,
}));

export function makeDroplet(el) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('class', 'orb-skin');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `
    <defs>
      <radialGradient id="orbHi" cx="34%" cy="22%" r="62%">
        <stop offset="0" stop-color="#fff" stop-opacity="0.13" />
        <stop offset="0.55" stop-color="#fff" stop-opacity="0.03" />
        <stop offset="1" stop-color="#fff" stop-opacity="0" />
      </radialGradient>
      <radialGradient id="orbLow" cx="62%" cy="92%" r="45%">
        <stop offset="0" stop-color="#f1dcb2" stop-opacity="0.08" />
        <stop offset="1" stop-color="#f1dcb2" stop-opacity="0" />
      </radialGradient>
    </defs>
    <path class="orb-fill" fill="url(#orbHi)" />
    <path class="orb-fill2" fill="url(#orbLow)" />
    <path class="orb-glow" />
    <path class="orb-line" />
    <path class="orb-rim" />`;
  el.prepend(svg);
  const paths = [...svg.querySelectorAll('path')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const kicks = []; // { t0, s }
  let running = false, W = 0, H = 0;

  function shape(t) {
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 5; // 留出起伏的余量
    const amp = MODES.map((m) => {
      let a = m.base * (0.65 + 0.35 * Math.sin(t * m.breathe + m.ph));
      for (const k of kicks) {
        const dt = t - k.t0;
        a += (k.s * 0.04 / (m.n - 1)) * Math.exp(-dt / 0.45) * Math.cos(m.w * dt);
      }
      return a;
    });
    const N = 96;
    let d = '';
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      let r = 1;
      MODES.forEach((m, j) => { r += amp[j] * Math.cos(m.n * th + m.ph + t * m.spin); });
      const x = cx + Math.cos(th) * R * r, y = cy + Math.sin(th) * R * r;
      d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
    }
    return d + 'Z';
  }

  function draw(now) {
    W = el.offsetWidth; H = el.offsetHeight;
    if (!W) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const t = now / 1000;
    while (kicks.length && t - kicks[0].t0 > 3) kicks.shift();
    const d = shape(t);
    el.style.clipPath = `path('${d}')`;
    for (const p of paths) p.setAttribute('d', d);
  }
  function frame(now) {
    if (!running) return;
    draw(now);
    requestAnimationFrame(frame);
  }
  const visible = () => el.offsetParent !== null && !document.hidden;
  function start() {
    if (reduce.matches) { draw(0); return; }
    if (running || !visible()) return;
    running = true;
    requestAnimationFrame(frame);
  }
  function stop() { running = false; }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  reduce.addEventListener('change', () => (reduce.matches ? (stop(), draw(0)) : start()));
  return {
    start, stop,
    // 换内容时"碰"一下水滴；s 是力度
    kick(s = 1) {
      if (reduce.matches) return;
      kicks.push({ t0: performance.now() / 1000, s });
      if (kicks.length > 4) kicks.shift();
    },
  };
}
