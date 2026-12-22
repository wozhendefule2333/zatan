// 乐理与指法分析
// 约定：弦号 1 = 最细的高音 e 弦，6 = 最粗的低音 E 弦；品 0 = 空弦。

export const TUNING = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 }; // 标准调弦 MIDI 音高
export const STRING_NAMES = { 1: 'e', 2: 'B', 3: 'G', 4: 'D', 5: 'A', 6: 'E' };

export const FINGER_NAMES = { 1: '食指', 2: '中指', 3: '无名指', 4: '小指' };
export const FINGER_COLORS = { 1: '#4f9dff', 2: '#3fd18b', 3: '#ffb020', 4: '#ff5a6e' };
export const RH_NAMES = { p: '拇指 p', i: '食指 i', m: '中指 m', a: '无名指 a' };
export const RH_COLORS = { p: '#c58bff', i: '#4f9dff', m: '#3fd18b', a: '#ffb020' };

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const noteName = (midi) => NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
export const pitchClass = (midi) => NOTE_NAMES[((midi % 12) + 12) % 12];

// 常见调弦（弦 1 → 6 的 MIDI 音高）
const T = (a) => ({ 1: a[0], 2: a[1], 3: a[2], 4: a[3], 5: a[4], 6: a[5] });
export const TUNING_PRESETS = [
  { id: 'standard', name: '标准 EADGBE', tuning: T([64, 59, 55, 50, 45, 40]) },
  { id: 'dropD', name: 'Drop D（DADGBE）', tuning: T([64, 59, 55, 50, 45, 38]) },
  { id: 'halfDown', name: '降半音（E♭）', tuning: T([63, 58, 54, 49, 44, 39]) },
  { id: 'wholeDown', name: '降全音（D 标准）', tuning: T([62, 57, 53, 48, 43, 38]) },
  { id: 'doubleDropD', name: 'Double Drop D（DADGBD）', tuning: T([62, 59, 55, 50, 45, 38]) },
  { id: 'dropC', name: 'Drop C（CGCFAD）', tuning: T([62, 57, 53, 48, 43, 36]) },
  { id: 'dadgad', name: 'DADGAD', tuning: T([62, 57, 55, 50, 45, 38]) },
  { id: 'openG', name: 'Open G（DGDGBD）', tuning: T([62, 59, 55, 50, 43, 38]) },
  { id: 'openD', name: 'Open D（DADF#AD）', tuning: T([62, 57, 54, 50, 45, 38]) },
  { id: 'openC', name: 'Open C（CGCGCE）', tuning: T([64, 60, 55, 48, 43, 36]) },
  { id: 'openE', name: 'Open E（EBEG#BE）', tuning: T([64, 59, 56, 52, 47, 40]) },
];
export const tuningLetters = (t) => [6, 5, 4, 3, 2, 1].map((s) => pitchClass(t[s])).join(' ');
export function tuningName(t) {
  const p = TUNING_PRESETS.find((x) => [1, 2, 3, 4, 5, 6].every((s) => x.tuning[s] === t[s]));
  return p ? p.name : `自定义（${tuningLetters(t)}）`;
}

// 和弦形状是按标准调弦写的。算出：整体移调了几个半音、哪些弦跟标准的相对关系不一样
function tuningRelation(t) {
  const offs = [1, 2, 3, 4, 5, 6].map((s) => t[s] - TUNING[s]);
  const count = {};
  for (const o of offs) count[o] = (count[o] || 0) + 1;
  const shift = +Object.keys(count).sort((a, b) => count[b] - count[a] || Math.abs(a) - Math.abs(b))[0];
  const deviant = new Set([1, 2, 3, 4, 5, 6].filter((s) => t[s] - TUNING[s] !== shift));
  return { shift, deviant };
}

