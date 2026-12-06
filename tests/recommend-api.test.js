// V2-2 测试：AI 推荐 API 接口（端到端）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-api-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app, db } = await import(path.join(ROOT, 'server/index.js'));

let server, port, adminToken, userToken, userId;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
  adminToken = 'test-admin-token';

  // 注册用户
  await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'recuser', email: 'rec@example.com', password: 'secret123' })
  });
  const login = await fetch(`${BASE()}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'recuser', password: 'secret123' }) });
  const loginData = (await login.json()).data;
  userToken = loginData.token;
  userId = loginData.user.id;

  // 创建带不同口味的平台菜谱
  for (const [title, cat, ing] of [
    ['麻辣香锅', '川菜', [{ name: '辣椒' }, { name: '花椒' }]],
    ['宫保鸡丁', '川菜', [{ name: '鸡胸肉' }, { name: '辣椒' }]],
    ['清蒸鲈鱼', '粤菜', [{ name: '鲈鱼' }, { name: '姜' }]],
    ['清炒时蔬', '素食', [{ name: '西兰花' }]]
  ]) {
    await fetch(`${BASE()}/api/admin/recipes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
      body: JSON.stringify({ title, category: cat, ingredients: ing })
    });
  }
});

after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

test('推荐接口返回菜谱列表', async () => {
  const res = await fetch(`${BASE()}/api/recommend?limit=6`);
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.engine, 'local');
  assert.ok(data.recipes.length > 0);
  assert.ok(data.recipes[0].title);
});

test('limit 限制推荐数量', async () => {
  const res = await fetch(`${BASE()}/api/recommend?limit=2`);
  const { data } = await res.json();
  assert.ok(data.recipes.length <= 2);
});

test('登录用户带收藏时推荐更相关', async () => {
  // 找到麻辣香锅并收藏
  const all = (await (await fetch(`${BASE()}/api/recipes?source=platform`)).json()).data;
  const mala = all.find(r => r.title === '麻辣香锅');
  await fetch(`${BASE()}/api/favorites/${mala.id}`, { method: 'POST', headers: { Authorization: `Bearer ${userToken}` } });

  const res = await fetch(`${BASE()}/api/recommend?limit=6`, { headers: { Authorization: `Bearer ${userToken}` } });
  const { data } = await res.json();
  const titles = data.recipes.map(r => r.title);
  assert.ok(titles.includes('麻辣香锅'), '收藏的菜应在推荐中');
});

test('llm 引擎无 Key 时降级', async () => {
  const res = await fetch(`${BASE()}/api/recommend?engine=llm`);
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.engine, 'llm-fallback');
  assert.ok(data.recipes.length > 0);
});
