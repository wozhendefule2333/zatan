// 「咋弹？」Logo：一枚拨片，里面镂空出问号——问号的竖笔顺下来就是琴颈，
// 左边三个弦钮让问号同时读成琴头；品丝之间一颗橙色品位点，代替问号的那个点。
// 坐标系 64×64，网页顶栏、标签页图标、琴头贴花共用这一份路径。
export const LOGO = {
  pick: 'M32 61C24 54 9 37 8.5 22 8 10 19 4 32 4S56 10 55.5 22C55 37 40 54 32 61Z',
  // 问号 + 琴颈：一笔粗描边（宽 7），往下一直伸到拨片尖，被拨片轮廓裁掉
  q: 'M22.5 20C22.5 13.5 27 10.5 32 10.5S41.5 13.5 41.5 19.5C41.5 24 38.5 26 35.5 28 33 29.7 32 31.5 32 34V64',
  qWidth: 7,
  // 三个弦钮（圆角小块 + 弦轴）
  pegs: [31.5, 36, 40.5],
  // 琴枕和品丝（拨片底色的细线，把琴颈切成几格）
  nut: 43, frets: [48.5, 54, 59.5],
  dot: [32, 51.25, 1.7],
};

/** 在 2D canvas 上画 Logo：拨片 fg 色，问号/琴颈镂空（透出琴头底色），品位点 accent 色 */
export function drawLogo(g, fg, accent) {
  const L = LOGO;
  g.save();
  g.fillStyle = fg;
  g.fill(new Path2D(L.pick));
  g.globalCompositeOperation = 'destination-out';
  g.save();
  g.clip(new Path2D(L.pick));
  g.lineWidth = L.qWidth; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#000';
  g.stroke(new Path2D(L.q));
  g.fillStyle = '#000';
  for (const y of L.pegs) { roundRect(g, 22.6, y - 1.6, 4.6, 3.2, 1.6); g.fillRect(26.8, y - 0.55, 2.4, 1.1); }
  g.restore();
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = fg;
  g.fillRect(28.4, L.nut - 0.7, 7.2, 1.4);
  for (const y of L.frets) g.fillRect(28.4, y - 0.45, 7.2, 0.9);
  if (accent) { g.fillStyle = accent; g.beginPath(); g.arc(L.dot[0], L.dot[1], L.dot[2], 0, Math.PI * 2); g.fill(); }
  g.restore();
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
}
