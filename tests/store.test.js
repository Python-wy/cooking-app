// 阶段2 测试：加密存储层（AES-256-GCM + scrypt 密码哈希 + 备份恢复）
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { SecureStore } from '../server/store.js';

const KEY = 'b'.repeat(64); // 32 字节 hex

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-test-'));
  return { dir, store: new SecureStore({ dataDir: dir, masterKey: KEY }) };
}

test('数据写入后可原样读回', () => {
  const { dir, store } = tmpStore();
  try {
    const payload = { hello: '世界', count: 42, list: [1, 2, 3] };
    store.write(payload);
    const readBack = store.read();
    assert.deepStrictEqual(readBack, payload);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('落盘文件是密文，不泄露明文', () => {
  const { dir, store } = tmpStore();
  try {
    const secret = 'SECRET_EMAIL_xyz@example.com';
    store.write({ data: secret });
    const raw = fs.readFileSync(path.join(dir, 'db.json'), 'utf8');
    assert.ok(!raw.includes('SECRET_EMAIL'), '密文不应包含明文');
    assert.ok(!raw.includes('secret'), '密文不应包含明文');
    assert.ok(!raw.includes('{'), '密文不应包含 JSON 结构');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('错误主密钥无法解密数据', () => {
  const { dir, store } = tmpStore();
  try {
    store.write({ secret: 'top-secret' });
    // 用另一个密钥打开
    const wrong = new SecureStore({ dataDir: dir, masterKey: 'c'.repeat(64) });
    assert.throws(() => wrong.read(), /解密失败/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('主密钥长度错误抛出异常', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'key-test-'));
  try {
    assert.throws(() => new SecureStore({ dataDir: dir, masterKey: 'tooshort' }), /32 字节/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('自动生成备份文件', () => {
  const { dir, store } = tmpStore();
  try {
    store.write({ v: 1 });
    store.write({ v: 2 }); // 第二次写会备份第一版
    const backups = store.listBackups();
    assert.ok(backups.length >= 1, '应至少生成1个备份');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('可从备份恢复数据', () => {
  const { dir, store } = tmpStore();
  try {
    store.write({ version: 1, important: '关键数据' });
    const backups = store.listBackups().length;
    store.write({ version: 2, important: '被覆盖的数据' });
    // 恢复到最早的备份
    const files = store.listBackups();
    const restored = store.restoreFromBackup(files[files.length - 1]);
    assert.equal(restored.version, 1);
    assert.equal(restored.important, '关键数据');
    // 当前文件也恢复为 v1
    assert.equal(store.read().version, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('密码哈希：正确密码可验证，错误密码拒绝', () => {
  const { salt, hash } = SecureStore.hashPassword('my-password-123');
  assert.ok(SecureStore.verifyPassword('my-password-123', salt, hash), '正确密码应通过');
  assert.equal(SecureStore.verifyPassword('wrong-password', salt, hash), false, '错误密码应拒绝');
});

test('相同密码不同盐产生不同哈希（防彩虹表）', () => {
  const a = SecureStore.hashPassword('same-password');
  const b = SecureStore.hashPassword('same-password');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
});

test('定时安全比较：长度不符返回 false 而不抛异常', () => {
  const { salt, hash } = SecureStore.hashPassword('password');
  assert.equal(SecureStore.verifyPassword('password', salt, hash.slice(0, -2)), false);
});
