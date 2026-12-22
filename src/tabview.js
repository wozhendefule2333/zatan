// 底部滚动六线谱：播放头固定，谱子向左滚动；数字底色 = 左手手指颜色
import { FINGER_COLORS, RH_COLORS } from './theory.js';

const ROUND = "'Barlow Semi Condensed', 'PingFang SC', 'Microsoft YaHei UI', sans-serif";
const SANS = "'PingFang SC', 'Microsoft YaHei UI', 'Microsoft YaHei', system-ui, sans-serif";

export class TabView {
  constructor(canvas, { onSeek }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSeek = onSeek;
    this.song = null;
    this.pxPerBeat = 90;
    this.beat = 0;
    this.loop = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();

    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, beat: this.beat, moved: false };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4) drag.moved = true;
      if (drag.moved) this.onSeek(Math.max(0, drag.beat - dx / this.pxPerBeat), { scrub: true });
    });
    canvas.addEventListener('pointerup', (e) => {
      if (drag && !drag.moved) {
        const rect = canvas.getBoundingClientRect();
        const b = this.beatAt(e.clientX - rect.left);
        this.onSeek(this.snap(b), { scrub: false });
      }
      drag = null;
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) {
        this.pxPerBeat = Math.max(40, Math.min(220, this.pxPerBeat * (e.deltaY > 0 ? 0.9 : 1.1)));
      } else {
        const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / this.pxPerBeat;
        this.onSeek(Math.max(0, this.beat + d), { scrub: true });
      }
    }, { passive: false });
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setSong(song) { this.song = song; }
  get headX() { return Math.max(120, this.w * 0.28); }
  xOf(beat) { return this.headX + (beat - this.beat) * this.pxPerBeat; }
  beatAt(x) { return this.beat + (x - this.headX) / this.pxPerBeat; }
  snap(b) {
    let best = b, bd = 0.6;
    for (const ev of this.song?.events || []) {
      const d = Math.abs(ev.start - b);
      if (d < bd) { bd = d; best = ev.start; }
    }
    return best;
  }


  draw(beat, currentEv, loop) {
    this.beat = beat;
    const g = this.ctx, W = this.w, H = this.h;
    g.clearRect(0, 0, W, H);
    const song = this.song;
    if (!song) return;
    // 手机上谱子矮一些：弦距和上边距跟着收紧
    const compact = H < 150;
    const gap = compact ? 13 : 16;
    const top = compact ? 40 : 48;
    const yOf = (s) => top + (s - 1) * gap;
    const rhY = yOf(6) + (compact ? 20 : 24);
    const b0 = this.beatAt(-40), b1 = this.beatAt(W + 40);

    // 循环区域
    if (loop) {
      g.fillStyle = 'rgba(255,255,255,0.07)';
      const x0 = this.xOf(loop.start), x1 = this.xOf(loop.end);
      roundRect(g, x0, 20, x1 - x0, H - 28, 14);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.setLineDash([3, 5]);
      g.stroke();
      g.setLineDash([]);
    }

    // 弦线：低音弦更粗一点
    for (let s = 1; s <= 6; s++) {
      g.strokeStyle = `rgba(255,255,255,${0.16 + s * 0.015})`;
      g.lineWidth = 0.8 + (s - 1) * 0.22;
      g.beginPath(); g.moveTo(0, yOf(s) + 0.5); g.lineTo(W, yOf(s) + 0.5); g.stroke();
    }

    // 小节线与小节号
    g.lineWidth = 1;
    g.textAlign = 'left';
    song.bars.forEach((bar, i) => {
      if (bar.start > b1 || bar.start + bar.beats < b0) return;
      const x = Math.round(this.xOf(bar.start)) + 0.5;
      g.strokeStyle = 'rgba(255,255,255,0.3)';
      g.beginPath(); g.moveTo(x, yOf(1)); g.lineTo(x, yOf(6)); g.stroke();
      g.font = '600 11px ' + ROUND;
      g.fillStyle = 'rgba(255,247,240,0.45)';
      g.fillText(String(i + 1), x + 3, top - 38);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      for (let k = 1; k < bar.beats; k++) {
        const bx = this.xOf(bar.start + k);
        g.beginPath(); g.arc(bx, yOf(6) + 7, 1.2, 0, Math.PI * 2); g.fill();
      }
    });
    const last = song.bars[song.bars.length - 1];
    if (last) {
      const x = this.xOf(last.start + last.beats);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(x - 4, yOf(1), 1.5, yOf(6) - yOf(1));
      g.fillRect(x - 1, yOf(1), 3, yOf(6) - yOf(1));
    }

    // 音符
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let lastChord = null;
    for (const ev of song.events) {
      if (ev.start > b1) break;
      const chordName = ev.lh?.chord ? ev.lh.chord.name + (ev.lh.bass && !(song.soundShift % 12) ? '/' + ev.lh.bass : '') : null;
      const isGroupStart = ev.group && song.events[ev.group.from] === ev;
      if (ev.start < b0) { lastChord = chordName; continue; }
      const x = this.xOf(ev.start);
      const cur = ev === currentEv;
      if (chordName && (isGroupStart || chordName !== lastChord)) {
        g.font = '600 16px ' + ROUND;
        g.fillStyle = '#f3eee6';
        g.textAlign = 'left';
        g.fillText(chordName, x + 4, top - 20);
        g.textAlign = 'center';
      }
      lastChord = chordName;
      if (cur) {
        g.fillStyle = 'rgba(255,255,255,0.13)';
        roundRect(g, x - 14, yOf(1) - 12, 28, yOf(6) - yOf(1) + 24, 14);
        g.fill();
      }
      for (const n of ev.notes) {
        const y = yOf(n.s);
        const txt = String(n.f);
        const bw = txt.length > 1 ? 22 : 17;
        g.fillStyle = n.f > 0 ? FINGER_COLORS[n.finger] || '#ccc' : 'rgba(21,19,27,0.92)';
        roundRect(g, x - bw / 2, y - 8, bw, 16, 8);
        g.fill();
        if (n.f === 0) { g.strokeStyle = 'rgba(255,255,255,0.65)'; g.lineWidth = 1; g.stroke(); }
        g.font = '700 13px ' + ROUND;
        g.fillStyle = n.f > 0 ? '#15131b' : '#f3eee6';
        g.fillText(txt, x, y + 0.5);
      }
      // 右手记号
      const rh = ev.rh;
      if (rh) {
        g.font = 'bold 13px ' + SANS;
        if (rh.type === 'strum') {
          g.fillStyle = rh.dir === 'down' ? '#ffb36b' : '#7fd6ff';
          g.fillText(rh.dir === 'down' ? '↓' : '↑', x, rhY);
        } else if (rh.type === 'pick') {
          g.fillStyle = rh.dir === 'down' ? '#ffb36b' : '#7fd6ff';
          g.fillText(rh.dir === 'down' ? '⊓' : 'V', x, rhY);
        } else {
          const fs = [...new Set(rh.fingers.map((f) => f.finger))];
          g.fillStyle = RH_COLORS[fs[0]];
          g.font = '600 15px ' + ROUND;
          g.fillText(fs.join(''), x, rhY);
        }
      }
    }

    // 两端渐隐：已经弹过的音慢慢消失，后面的音从雾里浮出来
    const fade = g.createLinearGradient(0, 0, W, 0);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.07, 'rgba(0,0,0,0.12)');
    fade.addColorStop(Math.min(0.24, (this.headX - 60) / W), 'rgba(0,0,0,1)');
    fade.addColorStop(0.76, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = fade;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';

    // 弦名像谱号一样浮在最左边的雾里
    g.font = '600 12px ' + ROUND;
    const PC = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
    const tun = song.tuningUsed || { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };
    const lx = 34;
    for (let s = 1; s <= 6; s++) {
      g.fillStyle = song.deviant?.has(s) ? '#ffc48a' : 'rgba(255,247,240,0.5)';
      g.fillText(PC[tun[s] % 12], lx, yOf(s));
    }
    if (song.capoUsed) {
      g.font = '600 12px ' + ROUND;
      g.fillStyle = '#ffc48a';
      g.fillText(`Capo ${song.capoUsed}`, lx + 6, top - 20);
    }
    g.font = '10px ' + SANS;
    g.fillStyle = 'rgba(255,247,240,0.4)';
    g.fillText('右手', lx, rhY);

    // 播放头：一道发光的竖线，顶上是一片小拨片
    const hx = Math.round(this.headX) + 0.5;
    const lg = g.createLinearGradient(0, 18, 0, H - 4);
    lg.addColorStop(0, 'rgba(255,247,240,0.95)');
    lg.addColorStop(0.75, 'rgba(255,247,240,0.7)');
    lg.addColorStop(1, 'rgba(255,247,240,0)');
    g.save();
    g.shadowColor = 'rgba(243,238,230,0.5)';
    g.shadowBlur = 10;
    g.strokeStyle = lg;
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(hx, 18); g.lineTo(hx, H - 4); g.stroke();
    g.translate(hx - 32 * PICK_S, 2);
    g.scale(PICK_S, PICK_S);
    const pg = g.createLinearGradient(0, 0, 64, 64);
    pg.addColorStop(0, '#ff6a3d'); pg.addColorStop(1, '#ff6a3d');
    g.fillStyle = pg;
    g.fill(PICK_PATH);
    g.restore();
  }
}

const PICK_PATH = new Path2D('M32 61C21 51 6.5 32 7.5 18.5 8.4 7.6 20 3 32 3s23.6 4.6 24.5 15.5C57.5 32 43 51 32 61Z');
const PICK_S = 0.3;

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
