import { defineConfig } from 'vite';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';

// 本机开发时，把 my-tabs 文件夹里的谱列进曲目下拉框。
// 只在 dev server 里生效（apply: 'serve'），打包上线时不会带上这些谱。
const TAB_DIR = join(process.cwd(), 'my-tabs');
const TAB_EXT = /\.(gp|gpx|gp[3-5]|gtp|xml|musicxml|txt|tab)$/i;

function myTabs() {
  return {
    name: 'my-tabs',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__my-tabs', (req, res) => {
        const url = decodeURIComponent((req.url || '/').split('?')[0]);
        if (url === '/' || url === '/list') {
          const files = existsSync(TAB_DIR) ? readdirSync(TAB_DIR).filter((f) => TAB_EXT.test(f)).sort((a, b) => a.localeCompare(b, 'zh')) : [];
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(files));
          return;
        }
        // 只认文件夹里直接放着的文件名，不允许 ../ 跳出去
        const name = url.replace(/^\/file\//, '');
        if (name !== basename(name) || !TAB_EXT.test(name) || !existsSync(join(TAB_DIR, name))) {
          res.statusCode = 404;
          res.end('not found');
          return;
        }
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(readFileSync(join(TAB_DIR, name)));
      });
      // 往文件夹里加谱、删谱，页面自动刷新
      server.watcher.add(TAB_DIR);
      const reload = (p) => { if (p.startsWith(TAB_DIR)) server.ws.send({ type: 'full-reload' }); };
      server.watcher.on('add', reload);
      server.watcher.on('unlink', reload);
    },
  };
}

// 分享卡片：微博、QQ、Telegram 等只认带域名的图片地址。上线打包时给出域名：
//   $env:SITE_URL='https://你的域名'; npm run build
function shareMeta() {
  let dev = false;
  return {
    name: 'share-meta',
    configResolved(c) { dev = c.command === 'serve'; },
    transformIndexHtml() {
      const site = (process.env.SITE_URL || '').replace(/\/+$/, '');
      if (!site && !dev) console.warn('\n[分享信息] 没有设置 SITE_URL，分享出去可能不显示预览图。打包前先设置：$env:SITE_URL=\'https://你的域名\'\n');
      const meta = (property, content) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' });
      return [
        meta('og:image', `${site}/share.png`),
        meta('og:image:width', '1200'),
        meta('og:image:height', '630'),
        meta('og:image:alt', '一把木吉他，两只手正在弹'),
        ...(site ? [meta('og:url', site + '/'), { tag: 'link', attrs: { rel: 'canonical', href: site + '/' }, injectTo: 'head' }] : []),
      ];
    },
  };
}

// 相对路径：放在域名根目录或 GitHub Pages 的 /仓库名/ 下都能用
export default defineConfig({ base: './', plugins: [myTabs(), shareMeta()] });
