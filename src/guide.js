// 新手引导。
// 开场：界面全部熄灯，只剩吉他和两只手在动，下面一根弦、一句话。
// 之后四步：追光依次打到真正的控件上，做一下那个动作就往下走；进度是一枚拨片在弦上换品。
import { makeString } from './string.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)');
const mobile = matchMedia('(max-width: 720px)');
const touch = matchMedia('(pointer: coarse)');

const STEPS = [
  {
    key: 'play', title: '先听它弹一遍',
    body: () => (touch.matches ? '按下播放。跟不上就把旁边的速度往左拉。' : '按下播放，或者敲空格。跟不上就把速度往左拉。'),
    target: () => document.querySelector('.transport'), place: 'above', pad: 6, feather: 7,
  },
  {
    key: 'orb', title: '这里告诉你按哪',
    body: () => '大字是几弦几品，下面是推荐用哪根手指。点开能看到和弦图和右手怎么拨。',
    target: () => ($('bubbles').classList.contains('open') ? $('chordBubble') : $('orb')), place: 'left', pad: 10, feather: 10,
  },
  {
    key: 'rotate', title: '转到你看得清的角度', needs3d: true,
    body: () => (touch.matches ? '单指转动，双指拉近。只想看一只手，点上面的「左手」或「右手」。' : '按住琴拖动，滚轮拉近。只想看一只手，点上面的「左手」或「右手」。'),
    target: () => $('stage'), place: 'corner', pad: -4, feather: 26,
  },
  {
    key: 'import', title: '换成你想学的那首',
    body: () => (mobile.matches ? '有 Guitar Pro 文件就从这里导入。谱只存在这台设备上，不会上传。' : '有 Guitar Pro 文件就导入；网上看到的文字谱，复制后粘贴进来。谱只存在这台设备上，不会上传。'),
    target: () => document.querySelector('.top-actions'), place: 'below', pad: 8, feather: 8,
  },
];

/**
 * demo: { start, stop } 开场时让手无声地弹；has3d: 没有 3D 画面时跳过转视角那步
 */
