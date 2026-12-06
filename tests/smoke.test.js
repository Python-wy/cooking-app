// 阶段1 测试：服务骨架可启动 + 健康检查
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// 使用独立的临时数据目录 + 固定主密钥
const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cook-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64); // 32字节 hex

// 动态导入，确保环境变量先设置
const { app, db, store } = await import(path.join(ROOT, 'server/index.js'));

let server;

before(async () => {
  server = app.listen(0); // 随机端口
  await new Promise(r => server.once('listening', r));
  global.__testServer = server;
});

after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

test('健康检查返回 ok', async () => {
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.data.status, 'ok');
  assert.equal(body.data.encrypted, true);
});

test('未登录访问收藏返回 401', async () => {
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/favorites`);
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.ok, false);
});

test('数据存储为加密（文件非明文 JSON）', async () => {
  // 触发一次写操作
  db.createUser({ username: 'smoke1', email: 'smoke1@test.com', password: '123456' });
  const file = path.join(TEST_DATA, 'db.json');
  assert.ok(fs.existsSync(file));
  const raw = fs.readFileSync(file, 'utf8');
  // 密文应为 base64，不包含明文 JSON 结构
  assert.ok(!raw.includes('smoke1@test.com'), '数据文件不应包含明文邮箱');
});
