// 做菜App 后端服务入口
import express from 'express';
import path from 'path';
import fs from 'fs';
import { randomBytes } from 'crypto';
import { fileURLToPath } from 'url';
import { SecureStore } from './store.js';
import { createDB } from './db.js';
import { seedPlatformRecipes } from './seed.js';
import { calculateNutrition } from './nutrition.js';
import { recommend } from './recommend.js';
import { RemoteStore } from './remote.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
// Workers 环境标记：只在 Cloudflare 明确设置 WORKERS=1 时启用（避免本地测试误判）
const IS_WORKERS = process.env.WORKERS === '1';

// 主密钥：优先从环境变量读取；否则生成并持久化（开发用）
function getMasterKey() {
  if (process.env.MASTER_KEY) return Buffer.from(process.env.MASTER_KEY, 'hex');
  // Workers 环境：必须通过 MASTER_KEY 环境变量提供（无本地文件）
  if (IS_WORKERS) {
    throw new Error('Workers 环境必须设置 MASTER_KEY 环境变量');
  }
  const keyFile = path.join(DATA_DIR, '.masterkey');
  if (fs.existsSync(keyFile)) return Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  const key = randomBytes(32);
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(keyFile, key.toString('hex'), 'utf8');
  return key;
}

// 远程存储：配置了 SUPABASE_URL / SUPABASE_KEY 时启用（生产环境持久化数据+图片）
function getRemoteStore() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY;
  if (!url || !key) return null;
  return new RemoteStore({
    url,
    key,
    bucket: process.env.SUPABASE_BUCKET || 'cooking',
    file: process.env.SUPABASE_FILE || 'db.json.enc'
  });
}

const remote = getRemoteStore();
const store = new SecureStore({ dataDir: DATA_DIR, masterKey: getMasterKey(), remote });
const db = createDB(store);

// 首次启动时自动写入平台菜谱种子数据
seedPlatformRecipes(db);

const app = express();
app.use(express.json({ limit: '10mb' }));

// 本地上传目录（模块级，本地模式用；Workers 环境不用）
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(ROOT, 'public', 'uploads');

if (!IS_WORKERS) {
  app.use(express.static(path.join(ROOT, 'public')));
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  app.use('/uploads', express.static(UPLOAD_DIR));
}

// ============ 工具 ============
function auth(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return db.consumeToken(token);
}
function ok(res, data) { res.json({ ok: true, data }); }
function fail(res, status, error) { res.status(status).json({ ok: false, error }); }

// ============ 健康检查 ============
app.get('/api/health', (req, res) => {
  ok(res, { status: 'ok', version: db.currentVersion(), encrypted: true });
});

// ============ 认证 ============
app.post('/api/auth/register', (req, res) => {
  const { username, email, password } = req.body || {};
  if (!username || !email || !password) return fail(res, 400, '用户名、邮箱、密码均为必填');
  if (password.length < 6) return fail(res, 400, '密码长度至少6位');
  if (db.findUserByUsername(username)) return fail(res, 409, '用户名已被注册');
  if (db.findUserByEmail(email)) return fail(res, 409, '邮箱已被注册');
  const user = db.createUser({ username, email, password });
  const token = db.createToken(user.id);
  ok(res, { user, token });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return fail(res, 400, '用户名和密码必填');
  const user = db.findUserByUsername(username);
  if (!user || !SecureStore.verifyPassword(password, user.salt, user.passwordHash)) {
    return fail(res, 401, '用户名或密码错误');
  }
  const token = db.createToken(user.id);
  ok(res, { user: { id: user.id, username: user.username, email: user.email, avatar: user.avatar || '', createdAt: user.createdAt }, token });
});

app.post('/api/auth/forgot', (req, res) => {
  const { username, email, newPassword } = req.body || {};
  if (!username || !email || !newPassword) return fail(res, 400, '用户名、邮箱、新密码均为必填');
  if (newPassword.length < 6) return fail(res, 400, '新密码长度至少6位');
  const user = db.findUserByUsername(username);
  if (!user || user.email.toLowerCase() !== String(email).toLowerCase()) {
    return fail(res, 404, '账号与邮箱不匹配，无法找回');
  }
  db.resetPassword(user.id, newPassword);
  ok(res, { message: '密码已重置，请使用新密码登录' });
});

app.post('/api/auth/logout', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  db.deleteToken(token);
  ok(res, { message: '已退出登录' });
});

app.get('/api/auth/me', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '未登录');
  ok(res, { id: user.id, username: user.username, email: user.email, avatar: user.avatar || '', createdAt: user.createdAt });
});

