import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './style.css';
import { GuitarScene } from './guitar3d.js';
import { GuitarSynth, Transport } from './audio.js';
import { TabView } from './tabview.js';
import { BUILTIN_SONGS } from './songs.js';
import { analyze, FINGER_NAMES, FINGER_COLORS, RH_COLORS, RH_NAMES, TUNING_PRESETS, TUNING, tuningName, transposeChord } from './theory.js';
import { loadScore, trackToSong } from './importer.js';
import { parseAsciiTab, looksLikeAsciiTab } from './asciitab.js';
import { CAPO_STYLES } from './looks.js';
import { GUITAR_THEMES, GUITAR_SHAPES } from './finishes.js';
import { startAmbient } from './ambient.js';
import { makeDroplet } from './orb.js';
import { listTabs, putTab, removeTab, tabId, askPersist } from './store.js';
import { makeString } from './string.js';
import { makeGuide } from './guide.js';

const $ = (id) => document.getElementById(id);

// 打不开 WebGL 的设备：3D 画面换成一段说明，六线谱、声音、指法提示照常工作
let has3d = true;
function create3d() {
  try {
    return new GuitarScene($('stage'));
  } catch (err) {
    console.error(err);
    has3d = false;
    document.body.classList.add('no-3d');
    $('no3d').hidden = false;
    const noop = () => {};
    return new Proxy({ capo: 0, hands: { setMode: noop } }, { get: (o, k) => (k in o ? o[k] : noop), set: (o, k, v) => ((o[k] = v), true) });
  }
}
const scene = create3d();
if (import.meta.env.DEV) window.__scene = scene; // 仅开发时方便调试
const synth = new GuitarSynth();
const transport = new Transport(synth);
const tab = new TabView($('tabCanvas'), { onSeek: (b, o) => seek(b, o) });

const songs = [...BUILTIN_SONGS];
let myTabs = []; // my-tabs 文件夹里的谱（仅本机开发时）
let savedTabs = []; // 用户导入过的谱，存在这台设备的浏览器里
const lastSong = localStorage.getItem('lastSong'); // 上次看的曲子，刷新后接着看
let song = null;
let imported = null; // { score, tracks, file, entry }
let openReq = 0; // 打开谱要等文件解析，期间又点了别的就作废
let curIdx = -1;
let lastPluckIdx = -1;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- 新手引导 ----------
// 开场时手无声地把曲子走一遍（浏览器不允许没点过就出声）
let demoT = 0;
const demo = {
  start() {
    if (transport.playing) { transport.pause(); setPlayIcon(); }
    if (reduceMotion.matches) return;
    let n = 0;
    const tick = () => {
      const evs = song.events, ev = evs[n % evs.length], nx = evs[(n + 1) % evs.length];
      transport.seek(ev.start);
      lastPluckIdx = ev.id;
      scene.pluck(ev);
      const gap = nx.start > ev.start ? nx.start - ev.start : 2;
      n = (n + 1) % evs.length;
      demoT = setTimeout(tick, Math.max(160, (gap * 60000) / song.tempo));
    };
    demoT = setTimeout(tick, 300);
  },
  stop() { if (!demoT) return; clearTimeout(demoT); demoT = 0; seek(0); },
};
const guide = makeGuide({ demo, has3d });

