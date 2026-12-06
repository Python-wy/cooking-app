// 阶段5 测试：收藏功能（收藏 / 取消 / 列表 / 账号绑定）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'fav-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));

let server, port, adminToken, userToken, user2Token, recipeId;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
  adminToken = 'test-admin-token';

  // 注册两个用户
  for (const [u, e] of [['userA', 'a@example.com'], ['userB', 'b@example.com']]) {
    await fetch(`${BASE()}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, email: e, password: 'secret123' })
    });
  }
  const l1 = await fetch(`${BASE()}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'userA', password: 'secret123' }) });
  const l2 = await fetch(`${BASE()}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'userB', password: 'secret123' }) });
  userToken = (await l1.json()).data.token;
  user2Token = (await l2.json()).data.token;

  // 创建平台菜谱
  const rc = await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify({ title: '收藏测试菜谱', category: '家常菜' })
  });
  recipeId = (await rc.json()).data.id;
});

after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

// ---------- 未登录 ----------
test('未登录不能收藏', async () => {
  const res = await fetch(`${BASE()}/api/favorites/${recipeId}`, { method: 'POST' });
  assert.equal(res.status, 401);
});

test('未登录不能查看收藏列表', async () => {
  const res = await fetch(`${BASE()}/api/favorites`);
  assert.equal(res.status, 401);
});

// ---------- 收藏 ----------
test('登录用户可收藏菜谱', async () => {
  const res = await fetch(`${BASE()}/api/favorites/${recipeId}`, {
    method: 'POST', headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.favorited, true);
  assert.equal(data.count, 1);
});

test('重复收藏不产生重复记录', async () => {
  const res = await fetch(`${BASE()}/api/favorites/${recipeId}`, {
    method: 'POST', headers: { Authorization: `Bearer ${userToken}` }
  });
  const { data } = await res.json();
  assert.equal(data.duplicate, true);
  assert.equal(data.count, 1, '重复收藏不增加数量');
});

test('收藏不存在的菜谱返回 404', async () => {
  const res = await fetch(`${BASE()}/api/favorites/r_nonexist`, {
    method: 'POST', headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(res.status, 404);
});

// ---------- 收藏列表 ----------
test('收藏列表包含收藏的菜谱', async () => {
  const res = await fetch(`${BASE()}/api/favorites`, {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.length, 1);
  assert.equal(data[0].recipeId, recipeId);
  assert.ok(data[0].recipe, '应附带菜谱详情');
  assert.equal(data[0].recipe.title, '收藏测试菜谱');
});

test('不同用户的收藏互相独立', async () => {
  const res = await fetch(`${BASE()}/api/favorites`, {
    headers: { Authorization: `Bearer ${user2Token}` }
  });
  const { data } = await res.json();
  assert.equal(data.length, 0, '用户B无收藏');
});

// ---------- 取消收藏 ----------
test('用户可取消收藏', async () => {
  const res = await fetch(`${BASE()}/api/favorites/${recipeId}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.favorited, false);
  assert.equal(data.changed, true);
  assert.equal(data.count, 0);
});

test('取消后收藏列表为空', async () => {
  const res = await fetch(`${BASE()}/api/favorites`, {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  const { data } = await res.json();
  assert.equal(data.length, 0);
});

test('再次取消不报错', async () => {
  const res = await fetch(`${BASE()}/api/favorites/${recipeId}`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.changed, false);
});

test('删除菜谱后其收藏也被清理', async () => {
  // 用户A 收藏
  await fetch(`${BASE()}/api/favorites/${recipeId}`, { method: 'POST', headers: { Authorization: `Bearer ${userToken}` } });
  // 删除菜谱
  await fetch(`${BASE()}/api/admin/recipes/${recipeId}`, { method: 'DELETE', headers: { 'x-admin-token': adminToken } });
  // 收藏列表不应再包含它
  const res = await fetch(`${BASE()}/api/favorites`, { headers: { Authorization: `Bearer ${userToken}` } });
  const { data } = await res.json();
  assert.equal(data.length, 0, '删除菜谱后收藏应被清理');
});
