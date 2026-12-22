// 背景动效：舞台追光里缓缓浮动的灰尘微粒。
// 只在光束里看得见，离开光束就隐没；播放时稍微活跃一点。尊重"减少动态效果"设置。
const COLOR = '241, 222, 186';

export function startAmbient(host) {
  const canvas = document.createElement('canvas');
  host.prepend(canvas);
  const g = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  // 一颗柔和的光点贴图，画的时候缩放使用（比 shadowBlur 省得多）
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const sg = sprite.getContext('2d');
  const grd = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, `rgba(${COLOR}, 1)`);
  grd.addColorStop(0.25, `rgba(${COLOR}, 0.55)`);
  grd.addColorStop(1, `rgba(${COLOR}, 0)`);
  sg.fillStyle = grd;
  sg.fillRect(0, 0, 64, 64);

  let W = 0, H = 0, dpr = 1;
  const motes = [];
  const N = 64;
  const rand = (a, b) => a + Math.random() * (b - a);
  function spawn(m, anywhere) {
    // 多数落在光束里（左中部偏上），少数散在外面
    m.x = rand(0.04, 0.78) * W;
    m.y = anywhere ? rand(0, 1) * H : H + rand(0, 40) * dpr;
    m.r = rand(0.6, 1.9) * dpr * (Math.random() < 0.12 ? 2.2 : 1); // 少数几颗离镜头近、更大更虚
    m.a = rand(0.25, 0.75);
    m.vy = rand(4, 11) * dpr; // 每秒上浮几像素
    m.sway = rand(6, 18) * dpr;
    m.f = rand(0.08, 0.22);
    m.ph = rand(0, Math.PI * 2);
    m.tw = rand(0.3, 0.9);
    return m;
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.width = Math.round(innerWidth * dpr);
    H = canvas.height = Math.round(innerHeight * dpr);
    motes.length = 0;
    for (let i = 0; i < N; i++) motes.push(spawn({}, true));
  }
  // 追光的形状：和 CSS 里 .spot 的椭圆大致对齐
  const beam = (x, y) => {
    const dx = (x / W - 0.38) / 0.34, dy = (y / H - 0.3) / 0.62;
    return Math.exp(-(dx * dx + dy * dy) * 1.6);
  };

  let last = performance.now(), t = 0, speed = 1;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const target = document.body.classList.contains('playing') ? 1.7 : 1;
    speed += (target - speed) * Math.min(1, dt * 1.5);
    t += dt * speed;
    g.clearRect(0, 0, W, H);
    for (const m of motes) {
      m.y -= m.vy * dt * speed;
      if (m.y < -20 * dpr) spawn(m, false);
      const x = m.x + Math.sin(t * m.f * 2 + m.ph) * m.sway;
      const tw = 1 - m.tw * 0.5 * (1 + Math.sin(t * m.f * 6 + m.ph * 3));
      const alpha = m.a * tw * (0.06 + 0.94 * beam(x, m.y)) * 0.55;
      if (alpha < 0.01) continue;
      const s = m.r * 6;
      g.globalAlpha = alpha;
      g.drawImage(sprite, x - s / 2, m.y - s / 2, s, s);
    }
    g.globalAlpha = 1;
    if (!reduce.matches && !document.hidden) requestAnimationFrame(frame);
    else running = false;
  }
  let running = false;
  function run() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduce.matches) run(); });
  reduce.addEventListener('change', () => { if (!reduce.matches) run(); });
  if (reduce.matches) { running = true; frame(performance.now()); } // 静态画一帧
  else run();
}