// ---------- 曲目 ----------
function refreshSongSelect(selectId) {
  const sel = $('songSelect');
  sel.innerHTML = '';
  // 按难度分组显示；导入的谱子单独一组放最后
  const groups = new Map();
  for (const s of songs) {
    if (s.myTab || savedTabs.some((x) => 'saved:' + x.id === s.id)) continue; // 已经在"我的谱"里列着了
    const g = s.imported ? '刚导入的谱' : s.group || '其他';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  }
  const order = [...groups.keys()].sort((a, b) => (a === '刚导入的谱') - (b === '刚导入的谱'));
  for (const g of order) {
    const og = document.createElement('optgroup');
    og.label = g;
    for (const s of groups.get(g)) {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = s.title;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
  if (savedTabs.length) {
    const og = document.createElement('optgroup');
    og.label = '我导入的谱';
    for (const x of savedTabs) {
      const o = document.createElement('option');
      o.value = 'saved:' + x.id;
      o.textContent = x.title;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
  if (myTabs.length) {
    const og = document.createElement('optgroup');
    og.label = '我的谱（my-tabs 文件夹）';
    for (const f of myTabs) {
      const o = document.createElement('option');
      o.value = 'mytab:' + f;
      const old = /\.gtp$/i.test(f); // Guitar Pro 1–2，太老，解析不了
      o.textContent = myTabName(f) + (old ? '（格式太老，需另存为 .gp5）' : '');
      o.disabled = old;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
  sel.value = selectId;
}

// 文件名就是用户给谱起的名字：去掉扩展名，下划线换成空格
function myTabName(f) {
  return f.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s+-\s+/, ' - ').trim();
}

// 打开存过的谱：重新解析一遍原始文件（以后解析器改进了，旧谱也跟着受益）
async function openSaved(id) {
  const x = savedTabs.find((s) => s.id === id);
  if (!x) return;
  if (x.kind === 'text') importText(x.text, x.name, { saved: x });
  else await importFile(new File([x.bytes], x.name), { saved: x });
}

// 导入成功后存下来；存不了（无痕模式、空间满了）也不影响这次使用
async function saveEntry(entry) {
  try {
    await putTab(entry);
    savedTabs = [entry, ...savedTabs.filter((x) => x.id !== entry.id)];
    askPersist();
    return true;
  } catch (err) {
    console.warn('谱没存下来：', err);
    return false;
  }
}
const savedNote = (ok) => (ok ? '已存在这台设备上，下次打开还在。' : '浏览器不让保存（可能是无痕模式），刷新后要重新导入。');

$('delTab').addEventListener('click', async () => {
  const x = savedTabs.find((s) => 'saved:' + s.id === song.id);
  if (!x) return;
  try { await removeTab(x.id); } catch { return toast('没删掉，再试一次', true); }
  savedTabs = savedTabs.filter((s) => s !== x);
  dropImported();
  refreshSongSelect(songs[0].id);
  loadSong(songs[0]);
  toast(`已删除「${x.title}」`, false, { label: '撤销', fn: async () => { await saveEntry(x); openSaved(x.id); } });
});
function dropImported() {
  const old = songs.findIndex((x) => x.imported);
  if (old >= 0) songs.splice(old, 1);
}

async function openMyTab(name) {
  try {
    const r = await fetch('/__my-tabs/file/' + encodeURIComponent(name));
    if (!r.ok) throw new Error('文件读不到了');
    await importFile(new File([await r.blob()], name), { myTab: name });
  } catch (err) {
    toast('打开失败：' + (err.message || err), true);
  }
}

// ---------- 调弦 / 变调夹 ----------
function fillSetupSelects() {
  const ts = $('tuningSelect');
  ts.innerHTML = '';
  const add = (sel, value, text) => {
    const o = document.createElement('option');
    o.value = value; o.textContent = text; sel.appendChild(o);
  };
  add(ts, 'song', `按曲目（${tuningName(song.tuning || TUNING)}）`);
  for (const p of TUNING_PRESETS) add(ts, p.id, p.name);
  const cs = $('capoSelect');
  cs.innerHTML = '';
  add(cs, 'song', `按曲目（${song.capo ? `第 ${song.capo} 品` : '不夹'}）`);
  add(cs, '0', '不夹');
  for (let i = 1; i <= 9; i++) add(cs, String(i), `第 ${i} 品`);
  ts.value = 'song';
  cs.value = 'song';
}

function currentOpts() {
  const tv = $('tuningSelect').value, cv = $('capoSelect').value;
  return {
    rhMode: $('rhMode').value,
    tuning: tv === 'song' ? null : TUNING_PRESETS.find((p) => p.id === tv).tuning,
    capo: cv === 'song' ? null : +cv,
  };
}

// 调弦、变调夹、右手模式任一改变：重新算指法和音高，并更新 3D 琴
function reanalyze() {
  analyze(song, currentOpts());
  scene.setTuningCapo(song.tuningUsed, song.capoUsed, song.deviant);
  curIdx = -1;
  const extra = [tuningName(song.tuningUsed), song.capoUsed ? `变调夹第 ${song.capoUsed} 品` : null].filter(Boolean).join(' · ');
  // 音轨名已经在旁边的下拉框里了，不重复
  const sub = song.imported && imported?.tracks.length > 1 ? song.subtitle.replace(/^.*? · (?=导入)/, '') : song.subtitle;
  $('songSub').textContent = [sub, extra].filter(Boolean).join(' · ');
}

function loadSong(s) {
  openReq++;
  if (transport.playing) { transport.pause(); }
  song = s;
  fillSetupSelects();
  reanalyze();
  song.events.forEach((ev, i) => (ev.id = i));
  transport.load(song);
  tab.setSong(song);
  curIdx = -1;
  lastPluckIdx = -1;
  $('trackSelect').hidden = !(song.imported && imported && imported.tracks.length > 1);
  $('delTab').hidden = !savedTabs.some((x) => 'saved:' + x.id === s.id);
  $('loopTo').max = $('loopFrom').max = song.bars.length;
  $('loopFrom').value = 1;
  $('loopTo').value = Math.min(2, song.bars.length);
  $('loopOn').checked = false;
  transport.loop = null;
  updateBpm();
  setPlayIcon();
}
$('tuningSelect').addEventListener('change', reanalyze);
$('capoSelect').addEventListener('change', reanalyze);

const firstSong = songs.find((s) => s.id === lastSong) || songs[0];
refreshSongSelect(firstSong.id);
loadSong(firstSong);
const remember = () => { if (!song.myTab) localStorage.setItem('lastSong', song.id); };

$('songSelect').addEventListener('change', (e) => {
  const s = songs.find((x) => x.id === e.target.value);
  if (s) { loadSong(s); remember(); }
  else if (e.target.value.startsWith('saved:')) openSaved(e.target.value.slice(6));
  else if (e.target.value.startsWith('mytab:')) openMyTab(e.target.value.slice(6));
});

listTabs().then((list) => {
  savedTabs = list;
  if (!list.length) return;
  refreshSongSelect(song.id);
  // 上次看的是导入的谱，而且这会儿还没点别的
  if (lastSong?.startsWith('saved:') && song === firstSong && !transport.playing) openSaved(lastSong.slice(6));
}).catch((err) => console.warn('读不到存过的谱：', err));

if (import.meta.env.DEV) {
  fetch('/__my-tabs/list')
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      myTabs = list;
      if (list.length) refreshSongSelect(song.id);
    })
    .catch(() => {});
}

// ---------- 导入 ----------
const TEXT_EXT = /\.(txt|tab|text|crd)$/i;
const baseName = (f) => f.replace(/\.[^.]+$/, '');

// 报错说人话：出了什么事、接下来怎么办
function importProblem(err, name) {
  const m = String(err?.message || err);
  if (/dynamically imported|module script|failed to fetch|networkerror|load failed/i.test(m)) return '读谱的组件没下载下来。检查一下网络，再导入一次。';
  if (/\.gtp$/i.test(name)) return '这是很老的 Guitar Pro 1–2 格式，读不了。用 Guitar Pro 打开它，另存为 .gp5 再导入。';
  if (/\.(pdf|png|jpe?g|webp|heic)$/i.test(name)) return '图片和 PDF 里的谱还读不了。找一份 Guitar Pro 文件，或者把文字谱复制过来粘贴。';
  if (err?.user) return m;
  return `「${name}」读不出来，可能是文件坏了或格式不对。支持 Guitar Pro 3–7、MusicXML 和纯文本六线谱。`;
}
const userError = (m) => Object.assign(new Error(m), { user: true });

async function importFile(file, { myTab, saved } = {}) {
  guide.did('import');
  // 纯文本六线谱：按扩展名，或者内容本身就是文本谱
  if (TEXT_EXT.test(file.name) || file.type.startsWith('text/')) {
    importText(await file.text(), baseName(file.name), { myTab, saved });
    return;
  }
  const req = ++openReq;
  // 第一次要下载读谱组件，慢的话说一声
  const slow = setTimeout(() => toast('正在读谱…', false, null, true), 250);
  try {
    if (!file.size) throw userError('这个文件是空的。');
    if (file.size > 20e6) throw userError('这个文件超过 20 MB，不像是吉他谱。');
    const { score, tracks, best } = await loadScore(file);
    if (req !== openReq) return; // 等的时候已经打开了别的
    if (!tracks.length) throw userError('这份谱里没有 6 弦吉他的音轨，没法演示。');
    const bytes = saved ? null : new Uint8Array(await file.arrayBuffer());
    const entry = myTab ? null : saved || { id: tabId(bytes), kind: 'file', name: file.name, title: baseName(file.name), bytes, track: null, savedAt: Date.now() };
    imported = { score, tracks, file, myTab, entry };
    const ts = $('trackSelect');
    ts.innerHTML = '';
    for (const t of tracks) {
      const o = document.createElement('option');
      o.value = t.index;
      o.textContent = t.name;
      ts.appendChild(o);
    }
    const want = tracks.some((t) => t.index === entry?.track) ? entry.track : best ?? tracks[0].index;
    if (!useImportedTrack(want)) return;
    clearTimeout(slow);
    if (saved) { hideToast(); return; }
    let note = '';
    if (entry) {
      entry.title = song.title;
      note = savedNote(await saveEntry(entry));
      if (song.id === 'saved:' + entry.id) { refreshSongSelect(song.id); $('delTab').hidden = !savedTabs.includes(entry); }
    }
    toast(`已导入「${song.title}」，共 ${song.bars.length} 小节。${tracks.length > 1 ? `有 ${tracks.length} 条吉他音轨，可在曲名旁切换。` : ''}${note}`);
  } catch (err) {
    console.error(err);
    if (req === openReq) refreshSongSelect(song.id); // 下拉框退回正在看的曲子
    toast(importProblem(err, file.name), true);
  } finally {
    clearTimeout(slow);
  }
}

function importText(text, name, { myTab, saved, title } = {}) {
  try {
    const s = parseAsciiTab(text, name || '纯文本六线谱');
    if (title) s.title = title;
    const entry = myTab ? null : saved || { id: tabId(text), kind: 'text', name: name || s.title, title: s.title, text, savedAt: Date.now() };
    if (myTab) { s.id = 'mytab:' + myTab; s.myTab = myTab; s.title = myTabName(myTab); }
    else { s.id = 'saved:' + entry.id; if (saved) s.title = saved.title; }
    imported = null;
    addImportedSong(s);
    if (saved) return true;
    const extra = [s.capo ? `变调夹 ${s.capo} 品` : '', s.tuning ? tuningName(s.tuning) : ''].filter(Boolean).join('，');
    const done = (note) => toast(`已导入「${s.title}」，共 ${s.bars.length} 小节${extra ? `（${extra}）` : ''}。节奏是按字符间距推算的，不对的话以原谱为准。${note}`);
    if (!entry) { done(''); return true; }
    saveEntry(entry).then((ok) => {
      if (song === s) { refreshSongSelect(s.id); $('delTab').hidden = !ok; }
      done(savedNote(ok));
    });
    return true;
  } catch (err) {
    console.error(err);
    refreshSongSelect(song.id);
    toast((err.message || err) + '。', true);
    return false;
  }
}

function addImportedSong(s) {
  dropImported();
  songs.push(s);
  refreshSongSelect(s.id);
  loadSong(s);
  remember();
}

// 粘贴：按钮打开输入框；在页面空白处直接 Ctrl+V 粘贴文本谱也行
// 粘贴的谱没有文件名，用时间区分
const pasteName = () => { const d = new Date(); return `粘贴的谱 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
$('pasteBtn').addEventListener('click', () => {
  guide.did('import');
  $('pasteDialog').showModal();
  $('pasteText').focus();
});
$('pasteDialog').addEventListener('close', () => {
  if ($('pasteDialog').returnValue !== 'ok') return;
  const text = $('pasteText').value;
  if (!text.trim()) return;
  if (importText(text, pasteName(), { title: $('pasteName').value.trim().slice(0, 60) })) { $('pasteText').value = ''; $('pasteName').value = ''; }
});
window.addEventListener('paste', (e) => {
  if (e.target.closest && e.target.closest('input, textarea, dialog')) return;
  const text = e.clipboardData && e.clipboardData.getData('text/plain');
  if (text && looksLikeAsciiTab(text)) {
    e.preventDefault();
    importText(text, pasteName());
  }
});

function useImportedTrack(index) {
  const s = trackToSong(imported.score, +index, baseName(imported.file.name));
  if (!s.events.length) { toast('这个音轨没有可弹的音符', true); return false; }
  if (imported.myTab) { s.id = 'mytab:' + imported.myTab; s.myTab = imported.myTab; s.title = myTabName(imported.myTab); }
  else s.id = 'saved:' + imported.entry.id;
  addImportedSong(s);
  $('trackSelect').value = index;
  return true;
}

$('trackSelect').addEventListener('change', (e) => {
  if (!useImportedTrack(e.target.value)) return;
  // 记住选的音轨，下次打开还是这条
  const x = savedTabs.find((s) => s === imported.entry);
  if (x) { x.track = +e.target.value; putTab(x).catch(() => {}); }
});
// iOS 不认识 .gp5 这类扩展名，限制了类型反而一个文件都选不了
if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) $('fileInput').removeAttribute('accept');
document.querySelector('label[for="fileInput"]').addEventListener('click', () => guide.did('import'));
$('fileInput').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) importFile(f);
  e.target.value = '';
});
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('dropHint').classList.add('show'); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('dropHint').classList.remove('show'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropHint').classList.remove('show');
  const f = e.dataTransfer.files[0];
  if (f) importFile(f);
});

// ---------- 播放控制 ----------
function setPlayIcon() {
  const p = transport.playing;
  $('playBtn').innerHTML = p ? '<svg><use href="#i-pause"/></svg>' : '<svg class="is-play"><use href="#i-play"/></svg>';
  $('playBtn').setAttribute('aria-label', p ? '暂停' : '播放');
  document.body.classList.toggle('playing', p); // 播放时 Logo 里的拨片跟着摇
}
function togglePlay() {
  if (transport.playing) transport.pause();
  else {
    // 从当前位置开始播放时，先让当前这个音也响
    lastPluckIdx = indexAt(transport.pos - 1e-3);
    transport.play();
    guide.did('play');
  }
  setPlayIcon();
}
transport.onEnd = () => { setPlayIcon(); };

function seek(beat, { scrub } = {}) {
  transport.seek(beat);
  lastPluckIdx = indexAt(transport.now() - 1e-3);
  if (!scrub) scene.clearRightHand();
}

function step(dir) {
  if (transport.playing) transport.pause();
  setPlayIcon();
  const evs = song.events;
  const b = transport.pos;
  let target;
  if (dir > 0) target = evs.find((e) => e.start > b + 1e-4);
  else target = [...evs].reverse().find((e) => e.start < b - 1e-4);
  if (!target) return;
  transport.seek(target.start);
  transport.audition(target);
  scene.pluck(target);
  lastPluckIdx = target.id;
}

$('playBtn').addEventListener('click', togglePlay);
$('prevBtn').addEventListener('click', () => step(-1));
$('nextBtn').addEventListener('click', () => step(1));
$('stopBtn').addEventListener('click', () => { transport.stop(); seek(transport.loop ? transport.loop.start : 0); setPlayIcon(); });

$('speed').addEventListener('input', (e) => {
  transport.setSpeed(+e.target.value / 100);
  $('speedVal').textContent = e.target.value + '%';
  updateBpm();
});
// 滑块左侧的黄铜填充跟着数值走
for (const r of document.querySelectorAll('input[type="range"]')) {
  const fill = () => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min)) * 100 + '%');
  r.addEventListener('input', fill);
  fill();
}
// "导入吉他谱"是 label，键盘回车 / 空格也要能打开文件选择
document.querySelector('label[for="fileInput"]').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileInput').click(); }
});
function updateBpm() {
  $('bpmReadout').textContent = `♩= ${Math.round(song.tempo * transport.speed)}`;
}
$('volume').addEventListener('input', (e) => synth.setVolume(+e.target.value / 100));
$('metroOn').addEventListener('change', (e) => (transport.metronome = e.target.checked));
$('rhMode').addEventListener('change', reanalyze);

function applyLoop() {
  if (!$('loopOn').checked) { transport.loop = null; return; }
  const n = song.bars.length;
  let a = Math.max(1, Math.min(n, +$('loopFrom').value || 1));
  let b = Math.max(a, Math.min(n, +$('loopTo').value || a));
  $('loopFrom').value = a; $('loopTo').value = b;
  const start = song.bars[a - 1].start;
  const end = song.bars[b - 1].start + song.bars[b - 1].beats;
  transport.loop = { start, end };
  const now = transport.now();
  if (now < start || now >= end) seek(start);
}
for (const id of ['loopOn', 'loopFrom', 'loopTo']) $(id).addEventListener('change', applyLoop);

// 视角
document.querySelectorAll('.views button[data-view]').forEach((btn) => {
  btn.addEventListener('click', () => { setView(btn.dataset.view); guide.did('rotate'); });
});
function setView(v) {
  document.querySelectorAll('.views button[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  scene.setView(v);
}

// 手：实体 → 半透明 → 隐藏，循环切换（记住上次的选择）
const HAND_MODES = ['real', 'solid', 'ghost', 'off'];
const HAND_LABELS = { real: '写实手', solid: '实体手', ghost: '透明手', off: '隐藏手' };
let handMode = HAND_MODES.includes(localStorage.getItem('handsMode')) ? localStorage.getItem('handsMode') : 'solid';
function applyHands() {
  const btn = $('handsBtn');
  btn.querySelector('span').textContent = HAND_LABELS[handMode];
  btn.classList.toggle('active', handMode !== 'off');
  btn.title = '点击切换：写实手 / 实体手 / 透明手 / 隐藏（快捷键 H）';
  scene.hands.setMode(handMode);
}
$('handsBtn').addEventListener('click', () => {
  handMode = HAND_MODES[(HAND_MODES.indexOf(handMode) + 1) % HAND_MODES.length];
  localStorage.setItem('handsMode', handMode);
  applyHands();
});
applyHands();

// 外观：琴身涂装 + 变调夹造型（记住上次的选择）
const THEME_SWATCH = { wood: 'radial-gradient(circle at 40% 40%, #f0d6a4, #b8834a)', sunburst: 'radial-gradient(circle at 45% 45%, #ffd88c 20%, #c2521a 55%, #1c0a04 80%)', sakura: 'radial-gradient(circle at 40% 40%, #fff1f3, #f08aa6)', galaxy: 'radial-gradient(circle at 35% 35%, #8f6be0, #080b24 70%)', melon: 'radial-gradient(circle, #e2323f 55%, #fbf3dc 56%, #fbf3dc 66%, #3f9a3a 67%)', cow: 'radial-gradient(circle at 65% 35%, #141414 26%, #f7f4ec 28%)', toon: 'radial-gradient(circle, #1f2a44 24%, transparent 28%) 0 0 / 4px 4px, linear-gradient(135deg, #efe6d4 55%, #ff5a4e 55%)' };
const CAPO_SWATCH = { croc: '#3b8a35', toucan: 'linear-gradient(135deg, #ff9a1f 52%, #1d1d24 52%)', crab: '#e0452c', clip: '#e4c08c', classic: 'linear-gradient(135deg, #f2f4f6, #8b9097)', prism: 'radial-gradient(circle, #1a1d26 38%, #6fd8ff 42%, #6fd8ff 52%, #1a1d26 58%)' };
// 琴型图标：琴身剪影（琴颈朝上）
const ico = (d) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='${d}'/%3E%3C/svg%3E")`;
const SHAPE_ICON = {
  acoustic: ico('M10.7 1h2.6v7.3c2.5.4 3.7 2.3 3.2 4.2-.3 1.1 1.1 2 1.1 3.9 0 3.3-2.6 5.6-5.6 5.6s-5.6-2.3-5.6-5.6c0-1.9 1.4-2.8 1.1-3.9-.5-1.9.7-3.8 3.2-4.2z'),
  cutaway: ico('M10.7 1h2.6v9.2c.8.2 1.2.8 1.4 1.5.6-1.2 1.9-1.2 2.3-.1.3.8-.1 1.6.1 2.4.3 1 1.3 1.8 1.3 3.5 0 3.3-2.6 5.5-5.6 5.5s-5.6-2.3-5.6-5.6c0-1.9 1.4-2.8 1.1-3.9-.5-1.9.7-3.8 3.2-4.2z'),
  electric: ico('M10.9 1h2.2v10c.7-1.7 2.3-3.4 3.4-2.8.8.5-.2 2.4-.1 3.4.1 1.3 2.3 2.4 2.3 5 0 3.2-3 5.4-6.7 5.4s-6.7-2.2-6.7-5.4c0-2.6 2.2-3.7 2.3-5 .1-1-.9-3-.1-3.5 1.1-.6 2.7 1.2 3.4 2.9z'),
};
// ---------- 3D 资源：进度、失败重试、画面中断 ----------
const loader = $('loader'), loadStr = makeString($('loadString'), { height: 30 });
let slowT = setTimeout(() => { $('loadText').textContent = '网有点慢，琴还在路上'; }, 9000);
let stripT = 0;
function strip(msg, action, delay = 0) {
  clearTimeout(stripT);
  const show = () => {
    const el = $('stageStrip');
    el.replaceChildren(msg || '');
    if (action) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = action.label;
      b.addEventListener('click', action.fn);
      el.append(b);
    }
    el.hidden = !msg;
  };
  if (delay && $('stageStrip').hidden) stripT = setTimeout(show, delay); else show();
}
function stageReady() {
  clearTimeout(slowT);
  loader.classList.add('done');
  setTimeout(() => { loader.hidden = true; loadStr.destroy(); }, 500);
  $('stage').classList.add('ready');
  if (!localStorage.getItem('guideDone')) setTimeout(() => guide.open(), reduceMotion.matches ? 0 : 700);
}
let shapeChips = null;
scene.onLoad = ({ state, p, first, id, prev }) => {
  const booting = !$('stage').classList.contains('ready');
  const name = GUITAR_SHAPES.find((s) => s.id === id)?.name || '';
  if (state === 'loading') {
    const pct = Math.round(p * 100) + '%';
    if (booting) { loadStr.to(p); $('loadPct').textContent = pct; }
    else strip(`正在换${name} ${pct}`, null, 350);
  } else if (state === 'ready') {
    strip('');
    if (booting) { loadStr.to(1); loadStr.pluck(0.6, 8); setTimeout(stageReady, reduceMotion.matches ? 0 : 350); }
  } else if (first) {
    // 琴身没下来也不拦着：指板、琴弦和手是现算的，照样能看指法
    strip('琴身没下载下来，指法照常能看', { label: '重新下载', fn: () => { strip('正在重新下载…'); scene.setGuitarShape(id); } });
    if (booting) stageReady();
  } else {
    strip('');
    shapeChips.set(prev);
    toast(`${name}没下载下来，先用回原来的琴`, true, { label: '再试一次', fn: () => { shapeChips.set(id); scene.setGuitarShape(id); } });
  }
};
if (!has3d) stageReady();
else {
  const cv = $('stage').querySelector('canvas');
  let lostT;
  cv.addEventListener('webglcontextlost', () => {
    strip('3D 画面断开了，正在恢复…');
    lostT = setTimeout(() => strip('3D 画面没能恢复', { label: '刷新页面', fn: () => location.reload() }), 5000);
  });
  cv.addEventListener('webglcontextrestored', () => { clearTimeout(lostT); strip(''); });
  // 引导里的"转一转"：真的拖动了（或滚轮缩放）才算
  let down = null;
  cv.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
  cv.addEventListener('pointermove', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 24) { down = null; guide.did('rotate'); } });
  window.addEventListener('pointerup', () => (down = null));
  cv.addEventListener('wheel', () => guide.did('rotate'), { passive: true });
}

function makeChips(box, list, swatch, key, apply, icon) {
  let cur = list.some((o) => o.id === localStorage.getItem(key)) ? localStorage.getItem(key) : list[0].id;
  const render = () => box.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === cur)));
  for (const o of list) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.id = o.id;
    b.setAttribute('role', 'radio');
    b.innerHTML = icon ? `<i class="shape-ico"></i>${o.name}` : `<i style="background:${swatch[o.id]}"></i>${o.name}`;
    if (icon) b.firstChild.style.setProperty('--ico', icon[o.id]);
    b.addEventListener('click', () => { cur = o.id; localStorage.setItem(key, cur); render(); apply(cur, true); });
    box.appendChild(b);
  }
  render();
  apply(cur, false);
  return { set(id) { cur = id; localStorage.setItem(key, id); render(); } };
}
makeChips($('themeChips'), GUITAR_THEMES, THEME_SWATCH, 'guitarTheme', (id) => scene.setGuitarTheme(id));
shapeChips = makeChips($('shapeChips'), GUITAR_SHAPES, null, 'guitarShape', (id) => scene.setGuitarShape(id), SHAPE_ICON);
makeChips($('capoChips'), CAPO_STYLES, CAPO_SWATCH, 'capoStyle', (id, byUser) => {
  scene.setCapoStyle(id);
  if (byUser && !scene.capo) toast('现在没夹变调夹：在上面「变调夹」里选个品位就能看到它');
});
const lookPop = $('lookPop');
const setLookOpen = (open) => { lookPop.hidden = !open; $('lookBtn').setAttribute('aria-expanded', String(open)); $('lookBtn').classList.toggle('active', open); };
$('lookBtn').addEventListener('click', (e) => { e.stopPropagation(); setLookOpen(lookPop.hidden); });
document.addEventListener('pointerdown', (e) => { if (!lookPop.hidden && !e.target.closest('.look-wrap')) setLookOpen(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lookPop.hidden) setLookOpen(false); });

