// 我的菜谱横向卡片 —— 数据聚合 + 前端资源测试
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'myrec-'));

let app, db, server, BASE;

before(async () => {
  process.env.DATA_DIR = TEST_DATA;
  process.env.MASTER_KEY = 'a'.repeat(64);
  process.env.ADMIN_TOKEN = 't';
  ({ app, db } = await import(path.join(ROOT, 'server/index.js')));
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

test('菜谱返回 likeCount/favCount 聚合', async () => {
  const reg = await (await fetch(`${BASE}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'agg', email: 'agg@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;
  const created = await (await fetch(`${BASE}/api/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ title: '聚合测试', category: '家常菜', ingredients: [], steps: [] })
  })).json();
  const id = created.data.id;
  let r = (await (await fetch(`${BASE}/api/recipes/${id}`, { headers: { Authorization: 'Bearer ' + token } })).json()).data;
  assert.equal(r.likeCount, 0);
  assert.equal(r.favCount, 0);
  // 收藏后 favCount=1
  await fetch(`${BASE}/api/favorites/${id}`, { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
  r = (await (await fetch(`${BASE}/api/recipes/${id}`, { headers: { Authorization: 'Bearer ' + token } })).json()).data;
  assert.equal(r.favCount, 1);
});

test('前端含我的菜谱横向卡片资源', async () => {
  const js = await (await fetch(`${BASE}/js/app.js`)).text();
  assert.ok(js.includes('my-recipes-grid'), '应有网格容器');
  assert.ok(js.includes('my-recipe-card'), '应有横向卡片');
  assert.ok(js.includes('my-thumb'), '应有缩略图');
  assert.ok(js.includes('my-act'), '应有操作按钮');
  assert.ok(js.includes('my-empty'), '应有空状态');

  const css = await (await fetch(`${BASE}/css/style.css`)).text();
  assert.ok(css.includes('.my-recipe-card'), '应有横向卡片样式');
  assert.ok(css.includes('.my-thumb'), '应有缩略图样式');
  assert.ok(css.includes('.my-actions'), '应有操作区样式');
  assert.ok(css.includes('.my-empty'), '应有空状态样式');
  assert.ok(css.includes('.my-tag'), '应有标签样式');
});

test('我的菜谱查询需带 token（前端 api 自动带）', async () => {
  const reg = await (await fetch(`${BASE}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'q', email: 'q@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;
  await fetch(`${BASE}/api/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ title: '私有', category: '家常菜', ingredients: [], steps: [] })
  });
  const withToken = (await (await fetch(`${BASE}/api/recipes?ownerId=${reg.data.user.id}`, { headers: { Authorization: 'Bearer ' + token } })).json()).data;
  assert.ok(withToken.some(r => r.title === '私有'), '带 token 应能查到自己的菜谱');
});
