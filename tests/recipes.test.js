// 阶段4 测试：菜谱模块（平台菜谱 + 用户自建菜谱 + 搜索/筛选）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'recipe-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app, db } = await import(path.join(ROOT, 'server/index.js'));

let server, port, adminToken, userToken;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
  adminToken = 'test-admin-token';

  // 注册并登录用户
  await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'chef', email: 'chef@example.com', password: 'secret123' })
  });
  const login = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'chef', password: 'secret123' })
  });
  userToken = (await login.json()).data.token;
});

after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

async function createPlatformRecipe(data) {
  const res = await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify(data)
  });
  return (await res.json()).data;
}

// ---------- 平台菜谱 ----------
test('后台创建平台菜谱', async () => {
  const recipe = await createPlatformRecipe({
    title: '番茄炒蛋', category: '家常菜',
    ingredients: [{ name: '番茄', amount: '2个' }, { name: '鸡蛋', amount: '3个' }],
    steps: ['打蛋', '炒蛋', '加番茄炒']
  });
  assert.ok(recipe.id);
  assert.equal(recipe.source, 'platform');
  assert.equal(recipe.title, '番茄炒蛋');
});

test('后台创建需要管理令牌', async () => {
  const res = await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '未授权菜谱' })
  });
  assert.equal(res.status, 403);
  const { ok } = await res.json();
  assert.equal(ok, false);
});

test('平台菜谱出现在菜谱列表', async () => {
  await createPlatformRecipe({ title: '宫保鸡丁', category: '川菜' });
  await createPlatformRecipe({ title: '清炒时蔬', category: '素食' });

  const res = await fetch(`${BASE()}/api/recipes?source=platform`);
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.ok(data.length >= 3);
  assert.ok(data.some(r => r.title === '宫保鸡丁'));
  assert.ok(data.some(r => r.title === '清炒时蔬'));
});

// ---------- 菜谱详情 ----------
test('可查看菜谱详情', async () => {
  const created = await createPlatformRecipe({
    title: '红烧肉', category: '家常菜',
    ingredients: [{ name: '五花肉', amount: '500g' }],
    steps: ['切块', '煎炒', '炖煮']
  });

  const res = await fetch(`${BASE()}/api/recipes/${created.id}`);
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.title, '红烧肉');
  assert.ok(data.ingredients.length > 0);
  assert.ok(data.steps.length > 0);
});

test('不存在的菜谱返回 404', async () => {
  const res = await fetch(`${BASE()}/api/recipes/r_not_exist`);
  assert.equal(res.status, 404);
});

// ---------- 搜索与筛选 ----------
test('搜索匹配菜谱名称', async () => {
  const res = await fetch(`${BASE()}/api/recipes?keyword=番茄`);
  const { data } = await res.json();
  assert.ok(data.some(r => r.title === '番茄炒蛋'));
});

test('搜索匹配食材', async () => {
  const res = await fetch(`${BASE()}/api/recipes?keyword=鸡蛋`);
  const { data } = await res.json();
  assert.ok(data.some(r => r.title === '番茄炒蛋'));
});

test('按分类筛选', async () => {
  const res = await fetch(`${BASE()}/api/recipes?category=川菜`);
  const { data } = await res.json();
  assert.ok(data.length > 0);
  assert.ok(data.every(r => r.category === '川菜'));
});

test('分类列表返回所有分类', async () => {
  const res = await fetch(`${BASE()}/api/recipes/categories`);
  const { data } = await res.json();
  assert.ok(data.includes('全部'));
  assert.ok(data.includes('家常菜'));
  assert.ok(data.includes('川菜'));
});

// ---------- 用户自建菜谱 ----------
test('登录用户可创建自建菜谱', async () => {
  const res = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({
      title: '我的拿手菜', category: '家常菜',
      ingredients: [{ name: '秘密食材', amount: '适量' }],
      steps: ['准备', '烹饪', '出锅']
    })
  });
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.source, 'user');
  assert.equal(data.title, '我的拿手菜');
  assert.ok(data.ownerId);
});

test('未登录无法创建自建菜谱', async () => {
  const res = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '未登录菜谱' })
  });
  assert.equal(res.status, 401);
});

test('用户菜谱不出现在平台菜谱列表', async () => {
  const res = await fetch(`${BASE()}/api/recipes?source=platform`);
  const { data } = await res.json();
  assert.ok(!data.some(r => r.title === '我的拿手菜'));
});

test('未登录看不到他人用户菜谱', async () => {
  const res = await fetch(`${BASE()}/api/recipes`);
  const { data } = await res.json();
  assert.ok(!data.some(r => r.title === '我的拿手菜'));
});

test('登录用户可看到自己的用户菜谱', async () => {
  const res = await fetch(`${BASE()}/api/recipes`, {
    headers: { Authorization: `Bearer ${userToken}` }
  });
  const { data } = await res.json();
  assert.ok(data.some(r => r.title === '我的拿手菜'));
});

// ---------- 编辑 / 删除自建菜谱 ----------
test('用户可编辑自己的菜谱', async () => {
  const create = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: '可编辑菜谱', category: '汤' })
  });
  const { data: created } = await create.json();

  const res = await fetch(`${BASE()}/api/recipes/${created.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: '编辑后的菜谱' })
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.title, '编辑后的菜谱');
});

test('未登录不能编辑菜谱', async () => {
  const create = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: '不可编辑', category: '汤' })
  });
  const { data: created } = await create.json();

  const res = await fetch(`${BASE()}/api/recipes/${created.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '试图越权' })
  });
  assert.equal(res.status, 401);
});

test('用户不能通过请求体伪造管理权限编辑平台菜谱', async () => {
  // 创建平台菜谱
  const platform = await createPlatformRecipe({ title: '受保护菜谱', category: '家常菜' });

  // 尝试用伪造 __admin 编辑
  const res = await fetch(`${BASE()}/api/recipes/${platform.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: '被篡改', __admin: true })
  });
  assert.equal(res.status, 403, '普通用户不能编辑平台菜谱');
  const { ok } = await res.json();
  assert.equal(ok, false);

  // 验证未被篡改
  const check = await fetch(`${BASE()}/api/recipes/${platform.id}`);
  assert.equal((await check.json()).data.title, '受保护菜谱');
});

test('用户可删除自己的菜谱', async () => {
  const create = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: '待删除菜谱', category: '家常菜' })
  });
  const { data: created } = await create.json();

  const res = await fetch(`${BASE()}/api/recipes/${created.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${userToken}` }
  });
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.deleted, true);

  // 验证已删除
  const check = await fetch(`${BASE()}/api/recipes/${created.id}`);
  assert.equal(check.status, 404);
});

// ---------- 后台修改反映到前台 ----------
test('后台删除平台菜谱后前台不再展示', async () => {
  const recipe = await createPlatformRecipe({ title: '将被删除', category: '家常菜' });

  await fetch(`${BASE()}/api/admin/recipes/${recipe.id}`, {
    method: 'DELETE',
    headers: { 'x-admin-token': adminToken }
  });

  const res = await fetch(`${BASE()}/api/recipes/${recipe.id}`);
  assert.equal(res.status, 404);
});