// 键盘（在弹窗里打字、开场引导时不抢按键）
const keysOff = (e) => e.target.closest?.('dialog, textarea') || document.documentElement.classList.contains('curtain');
window.addEventListener('keydown', (e) => {
  if (keysOff(e)) return;
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.code === 'ArrowRight') { e.preventDefault(); step(1); }
  else if (e.code === 'ArrowLeft') { e.preventDefault(); step(-1); }
  else if (e.key === 'l' || e.key === 'L') { $('loopOn').checked = !$('loopOn').checked; applyLoop(); }
  else if (e.key === 'h' || e.key === 'H') $('handsBtn').click();
  else if (e.key.length === 1 && '12345'.includes(e.key)) setView(['player', 'teacher', 'neck', 'body', 'angled'][+e.key - 1]);
});

// ---------- 面板 ----------
function indexAt(beat) {
  const evs = song.events;
  let lo = 0, hi = evs.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (evs[mid].start <= beat + 1e-6) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

function li(html, dim) {
  return `<li class="${dim ? 'dim' : ''}">${html}</li>`;
}

function renderPanel(ev, next) {
  const lhList = $('lhList'), rhList = $('rhList');
  if (!ev) {
    setChordName('准备');
    $('posName').textContent = '';
    $('chordBox').innerHTML = '';
    setOrb('准备', '空格开始播放', null);
    lhList.innerHTML = li('<span class="muted">按空格开始，或用 → 一个音一个音地看</span>');
    rhList.innerHTML = '';
    $('nextText').innerHTML = next ? describeNext(null, next) : '—';
    return;
  }
  const lh = ev.lh;
  // 有变调夹或整体降调时，和弦"指型"和实际发出的和弦不一样
  const shift = ((song.soundShift % 12) + 12) % 12;
  const slash = lh.bass ? '/' + lh.bass : '';
  setChordName(lh.chord ? lh.chord.name + (shift ? '' : slash) : ev.notes.length > 1 ? '双音' : '单音');
  $('chordBox').innerHTML = chordBoxSVG(ev);
  const posTxt = lh.held.length ? (lh.position === 1 ? '开放把位' : `第 ${lh.position} 把位`) : '';
  const real = lh.chord && shift ? `<span class="real">实际发音 ${transposeChord(lh.chord.name, song.soundShift)}${slash}</span>` : '';
  $('posName').innerHTML = posTxt + (lh.chord && shift ? '（指型）' : '') + real;
  renderOrb(ev, posTxt, real);
  const playing = new Set(ev.notes.map((n) => n.s + ':' + n.f));
  const rows = [];
  const held = [...lh.held].sort((a, b) => a.finger - b.finger || b.s - a.s);
  const byFinger = {};
  for (const h of held) (byFinger[h.finger + '@' + h.f] ||= []).push(h);
  for (const k in byFinger) {
    const hs = byFinger[k];
    const { finger, f } = hs[0];
    const on = hs.some((h) => playing.has(h.s + ':' + h.f));
    const strs = hs.length > 1 ? `${Math.min(...hs.map((h) => h.s))}–${Math.max(...hs.map((h) => h.s))} 弦横按` : `${hs[0].s} 弦`;
    rows.push(li(`<span class="dot" style="--c:${FINGER_COLORS[finger]}">${finger}</span>${FINGER_NAMES[finger]}<span class="where">${strs} · ${fretText(f)}</span>`, !on));
  }
  const opens = ev.notes.filter((n) => n.f === 0).map((n) => n.s);
  if (opens.length) rows.push(li(`<span class="sym">○</span>空弦<span class="where">${opens.join('、')} 弦</span>`));
  if (lh.chord && lh.chord.muted.length) rows.push(li(`<span class="sym" style="color:#ff6b6b">×</span>不弹<span class="where">${lh.chord.muted.join('、')} 弦</span>`, true));
  if (!rows.length) rows.push(li('<span class="muted">左手不用按弦</span>'));
  lhList.innerHTML = rows.join('');

  const rh = ev.rh;
  const rr = [];
  if (rh?.type === 'strum') {
    const ss = ev.notes.map((n) => n.s);
    const range = rh.dir === 'down' ? `${Math.max(...ss)} → ${Math.min(...ss)} 弦` : `${Math.min(...ss)} → ${Math.max(...ss)} 弦`;
    rr.push(li(`<span class="sym" style="color:${rh.dir === 'down' ? '#ffb36b' : '#7fd6ff'}">${rh.dir === 'down' ? '↓' : '↑'}</span>${rh.dir === 'down' ? '下扫' : '上扫'}<span class="where">${range}</span>`));
  } else if (rh?.type === 'pick') {
    rr.push(li(`<span class="sym" style="color:${rh.dir === 'down' ? '#ffb36b' : '#7fd6ff'}">${rh.dir === 'down' ? '⊓' : 'V'}</span>拨片${rh.dir === 'down' ? '下拨' : '上拨'}<span class="where">${ev.notes.map((n) => n.s).join('、')} 弦</span>`));
  } else if (rh?.type === 'finger') {
    for (const { s, finger } of rh.fingers) {
      rr.push(li(`<span class="dot" style="--c:${RH_COLORS[finger]}">${finger}</span>${RH_NAMES[finger]}<span class="where">弹 ${s} 弦</span>`));
    }
  }
  rhList.innerHTML = rr.join('');
  $('nextText').innerHTML = next ? describeNext(ev, next) : '<span class="muted">曲终</span>';
}

// ---------- 圆气泡：收起时只说一件事——什么和弦，或者左手按在哪 ----------
function renderOrb(ev, posTxt, real) {
  const lh = ev.lh;
  if (lh.chord) {
    const shift = ((song.soundShift % 12) + 12) % 12;
    return setOrb(esc(lh.chord.name + (lh.bass && !shift ? '/' + lh.bass : '')), posTxt + real, null);
  }
  // 不成和弦：直接说"几弦几品"，高音弦在上（和六线谱一样）
  const notes = [...ev.notes].sort((a, b) => a.s - b.s);
  const fingerOf = (n) => lh.held.find((h) => h.s === n.s && h.f === n.f)?.finger;
  const row = (n) => `<span class="row">${n.s}<span class="u">弦</span>${n.f > 0 ? `${n.f}<span class="u">品</span>` : '<span class="u">空弦</span>'}</span>`;
  if (notes.length === 1) {
    const n = notes[0], fg = n.f > 0 ? fingerOf(n) : null;
    return setOrb(row(n), fg ? `<span class="rec">推荐</span>${FINGER_NAMES[fg]}` : n.f > 0 ? '' : '左手不用按', fg ? FINGER_COLORS[fg] : null, 'sf');
  }
  if (notes.length <= 3) return setOrb(notes.map(row).join(''), posTxt, null, 'sf multi');
  // 音太多就报把位
  const main = lh.position === 1 ? '开放' : `${lh.position}<small>把位</small>`;
  return setOrb(main, `${notes.length} 个音 · ${notes.map((n) => n.s).join('、')} 弦`, null);
}
function esc(s) { return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]); }
var droplet; // 水滴边缘动画（var：renderPanel 可能在它创建前就被调用）
function setOrb(mainHtml, subHtml, accent, kind = '') {
  const orb = $('orb'), m = $('orbMain');
  $('orbSub').innerHTML = subHtml;
  orb.style.setProperty('--accent', accent || 'transparent');
  if (m.innerHTML === mainHtml) return;
  m.innerHTML = mainHtml;
  m.className = 'orb-main ' + kind;
  m.classList.toggle('small', !kind && /^[一-鿿]/.test(m.textContent) && !/把位$/.test(m.textContent));
  orb.classList.remove('pop');
  void orb.offsetWidth;
  orb.classList.add('pop');
  droplet?.kick(); // 换音时水滴被"碰"一下，晃几下再平静
}