export function transposeChord(name, semis) {
  const m = /^([A-G])(#|b)?(.*)$/.exec(name);
  if (!m) return name;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return pitchClass(base + semis) + m[3];
}

// 常用开放和弦：frets / fingers 均按 6 弦→1 弦书写（x = 不弹，0 = 空弦或不用手指）
const CHORD_DEFS = [
  ['C', 'x32010', '032010'],
  ['G', '320003', '210003'],
  ['D', 'xx0232', '000132'],
  ['A', 'x02220', '001230'],
  ['E', '022100', '023100'],
  ['Am', 'x02210', '002310'],
  ['Em', '022000', '023000'],
  ['Dm', 'xx0231', '000231'],
  ['F', '133211', '134211'],
  ['Fmaj7', 'xx3210', '003210'],
  ['Cmaj7', 'x32000', '032000'],
  ['E7', '020100', '020100'],
  ['A7', 'x02020', '002030'],
  ['D7', 'xx0212', '000213'],
  ['G7', '320001', '320001'],
  ['C7', 'x32310', '032410'],
  ['B7', 'x21202', '021304'],
  ['Bm', 'x24432', '013421'],
  ['F#m', '244222', '134111'],
  ['Am7', 'x02010', '002010'],
  ['Em7', '022030', '012030'],
  ['Dsus4', 'xx0233', '000134'],
  ['Asus2', 'x02200', '001200'],
];

// 可移动的横按和弦：E 型（根音在 6 弦）和 A 型（根音在 5 弦），每种在 1–10 品都生成一份。
// 偏移按 6 弦→1 弦写，null = 不弹；手指同上。开放和弦排在前面，同名同音时优先用开放和弦。
const MOVABLE = [
  { root: 6, suffix: '', offs: [0, 2, 2, 1, 0, 0], fingers: [1, 3, 4, 2, 1, 1] },
  { root: 6, suffix: 'm', offs: [0, 2, 2, 0, 0, 0], fingers: [1, 3, 4, 1, 1, 1] },
  { root: 6, suffix: '7', offs: [0, 2, 0, 1, 0, 0], fingers: [1, 3, 1, 2, 1, 1] },
  { root: 6, suffix: 'm7', offs: [0, 2, 0, 0, 0, 0], fingers: [1, 3, 1, 1, 1, 1] },
  { root: 5, suffix: '', offs: [null, 0, 2, 2, 2, 0], fingers: [0, 1, 2, 3, 4, 1] },
  { root: 5, suffix: 'm', offs: [null, 0, 2, 2, 1, 0], fingers: [0, 1, 3, 4, 2, 1] },
  { root: 5, suffix: '7', offs: [null, 0, 2, 0, 2, 0], fingers: [0, 1, 3, 1, 4, 1] },
  { root: 5, suffix: 'm7', offs: [null, 0, 2, 0, 1, 0], fingers: [0, 1, 3, 1, 2, 1] },
];
const ROOT_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const movableDefs = [];
for (let f = 1; f <= 10; f++) {
  for (const m of MOVABLE) {
    const frets = m.offs.map((o) => (o === null ? 'x' : String(f + o)));
    const name = ROOT_NAMES[(TUNING[m.root] + f) % 12] + m.suffix;
    movableDefs.push([name, frets, m.fingers.map(String)]);
  }
}

function makeChord(name, frets, fingers) {
  const shape = {}; // string -> {f, finger}
  const muted = [];
  for (let i = 0; i < 6; i++) {
    const s = 6 - i;
    if (frets[i] === 'x') { muted.push(s); continue; }
    shape[s] = { f: +frets[i], finger: +fingers[i] };
  }
  return { name, frets: Array.isArray(frets) ? frets.join('-') : frets, shape, muted };
}
export const CHORDS = [
  ...CHORD_DEFS.map(([name, frets, fingers]) => makeChord(name, [...frets], [...fingers])),
  ...movableDefs
    // 和开放和弦完全一样的形状（如 1 品 F）不重复收录
    .filter(([, frets]) => !CHORD_DEFS.some(([, f2]) => [...f2].join('-') === frets.join('-')))
    .map(([name, frets, fingers]) => makeChord(name, frets, fingers)),
];
export const chordByName = (name) => CHORDS.find((c) => c.name === name);

// deviant：调弦和标准不一致的弦。它们的空弦可以当低音/持续音，按品就不能套标准和弦形状
function chordFits(chord, union, deviant) {
  for (const s in union) {
    if (deviant.has(+s)) {
      if (union[s] !== 0) return false;
      continue;
    }
    const c = chord.shape[s];
    if (!c || c.f !== union[s]) return false;
  }
  return true;
}

// 每个和弦组里，手按着的完整和弦形状
function chordFingering(chord, deviant) {
  const notes = [];
  for (const s in chord.shape) {
    if (deviant.has(+s)) continue;
    const { f, finger } = chord.shape[s];
    if (f > 0) notes.push({ s: +s, f, finger });
  }
  return notes;
}

function chordPosition(chord) {
  let p = 99;
  for (const s in chord.shape) {
    const { f, finger } = chord.shape[s];
    if (f > 0) p = Math.min(p, f - finger + 1);
  }
  return p === 99 ? 1 : Math.max(1, p);
}

// ---------- 1. 和弦分组：连续若干个音都落在同一个和弦形状内，就让左手一直按住这个和弦 ----------
function groupChords(events, deviant) {
  const groups = [];
  // 多数弦都改了调（开放调弦等），标准和弦形状不再适用，全部交给动态规划
  if (deviant.size > 2) return groups;
  const seenNames = new Set();
  let i = 0;
  while (i < events.length) {
    let union = {};
    let cands = CHORDS;
    let j = i;
    let stacked = false;
    const barOf = events[i].bar;
    // 把 events[a..b) 的音并进来；放不进同一个和弦就返回 null
    const tryAdd = (a, b) => {
      const next = { ...union };
      for (let k = a; k < b; k++) {
        for (const n of events[k].notes) {
          if (next[n.s] !== undefined && next[n.s] !== n.f) return null;
          next[n.s] = n.f;
        }
      }
      const c2 = cands.filter((c) => chordFits(c, next, deviant));
      return c2.length ? { next, c2 } : null;
    };
    while (j < events.length) {
      const ev = events[j];
      // 和弦按住的时间最多跨 4 个小节，避免误判
      if (ev.bar - barOf > 3) break;
      // 跨进新的小节时，要整个小节都还是这个和弦才继续；
      // 否则下个小节第一个低音（比如 G 和弦后面 D 和弦的空弦低音）会被错误地吞进来
      let end = j + 1;
      if (j > i && ev.bar !== events[j - 1].bar) {
        while (end < events.length && events[end].bar === ev.bar) end++;
      }
      const r = tryAdd(j, end);
      if (!r) break;
      union = r.next;
      cands = r.c2;
      for (let k = j; k < end; k++) if (events[k].notes.length >= 2) stacked = true;
      j = end;
    }
    const strings = Object.keys(union).length;
    const fretted = Object.values(union).filter((f) => f > 0).length;
    // 要有"和声"的证据才当成按住和弦：同时响两个以上的音、带低音弦的分解，或者铺满 4 根弦以上。
    // 只在高音弦上走的单音旋律（比如欢乐颂）碰巧落在某个和弦形状里，不算。
    const hasBass = Object.keys(union).some((s) => +s >= 4);
    const harmonic = stacked || hasBass || strings >= 4;
    if (j > i && strings >= 3 && fretted >= 1 && harmonic) {
      // 选与实际弹奏音重合最多的和弦；打平时优先选这首曲子里已经出现过的和弦
      // （缺三音时 A 和 Am 都放得下，A 小调的曲子里就该叫 Am），再打平取库里靠前（更常用）的
      let best = null, bestScore = -1;
      for (const c of cands) {
        const hit = Object.entries(union).filter(([s, f]) => f > 0 && c.shape[s] && !deviant.has(+s)).length;
        const score = hit + (seenNames.has(c.name) ? 0.5 : 0);
        if (score > bestScore) { bestScore = score; best = c; }
      }
      seenNames.add(best.name);
      // 改过调的空弦当低音时（如 Drop D 的低音 D），记下来显示成 Em/D 这样的写法
      const bassS = [...deviant].filter((s) => union[s] === 0).sort((a, b) => b - a)[0];
      groups.push({ from: i, to: j - 1, chord: best, bassString: bassS });
      i = j;
    } else {
      i++;
    }
  }
  return groups;
}

// ---------- 2. 单音/非标准和弦：动态规划求左手把位 ----------
// 状态 = 把位 p（食指所在的品）。手指 = f - p + 1（一指一品），需在 1..4 之间。
// 枚举手指分配：音按（品从低到高，同品时低音弦在前）排好，手指编号只增不减——
// 品更高的音用编号更大的手指；同一品可以用不同手指（如 A 和弦三指并排），也可以一指横按。
function candidates(notes) {
  const fretted = notes.filter((n) => n.f > 0).sort((a, b) => a.f - b.f || b.s - a.s);
  if (!fretted.length) return null; // 只有空弦：手不用动
  const n = fretted.length;
  const res = [];
  const ks = new Array(n);
  const visit = (i, minK) => {
    if (i === n) { const c = scoreAssignment(fretted, ks, notes); if (c) res.push(c); return; }
    for (let k = minK; k <= 4; k++) {
      // 同一根手指按两个音：只能是同一品（横按）
      if (i > 0 && k === ks[i - 1] && fretted[i].f !== fretted[i - 1].f) continue;
      ks[i] = k;
      visit(i + 1, k);
    }
  };
  visit(0, 1);
  res.sort((a, b) => a.cost - b.cost);
  res.length = Math.min(res.length, 12);
  // 兜底：跨度超过一指一品（谱子本身要求大张手）。食指按最低品、小指按最高品，中间的品按比例分给中指和无名指
  if (!res.length) {
    const frets = [...new Set(fretted.map((n) => n.f))].sort((a, b) => a - b);
    const lo = frets[0], hi = frets[frets.length - 1];
    const fingerOf = new Map();
    let last = 0;
    frets.forEach((f, i) => {
      let k = i === 0 ? 1 : i === frets.length - 1 ? 4 : 1 + Math.round((3 * (f - lo)) / (hi - lo));
      k = Math.min(4 - (frets.length - 1 - i), Math.max(last + 1, k)); // 保持递增，后面的品还留得出手指
      k = Math.max(1, Math.min(4, k));
      fingerOf.set(f, k);
      last = k;
    });
    res.push({ p: lo, fingers: fretted.map((n) => ({ s: n.s, f: n.f, finger: fingerOf.get(n.f) ?? 4 })), cost: 5 });
  }
  return res;
}

// 给一种手指分配打分；做不到返回 null
function scoreAssignment(fretted, ks, notes) {
  const n = fretted.length;
  const lo = fretted[0].f, hi = fretted[n - 1].f;
  if (hi - lo > 5) return null;
  // 食指所在的品（把位）：按"一指一品"由第一个音反推
  const p = Math.max(1, lo - (ks[0] - 1));
  let cost = 0;
  for (let i = 0; i < n; i++) {
    const k = ks[i], f = fretted[i].f;
    // 偏离一指一品的程度：手指要往前伸或往回收
    const dev = f - p - (k - 1);
    if (dev > 2 || dev < -2) return null;
    cost += Math.abs(dev) * (dev > 0 ? 0.9 : 0.5);
    if (k === 4) cost += 0.15;
    if (i > 0) {
      const df = f - fretted[i - 1].f, dk = k - ks[i - 1];
      if (dk > 0 && df > dk + 1) return null; // 相邻两指张得太开
      if (dk > 0 && df > dk) cost += f >= 7 ? 0.8 : 1.4; // 指间扩张（高把位品窄，容易些）
      if (dk > 0 && df === 0) cost += 0.12; // 同一品并排几根手指，略挤
    }
  }
  if (hi - lo > 4) cost += 2.5;
  // 同一手指按几根弦：横按
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && ks[j + 1] === ks[i]) j++;
    if (j > i) {
      const xs = fretted.slice(i, j + 1);
      const sLo = Math.min(...xs.map((x) => x.s)), sHi = Math.max(...xs.map((x) => x.s));
      // 食指可以大横按；其他手指只能压住相邻的 2–3 根弦
      if (ks[i] !== 1 && sHi - sLo > 2) return null;
      // 横按会把中间的弦一起压住：中间要弹空弦或更低的品就按不出来
      const bf = xs[0].f;
      if (notes.some((m) => m.s > sLo && m.s < sHi && m.f < bf)) return null;
      cost += ks[i] === 1 ? 0.2 : 0.6;
    }
    i = j + 1;
  }
  cost += p * 0.03; // 略偏好低把位
  return { p, fingers: fretted.map((x, i) => ({ s: x.s, f: x.f, finger: ks[i] })), cost };
}

