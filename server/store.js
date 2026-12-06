// 加密存储层 —— AES-256-GCM 加密落盘 + scrypt 密码哈希 + 自动备份/恢复
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import fs from 'fs';
import path from 'path';

const ENC_ALGO = 'aes-256-gcm';

/**
 * 加密存储层
 * - 数据以 JSON 形式保存（服务端加密）
 * - 使用 AES-256-GCM 加密，密钥由主密钥派生
 * - 自动生成每日备份，支持从备份恢复
 * - 支持可选的远程后端（remote）：配置后数据优先写远程（如 Supabase Storage），本地做兜底缓存
 */
export class SecureStore {
  constructor({ dataDir, masterKey, backupDir = null, remote = null }) {
    this.dataDir = dataDir;
    this.masterKey = masterKey; // Buffer 或 hex 字符串
    this.backupDir = backupDir || path.join(dataDir, 'backups');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    if (!fs.existsSync(this.backupDir)) fs.mkdirSync(this.backupDir, { recursive: true });
    this._key = Buffer.isBuffer(this.masterKey) ? this.masterKey : Buffer.from(this.masterKey, 'hex');
    if (this._key.length !== 32) {
      throw new Error('主密钥必须为 32 字节（64位hex）');
    }
    this._file = path.join(dataDir, 'db.json');
    this.remote = remote || null; // 远程后端（RemoteStore 实例），可空
    this._cache = null;           // 内存缓存（解密后的对象），避免重复读远程
  }

  // ---------- 远程数据初始同步 ----------
  // 若配置了远程后端，启动时尝试拉取远程加密数据到本地，保证本地有兜底
  async initRemote() {
    if (!this.remote) return;
    try {
      const remoteRaw = await this.remote.read();
      if (remoteRaw) {
        fs.writeFileSync(this._file, remoteRaw, 'utf8');
        console.log('[SecureStore] 已从远程同步数据到本地缓存');
      } else {
        console.log('[SecureStore] 远程无数据，首次启动（本地若有数据将上传）');
        if (fs.existsSync(this._file)) {
          await this.remote.write(fs.readFileSync(this._file, 'utf8'));
          console.log('[SecureStore] 已将本地数据上传到远程');
        }
      }
    } catch (e) {
      console.warn('[SecureStore] 远程同步失败，使用本地数据：', e.message);
    }
  }

  // ---------- 加密 / 解密 ----------
  _encrypt(text) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ENC_ALGO, this._key, iv);
    const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString('base64');
  }

  _decrypt(payload) {
    const buf = Buffer.from(payload, 'base64');
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = createDecipheriv(ENC_ALGO, this._key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  }

  // ---------- 读写（同步接口，db.js 无需改动） ----------
  read() {
    if (!fs.existsSync(this._file)) return null;
    const raw = fs.readFileSync(this._file, 'utf8');
    try {
      return JSON.parse(this._decrypt(raw));
    } catch (e) {
      throw new Error('数据文件解密失败（密钥不匹配或文件损坏）：' + e.message);
    }
  }

  write(data) {
    const text = JSON.stringify(data);
    const enc = this._encrypt(text);
    // 本地兜底缓存（始终写，保证可恢复）
    if (fs.existsSync(this._file)) {
      this._backup();
    }
    fs.writeFileSync(this._file, enc, 'utf8');
    // 远程持久化（异步，不阻塞主流程；失败仅告警）
    if (this.remote) {
      this.remote.write(enc).catch(err => {
        console.warn('[SecureStore] 远程写入失败：', err.message);
      });
    }
  }

  _backup() {
    const date = new Date().toISOString().slice(0, 10);
    const bfile = path.join(this.backupDir, `db-${date}.json`);
    try {
      fs.copyFileSync(this._file, bfile);
    } catch (e) {
      // 备份失败不阻断主流程
      console.warn('[SecureStore] 备份失败：', e.message);
    }
  }

  // ---------- 恢复 ----------
  listBackups() {
    if (!fs.existsSync(this.backupDir)) return [];
    return fs.readdirSync(this.backupDir).filter(f => f.endsWith('.json')).sort().reverse();
  }

  restoreFromBackup(filename) {
    const bfile = path.join(this.backupDir, filename);
    if (!fs.existsSync(bfile)) throw new Error('备份文件不存在：' + filename);
    const raw = fs.readFileSync(bfile, 'utf8');
    const data = JSON.parse(this._decrypt(raw));
    fs.copyFileSync(bfile, this._file);
    return data;
  }

  // ---------- 静态密码哈希 ----------
  static hashPassword(password, salt) {
    const s = salt || randomBytes(16).toString('hex');
    const hash = scryptSync(password, s, 64).toString('hex');
    return { salt: s, hash };
  }

  static verifyPassword(password, salt, expectedHash) {
    const { hash } = SecureStore.hashPassword(password, salt);
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(expectedHash, 'hex');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