// ============ 图片上传（菜谱图 / 头像） ============
// UPLOAD_DIR 已在第39行声明（支持 UPLOAD_DIR 环境变量，生产环境指向持久磁盘）
const MAX_UPLOAD = 2 * 1024 * 1024; // 2MB
const ALLOWED_EXT = { '.jpg': 'jpg', '.jpeg': 'jpg', '.png': 'png', '.webp': 'webp' };
const ALLOWED_TYPE = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/**
 * 原生解析 multipart/form-data，取出第一个文件字段
 * 返回 { buffer, filename }；不做第三方依赖
 */
function parseMultipart(body) {
  const b = Buffer.isBuffer(body) ? body : Buffer.from(body);
  // 定位第一个文件 part 的二进制内容（以 \r\n\r\n 分隔头与体）
  const parts = [];
  let start = 0;
  const CRLF2 = Buffer.from('\r\n\r\n');
  while (true) {
    const s = b.indexOf(CRLF2, start);
    if (s === -1) break;
    const headerEnd = s;
    // 找下一个 \r\n--boundary
    const nextBoundary = b.indexOf(Buffer.from('\r\n--'), headerEnd + 4);
    if (nextBoundary === -1) break;
    const partBody = b.subarray(headerEnd + 4, nextBoundary);
    const headerText = b.subarray(start, headerEnd).toString('utf8');
    parts.push({ headerText, body: partBody });
    start = nextBoundary + 2;
  }
  for (const p of parts) {
    const m = /content-disposition:.*?filename="([^"]*)"/i.exec(p.headerText);
    const type = /content-type:\s*([^\r\n;]+)/i.exec(p.headerText);
    if (!m || !m[1]) continue;
    const name = m[1];
    const ext = ALLOWED_EXT[path.extname(name).toLowerCase()] || null;
    const ctype = type ? type[1].trim().toLowerCase() : '';
    if (!ext && !ALLOWED_TYPE[ctype]) return { error: '仅支持 JPG / PNG / WebP 图片' };
    if (p.body.length > MAX_UPLOAD) return { error: '图片不能超过 2MB' };
    if (p.body.length === 0) return { error: '图片内容为空' };
    return { buffer: p.body, filename: name, ext: ext || ALLOWED_TYPE[ctype] };
  }
  return { error: '未找到文件' };
}

app.post('/api/upload', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');

  // 手动收集原始 body
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', async () => {
    try {
      const parsed = parseMultipart(Buffer.concat(chunks));
      if (parsed.error) return fail(res, 400, parsed.error);
      const safeName = parsed.filename.replace(/[^\w.\-]/g, '_');
      const dest = `${randomBytes(12).toString('hex')}-${safeName}`;

      // 配置了 Supabase：图片直接上传到 Supabase Storage，返回公共 URL（Vercel/无本地磁盘环境必需）
      if (remote) {
        const mime = parsed.ext ? ('image/' + parsed.ext) : 'application/octet-stream';
        const publicUrl = await remote.uploadImage(parsed.buffer, dest, mime);
        ok(res, { url: publicUrl, filename: safeName, size: parsed.buffer.length, remote: true });
        return;
      }

      // 本地模式：写入 public/uploads（本地开发）
      // Workers 环境无本地磁盘，此处不会执行（remote 为空时 Workers 不应启用）
      if (IS_WORKERS) {
        return fail(res, 500, '未配置远程存储，无法上传');
      }
      const full = path.join(UPLOAD_DIR, dest);
      fs.writeFileSync(full, parsed.buffer);
      ok(res, { url: '/uploads/' + dest, filename: safeName, size: parsed.buffer.length });
    } catch (e) {
      fail(res, 500, '上传失败：' + e.message);
    }
  });
  req.on('error', () => fail(res, 500, '上传失败'));
});

// 设置头像（需登录）
app.post('/api/users/me/avatar', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const { avatar } = req.body || {};
  if (!avatar || typeof avatar !== 'string') return fail(res, 400, '缺少头像地址');
  // 允许本地相对路径（/uploads/、/images/）或 Supabase 公共 URL
  const valid = /^\/(uploads|images)\//.test(avatar)
    || /^https:\/\/[^\s]+\.supabase\.co\//.test(avatar);
  if (!valid) return fail(res, 400, '头像地址无效');
  const u = db.updateUserAvatar(user.id, avatar);
  if (!u) return fail(res, 404, '用户不存在');
  ok(res, u);
});