function solveFingering(slots) {
  // slots: [{cands:[{p,fingers,cost}]}]，用 Viterbi 求总代价最小的路径
  const n = slots.length;
  if (!n) return [];
  const dp = [], back = [];
  dp[0] = slots[0].cands.map((c) => c.cost);
  back[0] = slots[0].cands.map(() => -1);
  for (let i = 1; i < n; i++) {
    dp[i] = []; back[i] = [];
    for (const [k, c] of slots[i].cands.entries()) {
      let best = Infinity, arg = 0;
      for (const [j, pc] of slots[i - 1].cands.entries()) {
        const move = Math.abs(c.p - pc.p);
        let v = dp[i - 1][j] + move * 0.8 + (move ? 0.6 : 0);
        // 同一根手指连续按不同的品（需要抬起再挪过去）很别扭
        if (c.fingers.length === 1 && pc.fingers.length === 1) {
          const a = c.fingers[0], b = pc.fingers[0];
          // 换品要抬起挪过去，很别扭；同一品滚到相邻弦（指尖一滚）还好
          if (a.finger === b.finger && a.f !== b.f) v += 1.0;
          else if (a.finger === b.finger && a.s !== b.s) v += Math.abs(a.s - b.s) === 1 ? 0.25 : 0.7;
        }
        if (v < best) { best = v; arg = j; }
      }
      dp[i][k] = best + c.cost;
      back[i][k] = arg;
    }
  }
  let k = dp[n - 1].indexOf(Math.min(...dp[n - 1]));
  const path = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    path[i] = slots[i].cands[k];
    k = back[i][k];
  }
  return path;
}

