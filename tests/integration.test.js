// 阶段8 测试：种子数据 + 前后端联调 + 静态资源
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'integ-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app, db } = await import(path.join(ROOT, 'server/index.js'));

// 用种子数据填充平台菜谱（服务启动时已自动执行，这里确保有数据）
await import(path.join(ROOT, 'server/seed.js'));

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

// ---------- 种子数据 ----------
test('种子数据已写入平台菜谱', async () => {
  const res = await fetch(`${BASE()}/api/recipes?source=platform`);
  const { data } = await res.json();
  assert.ok(data.length >= 8, `应至少8条平台菜谱，实际${data.length}`);
  assert.ok(data.some(r => r.title === '番茄炒蛋'));
  assert.ok(data.some(r => r.title === '宫保鸡丁'));
});

test('热门菜谱返回数据', async () => {
  const res = await fetch(`${BASE()}/api/recipes/hot`);
  const { data } = await res.json();
  assert.ok(data.length > 0);
});

// ---------- 前端静态资源 ----------
test('首页 HTML 可加载', async () => {
  const res = await fetch(`${BASE()}/`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('厨之宝'));
  assert.ok(html.includes('tabbar'));
  assert.ok(html.includes('app.js'));
});

test('CSS 可加载', async () => {
  const res = await fetch(`${BASE()}/css/style.css`);
  assert.equal(res.status, 200);
  const css = await res.text();
  assert.ok(css.includes('tabbar'));
  assert.ok(css.includes('recipe-card'));
});

test('JS 可加载且含四页面路由', async () => {
  const res = await fetch(`${BASE()}/js/app.js`);
  assert.equal(res.status, 200);
  const js = await res.text();
  assert.ok(js.includes('home'));
  assert.ok(js.includes('menu'));
  assert.ok(js.includes('favorites'));
  assert.ok(js.includes('profile'));
  assert.ok(js.includes('EventSource'));
});

test('manifest 可加载', async () => {
  const res = await fetch(`${BASE()}/manifest.json`);
  assert.equal(res.status, 200);
  const m = await res.json();
  assert.equal(m.name, '厨之宝 - 菜谱App');
  assert.equal(m.display, 'standalone');
});

// ---------- 完整用户流程 ----------
test('完整流程：注册 → 登录 → 收藏 → 同步', async () => {
  // 注册
  const reg = await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'flowuser', email: 'flow@example.com', password: 'secret123' })
  });
  assert.equal(reg.status, 200);
  const { data: regData } = await reg.json();

  // 登录
  const login = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'flowuser', password: 'secret123' })
  });
  const { data: loginData } = await login.json();
  const token = loginData.token;
  assert.ok(token);

  // 创建自建菜谱
  const create = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ title: '联调自建菜', category: '家常菜', ingredients: [{ name: '材料', amount: '1份' }], steps: ['做'] })
  });
  const { data: created } = await create.json();
  assert.ok(created.id);

  // 收藏平台菜谱
  const platform = (await (await fetch(`${BASE()}/api/recipes?source=platform`)).json()).data[0];
  await fetch(`${BASE()}/api/favorites/${platform.id}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });

  // 收藏列表应含平台菜谱
  const favs = await fetch(`${BASE()}/api/favorites`, { headers: { Authorization: `Bearer ${token}` } });
  const { data: favData } = await favs.json();
  assert.ok(favData.some(f => f.recipeId === platform.id));

  // 同步应返回变更
  const sync = await fetch(`${BASE()}/api/sync?since=0`);
  const { data: syncData } = await sync.json();
  assert.ok(syncData.version > 0);
  assert.ok(syncData.recipes.some(r => r.title === '联调自建菜'));
});
