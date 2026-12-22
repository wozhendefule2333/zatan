// 一根弦：加载进度、引导进度、引导开场共用的图形。
// 横着一根弦，上面有几颗品位点，一枚拨片停在当前位置；拨一下会振动，慢慢停下来。
import { LOGO } from './logo.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
const still = matchMedia('(prefers-reduced-motion: reduce)');

export function makeString(host, { nodes = 0, pick = true, height = 28 } = {}) {
  host.textContent = '';
  const svg = el('svg', { class: 'string', height, 'aria-hidden': 'true' });
  svg.style.height = height + 'px'; // 压过全局的 svg 尺寸
  const Y = height - 8;
  const line = el('path', { class: 'string-line' });
  const dots = Array.from({ length: nodes }, () => el('circle', { class: 'string-dot', r: 3, cy: Y }));
  const pk = el('g', { class: 'string-pick' });
  // 拨片尖正好碰到弦
  pk.append(el('path', { d: LOGO.pick, transform: 'scale(0.26) translate(-32 -61)' }));
  svg.append(line, ...dots);
  if (pick) svg.append(pk);
  host.append(svg);

  let move = null, hit = null, lift = 0, tilt = 0; // 拨片自己的动作：跳品、抬手拨弦
  let W = 0, pos = 0, target = 0, amp = 0, at = 0.5, t0 = 0, raf = 0, last = 0, dead = false;
  const PAD = 8;
  const X = (u) => PAD + u * (W - PAD * 2);

  function draw(now) {
    const t = Math.max(0, now - t0) / 1000;
    const a = amp * Math.exp(-t * 3.2) * Math.cos(t * 62);
    line.setAttribute('d', `M0 ${Y}Q${at * W} ${Y + a * 2} ${W} ${Y}`);
    // 拨片跟着弦走：在二次曲线上取当前位置的高度
    const u = W ? X(pos) / W : 0;
    pk.setAttribute('transform', `translate(${X(pos)} ${Y - 1 + 4 * a * u * (1 - u) - lift}) rotate(${-8 + tilt + (move ? 0 : Math.max(-1, Math.min(1, (target - pos) * 6)) * 10)})`);
    return !!move || !!hit || amp * Math.exp(-t * 3.2) > 0.08 || Math.abs(target - pos) > 0.0005;
  }
  function tick(now) {
    raf = -1; // 占住，免得这一帧里的 pluck / 落地回调又开一条循环
    if (dead) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
    lift = tilt = 0;
    if (hit) {
      // 抬手 130ms，往下一拨 70ms（过弦的那一刻弦开始振），再回到弦上
      const q = now - hit.t0;
      if (q < 130) { const k = Math.sin((q / 130) * Math.PI / 2); lift = 7 * k; tilt = -16 * k; }
      else if (q < 200) { const k = (q - 130) / 70; lift = 7 - 11 * k; tilt = -16 + 34 * k; }
      else {
        if (!hit.rung) { hit.rung = true; api.pluck(pos, hit.force); }
        const k = Math.min(1, (q - 200) / 180); lift = -4 * (1 - k); tilt = 18 * (1 - k);
        if (k === 1) hit = null;
      }
    }
    if (move) {
      const k = Math.max(0, Math.min(1, (now - move.t0) / move.ms)), e = k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2;
      pos = move.from + (target - move.from) * e;
      lift += 10 * Math.sin(Math.PI * e); tilt += 16 * Math.sin(Math.PI * e) * Math.sign(target - move.from);
      if (k === 1) { const land = move.land; move = null; pos = target; mark(); land?.(); }
    } else pos += (target - pos) * (1 - Math.exp(-dt * 7));
    if (draw(now)) raf = requestAnimationFrame(tick);
    else { raf = 0; pos = target; amp = 0; draw(now); }
  }
  const wake = () => { if (!raf && !dead) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  const mark = () => dots.forEach((d, i) => d.classList.toggle('on', i / Math.max(1, nodes - 1) <= target + 1e-6));
  const layout = () => {
    W = host.clientWidth;
    svg.setAttribute('width', W);
    svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    dots.forEach((d, i) => d.setAttribute('cx', X(nodes > 1 ? i / (nodes - 1) : 0.5)));
    draw(performance.now());
  };
  const ro = new ResizeObserver(layout);
  ro.observe(host);
  layout();

  const api = {
    /** 拨片移到 0..1；jump = 不要过渡 */
    to(u, jump) {
      target = Math.max(0, Math.min(1, u)); move = null;
      if (jump || still.matches) { pos = target; draw(performance.now()); } else wake();
      mark();
    },
    /** 拨片离弦跳到 u，落下时才点亮品点；落地后调用 land */
    hop(u, ms, land) {
      target = Math.max(0, Math.min(1, u));
      if (still.matches) { pos = target; mark(); draw(performance.now()); land?.(); return; }
      move = { from: pos, t0: performance.now(), ms, land }; wake();
    },
    /** 拨片抬手拨一下弦 */
    strike(force = 9) {
      if (still.matches) return;
      hit = { t0: performance.now(), force }; wake();
    },
    /** 在 u 处拨一下，force ≈ 振幅（像素） */
    pluck(u = pos, force = 5) {
      if (still.matches) return;
      at = Math.max(0.08, Math.min(0.92, u)); amp = force; t0 = performance.now(); wake();
    },
    destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); },
  };
  return api;
}
