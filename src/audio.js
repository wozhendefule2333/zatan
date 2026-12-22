// 声音：Karplus-Strong 拨弦合成 + 播放调度（以"拍"为单位，支持变速与循环）

export class GuitarSynth {
  constructor() {
    this.ctx = null;
    this.cache = new Map();
    this.voices = {}; // 每根弦当前在响的声音
    this.volume = 0.8;
  }

  ensure() {
    if (this.ctx) return this.ctx;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    // 简单的琴箱共鸣：低频峰 + 高频柔化
    const body = ctx.createBiquadFilter();
    body.type = 'peaking'; body.frequency.value = 110; body.Q.value = 1.2; body.gain.value = 5;
    const air = ctx.createBiquadFilter();
    air.type = 'peaking'; air.frequency.value = 2400; air.Q.value = 0.8; air.gain.value = 2;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 7500;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3;
    this.master.connect(body).connect(air).connect(lp).connect(comp).connect(ctx.destination);
    this.clickGain = ctx.createGain();
    this.clickGain.gain.value = 0.5;
    this.clickGain.connect(ctx.destination);
    return ctx;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  buffer(midi) {
    if (this.cache.has(midi)) return this.cache.get(midi);
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const len = Math.floor(sr * 4);
    const data = new Float32Array(len);
    const period = sr / freq;
    const N = Math.floor(period);
    const frac = period - N;
    // 初始激励：带一点低通的噪声，模拟拨片/手指
    const buf = new Float32Array(N + 2);
    let prev = 0;
    for (let i = 0; i < buf.length; i++) {
      const w = Math.random() * 2 - 1;
      prev = prev * 0.45 + w * 0.55;
      buf[i] = prev;
    }
    // 拨弦位置造成的梳状滤波（约在弦长 1/7 处）
    const pp = Math.max(1, Math.floor(N / 7));
    for (let i = buf.length - 1; i >= pp; i--) buf[i] -= buf[i - pp] * 0.8;
    const decay = 0.9965 - Math.min(0.006, (freq - 80) * 0.0000075);
    const ring = new Float32Array(N + 2);
    ring.set(buf);
    let idx = 0;
    let last = 0;
    for (let i = 0; i < len; i++) {
      const a = ring[idx];
      const b = ring[(idx + 1) % ring.length];
      // 分数延迟（线性插值）让音高更准
      const out = a + (b - a) * frac;
      data[i] = out;
      const nv = decay * 0.5 * (a + b);
      last = nv;
      ring[idx] = nv;
      idx = (idx + 1) % ring.length;
    }
    void last;
    // 归一化 + 起音淡入
    let peak = 0;
    for (let i = 0; i < 2000; i++) peak = Math.max(peak, Math.abs(data[i]));
    const g = 0.5 / (peak || 1);
    for (let i = 0; i < len; i++) data[i] *= g;
    for (let i = 0; i < 40; i++) data[i] *= i / 40;
    const ab = ctx.createBuffer(1, len, sr);
    ab.copyToChannel(data, 0);
    this.cache.set(midi, ab);
    return ab;
  }

  // 在指定时间弹一个音，stopAt 时淡出
  note(s, midi, when, stopAt, vel = 1) {
    const ctx = this.ensure();
    const src = ctx.createBufferSource();
    src.buffer = this.buffer(midi);
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vel, when + 0.004);
    const end = Math.max(when + 0.08, Math.min(stopAt, when + 4));
    g.gain.setValueAtTime(vel, end);
    g.gain.exponentialRampToValueAtTime(0.0001, end + 0.12);
    src.connect(g).connect(this.master);
    src.start(when);
    src.stop(end + 0.15);
    // 同一根弦上的旧音被新音打断
    const old = this.voices[s];
    if (old && old.end > when) {
      try {
        old.g.gain.cancelScheduledValues(when);
        old.g.gain.setValueAtTime(old.g.gain.value || 0.3, when);
        old.g.gain.exponentialRampToValueAtTime(0.0001, when + 0.03);
      } catch { /* 已结束 */ }
    }
    this.voices[s] = { g, end };
  }

  click(when, accent) {
    const ctx = this.ensure();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = accent ? 1600 : 1100;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.5, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    o.connect(g).connect(this.clickGain);
    o.start(when);
    o.stop(when + 0.06);
  }

  stopAll() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const s in this.voices) {
      const v = this.voices[s];
      try {
        v.g.gain.cancelScheduledValues(now);
        v.g.gain.setValueAtTime(v.g.gain.value, now);
        v.g.gain.linearRampToValueAtTime(0, now + 0.05);
      } catch { /* 忽略 */ }
    }
    this.voices = {};
  }
}

