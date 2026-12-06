// V2-1 测试：营养分析 API 接口（端到端）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nutrition-api-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));

let server, port, adminToken, recipeId;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
  adminToken = 'test-admin-token';

  // 创建带营养食材的菜谱
  const rc = await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify({
      title: '营养测试菜', category: '家常菜',
      ingredients: [{ name: '番茄', amount: '2个' }, { name: '鸡蛋', amount: '3个' }, { name: '盐', amount: '适量' }]
    })
  });
  recipeId = (await rc.json()).data.id;
});

after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

test('营养分析接口返回合理数据', async () => {
  const res = await fetch(`${BASE()}/api/recipes/${recipeId}/nutrition`);
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.ok(data.kcal > 0, '热量应为正');
  assert.ok(data.protein > 0);
  assert.ok(data.fat > 0);
  assert.ok(data.carb > 0);
  assert.ok(!Number.isNaN(data.kcal));
  assert.ok(data.details.length >= 3);
  assert.equal(data.complete, true);
});

test('不存在的菜谱营养返回404', async () => {
  const res = await fetch(`${BASE()}/api/recipes/r_notexist/nutrition`);
  assert.equal(res.status, 404);
});

test('空食材菜谱营养返回全零', async () => {
  const rc = await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify({ title: '无食材菜', category: '家常菜', ingredients: [] })
  });
  const { data: created } = await rc.json();
  const res = await fetch(`${BASE()}/api/recipes/${created.id}/nutrition`);
  const { data } = await res.json();
  assert.equal(data.kcal, 0);
  assert.equal(data.complete, false);
});
