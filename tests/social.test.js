// V2-3 测试：社区社交（评论/回复/点赞/关注/Feed）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'social-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));

let server, port, adminToken;
let userAToken, userBToken, userAId, userBId, recipeId;

async function registerAndLogin(username, email) {
  await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password: 'secret123' })
  });
  const login = await fetch(`${BASE()}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'secret123' }) });
  const { data } = await login.json();
  return { token: data.token, userId: data.user.id };
}

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
  adminToken = 'test-admin-token';

  const a = await registerAndLogin('socialA', 'a@social.com');
  const b = await registerAndLogin('socialB', 'b@social.com');
  userAToken = a.token; userAId = a.userId;
  userBToken = b.token; userBId = b.userId;

  // 创建平台菜谱
  const rc = await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify({ title: '社交测试菜', category: '家常菜', ingredients: [{ name: '番茄' }] })
  });
  recipeId = (await rc.json()).data.id;
});

after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

// ---------- 评论 ----------
test('未登录不能评论', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: '测试评论' })
  });
  assert.equal(res.status, 401);
});

test('登录用户可评论', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userAToken}` },
    body: JSON.stringify({ content: '这道菜很好吃！' })
  });
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.content, '这道菜很好吃！');
  assert.equal(data.username, 'socialA');
});

test('空评论被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userAToken}` },
    body: JSON.stringify({ content: '   ' })
  });
  assert.equal(res.status, 400);
});

test('评论列表返回评论', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/comments`);
  const { data } = await res.json();
  assert.ok(data.length >= 1);
  assert.equal(data[0].content, '这道菜很好吃！');
});

// ---------- 回复 ----------
test('可回复评论', async () => {
  const comments = (await (await fetch(`${BASE()}/api/recipes/${recipeId}/comments`)).json()).data;
  const parentId = comments[0].id;
  const res = await fetch(`${BASE()}/api/comments/${parentId}/replies`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userBToken}` },
    body: JSON.stringify({ content: '同感，我也爱做' })
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.parentId, parentId);
  assert.equal(data.username, 'socialB');
});

// ---------- 点赞 ----------
test('未登录不能点赞', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/like`, { method: 'POST' });
  assert.equal(res.status, 401);
});

test('可点赞且计数正确', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/like`, {
    method: 'POST', headers: { Authorization: `Bearer ${userAToken}` }
  });
  const { data } = await res.json();
  assert.equal(data.liked, true);
  assert.equal(data.count, 1);
});

test('重复点赞不增加', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/like`, {
    method: 'POST', headers: { Authorization: `Bearer ${userAToken}` }
  });
  const { data } = await res.json();
  assert.equal(data.duplicate, true);
  assert.equal(data.count, 1);
});

test('可取消点赞', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/like`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${userAToken}` }
  });
  const { data } = await res.json();
  assert.equal(data.liked, false);
  assert.equal(data.changed, true);
  assert.equal(data.count, 0);
});

// ---------- 关注 ----------
test('不能关注自己', async () => {
  const res = await fetch(`${BASE()}/api/users/${userAId}/follow`, {
    method: 'POST', headers: { Authorization: `Bearer ${userAToken}` }
  });
  assert.equal(res.status, 400);
});

test('用户B关注用户A', async () => {
  const res = await fetch(`${BASE()}/api/users/${userAId}/follow`, {
    method: 'POST', headers: { Authorization: `Bearer ${userBToken}` }
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.following, true);
});

test('B的关注列表包含A', async () => {
  const res = await fetch(`${BASE()}/api/users/${userBId}/following`);
  const { data } = await res.json();
  assert.ok(data.includes(userAId));
});

test('A的粉丝列表包含B', async () => {
  const res = await fetch(`${BASE()}/api/users/${userAId}/followers`);
  const { data } = await res.json();
  assert.ok(data.includes(userBId));
});

test('可取消关注', async () => {
  const res = await fetch(`${BASE()}/api/users/${userAId}/follow`, {
    method: 'DELETE', headers: { Authorization: `Bearer ${userBToken}` }
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.following, false);
});

// ---------- 动态 Feed ----------
test('Feed 需登录', async () => {
  const res = await fetch(`${BASE()}/api/feed`);
  assert.equal(res.status, 401);
});

test('关注后 Feed 包含动态', async () => {
  // 用户A 创建自建菜谱
  const created = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userAToken}` },
    body: JSON.stringify({ title: 'A的拿手菜', category: '家常菜', ingredients: [{ name: '鸡' }], steps: ['做'] })
  });
  assert.equal(created.status, 200);

  // B 关注 A
  await fetch(`${BASE()}/api/users/${userAId}/follow`, { method: 'POST', headers: { Authorization: `Bearer ${userBToken}` } });

  // B 看 Feed
  const res = await fetch(`${BASE()}/api/feed`, { headers: { Authorization: `Bearer ${userBToken}` } });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.ok(data.length >= 1, 'Feed 应有动态');
  assert.ok(data.some(item => item.type === 'recipe'), '应包含自建菜谱动态');
});