// ============ 菜谱 ============
app.get('/api/recipes', (req, res) => {
  const { source, ownerId, keyword, category } = req.query;
  const user = auth(req);
  let list = db.listRecipes({ source, ownerId, keyword, category });
  // 未登录时看不到其他人的用户菜谱
  if (source !== 'platform') {
    list = list.filter(r => r.source === 'platform' || (user && r.ownerId === user.id));
  }
  ok(res, list);
});

app.get('/api/recipes/categories', (req, res) => {
  ok(res, db.listCategories());
});

app.get('/api/recipes/hot', (req, res) => {
  ok(res, db.listHotRecipes(6));
});

app.get('/api/recipes/:id', (req, res) => {
  const r = db.findRecipe(req.params.id);
  if (!r) return fail(res, 404, '菜谱不存在');
  ok(res, r);
});

// ============ 营养分析 ============
app.get('/api/recipes/:id/nutrition', (req, res) => {
  const r = db.findRecipe(req.params.id);
  if (!r) return fail(res, 404, '菜谱不存在');
  const nutrition = calculateNutrition(r.ingredients);
  ok(res, { recipeId: r.id, ...nutrition });
});

app.post('/api/recipes', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const { title, category, description, ingredients, steps, image, tools } = req.body || {};
  if (!title) return fail(res, 400, '菜谱标题必填');
  const r = db.createRecipe({ title, category, description, ingredients, steps, image, tools, source: 'user', ownerId: user.id });
  ok(res, r);
});

app.put('/api/recipes/:id', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const existing = db.findRecipe(req.params.id);
  if (!existing) return fail(res, 404, '菜谱不存在');
  // 只允许编辑自己的用户菜谱；平台菜谱走 /api/admin
  if (existing.source !== 'user' || existing.ownerId !== user.id) {
    return fail(res, 403, '只能编辑自己的菜谱');
  }
  const r = db.updateRecipe(req.params.id, req.body);
  ok(res, r);
});

app.delete('/api/recipes/:id', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const existing = db.findRecipe(req.params.id);
  if (!existing) return fail(res, 404, '菜谱不存在');
  if (existing.source !== 'user' || existing.ownerId !== user.id) {
    return fail(res, 403, '只能删除自己的菜谱');
  }
  db.deleteRecipe(req.params.id);
  ok(res, { deleted: true });
});

// ============ 收藏 ============
app.get('/api/favorites', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  ok(res, db.listFavorites(user.id));
});

app.post('/api/favorites/:recipeId', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const result = db.addFavorite(user.id, req.params.recipeId);
  if (!result.ok) return fail(res, 404, result.error);
  ok(res, result);
});

app.delete('/api/favorites/:recipeId', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const result = db.removeFavorite(user.id, req.params.recipeId);
  ok(res, result);
});

// ============ AI 推荐 ============
app.get('/api/recommend', async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 6, 20);
    const engine = req.query.engine === 'llm' ? 'llm' : 'local';
    const user = auth(req);
    const options = { limit };
    if (user) {
      options.userId = user.id;
      options.favorites = db.listFavorites(user.id);
    }
    const allRecipes = db.listRecipes(); // 平台 + 当前可见用户菜谱
    const result = await recommend(allRecipes, options, engine);
    ok(res, { engine: result.engine, recipes: result.recipes });
  } catch (e) {
    fail(res, 500, e.message);
  }
});

// ============ 社区社交 ============
// 评论
app.post('/api/recipes/:id/comments', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const result = db.addComment({ recipeId: req.params.id, userId: user.id, content: req.body?.content });
  if (!result.ok) return fail(res, 400, result.error);
  ok(res, result.comment);
});

app.get('/api/recipes/:id/comments', (req, res) => {
  ok(res, db.listComments(req.params.id));
});

// 回复评论
app.post('/api/comments/:id/replies', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const parent = db.data.comments.find(c => c.id === req.params.id);
  if (!parent) return fail(res, 404, '评论不存在');
  const result = db.addComment({ recipeId: parent.recipeId, userId: user.id, content: req.body?.content, parentId: parent.id });
  if (!result.ok) return fail(res, 400, result.error);
  ok(res, result.comment);
});

// 点赞
app.post('/api/recipes/:id/like', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const result = db.addLike(user.id, req.params.id);
  if (!result.ok) return fail(res, 404, result.error);
  ok(res, result);
});

app.delete('/api/recipes/:id/like', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  ok(res, db.removeLike(user.id, req.params.id));
});

