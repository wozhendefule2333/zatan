// 内置示例曲目（公有领域旋律 + 自编练习），用于不导入文件时直接体验
import { chordByName } from './theory.js';

function makeBars(totalBeats, beatsPerBar) {
  const bars = [];
  for (let t = 0; t < totalBeats - 1e-6; t += beatsPerBar) bars.push({ start: t, beats: beatsPerBar });
  return bars;
}

// 简易文本谱："弦-品[+弦-品...][:时值]"，时值以四分音符为 1，默认 1；"r:2" 表示休止；"|" 只是方便阅读
function seq(text) {
  const events = [];
  let t = 0;
  // "|" 只是给人看的小节线，可能紧贴着音符写（如 "|2-3"），先换成空格再切分
  for (const tok of text.replace(/\|/g, ' ').split(/\s+/).filter(Boolean)) {
    const [body, d] = tok.split(':');
    const dur = d ? +d : 1;
    if (body !== 'r') {
      const notes = body.split('+').map((x) => {
        const [s, f] = x.split('-').map(Number);
        if (!(s >= 1 && s <= 6) || !(f >= 0)) throw new Error('曲谱写错了：' + tok);
        return { s, f };
      });
      events.push({ start: t, dur, notes });
    }
    t += dur;
  }
  return { events, length: t };
}

function chordNotes(name, which) {
  const c = chordByName(name);
  const strings = Object.keys(c.shape).map(Number).sort((a, b) => b - a); // 6 → 1
  const use = which === 'up' ? strings.filter((s) => s <= 4) : strings;
  return use.map((s) => ({ s, f: c.shape[s].f }));
}

function bassString(name) {
  const c = chordByName(name);
  return Math.max(...Object.keys(c.shape).map(Number));
}

// 扫弦：每小节一个和弦，pattern = [[拍内位置, 方向, 时值]...]
function strumming(chords, pattern, ending) {
  const events = [];
  chords.forEach((name, bar) => {
    for (const [off, dir, dur] of pattern) {
      events.push({ start: bar * 4 + off, dur, strum: dir, notes: chordNotes(name, dir) });
    }
  });
  const t = chords.length * 4;
  events.push({ start: t, dur: 4, strum: 'down', notes: chordNotes(ending, 'down') });
  return { events, length: t + 4 };
}

// 分解和弦：每小节一个和弦，pattern 平均分满一小节（beats 拍），'B' = 该和弦的根音弦
function arpeggio(chords, pattern, ending, beats = 4) {
  const events = [];
  const step = beats / pattern.length;
  chords.forEach((name, bar) => {
    const c = chordByName(name);
    pattern.forEach((p, k) => {
      const s = p === 'B' ? bassString(name) : p;
      events.push({ start: bar * beats + k * step, dur: step, notes: [{ s, f: c.shape[s].f }] });
    });
  });
  const t = chords.length * beats;
  const end = chordByName(ending);
  events.push({ start: t, dur: beats, notes: [{ s: bassString(ending), f: end.shape[bassString(ending)].f }, { s: 1, f: end.shape[1].f }] });
  return { events, length: t + beats };
}

function song(meta, { events, length }) {
  return { ...meta, events, bars: makeBars(length, meta.beatsPerBar || 4) };
}

const ODE_A = `1-0 1-0 1-1 1-3 | 1-3 1-1 1-0 2-3 | 2-1 2-1 2-3 1-0 | 1-0:1.5 2-3:0.5 2-3:2 |
               1-0 1-0 1-1 1-3 | 1-3 1-1 1-0 2-3 | 2-1 2-1 2-3 1-0 | 2-3:1.5 2-1:0.5 2-1:2 |`;
const ODE_B = `2-3 2-3 1-0 2-1 | 2-3 1-0:0.5 1-1:0.5 1-0 2-1 | 2-3 1-0:0.5 1-1:0.5 1-0 2-3 | 2-1 2-3 3-0:2 |
               1-0 1-0 1-1 1-3 | 1-3 1-1 1-0 2-3 | 2-1 2-1 2-3 1-0 | 2-3:1.5 2-1:0.5 2-1:2 |`;