// ---------- 3. 右手 ----------
const IMA = ['i', 'm', 'a'];
// 古典吉他的分工：拇指 p 管低音弦（4–6），i m a 分别管 3、2、1 弦
const defaultIdx = (s) => (s >= 3 ? 0 : s === 2 ? 1 : 2);

// 一个时刻同时弹的几个音分给右手手指：每根手指只弹一根弦，手指从低音到高音依次排开（不交叉）
function assignRightFingers(notes) {
  const ss = notes.map((n) => n.s).sort((a, b) => b - a); // 低音 → 高音
  const out = [];
  let pool = ss;
  // 最低的音在低音弦上，或者音多到 i m a 不够用时，交给拇指
  if (ss[0] >= 4 || ss.length > 3) { out.push({ s: ss[0], finger: 'p' }); pool = ss.slice(1); }
  // 还多出来的（一次弹 5、6 个音）就是扫/拂弦了，剩下的高音交给 i m a，其余也给拇指一起带过
  while (pool.length > 3) { out.push({ s: pool[0], finger: 'p' }); pool = pool.slice(1); }
  if (pool.length) {
    const start = Math.min(defaultIdx(pool[0]), 3 - pool.length);
    pool.forEach((s, k) => out.push({ s, finger: IMA[start + k] }));
  }
  return out;
}