// 播放器：负责把"拍"换算成时间、提前调度声音
export class Transport {
  constructor(synth) {
    this.synth = synth;
    this.song = null;
    this.playing = false;
    this.pos = 0; // 暂停时的位置（拍）
    this.speed = 1;
    this.loop = null; // {start, end}
    this.metronome = false;
    this.onEnd = null;
  }

  load(song) {
    this.stop();
    this.song = song;
    this.pos = 0;
  }

  get bps() { return (this.song.tempo / 60) * this.speed; }
  get length() {
    const s = this.song;
    const last = s.bars[s.bars.length - 1];
    return last ? last.start + last.beats : 0;
  }

  now() {
    if (!this.playing) return this.pos;
    return this.anchorBeat + (this.synth.ctx.currentTime - this.anchorTime) * this.bps;
  }

  timeOf(beat) { return this.anchorTime + (beat - this.anchorBeat) / this.bps; }

  play() {
    if (!this.song || this.playing) return;
    const ctx = this.synth.ensure();
    if (ctx.state === 'suspended') ctx.resume();
    if (this.pos >= this.length - 0.01) this.pos = this.loop ? this.loop.start : 0;
    this.playing = true;
    this.anchorTime = ctx.currentTime + 0.06;
    this.anchorBeat = this.pos;
    this.scheduled = this.pos - 1e-6;
    this.timer = setInterval(() => this.tick(), 25);
    this.tick();
  }

  pause() {
    if (!this.playing) return;
    this.pos = Math.max(0, this.now());
    this.playing = false;
    clearInterval(this.timer);
    this.synth.stopAll();
  }

  stop() {
    this.pause();
    this.pos = 0;
  }

  seek(beat) {
    const was = this.playing;
    if (was) this.pause();
    this.pos = Math.max(0, Math.min(beat, this.length));
    if (was) this.play();
  }

  setSpeed(s) {
    if (this.playing) {
      const b = this.now();
      this.speed = s;
      this.anchorBeat = b;
      this.anchorTime = this.synth.ctx.currentTime;
    } else this.speed = s;
  }

  tick() {
    const ctx = this.synth.ctx;
    const nowBeat = this.now();
    const end = this.loop ? this.loop.end : this.length;
    if (nowBeat >= end) {
      if (this.loop) {
        // 循环：从循环起点无缝接上
        this.anchorBeat = this.loop.start;
        this.anchorTime = ctx.currentTime;
        this.scheduled = this.loop.start - 1e-6;
        this.synth.stopAll();
      } else {
        this.playing = false;
        clearInterval(this.timer);
        this.pos = this.length;
        this.onEnd && this.onEnd();
        return;
      }
    }
    const horizon = Math.min(end, this.now() + 0.15 * this.bps);
    const evs = this.song.events;
    for (const ev of evs) {
      if (ev.start <= this.scheduled || ev.start > horizon) continue;
      this.playEvent(ev, this.timeOf(ev.start));
    }
    if (this.metronome) {
      for (let b = Math.ceil(this.scheduled + 1e-6); b <= horizon; b++) {
        const bar = this.song.bars.find((x) => Math.abs(x.start - b) < 1e-6);
        this.synth.click(this.timeOf(b), !!bar);
      }
    }
    this.scheduled = horizon;
  }

  // 弹一个事件（扫弦时每根弦错开几毫秒）
  playEvent(ev, when, bps = this.bps) {
    const rh = ev.rh;
    let order = ev.notes;
    if (rh && rh.type === 'strum') {
      order = [...ev.notes].sort((a, b) => (rh.dir === 'down' ? b.s - a.s : a.s - b.s));
    }
    order.forEach((n, i) => {
      const t = when + (rh && rh.type === 'strum' ? i * 0.014 : 0);
      const stop = when + (n.end - ev.start) / bps;
      const vel = rh && rh.type === 'strum' && rh.dir === 'up' ? 0.6 : rh && rh.type === 'finger' && rh.fingers.find((x) => x.s === n.s)?.finger === 'p' ? 0.95 : 0.85;
      this.synth.note(n.s, n.midi, t, stop, vel * (ev.notes.length > 3 ? 0.6 : 1));
    });
  }

  // 单步时试听
  audition(ev) {
    const ctx = this.synth.ensure();
    if (ctx.state === 'suspended') ctx.resume();
    this.synth.stopAll();
    this.playEvent(ev, ctx.currentTime + 0.02, this.bps);
  }
}
