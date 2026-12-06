// 食材表格测试：三列(食材/数量/单位) + 合并行(制作部分介绍)
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ing-table-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));
const { calculateNutrition } = await import(path.join(ROOT, 'server/nutrition.js'));

let server, port;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
});
after(() => {
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

// ---------- 前端资源 ----------
test('前端 JS 包含食材表格函数', async () => {
  const js = await (await fetch(`${BASE()}/js/app.js`)).text();
  assert.ok(js.includes('initIngTable'), '应有食材表格初始化');
  assert.ok(js.includes('addIngRow'), '应有添加行函数');
  assert.ok(js.includes('toggleMerged'), '应有合并切换函数');
  assert.ok(js.includes('removeIngRow'), '应有删除行函数');
  assert.ok(js.includes('collectIngredients'), '应有收集食材函数');
  assert.ok(js.includes('ing-table'), '应使用表格类名');
  assert.ok(js.includes('merged'), '应支持合并行');
});

test('食材表格用事件委托而非内联闭包变量访问（修复添加行清空输入）', async () => {
  const js = await (await fetch(`${BASE()}/js/app.js`)).text();
  // 关键：不得再用 oninput 内联访问闭包内 ingRows（会导致输入丢失）
  assert.ok(!js.includes('oninput="ingRows['), '不应有内联 oninput 访问闭包 ingRows');
  // 应有事件委托：通过 data-i/data-f 在容器上监听 input 同步回 ingRows
  assert.ok(js.includes("addEventListener('input'"), '应有 input 事件委托');
  assert.ok(js.includes('data-f='), '应使用 data-f 定位字段');
  assert.ok(js.includes('data-i='), '应使用 data-i 定位行');
  assert.ok(js.includes('ingRows[i][f] = t.value'), '应通过委托同步回模型');
});

test('前端 CSS 包含食材表格样式', async () => {
  const css = await (await fetch(`${BASE()}/css/style.css`)).text();
  assert.ok(css.includes('.ing-table'), '应有食材表格样式');
  assert.ok(css.includes('.ing-table tr.merged'), '应有合并行样式');
  assert.ok(css.includes('.ing-check'), '应有合并勾选样式');
});

// ---------- 营养跳过合并行 ----------
test('营养计算跳过合并行', () => {
  // 合并行(merged:true) 不参与营养估算
  const ingredients = [
    { name: '番茄', amount: '200', unit: 'g' },
    { merged: true, text: '腌制' },
    { name: '鸡蛋', amount: '2', unit: '个' }
  ];
  const result = calculateNutrition(ingredients);
  assert.equal(result.totalCount, 2, '营养只统计非合并行(2个真实食材)');
  assert.equal(result.knownCount, 2, '营养只统计非合并行');
  assert.ok(result.kcal > 0, '应估算出热量');
  assert.ok(!Number.isNaN(result.kcal), '热量不为NaN');
});

// ---------- API 保存含合并行的菜谱 ----------
test('API 可保存并读取含合并行的菜谱', async () => {
  // 注册用户
  const reg = await (await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'ingt', email: 'ingt@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;

  // 创建含合并行的菜谱
  const create = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      title: '表格菜谱',
      category: '家常菜',
      ingredients: [
        { name: '番茄', amount: '200', unit: 'g' },
        { merged: true, text: '调味' },
        { name: '鸡蛋', amount: '2', unit: '个' }
      ],
      steps: ['打蛋', '炒熟']
    })
  });
  const created = await create.json();
  assert.ok(created.data.id, '应创建成功');

  // 读取并校验
  const detail = await (await fetch(`${BASE()}/api/recipes/${created.data.id}`)).json();
  assert.ok(detail.data, '应能读取');
  const ings = detail.data.ingredients;
  assert.equal(ings.length, 3, '应含3行');
  assert.ok(ings.some(i => i.merged), '应含合并行');
  const merged = ings.find(i => i.merged);
  assert.equal(merged.text, '调味', '合并行应有说明文字');
  const normal = ings.filter(i => !i.merged);
  assert.equal(normal[0].name, '番茄', '普通行食材名正确');
  assert.equal(normal[0].unit, 'g', '普通行单位正确');
});

// ---------- 营养API跳过合并行 ----------
test('营养 API 跳过合并行返回非空', async () => {
  // 用种子平台菜谱测营养接口
  const recipes = await (await fetch(`${BASE()}/api/recipes?source=platform`)).json();
  const target = recipes.data[0];
  const nut = await (await fetch(`${BASE()}/api/recipes/${target.id}/nutrition`)).json();
  assert.ok(nut.data, '应返回营养');
  assert.ok(!Number.isNaN(nut.data.kcal), '热量不为NaN');
});

// ---------- 老数据迁移 ----------
test('加载老版数据文件时自动补齐社交集合（迁移）', async () => {
  const { createDB } = await import(path.join(ROOT, 'server/db.js'));
  const { SecureStore } = await import(path.join(ROOT, 'server/store.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-'));
  try {
    const store = new SecureStore({ dataDir: tmp, masterKey: 'b'.repeat(64) });
    // 模拟老版本数据（只有 V1 字段）
    store.write({ users: [], tokens: [], recipes: [], favorites: [], version: 1, initialized: true });
    const db = createDB(store);
    assert.ok(Array.isArray(db.data.comments), '应补齐 comments');
    assert.ok(Array.isArray(db.data.likes), '应补齐 likes');
    assert.ok(Array.isArray(db.data.follows), '应补齐 follows');
    // 调用社交方法不报错
    assert.deepEqual(db.listFollowing('u_x'), [], '迁移后可正常查询关注列表');
    assert.deepEqual(db.listFollowers('u_x'), [], '迁移后可正常查询粉丝列表');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
