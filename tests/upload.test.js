// 图片上传接口测试：菜谱图 + 用户头像
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app } = await import(path.join(ROOT, 'server/index.js'));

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

// 构造一个最小合法 PNG（1x1）
function makePng() {
  // 1x1 透明 PNG
  return Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfffff3f0002fe02fea75e9f1d0000000049454e44ae426082', 'hex');
}

test('未登录上传返回 401', async () => {
  const res = await fetch(`${BASE()}/api/upload`, { method: 'POST' });
  assert.equal(res.status, 401);
});

test('上传图片返回 URL 且可访问', async () => {
  // 注册用户
  const reg = await (await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'up1', email: 'up1@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;

  const png = makePng();
  const boundary = '----testboundary123';
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="dish.png"\r\nContent-Type: image/png\r\n\r\n`),
    png,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  const res = await fetch(`${BASE()}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Authorization: `Bearer ${token}` },
    body
  });
  const json = await res.json();
  assert.ok(json.ok, '应上传成功');
  assert.match(json.data.url, /^\/uploads\/.+\.png$/, '应返回 uploads URL');
  // 图片可访问
  const img = await fetch(`${BASE()}${json.data.url}`);
  assert.equal(img.status, 200, '上传的图片应可访问');
});

test('上传非图片被拒绝', async () => {
  const reg = await (await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'up2', email: 'up2@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;

  const boundary = '----badboundary';
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="evil.exe"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    Buffer.from('MZ...'),
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  const res = await fetch(`${BASE()}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Authorization: `Bearer ${token}` },
    body
  });
  assert.equal(res.status, 400, '应拒绝非图片');
});

test('设置头像并持久化到用户', async () => {
  const reg = await (await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'up3', email: 'up3@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;

  // 先上传头像图片
  const png = makePng();
  const boundary = '----avatarboundary';
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="avatar.png"\r\nContent-Type: image/png\r\n\r\n`),
    png,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
  const up = await (await fetch(`${BASE()}/api/upload`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Authorization: `Bearer ${token}` },
    body
  })).json();
  assert.ok(up.ok, '头像应上传成功');

  // 设置头像
  const set = await fetch(`${BASE()}/api/users/me/avatar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ avatar: up.data.url })
  });
  const setJson = await set.json();
  assert.ok(setJson.ok, '应能设置头像');
  assert.equal(setJson.data.avatar, up.data.url, '头像地址应保存');

  // /api/auth/me 应返回 avatar
  const me = await (await fetch(`${BASE()}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).json();
  assert.equal(me.data.avatar, up.data.url, 'me 应返回头像');
});
