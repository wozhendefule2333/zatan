// 导入 Guitar Pro / MusicXML：用 alphaTab 解析，再转换成内部的 song 结构
const TICKS = 960; // alphaTab 每个四分音符的 tick 数

export async function loadScore(file) {
  const alphaTab = await import('@coderline/alphatab');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return scoreInfo(parseBytes(alphaTab, bytes));
}

// GP3–5 里的文字没有标明编码：国内流传的谱多是 GBK，日本的是 Shift_JIS。
// 每种编码都试一次，挑出"乱码"最少的那个。
export function parseBytes(alphaTab, bytes) {
  const isOldGp = /^.FICHIER GUITAR PRO v[345]/.test(String.fromCharCode(...bytes.slice(0, 24)));
  const encodings = isOldGp ? ['gbk', 'shift_jis', 'euc-kr', 'utf-8', 'windows-1252'] : [null];
  let best = null;
  for (const enc of encodings) {
    const settings = new alphaTab.Settings();
    if (enc) {
      try { new TextDecoder(enc); } catch { continue; }
      settings.importer.encoding = enc;
    }
    const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
    const text = [score.title, score.subTitle, score.artist, score.album, ...score.tracks.map((t) => t.name)].join('');
    const bad = garbleScore(text, enc);
    if (!best || bad < best.bad) best = { score, bad };
  }
  return best.score;
}

// 越小越像"解对了"
function garbleScore(text, enc) {
  let bad = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c === 0xfffd) bad += 3; // 解不出来的字节
    else if (c >= 0xe000 && c <= 0xf8ff) bad += 3; // 私用区：正常文字里不会出现（韩文 EUC-KR 被当成 GBK 时常见）
    else if (c >= 0xf900 && c <= 0xfaff) bad += 2; // 兼容汉字：中文 GBK 被当成 EUC-KR 时常见
    else if (c >= 0xff61 && c <= 0xff9f) bad += 2; // 半角片假名：中文 GBK 被当成 Shift_JIS 解时满屏都是
    else if (c >= 0x80 && c < 0x3000) bad += 1; // 拉丁扩展等：多半是解错了编码
    // 日文 Shift_JIS 被当成 GBK 也能解出"合法"的汉字，分不出来；
    // 但按 Shift_JIS 解出平假名 / 片假名，几乎可以肯定就是日文
    else if (enc === 'shift_jis' && c >= 0x3040 && c <= 0x30ff) bad -= 1;
  }
  return bad;
}

