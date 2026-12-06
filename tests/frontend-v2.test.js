// V2-4 测试：前端 V2 功能资源检查（深色模式/分享/营养/评论/推荐/点赞/关注/Feed）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'front-v2-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));

let server, port;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
});
after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

test('HTML 包含深色模式切换按钮', async () => {
  const html = await (await fetch(`${BASE()}/`)).text();
  assert.ok(html.includes('themeToggle'), '应有深色模式切换按钮');
});

test('CSS 包含深色主题变量与营养/评论/点赞样式', async () => {
  const css = await (await fetch(`${BASE()}/css/style.css`)).text();
  // 深色为默认 :root，浅色用 [data-theme="light"] 覆盖
  assert.ok(css.includes('data-theme="light"'), '应有浅色主题变量（深色为默认）');
  assert.ok(css.includes('--bg: #0E0E10'), '应有深色背景');
  assert.ok(css.includes('nutri-grid'), '应有营养卡片样式');
  assert.ok(css.includes('comment-item'), '应有评论样式');
  assert.ok(css.includes('like-btn'), '应有点赞样式');
  assert.ok(css.includes('feed-grid'), '应有双列瀑布流网格');
  assert.ok(css.includes('hero-banner'), '应有焦点横幅');
});

test('JS 包含 V2 功能函数', async () => {
  const js = await (await fetch(`${BASE()}/js/app.js`)).text();
  // 深色模式
  assert.ok(js.includes('applyTheme'), '应有深色模式函数');
  assert.ok(js.includes('initTheme'), '应有深色模式初始化');
  // 分享
  assert.ok(js.includes('shareRecipe'), '应有分享函数');
  assert.ok(js.includes('navigator.share'), '应使用 Web Share API');
  // 营养
  assert.ok(js.includes('loadNutrition'), '应有营养加载函数');
  assert.ok(js.includes('/nutrition'), '应调用营养接口');
  // 评论
  assert.ok(js.includes('submitComment'), '应有评论提交');
  assert.ok(js.includes('loadComments'), '应有评论加载');
  // 推荐
  assert.ok(js.includes('/api/recommend'), '应调用推荐接口');
  // 点赞/关注/Feed
  assert.ok(js.includes('toggleLike'), '应有点赞函数');
  assert.ok(js.includes('toggleFollow'), '应有关注函数');
  assert.ok(js.includes('/api/feed'), '应调用Feed接口');
});

test('sw.js 缓存版本已更新', async () => {
  const sw = await (await fetch(`${BASE()}/sw.js`)).text();
  assert.ok(sw.includes('cook-v5'), 'SW缓存版本应为v5');
});

test('manifest 仍可用', async () => {
  const res = await fetch(`${BASE()}/manifest.json`);
  assert.equal(res.status, 200);
});