// ---------- 气泡展开 / 收起 ----------
// 展开：圆气泡"啵"地散开，各栏从气泡中心依次飞出到自己的位置；收起反过来，各栏缩回气泡里。
// 3D 镜头同时把吉他的取景中心挪到没被挡住的区域。
const panel = $('bubbles'), stageEl = $('stage');
const mobileMQ = matchMedia('(max-width: 720px)');
// 手机上气泡浮在角落/铺在舞台上，吉他不用让位
const INSET = { get open() { return mobileMQ.matches ? 0 : 312; }, get closed() { return mobileMQ.matches ? 0 : 262; } };
mobileMQ.addEventListener('change', () => tweenInset(panel.classList.contains('open') ? INSET.open : INSET.closed, 0));
let panelBusy = false, pendingPanel = null;
function tweenInset(to, ms) {
  const cur = parseFloat(stageEl.style.getPropertyValue('--frame-inset'));
  const from = Number.isFinite(cur) ? cur : INSET.open;
  if (reduceMotion.matches || !ms) { stageEl.style.setProperty('--frame-inset', to + 'px'); scene.resize(); return; }
  const t0 = performance.now();
  const step = (now) => {
    const u = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - u, 3);
    stageEl.style.setProperty('--frame-inset', from + (to - from) * e + 'px');
    scene.resize();
    if (u < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const panelItems = () => [...$('panelDetails').children].filter((el) => el.offsetParent !== null);
function centerOf(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
async function setPanelOpen(open, animate = true) {
  if (panelBusy) { pendingPanel = open; return; } // 动画没播完时的点击先记下，播完再执行
  if (panel.classList.contains('open') === open) return;
  localStorage.setItem('panelOpen', open ? '1' : '0');
  $('orb').setAttribute('aria-expanded', String(open));
  tweenInset(open ? INSET.open : INSET.closed, animate ? 520 : 0);
  if (!animate || reduceMotion.matches) { panel.classList.toggle('open', open); syncDroplet(); return; }
  panelBusy = true;
  const orb = $('orb');
  if (open) {
    const c = centerOf(orb);
    // 气泡先鼓一下再散开
    await orb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 220, easing: 'ease-in' }).finished;
    panel.classList.add('open');
    const items = panelItems();
    await Promise.all(items.map((el, i) => {
      const p = centerOf(el);
      return el.animate([
        { transform: `translate(${c.x - p.x}px, ${c.y - p.y}px) scale(0.25)`, opacity: 0, filter: 'blur(6px)' },
        { opacity: 1, offset: 0.55 },
        { transform: 'none', opacity: 1, filter: 'blur(0)' },
      ], { duration: 560, delay: i * 45, easing: 'cubic-bezier(0.22, 1.2, 0.36, 1)', fill: 'backwards' }).finished;
    }));
  } else {
    // 先算出圆气泡会出现的位置：收起后它在面板右上角
    const items = panelItems();
    const pr = panel.getBoundingClientRect();
    // 收起后气泡的位置：桌面在面板右侧垂直居中，手机在右上角
    const c = mobileMQ.matches ? { x: pr.right - 56, y: pr.top + 56 } : { x: pr.right - 10 - 92, y: pr.top + (pr.height - 40) / 2 };
    await Promise.all(items.map((el, i) => {
      const p = centerOf(el);
      return el.animate([
        { transform: 'none', opacity: 1, filter: 'blur(0)' },
        { transform: `translate(${c.x - p.x}px, ${c.y - p.y}px) scale(0.25)`, opacity: 0, filter: 'blur(6px)' },
      ], { duration: 300, delay: (items.length - 1 - i) * 30, easing: 'cubic-bezier(0.55, 0, 0.75, 0.2)', fill: 'forwards' }).finished;
    }));
    panel.classList.remove('open');
    items.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    await orb.animate([{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }).finished;
  }
  syncDroplet();
  panelBusy = false;
  if (pendingPanel !== null) { const p = pendingPanel; pendingPanel = null; setPanelOpen(p); }
}
function syncDroplet() { if (!droplet) return; if (panel.classList.contains('open')) droplet.stop(); else droplet.start(); }
$('orb').addEventListener('click', () => setPanelOpen(true));
$('collapseBtn').addEventListener('click', () => setPanelOpen(false));
window.addEventListener('keydown', (e) => {
  if (keysOff(e) || e.code !== 'KeyI' || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  setPanelOpen(!panel.classList.contains('open'));
});
setPanelOpen(localStorage.getItem('panelOpen') === '1', false);
startAmbient(document.querySelector('.backdrop'));
droplet = makeDroplet($('orb'));
syncDroplet();
if (!panel.classList.contains('open')) tweenInset(INSET.closed, 0);
// "推荐指法"标注：点一下说明指法是怎么来的
const REC_TIP = {
  lh: '左手指法是按谱子自动推算的推荐按法：尽量少换把、少大跨度、能横按就横按。同一个音常常有别的按法，按你或老师的习惯来也完全可以。',
  rh: '右手是按谱子自动推算的推荐弹法：指弹时低音弦交给拇指 p，高音弦按 i、m、a 分配；扫弦和拨片按节拍推算上下方向。',
};
document.querySelectorAll('.rec-tag').forEach((b) => {
  b.title = REC_TIP[b.dataset.rec];
  b.addEventListener('click', () => toast(REC_TIP[b.dataset.rec]));
});
// 关于：用法、快捷键、版权
$('aboutBtn').addEventListener('click', () => $('aboutDialog').showModal());
$('replayGuide').addEventListener('click', () => { $('aboutDialog').close(); setLookOpen(false); setPanelOpen(false, false); guide.open(); });
for (const d of document.querySelectorAll('dialog')) d.addEventListener('pointerdown', (e) => {
  // 点弹窗外面的暗处就关掉（按下的位置在框外才算，拖选文字不算）
  if (e.target !== d) return;
  const r = d.getBoundingClientRect();
  if (d.id === 'aboutDialog' && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close();
});
// 触屏上的操作提示
if (matchMedia('(pointer: coarse)').matches) document.querySelector('.stage-hint').textContent = '单指旋转，双指缩放';

// 和弦名用衬线大字；"单音""准备"这类中文用小一号的黑体
function setChordName(text) {
  const el = $('chordName');
  if (el.textContent === text) return;
  el.textContent = text;
  el.classList.toggle('small', /[一-鿿]/.test(text));
  // 换和弦时，和弦气泡轻轻"啵"一下
  const b = $('chordBubble');
  b.classList.remove('pop');
  void b.offsetWidth;
  b.classList.add('pop');
}

// 和弦指法图：竖线是弦（左 6 右 1），横线是品；圆点颜色 = 手指，横按画成一条
function chordBoxSVG(ev) {
  const lh = ev.lh;
  const held = lh.held || [];
  const fs = held.map((h) => h.f);
  const maxF = fs.length ? Math.max(...fs) : 0;
  const minF = fs.length ? Math.min(...fs) : 0;
  const base = maxF > 4 ? minF : 1;
  const rows = Math.max(4, maxF - base + 1);
  const W = 112, L = 22, R = 8, T = 22, fy = 21;
  const sx = (W - L - R) / 5;
  const H = T + rows * fy + 6;
  const x = (s) => L + (6 - s) * sx;
  const y = (f) => T + (f - base + 0.5) * fy;
  const out = [];
  for (let r = 0; r <= rows; r++) out.push(`<line class="fret" x1="${L}" x2="${W - R}" y1="${T + r * fy}" y2="${T + r * fy}"/>`);
  for (let s = 1; s <= 6; s++) out.push(`<line class="str" x1="${x(s)}" x2="${x(s)}" y1="${T}" y2="${T + rows * fy}"/>`);
  if (base === 1) out.push(`<line class="nut" x1="${L - 1}" x2="${W - R + 1}" y1="${T - 1}" y2="${T - 1}"/>`);
  else out.push(`<text class="fr-label" x="${L - 6}" y="${y(base) + 4}" text-anchor="end">${base}</text>`);
  // 空弦 ○ / 不弹 ×
  for (const n of ev.notes) if (n.f === 0) out.push(`<circle class="mark" cx="${x(n.s)}" cy="${T - 10}" r="3.6"/>`);
  for (const s of lh.chord?.muted || []) {
    const cx = x(s), cy = T - 10;
    out.push(`<path class="mute" d="M${cx - 3.3} ${cy - 3.3}L${cx + 3.3} ${cy + 3.3}M${cx + 3.3} ${cy - 3.3}L${cx - 3.3} ${cy + 3.3}"/>`);
  }
  // 按弦：同一手指同一品按多根弦 = 横按
  const groups = {};
  for (const h of held) (groups[h.finger + '@' + h.f] ||= []).push(h);
  for (const k in groups) {
    const hs = groups[k];
    const { finger, f } = hs[0];
    const c = FINGER_COLORS[finger] || '#ccc';
    const cy = y(f);
    if (hs.length > 1) {
      const xs = hs.map((h) => x(h.s));
      const x0 = Math.min(...xs) - 7, x1 = Math.max(...xs) + 7;
      out.push(`<rect x="${x0}" y="${cy - 7}" width="${x1 - x0}" height="14" rx="7" fill="${c}"/>`);
      out.push(`<text class="finger-num" x="${(x0 + x1) / 2}" y="${cy + 0.5}">${finger}</text>`);
    } else {
      out.push(`<circle cx="${x(hs[0].s)}" cy="${cy}" r="7.4" fill="${c}"/>`);
      out.push(`<text class="finger-num" x="${x(hs[0].s)}" y="${cy + 0.5}">${finger}</text>`);
    }
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${out.join('')}</svg>`;
}

function describeNext(ev, next) {
  const parts = [];
  const lh = next.lh;
  if (lh.chord && (!ev || ev.lh.chord !== lh.chord)) parts.push(`换到 <b>${lh.chord.name}</b> 和弦`);
  else if (!lh.chord) {
    const ns = next.notes.map((n) => (n.f > 0 ? `${n.s} 弦 ${fretText(n.f)}（${FINGER_NAMES[n.finger]}）` : `${n.s} 弦空弦`));
    parts.push(ns.join('，'));
  } else parts.push(`保持 <b>${lh.chord.name}</b>`);
  if (ev && lh.held.length && ev.lh.held.length && lh.position !== ev.lh.position) {
    const d = lh.position - ev.lh.position;
    parts.push(`<span style="color:#ffc48a">左手${d > 0 ? '向琴身' : '向琴头'}移动 ${Math.abs(d)} 品</span>`);
  }
  const bar = next.bar + 1;
  const beatInBar = next.start - song.bars[next.bar].start + 1;
  return `${parts.join('<br>')}<br><span class="muted">第 ${bar} 小节第 ${fmtBeat(beatInBar)} 拍</span>`;
}

// 谱面上的品（相对变调夹）；夹了变调夹时补充实际按在第几品
const fretText = (f) => (song.capoUsed ? `${f} 品（实际 ${f + song.capoUsed}）` : `${f} 品`);

const fmtBeat = (x) => (Math.abs(x - Math.round(x)) < 1e-6 ? String(Math.round(x)) : x.toFixed(2).replace(/0$/, ''));

let toastTimer;
/** action = { label, fn }：带一个按钮；hold：一直显示到下一条提示 */
function toast(msg, error, action, hold) {
  const t = $('toast');
  t.replaceChildren(msg);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action.label;
    b.addEventListener('click', () => { hideToast(); action.fn(); });
    t.append(b);
  }
  t.classList.toggle('error', !!error);
  t.hidden = false;
  clearTimeout(toastTimer);
  // 字多的提示多留一会儿
  if (!hold) toastTimer = setTimeout(hideToast, Math.max(4200, msg.length * 110) + (action || error ? 2500 : 0));
}
function hideToast() { clearTimeout(toastTimer); $('toast').hidden = true; }

// ---------- 主循环 ----------
let frameErrorShown = false;
function frame() {
  try {
    drawFrame();
  } catch (err) {
    // 单帧出错不能让整个画面停住
    console.error(err);
    if (!frameErrorShown) { frameErrorShown = true; toast('画面刷新出错：' + err.message, true); }
  }
  requestAnimationFrame(frame);
}

function drawFrame() {
  const beat = transport.now();
  const idx = indexAt(beat);
  const evs = song.events;
  // 播放中经过新的音：触发琴弦和右手动画
  if (transport.playing && idx !== lastPluckIdx) {
    if (idx > lastPluckIdx) scene.pluck(evs[idx]);
    lastPluckIdx = idx;
  }
  const ev = idx >= 0 ? evs[idx] : null;
  const next = evs[idx + 1] || null;
  scene.showLeftHand(ev, next);
  if (idx !== curIdx) {
    curIdx = idx;
    renderPanel(ev, next);
  }
  let barIdx = 0;
  for (let i = 0; i < song.bars.length; i++) if (song.bars[i].start <= beat + 1e-6) barIdx = i;
  $('barReadout').textContent = `${barIdx + 1} / ${song.bars.length} 小节`;
  scene.render();
  tab.draw(beat, ev, transport.loop);
}
requestAnimationFrame(frame);