const SCALE = `5-3:0.5 5-5:0.5 4-2:0.5 4-3:0.5 4-5:0.5 3-2:0.5 3-4:0.5 3-5:0.5 |
               2-3:0.5 2-5:0.5 2-6:0.5 1-3:0.5 1-5:0.5 1-7:0.5 1-8:0.5 1-7:0.5 |
               1-5:0.5 1-3:0.5 2-6:0.5 2-5:0.5 2-3:0.5 3-5:0.5 3-4:0.5 3-2:0.5 |
               4-5:0.5 4-3:0.5 4-2:0.5 5-5:0.5 5-3:2 |`;

// ---- 以下曲目均为公有领域的传统民歌 / 古典作品，旋律由本项目按开放把位编配 ----

// 小星星（法国民歌）：C 大调，全部在 3~5 弦开放把位
const TWINKLE = `5-3 5-3 3-0 3-0 | 3-2 3-2 3-0:2 | 4-3 4-3 4-2 4-2 | 4-0 4-0 5-3:2 |
                 3-0 3-0 4-3 4-3 | 4-2 4-2 4-0:2 | 3-0 3-0 4-3 4-3 | 4-2 4-2 4-0:2 |
                 5-3 5-3 3-0 3-0 | 3-2 3-2 3-0:2 | 4-3 4-3 4-2 4-2 | 4-0 4-0 5-3:2 |`;

// 铃儿响叮当（副歌，J. Pierpont 1857）：C 大调
const JINGLE = `4-2 4-2 4-2:2 | 4-2 4-2 4-2:2 | 4-2 3-0 5-3:1.5 4-0:0.5 | 4-2:4 |
                4-3 4-3 4-3:1.5 4-3:0.5 | 4-3 4-2 4-2 4-2:0.5 4-2:0.5 | 4-2 4-0 4-0 4-2 | 4-0:2 3-0:2 |
                4-2 4-2 4-2:2 | 4-2 4-2 4-2:2 | 4-2 3-0 5-3:1.5 4-0:0.5 | 4-2:4 |
                4-3 4-3 4-3 4-3 | 4-3 4-2 4-2 4-2:0.5 4-2:0.5 | 3-0 3-0 4-3 4-0 | 5-3:4 |`;

// 奇异恩典（美国传统圣诗）：G 大调 3/4，旋律 + 每小节第一拍的低音（指弹）
const GRACE = `r:2 4-0 | 3-0+6-3:2 2-0:0.5 3-0:0.5 | 2-0+6-3:2 3-2 | 3-0+5-3:2 4-2 | 4-0+6-3:2 4-0 |
               3-0+6-3:2 2-0:0.5 3-0:0.5 | 2-0+6-0:2 3-2 | 2-3+4-0:3 | 2-3+4-0:2 2-0 |
               2-3+6-3:2 2-0:0.5 3-0:0.5 | 2-0+6-3:2 3-2 | 3-0+5-3:2 4-2 | 4-0+6-3:2 4-0 |
               3-0+6-3:2 2-0:0.5 3-0:0.5 | 2-0+4-0:2 3-2 | 3-0+6-3:3 |`;

// 绿袖子（英格兰民歌）：A 小调 3/4，旋律 + 低音（指弹）
const GREENSLEEVES = `r:2 3-2 | 2-1+5-0:2 2-3 | 1-0+5-3:1.5 1-1:0.5 1-0 | 2-3+6-3:2 2-0 | 3-0+6-0:1.5 3-2:0.5 2-0 |
                      2-1+5-0:2 3-2 | 3-2+6-0:1.5 3-1:0.5 3-2 | 2-0+6-0:2 3-1 | 4-2+5-0:2 3-2 |
                      2-1+5-0:2 2-3 | 1-0+5-3:1.5 1-1:0.5 1-0 | 2-3+6-3:2 2-0 | 3-0+6-0:1.5 3-2:0.5 2-0 |
                      2-1+5-0:1.5 2-0:0.5 3-2 | 3-1+6-0:1.5 4-4:0.5 3-1 | 3-2+5-0:3 |`;

