// 阶段6 测试：实时同步（版本号增量 + SSE 推送）
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-test-'));
process.env.DATA_DIR = TEST_DATA;
process.env.MASTER_KEY = 'a'.repeat(64);
process.env.ADMIN_TOKEN = 'test-admin-token';

const { app, db, closeSSEClients } = await import(path.join(ROOT, 'server/index.js'));

// 兜底：30 秒后强制退出，避免 SSE 长连接挂住测试进程
setTimeout(() => { console.error('sync.test.js 超时强制退出'); process.exit(1); }, 30000).unref();

let server, port, adminToken, userToken;

before(async () => {
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  port = server.address().port;
  adminToken = 'test-admin-token';

  await fetch(`${BASE()}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'syncer', email: 'sync@example.com', password: 'secret123' })
  });
  const login = await fetch(`${BASE()}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'syncer', password: 'secret123' }) });
  userToken = (await login.json()).data.token;
});

after(() => {
  // 关闭所有 SSE 客户端，避免长连接挂住
  closeSSEClients();
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

const BASE = () => `http://127.0.0.1:${port}`;

// ---------- 版本号增量同步 ----------
test('初始同步返回当前版本号', async () => {
  const res = await fetch(`${BASE()}/api/sync?since=0`);
  const { data } = await res.json();
  assert.ok(data.version >= 0);
  assert.ok(Array.isArray(data.recipes));
  assert.ok(Array.isArray(data.favorites));
});

test('数据变更后版本号递增', async () => {
  const before = (await (await fetch(`${BASE()}/api/sync?since=0`)).json()).data.version;

  await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify({ title: '同步测试菜谱', category: '家常菜' })
  });

  const after = (await (await fetch(`${BASE()}/api/sync?since=0`)).json()).data.version;
  assert.ok(after > before, '数据变更后版本号应递增');
});

test('since 等于当前版本时标记无变更', async () => {
  const current = (await (await fetch(`${BASE()}/api/sync?since=0`)).json()).data.version;
  const res = await fetch(`${BASE()}/api/sync?since=${current}`);
  const { data } = await res.json();
  assert.equal(data.changed, false);
  assert.equal(data.version, current);
});

test('since 小于当前版本时返回变更', async () => {
  const current = (await (await fetch(`${BASE()}/api/sync?since=0`)).json()).data.version;
  const res = await fetch(`${BASE()}/api/sync?since=${current - 1}`);
  const { data } = await res.json();
  assert.equal(data.changed, true);
});

// ---------- SSE 实时推送 ----------
test('SSE 端点连接后推送 hello 与版本变更', async () => {
  const messages = [];
  let socket = null;

  // 使用 net 模块发原始 HTTP 请求（http.request 对 SSE 有缓冲）
  const net = await import('net');
  const host = '127.0.0.1';
  const port = Number(new URL(BASE()).port);

  const ssePromise = new Promise((resolve) => {
    socket = net.connect({ host, port }, () => {
      socket.write(`GET /api/events HTTP/1.1\r\nHost: ${host}:${port}\r\nAccept: text/event-stream\r\n\r\n`);
    });
    socket.setEncoding('utf8');
    socket.on('data', chunk => messages.push(chunk));
    socket.on('close', resolve);
    socket.on('error', resolve);
  });

  // 等待收到 hello（最多 3 秒）
  let gotHello = false;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (messages.join('').includes('"type":"hello"')) { gotHello = true; break; }
  }
  assert.ok(gotHello, '应先收到 hello');

  // 触发数据变更，应推送 sync
  await fetch(`${BASE()}/api/admin/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify({ title: 'SSE推送测试', category: '家常菜' })
  });

  // 等待 sync 推送（最多 3 秒）
  let gotSync = false;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 100));
    if (messages.join('').includes('"type":"sync"')) { gotSync = true; break; }
  }

  // 主动断开，清理 socket
  socket?.destroy();
  await ssePromise;

  assert.ok(gotSync, 'SSE 应推送 sync 事件');
});

test('收藏操作触发版本递增', async () => {
  // 自建菜谱，不依赖 SSE 测试
  const created = await fetch(`${BASE()}/api/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ title: '收藏递增测试', category: '家常菜' })
  });
  const { data: target } = await created.json();
  assert.ok(target.id, '应能创建菜谱');

  const before = (await (await fetch(`${BASE()}/api/sync?since=0`)).json()).data.version;
  await fetch(`${BASE()}/api/favorites/${target.id}`, { method: 'POST', headers: { Authorization: `Bearer ${userToken}` } });
  const after = (await (await fetch(`${BASE()}/api/sync?since=0`)).json()).data.version;
  assert.ok(after > before, '收藏应触发版本递增');
});
