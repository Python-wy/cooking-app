// 远程存储后端 —— 用 Supabase Storage（文件桶）持久化加密的 db.json
// 通过 HTTP REST API 读写，不依赖第三方 SDK。
// 环境变量：
//   SUPABASE_URL    例如 https://xxxx.supabase.co
//   SUPABASE_KEY    anon key（或 service role，生产建议 service role）
//   SUPABASE_BUCKET 存储桶名，默认 db
//   SUPABASE_FILE   存储对象名，默认 db.json.enc
//
// 用法：
//   const remote = new RemoteStore({ url, key, bucket, file });
//   await remote.read()   -> string | null
//   await remote.write(text)  // 覆盖写
//   await remote.uploadImage(buffer, filename) -> { url }
//   await remote.listImages()  -> [filename]
//   await remote.deleteImage(filename)

export class RemoteStore {
  constructor({ url, key, bucket = 'db', file = 'db.json.enc' }) {
    if (!url || !key) throw new Error('缺少 SUPABASE_URL 或 SUPABASE_KEY');
    this.url = url.replace(/\/$/, '');
    this.key = key;
    this.bucket = bucket;
    this.file = file;
    this._headers = {
      apikey: this.key,
      Authorization: 'Bearer ' + this.key,
      'Content-Type': 'application/json'
    };
  }

  // ---------- 加密 JSON 文件读写 ----------
  async _ensureBucket() {
    // 尝试创建桶（幂等；若已存在则忽略错误）
    const res = await fetch(`${this.url}/storage/v1/bucket`, {
      method: 'POST', headers: this._headers,
      body: JSON.stringify({ name: this.bucket, public: false })
    });
    if (!res.ok && res.status !== 409 && res.status !== 400) {
      throw new Error('创建存储桶失败: ' + res.status + ' ' + (await res.text()).slice(0, 200));
    }
  }

  async read() {
    const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${this.file}`, {
      headers: { apikey: this.key, Authorization: 'Bearer ' + this.key }
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('读取远程数据失败: ' + res.status);
    return await res.text();
  }

  async write(text) {
    // 二进制直传覆盖写（Supabase Storage 用 PUT 覆盖已存在对象）
    const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${this.file}`, {
      method: 'PUT',
      headers: { apikey: this.key, Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/octet-stream' },
      body: new TextEncoder().encode(text)
    });
    if (!res.ok) {
      throw new Error('写入远程数据失败: ' + res.status + ' ' + (await res.text()).slice(0, 200));
    }
    return true;
  }

  // ---------- 图片（上传到桶，二进制直传） ----------
  async uploadImage(buffer, filename, mimeType = 'application/octet-stream') {
    const dest = filename;
    const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${dest}`, {
      method: 'PUT',
      headers: { apikey: this.key, Authorization: 'Bearer ' + this.key, 'Content-Type': mimeType },
      body: new Uint8Array(buffer)  // 二进制直传，最兼容
    });
    if (!res.ok) throw new Error('图片上传失败: ' + res.status + ' ' + (await res.text()).slice(0, 200));
    return `${this.url}/storage/v1/object/public/${this.bucket}/${dest}`;
  }

  async deleteImage(filename) {
    const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${filename}`, {
      method: 'DELETE', headers: this._headers
    });
    return res.ok || res.status === 404;
  }
}
