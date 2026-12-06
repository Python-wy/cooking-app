// 阶段3 测试：账号系统（注册 / 登录 / 找回 / 令牌）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);

const { app, db } = await import(path.join(ROOT, 'server/index.js'));

let server, port;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
});
after(() => {
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

// ---------- 注册 ----------
test('成功注册新用户', async () => {
  const res = await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', email: 'alice@example.com', password: 'secret123' })
  });
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.user.username, 'alice');
  assert.equal(data.user.email, 'alice@example.com');
  assert.ok(data.user.id, '应返回用户ID');
  assert.ok(!data.user.passwordHash, '不应泄露密码哈希');
  assert.ok(data.token, '注册后应返回令牌');
});

test('重复用户名被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', email: 'other@example.com', password: 'secret123' })
  });
  assert.equal(res.status, 409);
  const { ok, error } = await res.json();
  assert.equal(ok, false);
  assert.match(error, /用户名已被注册/);
});

test('重复邮箱被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice2', email: 'alice@example.com', password: 'secret123' })
  });
  assert.equal(res.status, 409);
  const { error } = await res.json();
  assert.match(error, /邮箱已被注册/);
});

test('缺少字段被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'bob' })
  });
  assert.equal(res.status, 400);
  const { ok } = await res.json();
  assert.equal(ok, false);
});

test('密码太短被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'bob', email: 'bob@example.com', password: '123' })
  });
  assert.equal(res.status, 400);
  const { error } = await res.json();
  assert.match(error, /至少6位/);
});

// ---------- 登录 ----------
test('正确凭证可登录', async () => {
  const res = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'secret123' })
  });
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.user.username, 'alice');
  assert.ok(data.token);
});

test('错误密码被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'wrong-password' })
  });
  assert.equal(res.status, 401);
  const { error } = await res.json();
  assert.match(error, /用户名或密码错误/);
});

test('不存在的用户被拒绝', async () => {
  const res = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'nonexistent', password: 'whatever' })
  });
  assert.equal(res.status, 401);
});

// ---------- 令牌 ----------
test('用令牌访问 /me 获取用户信息', async () => {
  const login = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'secret123' })
  });
  const { data: { token } } = await login.json();

  const res = await fetch(`${BASE()}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(res.status, 200);
  const { ok, data } = await res.json();
  assert.equal(ok, true);
  assert.equal(data.username, 'alice');
});

test('无效令牌访问 /me 返回 401', async () => {
  const res = await fetch(`${BASE()}/api/auth/me`, {
    headers: { Authorization: 'Bearer invalid-token' }
  });
  assert.equal(res.status, 401);
});

// ---------- 找回密码 ----------
test('正确凭证可找回密码', async () => {
  const res = await fetch(`${BASE()}/api/auth/forgot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', email: 'alice@example.com', newPassword: 'newpass456' })
  });
  assert.equal(res.status, 200);
  const { ok } = await res.json();
  assert.equal(ok, true);

  // 用新密码登录
  const login = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'newpass456' })
  });
  assert.equal(login.status, 200, '新密码应能登录');
});

test('旧密码找回后失效', async () => {
  const res = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'secret123' })
  });
  assert.equal(res.status, 401, '旧密码应已失效');
});

test('用户名与邮箱不匹配时无法找回', async () => {
  const res = await fetch(`${BASE()}/api/auth/forgot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', email: 'wrong@example.com', newPassword: 'hack123' })
  });
  assert.equal(res.status, 404);
  const { error } = await res.json();
  assert.match(error, /不匹配/);
});

// ---------- 退出登录 ----------
test('退出登录后令牌失效', async () => {
  const login = await fetch(`${BASE()}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'newpass456' })
  });
  const { data: { token } } = await login.json();

  await fetch(`${BASE()}/api/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });

  const res = await fetch(`${BASE()}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(res.status, 401, '退出后令牌应失效');
});