export function makeGuide({ demo, has3d }) {
  let steps = [], i = -1, box = null, str = null, raf = 0, advT = 0, back = null;
  let lit = 0;        // 追光现在打在哪一步上（比 i 晚一拍：先拨弦，灯才走）
  let trip = null;    // 追光和卡片正在路上：{ t0, ms, spot, card }
  let fly = null;     // 开场那根弦正在收进卡片：{ el, str, r0, t0, ms }
  let settled = true; // 拨片落下、文字换好了
  let timers = [];
  const cardAt = { x: 0, y: 0, on: false };
  const later = (fn, ms) => timers.push(setTimeout(fn, still.matches ? 0 : ms));
  const calm = () => { timers.forEach(clearTimeout); timers = []; clearTimeout(advT); advT = 0; };
  const inOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
  const mix = (a, b, k) => a + (b - a) * k;
  const spot = { x: 0, y: 0, w: 0, h: 0, r: 0, f: 8, on: false };
  const page = () => document.querySelectorAll('.topbar, .layout, .dock');

  const isOpen = () => !!box;

  function mount(cls, html) {
    unmount();
    box = document.createElement('div');
    box.className = 'guide ' + cls;
    box.innerHTML = html;
    document.body.append(box);
    // 焦点在引导按钮上时，空格 / 回车只按这个按钮，不触发全局的播放快捷键
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); finish(); }
      else if (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) e.stopPropagation();
    });
  }
  function unmount() {
    calm();
    cancelAnimationFrame(raf); raf = 0;
    str?.destroy(); str = null;
    fly?.str.destroy(); fly = null; trip = null;
    box?.remove(); box = null;
  }

  // ---------- 开场 ----------
  function open() {
    if (box) return;
    back = document.activeElement;
    steps = STEPS.filter((s) => has3d || !s.needs3d);
    root.classList.add('curtain');
    page().forEach((n) => (n.inert = true));
    mount('guide-open', `
      <div class="go-string"></div>
      <div class="go-text" role="dialog" aria-modal="true" aria-labelledby="goTitle" aria-describedby="goBody">
        <h1 id="goTitle"><span>谱看不懂，</span><span>就看手。</span></h1>
        <div class="go-side">
          <p id="goBody">选一首曲子，这双手会一个音一个音弹给你看：按哪根弦、第几品、用哪根手指。</p>
          <div class="go-actions">
            <button type="button" class="btn btn-primary" data-go="tour">带我试一遍</button>
            <button type="button" class="btn btn-quiet" data-go="skip">直接开始</button>
          </div>
        </div>
      </div>`);
    const host = box.querySelector('.go-string');
    str = makeString(host, { height: 34 });
    str.to(mobile.matches ? 0.03 : 0.012, true);
    setTimeout(() => str?.pluck(0.3, 7), 500);
    // 鼠标划过这根弦，就真的拨一下
    let lastY = null;
    // 文字有多高，舞台就让出多高，手不会被字挡住
    root.style.setProperty('--curtain-h', host.offsetHeight + box.querySelector('.go-text').offsetHeight + 'px');
    box.addEventListener('pointermove', (e) => {
      const r = host.getBoundingClientRect(), y = e.clientY - (r.bottom - 8);
      if (lastY !== null && Math.sign(lastY) !== Math.sign(y) && Math.abs(y - lastY) < 200) str.pluck(e.clientX / r.width, Math.min(11, 4 + Math.abs(y - lastY) * 0.35));
      lastY = y;
    });
    box.querySelector('[data-go="tour"]').addEventListener('click', () => {
      if (box.classList.contains('leaving')) return;
      str.strike(11);
      box.classList.add('leaving');
      // 字先退下，弦响着；然后开灯，这根弦收进卡片里变成进度条
      later(() => {
        const r0 = host.getBoundingClientRect(), keep = still.matches ? null : { el: host, str, r0, t0: 0, ms: 1000 };
        if (keep) { str = null; host.remove(); host.className = 'gt-fly'; }
        raise();
        begin(keep);
      }, 640);
    });
    box.querySelector('[data-go="skip"]').addEventListener('click', finish);
    box.querySelector('[data-go="tour"]').focus({ preventScroll: true });
    demo.start();
  }
  // 开灯：界面回来
  function raise() {
    demo.stop();
    root.classList.remove('curtain');
    page().forEach((n) => (n.inert = false));
  }

  // ---------- 四步 ----------
  function begin(flying) {
    mount('guide-tour', `
      <svg class="gt-dim" aria-hidden="true">
        <defs>
          <filter id="gtBlur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8"/></filter>
          <mask id="gtMask"><rect width="100%" height="100%" fill="#fff"/><rect class="gt-hole" fill="#000" filter="url(#gtBlur)"/></mask>
        </defs>
        <rect width="100%" height="100%" mask="url(#gtMask)"/>
      </svg>
      <section class="gt-card" role="dialog" aria-labelledby="gtTitle" aria-describedby="gtBody" tabindex="-1">
        <div class="gt-string"></div>
        <div class="gt-copy" aria-live="polite"><h2 id="gtTitle"></h2><p id="gtBody"></p></div>
        <div class="gt-actions">
          <button type="button" class="btn btn-quiet" data-gt="skip">跳过</button>
          <button type="button" class="btn" data-gt="next"></button>
        </div>
      </section>`);
    str = makeString(box.querySelector('.gt-string'), { nodes: steps.length });
    str.to(0, true);
    box.querySelector('[data-gt="skip"]').addEventListener('click', finish);
    box.querySelector('[data-gt="next"]').addEventListener('click', () => {
      const last = i === steps.length - 1;
      if (last && !settled) return; // 连点时别把最后一步也点过去
      if (last) { settled = false; str.strike(9); later(finish, 480); } else go(i + 1);
    });
    i = lit = 0; settled = false;
    spot.on = cardAt.on = false;
    write();
    const card = box.querySelector('.gt-card');
    card.classList.add('arriving');
    if (flying) {
      fly = flying; fly.t0 = performance.now();
      fly.str.to(0);
      box.append(fly.el);
    }
    loop();
    // 焦点放在卡片上而不是按钮上：第一步要让空格真的去播放
    card.focus({ preventScroll: true });
    if (!fly) arrive();
  }
  // 弦到位：换成卡片自己的那根，品点一颗颗亮出来
  function arrive() {
    if (fly) { fly.str.destroy(); fly.el.remove(); fly = null; }
    box.querySelector('.gt-card').classList.remove('arriving');
    land();
  }

  // 去下一步：拨弦，旧字被震散，拨片跳到下一品，灯和卡片一起过去，落下时新字从弦上抖下来
  function go(n) {
    if (n >= steps.length) return finish();
    if (fly) arrive();
    calm();
    i = n; settled = false;
    str.strike(9);
    later(shake, 200);
    later(() => {
      lit = i;
      if (!still.matches) trip = { t0: performance.now(), ms: 1100, spot: { ...spot }, card: { ...cardAt } };
      str.hop(i / (steps.length - 1), 660, () => { write(); land(); });
    }, 340);
  }
  function land() {
    settled = true;
    const u = i / (steps.length - 1);
    str.pluck(u, 5);
    const dot = box.querySelectorAll('.gt-string .string-dot')[i];
    if (!still.matches) dot?.animate([{ transform: 'scale(2.1)' }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    settle();
  }

  function write() {
    const s = steps[i], last = i === steps.length - 1, copy = box.querySelector('.gt-copy'), h = copy.offsetHeight;
    const title = box.querySelector('#gtTitle'), body = box.querySelector('#gtBody');
    title.setAttribute('aria-label', s.title);
    title.replaceChildren(...[...s.title].map((c) => {
      const e = document.createElement('span'); e.textContent = c; e.setAttribute('aria-hidden', 'true'); return e;
    }));
    body.getAnimations().forEach((a) => a.cancel());
    body.textContent = s.body();
    const next = box.querySelector('[data-gt="next"]');
    next.textContent = last ? '开始练' : '下一步';
    next.className = 'btn ' + (last ? 'btn-primary' : 'btn-line');
    box.querySelector('[data-gt="skip"]').hidden = last;
    // 字数不同，卡片高度慢慢变，不要跳
    const h2 = copy.offsetHeight;
    if (h && h !== h2 && !still.matches) copy.animate([{ height: h + 'px' }, { height: h2 + 'px' }], { duration: 420, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' });
  }
  // 离拨片越远的字，震得越晚
  const chars = (fn) => {
    const r = box.querySelector('.gt-string').getBoundingClientRect(), px = r.left + 8 + (r.width - 16) * (i / (steps.length - 1));
    for (const e of box.querySelectorAll('#gtTitle span')) {
      const b = e.getBoundingClientRect();
      fn(e, Math.abs(b.left + b.width / 2 - px));
    }
  };
  function shake() {
    if (still.matches) return;
    chars((e, d) => e.animate(
      [{ transform: 'translateY(-4px)', offset: 0.2 }, { transform: 'translateY(3px)', offset: 0.45 }, { transform: 'translateY(-2px)', offset: 0.7 }, { transform: 'translateY(5px)', opacity: 0 }],
      { duration: 380, delay: d * 0.55, fill: 'forwards' },
    ));
    box.querySelector('#gtBody').animate([{ opacity: 0 }], { duration: 300, delay: 60, fill: 'forwards', easing: 'ease-in' });
  }
  function settle() {
    if (still.matches) return;
    chars((e, d) => e.animate(
      [
        { transform: 'translateY(-18px)', opacity: 0, easing: 'ease-in' },
        { transform: 'translateY(4px)', opacity: 1, offset: 0.4, easing: 'ease-in-out' },
        { transform: 'translateY(-2.5px)', offset: 0.62, easing: 'ease-in-out' },
        { transform: 'translateY(1px)', offset: 0.82, easing: 'ease-in-out' },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 680, delay: d * 0.9, fill: 'backwards' },
    ));
    box.querySelector('#gtBody').animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: 220, fill: 'backwards', easing: 'ease-out' });
  }
  // 每帧量一次目标的位置（气泡会展开、窗口会变）。换步时追光先收小、移过去、再打开；平时平滑跟着
  function loop() {
    if (!box) return;
    raf = requestAnimationFrame(loop);
    const now = performance.now(), s = steps[lit], t = s.target(), W = innerWidth, H = innerHeight;
    const r = t.getBoundingClientRect(), p = s.pad;
    const to = { x: r.left - p, y: r.top - p, w: r.width + p * 2, h: r.height + p * 2, f: s.feather };
    to.r = s.key === 'orb' && t.id === 'orb' ? to.w / 2 : s.key === 'rotate' ? 40 : Math.min(to.h / 2, 26);
    const k = spot.on && !still.matches ? 0.14 : 1;
    const e = trip ? inOut(Math.min(1, (now - trip.t0) / trip.ms)) : 0;
    let moved = false;
    if (trip) {
      const a = trip.spot, iris = 1 - 0.42 * Math.sin(Math.PI * e);
      const w = mix(a.w, to.w, e) * iris, h = mix(a.h, to.h, e) * iris;
      Object.assign(spot, {
        x: mix(a.x + a.w / 2, to.x + to.w / 2, e) - w / 2, y: mix(a.y + a.h / 2, to.y + to.h / 2, e) - h / 2,
        w, h, r: Math.min(mix(a.r, to.r, e), w / 2, h / 2), f: mix(a.f, to.f, e) + 8 * Math.sin(Math.PI * e),
      });
      moved = true;
    } else {
      for (const q of ['x', 'y', 'w', 'h', 'r', 'f']) {
        const d = to[q] - spot[q];
        if (Math.abs(d) > 0.2) { spot[q] += d * k; moved = true; }
      }
    }
    spot.on = true;
    if (moved) {
      const hole = box.querySelector('.gt-hole');
      for (const [a, q] of [['x', 'x'], ['y', 'y'], ['width', 'w'], ['height', 'h'], ['rx', 'r']]) hole.setAttribute(a, spot[q].toFixed(1));
      box.querySelector('feGaussianBlur').setAttribute('stdDeviation', spot.f.toFixed(1));
    }
    // 卡片贴着目标放，永远不出屏幕
    const card = box.querySelector('.gt-card'), cw = card.offsetWidth, ch = card.offsetHeight, G = 18, M = mobile.matches ? 12 : 24;
    const place = mobile.matches && s.place === 'left' ? 'below' : s.place;
    let x, y;
    if (place === 'above') { x = r.left + r.width / 2 - cw / 2; y = r.top - ch - G; }
    else if (place === 'left') { x = r.left - cw - G - 6; y = r.top + r.height / 2 - ch / 2; }
    else if (place === 'below') { x = r.right - cw; y = r.bottom + G; }
    else { x = r.left; y = r.bottom - 24; } // 转琴那步：放到舞台下面，别挡着琴
    x = Math.round(Math.max(M, Math.min(W - cw - M, x))); y = Math.round(Math.max(M, Math.min(H - ch - M, y)));
    if (trip) { cardAt.x = mix(trip.card.x, x, e); cardAt.y = mix(trip.card.y, y, e); if (e === 1) trip = null; }
    else {
      const c = cardAt.on && !still.matches ? 0.16 : 1;
      cardAt.x = Math.abs(x - cardAt.x) < 0.5 ? x : mix(cardAt.x, x, c);
      cardAt.y = Math.abs(y - cardAt.y) < 0.5 ? y : mix(cardAt.y, y, c);
    }
    cardAt.on = true;
    const tr = `translate(${cardAt.x.toFixed(1)}px, ${cardAt.y.toFixed(1)}px)`;
    if (card.style.transform !== tr) card.style.transform = tr;
    // 开场的弦从整屏宽收到卡片里
    if (fly) {
      const q = Math.min(1, (now - fly.t0) / fly.ms), v = inOut(q), a = fly.r0, z = box.querySelector('.gt-string').getBoundingClientRect();
      fly.el.style.cssText = `left:${mix(a.left, z.left, v)}px;top:${mix(a.bottom, z.bottom, v) - a.height}px;width:${mix(a.width, z.width, v)}px`;
      if (q === 1) arrive();
    }
  }
  /** 页面上发生了某个动作：正好是当前这步要做的，就拨一下弦、往下走 */
  function did(key) {
    if (!box || i < 0 || steps[i]?.key !== key || advT) return;
    if (key === 'import') return finish(); // 已经在导入了，别挡着
    str.pluck(i / (steps.length - 1), 6);
    advT = setTimeout(() => { advT = 0; go(i + 1); }, key === 'play' ? 1500 : 1100);
  }

  function finish() {
    if (!box) return;
    localStorage.setItem('guideDone', '1');
    raise();
    calm(); i = -1; trip = null;
    const old = box, ringing = [str, fly?.str]; // 弦让它响到淡出为止
    cancelAnimationFrame(raf); raf = 0;
    str = fly = box = null;
    old.inert = true;
    old.classList.add('closing');
    setTimeout(() => { ringing.forEach((r) => r?.destroy()); old.remove(); }, still.matches ? 0 : 420);
    if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true });
  }

  return { open, did, finish, isOpen };
}
