// 厨房工具功能测试：白名单过滤 + API 保存读取 + 前端资源
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tools-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));
const { createDB } = await import(path.join(ROOT, 'server/db.js'));
const { SecureStore } = await import(path.join(ROOT, 'server/store.js'));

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

// ---------- 数据层白名单 ----------
test('数据层只保留白名单内的工具', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'db-tools-'));
  try {
    const store = new SecureStore({ dataDir: tmp, masterKey: 'c'.repeat(64) });
    const db = createDB(store);
    // 合法 + 非法工具混合
    const r = db.createRecipe({
      title: '测试', category: '家常菜',
      ingredients: [{ name: '面粉', amount: '200', unit: 'g' }],
      steps: ['和面'],
      tools: ['烤箱', '微波炉', '打粉器', '外星工具'],
      source: 'user', ownerId: 'u_x'
    });
    assert.deepEqual(r.tools, ['烤箱', '打粉器'], '应只保留白名单内的工具');
    // 去重
    const r2 = db.createRecipe({
      title: '测试2', category: '家常菜',
      ingredients: [{ name: '水', amount: '100', unit: 'ml' }],
      steps: ['搅拌'],
      tools: ['厨师机', '厨师机', '压面器'],
      source: 'user', ownerId: 'u_x'
    });
    assert.deepEqual(r2.tools, ['厨师机', '压面器'], '应去重并保留白名单');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------- API 保存读取 ----------
test('API 可保存并读取含工具的菜谱', async () => {
  const reg = await (await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'tooluser', email: 'tool@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;

  const create = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      title: '工具菜谱', category: '家常菜',
      ingredients: [{ name: '面粉', amount: '200', unit: 'g' }],
      steps: ['和面'],
      tools: ['烤箱', '压面机', '非法工具']
    })
  });
  const created = await create.json();
  assert.ok(created.data.id, '应创建成功');
  assert.deepEqual(created.data.tools, ['烤箱', '压面机'], '应保存白名单内的工具');

  // 读取校验
  const detail = await (await fetch(`${BASE()}/api/recipes/${created.data.id}`)).json();
  assert.deepEqual(detail.data.tools, ['烤箱', '压面机'], '读取应返回工具');
});

// ---------- 前端资源 ----------
test('前端包含工具迷你卡选择器与展示', async () => {
  const js = await (await fetch(`${BASE()}/js/app.js`)).text();
  assert.ok(js.includes('TOOLS_LIST'), '应有工具列表常量');
  assert.ok(js.includes('烤箱'), '应包含烤箱');
  assert.ok(js.includes('打粉器'), '应包含打粉器');
  assert.ok(js.includes('厨师机'), '应包含厨师机');
  assert.ok(js.includes('压面器'), '应包含压面器');
  assert.ok(js.includes('压面机'), '应包含压面机');
  assert.ok(js.includes('toolPicker'), '应有工具选择容器');
  assert.ok(js.includes('tool-pick'), '应有工具卡按钮');
  assert.ok(js.includes('toggleToolPick'), '应有点击切换函数');
  assert.ok(js.includes('collectTools'), '应有收集工具函数');
  assert.ok(js.includes('updateToolCount'), '应有选中计数函数');
  assert.ok(js.includes('tool-chip'), '应有工具标签展示');
  assert.ok(js.includes('toolSvg'), '应为工具生成自绘SVG图标');
  assert.ok(js.includes('toolIcon'), '应含SVG路径图标');
  assert.ok(js.includes('tool-ico'), '应有图标圆底结构');
  assert.ok(js.includes('tool-check'), '应有勾选徽标');
  // 不应再用原生多选下拉
  assert.ok(!js.includes('id="rcTools" multiple'), '不应再用原生多选下拉');

  const css = await (await fetch(`${BASE()}/css/style.css`)).text();
  assert.ok(css.includes('.tool-picker'), '应有工具选择器样式');
  assert.ok(css.includes('.tool-pick'), '应有工具卡按钮样式');
  assert.ok(css.includes('.tool-pick.active'), '应有选中态样式');
  assert.ok(css.includes('.tool-svg'), '应有SVG图标样式');
  assert.ok(css.includes('.tool-ico'), '应有图标圆底样式');
  assert.ok(css.includes('.tool-check'), '应有勾选徽标样式');
  assert.ok(css.includes('.tool-count'), '应有选中计数样式');
  assert.ok(css.includes('.tool-chip'), '应有工具标签样式');
});