// 最常见的小节长度（第一小节常是弱起，不能拿它当拍号）
function commonBeats(bars) {
  const count = new Map();
  for (const b of bars) count.set(b.beats, (count.get(b.beats) || 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || 4;
}

// 列出能弹的 6 弦吉他音轨，并挑一个默认音轨：音符最多的那条（打平时取原声/电吉他音色的）
export function scoreInfo(score) {
  const tracks = [];
  score.tracks.forEach((t, i) => {
    const st = t.staves[0];
    if (!st || st.isPercussion || !st.tuning || st.tuning.length !== 6) return;
    let notes = 0;
    for (const bar of st.bars) for (const v of bar.voices) for (const b of v.beats) if (!b.isRest) notes += b.notes.length;
    if (!notes) return;
    const program = t.playbackInfo?.program ?? -1;
    const guitarish = program >= 24 && program <= 31;
    tracks.push({ index: i, name: `${t.name || `音轨 ${i + 1}`}（${notes} 个音）`, notes, guitarish });
  });
  const best = [...tracks].sort((a, b) => b.notes - a.notes || b.guitarish - a.guitarish)[0];
  return { score, tracks, best: best ? best.index : null };
}

// 反复记号展开成实际演奏顺序：|: … :| 反复、第一 / 第二房子（alternate endings）
function playOrder(mbs) {
  const order = [];
  let start = 0, pass = 1, guard = 0, i = 0;
  while (i < mbs.length && guard++ < 5000) {
    const mb = mbs[i];
    if (mb.isRepeatStart && i !== start) { start = i; pass = 1; }
    if (mb.alternateEndings) {
      // 这一遍不弹的房子跳过
      if (!(mb.alternateEndings & (1 << (pass - 1)))) { i++; continue; }
    } else if (pass > 1 && i > 0 && mbs[i - 1].alternateEndings) {
      // 走出了房子：反复结束，后面重新计数
      pass = 1; start = i;
    }
    order.push(i);
    if (mb.repeatCount > 1 && pass < mb.repeatCount) { pass++; i = start; continue; }
    if (mb.repeatCount > 1 && !mb.alternateEndings) { pass = 1; start = i + 1; }
    i++;
  }
  // 记号写得不规范（死循环、展开得离谱）就按原样顺序
  if (guard >= 5000 || order.length > mbs.length * 6) return mbs.map((_, k) => k);
  return order;
}

function barLength(mbs, i) {
  const mb = mbs[i];
  if (typeof mb.calculateDuration === 'function') {
    const d = mb.calculateDuration(true);
    if (d > 0) return d / TICKS;
  }
  return (mb.timeSignatureNumerator * 4) / mb.timeSignatureDenominator;
}

export function trackToSong(score, trackIndex, fallbackTitle) {
  const track = score.tracks[trackIndex];
  const staff = track.staves[0];
  const nStr = staff.tuning.length;
  const mbs = score.masterBars;

  // 1. 先按小节收集事件，时间记成"相对小节开头"，方便后面按反复展开
  const barEvents = mbs.map(() => new Map());
  const noteInfo = new Map(); // alphaTab 的音 → { note, abs }，处理连音线用
  let multiVoice = false;
  for (const bar of staff.bars) {
    const bi = bar.index;
    const barStart = mbs[bi].start / TICKS;
    let voicesWithNotes = 0;
    for (const voice of bar.voices) {
      let has = false;
      for (const beat of voice.beats) {
        if (beat.isRest || !beat.notes.length) continue;
        const abs = beat.absolutePlaybackStart / TICKS;
        const dur = Math.max(beat.playbackDuration, 1) / TICKS;
        const notes = [];
        for (const n of beat.notes) {
          if (n.isDead || n.fret < 0) continue;
          if (n.isTieDestination) {
            // 连音线：不重新弹，只把原来那个音延长
            const o = n.tieOrigin && noteInfo.get(n.tieOrigin);
            if (o) o.note.tieLen = Math.max(o.note.tieLen || 0, abs + dur - o.abs);
            continue;
          }
          const s = nStr + 1 - n.string; // alphaTab 1 = 最低音弦 → 我们 1 = 最高音弦
          if (s < 1 || s > 6) continue;
          // n.fret 是相对变调夹的品（与谱面一致），音高由 analyze 按 调弦 + 变调夹 + 品 计算
          const note = { s, f: n.fret };
          noteInfo.set(n, { note, abs });
          notes.push(note);
        }
        if (!notes.length) continue;
        has = true;
        const rel = abs - barStart;
        const key = rel.toFixed(4);
        let ev = barEvents[bi].get(key);
        if (!ev) barEvents[bi].set(key, (ev = { rel, dur, notes: [] }));
        ev.dur = Math.max(ev.dur, dur);
        for (const note of notes) if (!ev.notes.some((m) => m.s === note.s)) ev.notes.push(note);
        if (beat.brushType === 1 || beat.brushType === 3) ev.strum = 'up';
        if (beat.brushType === 2 || beat.brushType === 4) ev.strum = 'down';
        if (beat.pickStroke === 1) ev.pick = 'up';
        if (beat.pickStroke === 2) ev.pick = 'down';
      }
      if (has) voicesWithNotes++;
    }
    if (voicesWithNotes > 1) multiVoice = true;
  }

  // 2. 按演奏顺序铺开
  const order = playOrder(mbs);
  const unrolled = order.length !== mbs.length || order.some((v, k) => v !== k);
  const events = [];
  const bars = [];
  let t = 0;
  for (const bi of order) {
    const beats = barLength(mbs, bi);
    bars.push({ start: t, beats, source: bi + 1 });
    const evs = [...barEvents[bi].values()].sort((a, b) => a.rel - b.rel);
    for (const ev of evs) {
      const start = t + ev.rel;
      events.push({
        start, dur: ev.dur,
        ...(ev.strum ? { strum: ev.strum } : {}),
        ...(ev.pick ? { pick: ev.pick } : {}),
        notes: ev.notes.map((n) => ({ s: n.s, f: n.f, ...(n.tieLen ? { tieEnd: start + n.tieLen } : {}) })),
      });
    }
    t += beats;
  }

  // 3. 右手默认用拨片还是指弹
  const program = track.playbackInfo?.program ?? -1;
  const n = Math.max(1, events.length);
  const ratio = (fn) => events.filter(fn).length / n;
  const strummed = ratio((e) => e.strum); // 谱上标了扫弦记号
  const single = ratio((e) => e.notes.length === 1); // 单音旋律
  const bassTreble = ratio((e) => e.notes.some((x) => x.s >= 4) && e.notes.some((x) => x.s <= 3)); // 低音和高音同时响
  const multi = events.filter((e) => e.notes.length >= 2);
  // 跳弦：同时弹的几个音不在相邻的弦上（如 6 弦 + 2 弦）——拨片做不到，只能用手指
  const skip = multi.filter((e) => { const ss = e.notes.map((x) => x.s); return Math.max(...ss) - Math.min(...ss) + 1 > ss.length; }).length / Math.max(1, multi.length);
  let rhMode = 'pick';
  if (program === 24) rhMode = 'finger'; // 尼龙弦古典吉他音色
  else if (strummed > 0.3) rhMode = 'pick'; // 大量扫弦
  else if (multiVoice || skip > 0.3 || (single > 0.35 && bassTreble > 0.12)) rhMode = 'finger'; // 低音 + 旋律，典型指弹
  else if (program >= 26 && program <= 31) rhMode = 'pick'; // 电吉他

  const title = [score.title, score.artist].filter(Boolean).join(' - ') || fallbackTitle;
  const beatsPerBar = commonBeats(bars);
  const tsBar = mbs[bars.find((b) => b.beats === beatsPerBar)?.source - 1] || mbs[0];
  const ts = tsBar ? `${tsBar.timeSignatureNumerator}/${tsBar.timeSignatureDenominator}` : '';
  const tempo = mbs[0]?.tempoAutomations?.[0]?.value || score.tempo || 120;
  return {
    id: 'import-' + Date.now(),
    title,
    subtitle: [/^(track|音轨|音軌|트랙|トラック)\s*\d+$/i.test((track.name || '').trim()) ? '吉他' : track.name || '吉他', '导入', ts, `${bars.length} 小节`, unrolled ? `已按反复记号展开（原谱 ${mbs.length} 小节）` : ''].filter(Boolean).join(' · '),
    tempo: Math.round(tempo),
    beatsPerBar,
    rhMode,
    capo: staff.capo || 0,
    // alphaTab 的 tuning 数组从最高音弦排到最低音弦，正好对应我们的 1 → 6 弦
    tuning: { 1: staff.tuning[0], 2: staff.tuning[1], 3: staff.tuning[2], 4: staff.tuning[3], 5: staff.tuning[4], 6: staff.tuning[5] },
    events,
    bars,
    imported: true,
  };
}