app.get('/api/recipes/:id/likes', (req, res) => {
  ok(res, { count: db.countLikes(req.params.id), users: db.listLikes(req.params.id) });
});

// 关注
app.post('/api/users/:id/follow', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const result = db.follow(user.id, req.params.id);
  if (!result.ok) return fail(res, 400, result.error);
  ok(res, result);
});

app.delete('/api/users/:id/follow', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  ok(res, db.unfollow(user.id, req.params.id));
});

app.get('/api/users/:id/followers', (req, res) => {
  ok(res, db.listFollowers(req.params.id));
});

app.get('/api/users/:id/following', (req, res) => {
  ok(res, db.listFollowing(req.params.id));
});

// 动态 Feed
app.get('/api/feed', (req, res) => {
  const user = auth(req);
  if (!user) return fail(res, 401, '请先登录');
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  ok(res, db.getFeed(user.id, limit));
});

// ============ 同步（版本号增量） ============
app.get('/api/sync', (req, res) => {
  const since = req.query.since;
  ok(res, db.syncChanges(since));
});

// ============ SSE 实时推送 ============
const sseClients = new Set();
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  const client = { id: Date.now(), res, heartbeat: null };
  sseClients.add(client);
  res.write(`data: ${JSON.stringify({ type: 'hello', version: db.currentVersion() })}\n\n`);
  client.heartbeat = setInterval(() => {
    res.write(`: ping\n\n`);
  }, 15000);
  req.on('close', () => {
    clearInterval(client.heartbeat);
    sseClients.delete(client);
  });
});

function broadcastSync() {
  const version = db.currentVersion();
  const payload = `data: ${JSON.stringify({ type: 'sync', version })}\n\n`;
  sseClients.forEach(c => c.res.write(payload));
}
// 在每次写操作后广播
const origSave = db.save.bind(db);
db.save = (...args) => { origSave(...args); broadcastSync(); };

// 关闭所有 SSE 客户端（测试清理用）
function closeSSEClients() {
  sseClients.forEach(c => {
    clearInterval(c.heartbeat);
    try { c.res.end(); } catch (e) {}
  });
  sseClients.clear();
}
export { closeSSEClients };

// ============ 后台管理（最简，admin 令牌） ============
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'admin-123';
function requireAdmin(req, res, next) {
  const token = (req.headers['x-admin-token'] || '');
  if (token !== ADMIN_TOKEN) return fail(res, 403, '后台权限不足');
  next();
}
// 平台菜谱管理（后台）
app.get('/api/admin/recipes', requireAdmin, (req, res) => {
  ok(res, db.listRecipes({ source: 'platform' }));
});
app.post('/api/admin/recipes', requireAdmin, (req, res) => {
  const { title, category, description, ingredients, steps, image } = req.body || {};
  if (!title) return fail(res, 400, '菜谱标题必填');
  const r = db.createRecipe({ title, category, description, ingredients, steps, image, source: 'platform' });
  ok(res, r);
});
app.put('/api/admin/recipes/:id', requireAdmin, (req, res) => {
  const existing = db.findRecipe(req.params.id);
  if (!existing) return fail(res, 404, '菜谱不存在');
  const r = db.updateRecipe(req.params.id, req.body);
  ok(res, r);
});
app.delete('/api/admin/recipes/:id', requireAdmin, (req, res) => {
  db.deleteRecipe(req.params.id);
  ok(res, { deleted: true });
});
// 备份 / 恢复
app.get('/api/admin/backups', requireAdmin, (req, res) => {
  ok(res, store.listBackups());
});
app.post('/api/admin/restore', requireAdmin, (req, res) => {
  const { file } = req.body || {};
  if (!file) return fail(res, 400, '请指定备份文件');
  const data = store.restoreFromBackup(file);
  // 重新加载数据
  db._load();
  ok(res, { restored: true, version: db.currentVersion() });
});

// ============ 启动 ============
const PORT = process.env.PORT || 3000;
let server = null;
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  // 先同步远程数据（若有），再启动监听
  store.initRemote().then(() => {
    server = app.listen(PORT, () => {
      console.log(`做菜App 后端已启动: http://localhost:${PORT}`);
      console.log(`数据目录: ${DATA_DIR}`);
      console.log(`当前数据版本: ${db.currentVersion()}`);
      console.log(`远程存储: ${remote ? '已启用 (Supabase)' : '未启用 (本地文件)'}`);
    });
  }).catch(err => {
    console.error('启动失败：远程存储初始化出错', err);
    process.exit(1);
  });
}

export { app, server, db, store, remote };