// ---------- 主入口 ----------
// song: { title, tempo, bars:[{start, beats}], events:[{start, dur, notes:[{s,f}], strum?, pick?}], rhMode, tuning?, capo? }
// 品 f 一律是"相对变调夹"的品（和六线谱写法一致），实际按在第 f + capo 品。
// opts: { rhMode, tuning, capo } —— 为空时用曲目自带的设置
export function analyze(song, opts = {}) {
  const events = song.events;
  const bars = song.bars;
  const tuning = opts.tuning || song.tuning || TUNING;
  const capo = opts.capo ?? song.capo ?? 0;
  const { shift, deviant } = tuningRelation(tuning);
  song.tuningUsed = tuning;
  song.capoUsed = capo;
  song.deviant = deviant;
  // 和弦形状对应的实际发音要移调多少（变调夹 + 整体降/升调）
  song.soundShift = capo + shift;
  // 小节号
  let b = 0;
  for (const ev of events) {
    while (b + 1 < bars.length && bars[b + 1].start <= ev.start + 1e-6) b++;
    ev.bar = b;
    for (const n of ev.notes) n.midi = tuning[n.s] + capo + n.f;
    ev.notes.sort((a, c) => c.s - a.s);
  }

  // 左手：和弦组
  for (const ev of events) { ev.group = null; ev.lh = null; }
  const groups = groupChords(events, deviant);
  for (const g of groups) {
    const pos = chordPosition(g.chord);
    const fingering = chordFingering(g.chord, deviant);
    g.position = pos;
    g.fingering = fingering;
    for (let i = g.from; i <= g.to; i++) events[i].group = g;
  }

  // 左手：动态规划（和弦组作为固定把位参与计算）
  const slots = [];
  for (const ev of events) {
    if (ev.group) {
      if (ev === events[ev.group.from]) {
        slots.push({ ev, group: ev.group, cands: [{ p: ev.group.position, fingers: ev.group.fingering, cost: 0 }] });
      }
      continue;
    }
    const c = candidates(ev.notes);
    if (c) slots.push({ ev, cands: c });
  }
  const path = solveFingering(slots);
  slots.forEach((slot, i) => {
    if (slot.group) {
      for (let k = slot.group.from; k <= slot.group.to; k++) {
        const bs = slot.group.bassString;
        events[k].lh = {
          chord: slot.group.chord, position: slot.group.position, held: slot.group.fingering,
          bass: bs ? pitchClass(tuning[bs] + capo) : null,
        };
      }
    } else {
      slot.ev.lh = { chord: null, position: path[i].p, held: path[i].fingers };
    }
  });
  // 只弹空弦的事件：沿用前一个把位，但不按任何弦
  let lastPos = 1;
  for (const ev of events) {
    if (ev.lh) lastPos = ev.lh.position;
    else ev.lh = { chord: null, position: lastPos, held: [] };
    // 每个音对应的左手手指
    for (const n of ev.notes) {
      const h = ev.lh.held.find((x) => x.s === n.s && x.f === n.f);
      n.finger = n.f > 0 ? (h ? h.finger : 1) : 0;
    }
  }

  // 右手
  const mode = opts.rhMode && opts.rhMode !== 'auto' ? opts.rhMode : song.rhMode || 'pick';
  const minDur = Math.min(...events.map((e) => e.dur).filter((d) => d > 0.01), 1);
  const grid = minDur < 0.5 - 1e-6 ? 4 : 2; // 16 分或 8 分音符交替拨弦
  let prevSingle = null; // 上一个"只弹一个高音"的右手安排，用来做同弦交替
  for (const ev of events) {
    if (!ev.notes.length) { ev.rh = null; prevSingle = null; continue; }
    if (ev.strum) {
      ev.rh = { type: 'strum', dir: ev.strum };
      prevSingle = null;
    } else if (mode === 'finger') {
      const fingers = assignRightFingers(ev.notes);
      // 同一根高音弦连着弹：两根手指交替（a-m、m-i），不用一根手指连续勾
      if (fingers.length === 1 && fingers[0].finger !== 'p') {
        const cur = fingers[0];
        if (prevSingle && prevSingle.s === cur.s && prevSingle.finger === cur.finger) {
          cur.finger = cur.finger === 'i' ? 'm' : cur.finger === 'm' ? (cur.s === 1 ? 'a' : 'i') : 'm';
        }
        prevSingle = cur;
      } else prevSingle = null;
      ev.rh = { type: 'finger', fingers };
    } else {
      const idx = Math.round(ev.start * grid);
      const dir = ev.pick || (idx % 2 === 0 ? 'down' : 'up');
      ev.rh = ev.notes.length >= 3 ? { type: 'strum', dir } : { type: 'pick', dir };
    }
  }

  // 每个音持续到同一根弦上的下一个音（或和弦组结束）
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    for (const n of ev.notes) {
      let end = ev.start + ev.dur + (ev.group || n.f === 0 ? 2 : 0.05);
      if (ev.group) end = Math.max(end, events[ev.group.to].start + events[ev.group.to].dur);
      if (n.tieEnd) end = Math.max(end, n.tieEnd);
      for (let j = i + 1; j < events.length; j++) {
        if (events[j].start >= end) break;
        if (events[j].notes.some((m) => m.s === n.s)) { end = events[j].start; break; }
      }
      n.end = end;
    }
  }
  song.rhModeUsed = mode;
  return song;
}
