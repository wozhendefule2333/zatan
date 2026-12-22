// 纯文本（ASCII）六线谱解析：把 ClassTab / 论坛里常见的
//   e|-----0-----|
//   B|---1---1---|
//   ...
// 这种谱转换成内部 song 结构。
// 纯文本谱没有标准的节奏写法，这里按“字符间距 = 时间”来推：
//   小节线（|）切出小节，小节内用全谱最常见的音符间距当作一格，按格数均分小节时长。
import { TUNING } from './theory.js';

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const STD = [TUNING[1], TUNING[2], TUNING[3], TUNING[4], TUNING[5], TUNING[6]];

// 一行是不是六线谱的弦：去掉开头的弦名后，几乎全是 - 数字 | 和演奏技巧符号，且横线占比高
function splitLabel(line) {
  const m = line.match(/^\s*([A-Ga-g][#b]?)?\s*(?=[|:\-])/);
  const label = m && m[1] ? m[1] : null;
  const rest = m ? line.slice(m[0].length) : line.trimStart();
  return { label, rest };
}
function isTabLine(line) {
  const { rest } = splitLabel(line);
  const body = rest.replace(/\s+$/, '');
  if (body.length < 6) return false;
  if (!/^[-0-9|:xXhpbrsSvt\/\\~().<>\[\]^*=+ ]+$/.test(body)) return false;
  const dashes = (body.match(/-/g) || []).length;
  return dashes >= 4 && dashes / body.length >= 0.35;
}

// 弦名 → MIDI：取与标准调弦同一根弦最接近的那个八度
function labelMidi(label, s) {
  if (!label) return null;
  let pc = PC[label[0].toUpperCase()];
  if (label[1] === '#') pc += 1;
  if (label[1] === 'b') pc -= 1;
  const ref = STD[s - 1];
  let best = null;
  for (let m = ref - 7; m <= ref + 7; m++) if ((((m - pc) % 12) + 12) % 12 === 0 && (best === null || Math.abs(m - ref) < Math.abs(best - ref))) best = m;
  return best;
}

const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };

export function looksLikeAsciiTab(text) {
  const lines = text.split(/\r?\n/);
  let run = 0;
  for (const l of lines) {
    run = isTabLine(l) ? run + 1 : 0;
    if (run >= 6) return true;
  }
  return false;
}

// 读出一个谱块（6 行）里的所有音：[{ col, s, f }]，以及小节线所在的列
function readBlock(lines) {
  // 让每行的第一个 | （没有就是第一个 -）对齐到第 0 列
  const rows = lines.map((l) => {
    const { label, rest } = splitLabel(l);
    const i0 = rest.search(/[|\-]/);
    return { label, text: rest.slice(Math.max(0, i0)).replace(/\s+$/, '') };
  });
  const width = Math.max(...rows.map((r) => r.text.length));
  const notes = [];
  rows.forEach((r, k) => {
    const s = k + 1; // 最上面一行 = 1 弦（高音 e）
    const t = r.text;
    for (let i = 0; i < t.length; i++) {
      if (!/[0-9]/.test(t[i])) continue;
      let j = i + 1;
      if (j < t.length && /[0-9]/.test(t[j]) && +(t[i] + t[j]) <= 24) j++;
      // 推弦 7b9、放弦 9r7、7b(9) 里 b / r 后面的数字是"推到的音高"，不是又按了一个品
      let k = i - 1;
      if (t[k] === '(') k--;
      if (t[k] === 'b' || t[k] === 'r') { i = j - 1; continue; }
      let f = +t.slice(i, j);
      // 9r7：手指其实按在 7 品（先推到 9 品的音高再放下来）
      const rel = /^r\(?(\d{1,2})/.exec(t.slice(j));
      if (rel && +rel[1] < f) f = +rel[1];
      notes.push({ col: i, s, f });
      i = j - 1;
    }
  });
  // 至少 4 行同一列是 | 或 : 才算小节线（有些谱的个别行会错位）
  const bars = [];
  for (let c = 0; c < width; c++) {
    let n = 0;
    for (const r of rows) if (r.text[c] === '|' || (r.text[c] === ':' && r.text.includes('|'))) n++;
    if (n >= 4) bars.push(c);
  }
  return { notes, bars, width, labels: rows.map((r) => r.label) };
}

export function parseAsciiTab(text, fallbackTitle = '纯文本六线谱') {
  const lines = text.replace(/\t/g, '    ').split(/\r?\n/);

  // 1. 找出所有连续的六行谱块
  const blocks = [];
  let run = [];
  const flush = () => {
    for (let i = 0; i + 6 <= run.length; i += 6) blocks.push(run.slice(i, i + 6));
    run = [];
  };
  for (const l of lines) {
    if (isTabLine(l)) run.push(l);
    else flush();
  }
  flush();
  if (!blocks.length) throw new Error('没有找到六线谱（需要连续 6 行由 - 和数字组成的谱线）');

  const parsed = blocks.map(readBlock);

  // 2. 调弦（看第一个谱块的弦名，六根都认得出才采用）
  let tuning = null;
  const labels = parsed[0].labels;
  if (labels.every(Boolean)) {
    const t = {};
    labels.forEach((lb, k) => (t[k + 1] = labelMidi(lb, k + 1)));
    if (Object.values(t).every((v) => v !== null)) tuning = t;
  }

  // 3. 把每个谱块切成小节段：[{ notes:[{col,s,f}], from, to }]
  const segs = [];
  for (const b of parsed) {
    const cuts = [-1, ...b.bars, b.width];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const from = cuts[i] + 1, to = cuts[i + 1];
      if (to - from < 2) continue; // 双竖线 || 之间
      const ns = b.notes.filter((n) => n.col >= from && n.col < to);
      // 谱块末尾没有小节线、也没有音的残段不要
      if (!ns.length && (i === cuts.length - 2 || i === 0)) continue;
      segs.push({ notes: ns, from, to });
    }
  }
  if (!segs.some((g) => g.notes.length)) throw new Error('谱里没有可弹的音');
  const hasBars = parsed.some((b) => b.bars.length >= 2);

  // 4. 一格 = 全谱最常见的相邻音间距（只看 1~6 列的间距）
  const gaps = new Map();
  for (const g of segs) {
    const cols = [...new Set(g.notes.map((n) => n.col))].sort((a, b) => a - b);
    for (let i = 1; i < cols.length; i++) {
      const d = cols[i] - cols[i - 1];
      if (d >= 1 && d <= 6) gaps.set(d, (gaps.get(d) || 0) + 1);
    }
  }
  let unit = 2;
  let bestN = -1;
  for (const [d, n] of gaps) if (n > bestN || (n === bestN && d < unit)) { unit = d; bestN = n; }

  // 小节开头的一两个横线只是留白：第一个音离小节线很近就当它在第 1 拍
  for (const g of segs) {
    const lead = g.notes.length ? Math.min(...g.notes.map((n) => n.col)) - g.from : 0;
    g.pad = lead <= Math.max(2, unit) ? lead : 0;
    g.steps = Math.max(1, niceRound((g.to - g.from - g.pad) / unit));
  }

  // 5. 拍号：小节最常见的格数是 3 / 6 / 12 的倍数就当三拍子
  const common = mode(segs.filter((g) => g.notes.length).map((g) => g.steps));
  const beatsPerBar = hasBars && common % 3 === 0 && common % 4 !== 0 ? 3 : 4;

  // 6. 生成事件
  const byStart = new Map();
  const bars = [];
  let t0 = 0;
  const add = (start, n) => {
    const key = start.toFixed(4);
    let ev = byStart.get(key);
    if (!ev) byStart.set(key, (ev = { start, dur: 1, notes: [] }));
    if (!ev.notes.some((m) => m.s === n.s)) ev.notes.push({ s: n.s, f: n.f });
  };
  // 音在小节里的位置（以格为单位）；同一根弦有两个音挤进同一格（击勾弦等）就改用半格
  const place = (g) => {
    for (const res of [1, 2, 3]) {
      const pos = g.notes.map((n) => Math.round(((n.col - g.from - g.pad) / unit) * res) / res);
      const seen = new Set();
      if (g.notes.every((n, i) => !seen.has(n.s + '@' + pos[i]) && seen.add(n.s + '@' + pos[i]))) return pos;
      if (res === 3) return pos;
    }
  };
  if (hasBars) {
    for (const g of segs) {
      const pos = place(g);
      const steps = Math.max(g.steps, ...pos.map((p) => Math.floor(p) + 1));
      const stepDur = beatsPerBar / steps;
      g.notes.forEach((n, i) => add(t0 + pos[i] * stepDur, n));
      bars.push({ start: t0, beats: beatsPerBar });
      t0 += beatsPerBar;
    }
  } else {
    // 没有小节线：一格当八分音符，每 4 拍切一个小节
    for (const g of segs) {
      const pos = place(g);
      g.notes.forEach((n, i) => add(t0 + pos[i] * 0.5, n));
      t0 += Math.max(g.steps, ...pos.map((p) => Math.floor(p) + 1)) * 0.5;
    }
    const total = Math.ceil(t0 / 4) * 4 || 4;
    for (let b = 0; b < total; b += 4) bars.push({ start: b, beats: 4 });
    t0 = total;
  }

  const events = [...byStart.values()].sort((a, b) => a.start - b.start);
  events.forEach((ev, i) => {
    const next = i + 1 < events.length ? events[i + 1].start : t0;
    ev.dur = Math.max(0.25, Math.min(4, next - ev.start));
    ev.notes.sort((a, b) => b.s - a.s);
  });
  // 删掉结尾全空的小节
  while (bars.length > 1 && !events.some((e) => e.start >= bars[bars.length - 1].start - 1e-6)) bars.pop();

  // 7. 文字里的信息：标题、变调夹、速度
  const textLines = lines.map((l) => l.trim()).filter((l) => l && !isTabLine(l));
  const title = textLines.find((l) => l.length <= 60 && !/capo|tuning|tempo|bpm|调弦|变调夹/i.test(l) && /[\p{L}]/u.test(l)) || fallbackTitle;
  let capo = 0;
  const cm = text.match(/(?:capo|变调夹)[^0-9IVXivx\n]{0,12}(\d{1,2}|[IVX]{1,4})\b/i);
  if (cm) capo = /^\d+$/.test(cm[1]) ? +cm[1] : ROMAN[cm[1].toUpperCase()] || 0;
  if (capo > 12) capo = 0;
  const tm = text.match(/(\d{2,3})\s*bpm/i) || text.match(/(?:tempo|速度)\s*[:：=]?\s*(\d{2,3})/i);
  const tempo = tm ? Math.min(240, Math.max(30, +tm[1])) : 80;
  // 和弦多（四个音以上同时响）的谱多半是扫弦，否则按指弹
  const chordy = events.filter((e) => e.notes.length >= 4).length / Math.max(1, events.length);

  return {
    id: 'import-' + Date.now(),
    title: title.slice(0, 60),
    subtitle: `纯文本六线谱 · 导入 · ${bars.length} 小节 · ${beatsPerBar}/4${hasBars ? '' : ' · 无小节线，按八分音符推算'}`,
    tempo,
    beatsPerBar,
    rhMode: chordy > 0.4 ? 'pick' : 'finger',
    capo,
    ...(tuning ? { tuning } : {}),
    events,
    bars,
    imported: true,
  };
}

// 四舍五入到整数；正好在两个数中间时，优先选 4 的倍数、再选 3 的倍数、再选偶数
function niceRound(x) {
  const lo = Math.floor(x), hi = Math.ceil(x);
  if (lo === hi || Math.abs(x - lo - 0.5) > 0.01) return Math.round(x);
  for (const m of [4, 3, 2]) {
    if (lo % m === 0 && lo > 0) return lo;
    if (hi % m === 0) return hi;
  }
  return hi;
}

function mode(arr) {
  const m = new Map();
  for (const v of arr) m.set(v, (m.get(v) || 0) + 1);
  let best = arr[0], n = 0;
  for (const [v, c] of m) if (c > n) { best = v; n = c; }
  return best;
}