export const BUILTIN_SONGS = [
  song(
    { id: 'twinkle', group: '入门 · 单音旋律', title: '小星星', subtitle: '法国民歌 · 3~5 弦开放把位 · 拨片', tempo: 88, beatsPerBar: 4, rhMode: 'pick' },
    seq(TWINKLE),
  ),
  song(
    { id: 'ode', group: '入门 · 单音旋律', title: '欢乐颂', subtitle: '贝多芬 · 单音旋律 · 开放把位 · 拨片', tempo: 96, beatsPerBar: 4, rhMode: 'pick' },
    seq(ODE_A + ODE_B),
  ),
  song(
    { id: 'jingle', group: '入门 · 单音旋律', title: '铃儿响叮当（副歌）', subtitle: '传统圣诞歌 · 附点节奏 · 拨片', tempo: 108, beatsPerBar: 4, rhMode: 'pick' },
    seq(JINGLE),
  ),
  song(
    { id: 'strum', group: '节奏 · 扫弦', title: '扫弦入门：C – G – Am – Em', subtitle: '节奏型 下 下上 上下上', tempo: 76, beatsPerBar: 4, rhMode: 'pick' },
    strumming(
      ['C', 'G', 'Am', 'Em', 'C', 'G', 'Am', 'Em'],
      [[0, 'down', 1], [1, 'down', 0.5], [1.5, 'up', 1], [2.5, 'up', 0.5], [3, 'down', 0.5], [3.5, 'up', 0.5]],
      'C',
    ),
  ),
  song(
    { id: 'strumF', group: '节奏 · 扫弦', title: '扫弦进阶：C – Am – F – G', subtitle: '含 F 大横按 · 节奏型 下 下上 上下上', tempo: 72, beatsPerBar: 4, rhMode: 'pick' },
    strumming(
      ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'],
      [[0, 'down', 1], [1, 'down', 0.5], [1.5, 'up', 1], [2.5, 'up', 0.5], [3, 'down', 0.5], [3.5, 'up', 0.5]],
      'C',
    ),
  ),
  song(
    { id: 'arp', group: '指弹 · 分解和弦', title: '分解和弦：Am – C – Dm – E', subtitle: '指弹 p i m a', tempo: 72, beatsPerBar: 4, rhMode: 'finger' },
    arpeggio(['Am', 'C', 'Dm', 'E', 'Am', 'C', 'Dm', 'E'], ['B', 3, 2, 1, 2, 3, 2, 3], 'Am'),
  ),
  song(
    { id: 'risingsun', group: '指弹 · 分解和弦', title: '日升之屋（传统民歌和声）', subtitle: '6/8 分解和弦 · 含 F 大横按', tempo: 108, beatsPerBar: 3, rhMode: 'finger' },
    arpeggio(['Am', 'C', 'D', 'F', 'Am', 'C', 'E', 'E', 'Am', 'C', 'D', 'F', 'Am', 'E', 'Am', 'E'], ['B', 3, 2, 1, 2, 3], 'Am', 3),
  ),
  song(
    { id: 'canon', group: '指弹 · 分解和弦', title: '卡农（帕赫贝尔和声进行）', subtitle: 'D – A – Bm – F#m – G – D – G – A · 含 Bm、F#m 横按', tempo: 66, beatsPerBar: 4, rhMode: 'finger' },
    arpeggio(['D', 'A', 'Bm', 'F#m', 'G', 'D', 'G', 'A', 'D', 'A', 'Bm', 'F#m', 'G', 'D', 'G', 'A'], ['B', 3, 2, 1, 2, 3, 2, 3], 'D'),
  ),
  song(
    { id: 'grace', group: '指弹 · 旋律带低音', title: '奇异恩典', subtitle: '美国传统圣诗 · 3/4 · 旋律 + 低音', tempo: 80, beatsPerBar: 3, rhMode: 'finger' },
    seq(GRACE),
  ),
  song(
    { id: 'greensleeves', group: '指弹 · 旋律带低音', title: '绿袖子', subtitle: '英格兰民歌 · 3/4 · 旋律 + 低音', tempo: 84, beatsPerBar: 3, rhMode: 'finger' },
    seq(GREENSLEEVES),
  ),
  song(
    { id: 'scale', group: '练习', title: 'C 大调音阶（换把练习）', subtitle: '观察把位移动 · 交替拨弦', tempo: 70, beatsPerBar: 4, rhMode: 'pick' },
    seq(SCALE),
  ),
];
