// 数据层 —— 在加密存储之上管理 用户/菜谱/收藏 四类数据，维护全局同步版本号
import { randomBytes } from 'crypto';
import { SecureStore } from './store.js';

export function createDB(store) {
  // 确保加载的数据始终包含所有集合（兼容老版本缺少社交数组的迁移）
  function ensureCollections(d) {
    const base = {
      users: [], tokens: [], recipes: [], favorites: [],
      comments: [], likes: [], follows: [],
      version: 0, initialized: false
    };
    return { ...base, ...(d || {}) };
  }

  let data = ensureCollections(store.read());

  const db = {
    get data() { return data; },
    _load() { data = ensureCollections(store.read()); return data; },
    save() { store.write(data); },
    isEncrypted() { return true; },
    _bump() { data.version = (data.version || 0) + 1; },

    // ===================== 用户 =====================
    createUser({ username, email, password }) {
      const { salt, hash } = SecureStore.hashPassword(password);
      const user = {
        id: 'u_' + randomBytes(8).toString('hex'),
        username,
        email,
        avatar: '',
        passwordHash: hash,
        salt,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      data.users.push(user);
      this._bump();
      this.save();
      return this.publicUser(user);
    },

    findUserByUsername(username) {
      return data.users.find(u => u.username.toLowerCase() === String(username).toLowerCase()) || null;
    },

    findUserByEmail(email) {
      return data.users.find(u => u.email.toLowerCase() === String(email).toLowerCase()) || null;
    },

    findUserById(id) {
      return data.users.find(u => u.id === id) || null;
    },

    listUsers() {
      return data.users.map(u => ({ id: u.id, username: u.username, email: u.email, createdAt: u.createdAt }));
    },

    resetPassword(userId, newPassword) {
      const user = this.findUserById(userId);
      if (!user) return false;
      const { salt, hash } = SecureStore.hashPassword(newPassword);
      user.salt = salt;
      user.passwordHash = hash;
      user.updatedAt = new Date().toISOString();
      this._bump();
      this.save();
      return true;
    },

    updateUserAvatar(userId, avatar) {
      const user = this.findUserById(userId);
      if (!user) return null;
      user.avatar = avatar;
      user.updatedAt = new Date().toISOString();
      this._bump();
      this.save();
      return { id: user.id, username: user.username, email: user.email, avatar: user.avatar, createdAt: user.createdAt };
    },

    publicUser(u) {
      return { id: u.id, username: u.username, email: u.email, avatar: u.avatar || '', createdAt: u.createdAt };
    },

    // ===================== 会话令牌 =====================
    createToken(userId) {
      const token = randomBytes(24).toString('hex');
      data.tokens.push({
        token,
        userId,
        createdAt: Date.now(),
        expiresAt: Date.now() + 7 * 24 * 3600 * 1000
      });
      this.save();
      return token;
    },

    consumeToken(token) {
      if (!token) return null;
      const t = data.tokens.find(t => t.token === token);
      if (!t) return null;
      if (Date.now() > t.expiresAt) return null;
      return this.findUserById(t.userId);
    },

    deleteToken(token) {
      if (!token) return false;
      const before = data.tokens.length;
      data.tokens = data.tokens.filter(t => t.token !== token);
      if (data.tokens.length !== before) { this.save(); return true; }
      return false;
    },

    // ===================== 菜谱 =====================
    createRecipe({ title, category, description, ingredients, steps, image, tools, source, ownerId }) {
      const recipe = {
        id: (source === 'platform' ? 'r_pf_' : 'r_us_') + randomBytes(6).toString('hex'),
        title,
        category: category || '家常菜',
        description: description || '',
        ingredients: ingredients || [],
        steps: this.sanitizeSteps(steps),
        image: image || '',
        tools: this.sanitizeTools(tools),
        source: source || 'user',
        ownerId: ownerId || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      data.recipes.push(recipe);
      this._bump();
      this.save();
      return this.publicRecipe(recipe);
    },

    // 工具白名单 + 清理
    sanitizeTools(tools) {
      const ALLOWED = ['烤箱', '打粉器', '厨师机', '压面器', '压面机'];
      if (!Array.isArray(tools)) return [];
      return [...new Set(tools.filter(t => ALLOWED.includes(String(t).trim())))];
    },

    // 步骤清洗：支持字符串（兼容旧数据）或 { text, image } 对象；过滤空步骤
    sanitizeSteps(steps) {
      if (!Array.isArray(steps)) return [];
      return steps
        .map(s => {
          if (typeof s === 'string') {
            const text = s.trim();
            return text ? { text, image: '' } : null;
          }
          if (s && typeof s === 'object') {
            const text = String(s.text || '').trim();
            if (!text) return null;
            return { text, image: typeof s.image === 'string' ? s.image : '' };
          }
          return null;
        })
        .filter(Boolean);
    },

    publicRecipe(r) {
      const likeCount = data.likes.filter(l => l.recipeId === r.id).length;
      const favCount = data.favorites.filter(f => f.recipeId === r.id).length;
      return {
        id: r.id, title: r.title, category: r.category, description: r.description,
        ingredients: r.ingredients, steps: Array.isArray(r.steps) ? this.sanitizeSteps(r.steps) : [],
        image: r.image,
        tools: Array.isArray(r.tools) ? r.tools : [],
        source: r.source, ownerId: r.ownerId,
        likeCount, favCount,
        createdAt: r.createdAt, updatedAt: r.updatedAt
      };
    },

    findRecipe(id) {
      const r = data.recipes.find(x => x.id === id);
      return r ? this.publicRecipe(r) : null;
    },

    updateRecipe(id, patch) {
      const r = data.recipes.find(x => x.id === id);
      if (!r) return null;
      ['title', 'category', 'description', 'ingredients', 'image'].forEach(k => {
        if (patch[k] !== undefined) r[k] = patch[k];
      });
      if (patch.steps !== undefined) r.steps = this.sanitizeSteps(patch.steps);
      if (patch.tools !== undefined) r.tools = this.sanitizeTools(patch.tools);
      r.updatedAt = new Date().toISOString();
      this._bump();
      this.save();
      return this.publicRecipe(r);
    },

    deleteRecipe(id) {
      const before = data.recipes.length;
      data.recipes = data.recipes.filter(x => x.id !== id);
      // 同时清理该菜谱的收藏
      data.favorites = data.favorites.filter(f => f.recipeId !== id);
      if (data.recipes.length === before) return false;
      this._bump();
      this.save();
      return true;
    },

    listRecipes({ source, ownerId, keyword, category } = {}) {
      let list = [...data.recipes];
      if (source) list = list.filter(r => r.source === source);
      if (ownerId) list = list.filter(r => r.ownerId === ownerId);
      if (category && category !== '全部') list = list.filter(r => r.category === category);
      if (keyword && keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        list = list.filter(r =>
          r.title.toLowerCase().includes(kw) ||
          (r.description || '').toLowerCase().includes(kw) ||
          (r.ingredients || []).some(i => (i.name || '').toLowerCase().includes(kw))
        );
      }
      list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      return list.map(r => this.publicRecipe(r));
    },

    listCategories() {
      const set = new Set(['全部']);
      data.recipes.forEach(r => set.add(r.category));
      return [...set];
    },

    listPlatformRecipes() {
      return this.listRecipes({ source: 'platform' });
    },

    listHotRecipes(limit = 6) {
      // 热门：平台菜谱 + 有收藏的菜谱优先
      return [...data.recipes]
        .sort((a, b) => {
          const fa = data.favorites.filter(f => f.recipeId === a.id).length;
          const fb = data.favorites.filter(f => f.recipeId === b.id).length;
          return fb - fa;
        })
        .slice(0, limit)
        .map(r => this.publicRecipe(r));
    },

    // ===================== 收藏 =====================
    isFavorited(userId, recipeId) {
      return data.favorites.some(f => f.userId === userId && f.recipeId === recipeId);
    },

    addFavorite(userId, recipeId) {
      if (!data.recipes.some(r => r.id === recipeId)) return { ok: false, error: '菜谱不存在' };
      if (this.isFavorited(userId, recipeId)) return { ok: true, favorited: true, count: this.countFavorites(userId), duplicate: true };
      data.favorites.push({
        id: 'f_' + randomBytes(6).toString('hex'),
        userId,
        recipeId,
        createdAt: new Date().toISOString()
      });
      this._bump();
      this.save();
      return { ok: true, favorited: true, count: this.countFavorites(userId), duplicate: false };
    },

    removeFavorite(userId, recipeId) {
      if (!this.isFavorited(userId, recipeId)) return { ok: true, favorited: false, count: this.countFavorites(userId), changed: false };
      data.favorites = data.favorites.filter(f => !(f.userId === userId && f.recipeId === recipeId));
      this._bump();
      this.save();
      return { ok: true, favorited: false, count: this.countFavorites(userId), changed: true };
    },

    countFavorites(userId) {
      return data.favorites.filter(f => f.userId === userId).length;
    },

    listFavorites(userId) {
      return data.favorites
        .filter(f => f.userId === userId)
        .map(f => ({ recipeId: f.recipeId, favoritedAt: f.createdAt }))
        .map(f => ({
          recipeId: f.recipeId,
          favoritedAt: f.favoritedAt,
          recipe: this.findRecipe(f.recipeId)
        }))
        .filter(f => f.recipe);
    },

    // ===================== 评论 =====================
    addComment({ recipeId, userId, content, parentId = null }) {
      if (!data.recipes.some(r => r.id === recipeId)) return { ok: false, error: '菜谱不存在' };
      if (!content || !content.trim()) return { ok: false, error: '评论内容不能为空' };
      const comment = {
        id: 'c_' + randomBytes(6).toString('hex'),
        recipeId,
        userId,
        username: this.findUserById(userId)?.username || '用户',
        content: content.trim(),
        parentId,
        createdAt: new Date().toISOString()
      };
      data.comments.push(comment);
      this._bump();
      this.save();
      return { ok: true, comment: this.publicComment(comment) };
    },

    publicComment(c) {
      return {
        id: c.id, recipeId: c.recipeId, userId: c.userId, username: c.username,
        content: c.content, parentId: c.parentId, createdAt: c.createdAt
      };
    },

    listComments(recipeId) {
      return data.comments
        .filter(c => c.recipeId === recipeId)
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        .map(c => this.publicComment(c));
    },

    // ===================== 点赞 =====================
    addLike(userId, recipeId) {
      if (!data.recipes.some(r => r.id === recipeId)) return { ok: false, error: '菜谱不存在' };
      if (this.isLiked(userId, recipeId)) return { ok: true, liked: true, count: this.countLikes(recipeId), duplicate: true };
      data.likes.push({ id: 'l_' + randomBytes(6).toString('hex'), userId, recipeId, createdAt: new Date().toISOString() });
      this._bump();
      this.save();
      return { ok: true, liked: true, count: this.countLikes(recipeId), duplicate: false };
    },

    removeLike(userId, recipeId) {
      const before = data.likes.length;
      data.likes = data.likes.filter(l => !(l.userId === userId && l.recipeId === recipeId));
      if (data.likes.length === before) return { ok: true, liked: false, count: this.countLikes(recipeId), changed: false };
      this._bump();
      this.save();
      return { ok: true, liked: false, count: this.countLikes(recipeId), changed: true };
    },

    isLiked(userId, recipeId) {
      return data.likes.some(l => l.userId === userId && l.recipeId === recipeId);
    },

    countLikes(recipeId) {
      return data.likes.filter(l => l.recipeId === recipeId).length;
    },

    listLikes(recipeId) {
      return data.likes.filter(l => l.recipeId === recipeId).map(l => ({ userId: l.userId, likedAt: l.createdAt }));
    },

    // ===================== 关注 =====================
    follow(followerId, followeeId) {
      if (followerId === followeeId) return { ok: false, error: '不能关注自己' };
      if (!this.findUserById(followeeId)) return { ok: false, error: '用户不存在' };
      if (this.isFollowing(followerId, followeeId)) return { ok: true, following: true, duplicate: true };
      data.follows.push({ id: 'fl_' + randomBytes(6).toString('hex'), followerId, followeeId, createdAt: new Date().toISOString() });
      this._bump();
      this.save();
      return { ok: true, following: true, duplicate: false };
    },

    unfollow(followerId, followeeId) {
      const before = data.follows.length;
      data.follows = data.follows.filter(f => !(f.followerId === followerId && f.followeeId === followeeId));
      if (data.follows.length === before) return { ok: true, following: false, changed: false };
      this._bump();
      this.save();
      return { ok: true, following: false, changed: true };
    },

    isFollowing(followerId, followeeId) {
      return data.follows.some(f => f.followerId === followerId && f.followeeId === followeeId);
    },

    listFollowing(followerId) {
      return data.follows.filter(f => f.followerId === followerId).map(f => f.followeeId);
    },

    listFollowers(followeeId) {
      return data.follows.filter(f => f.followeeId === followeeId).map(f => f.followerId);
    },

    // ===================== 动态 Feed =====================
    getFeed(userId, limit = 20) {
      // 关注用户的动态：自建菜谱 + 评论 + 点赞
      const following = this.listFollowing(userId);
      const feed = [];
      // 关注用户的自建菜谱
      for (const r of data.recipes) {
        if (r.source === 'user' && following.includes(r.ownerId)) {
          feed.push({ type: 'recipe', recipe: this.publicRecipe(r), createdAt: r.createdAt });
        }
      }
      // 关注用户的评论
      for (const c of data.comments) {
        if (following.includes(c.userId)) {
          const recipe = this.findRecipe(c.recipeId);
          if (recipe) feed.push({ type: 'comment', comment: this.publicComment(c), recipe: { id: recipe.id, title: recipe.title }, createdAt: c.createdAt });
        }
      }
      // 关注用户的点赞
      for (const l of data.likes) {
        if (following.includes(l.userId)) {
          const recipe = this.findRecipe(l.recipeId);
          if (recipe) feed.push({ type: 'like', userId: l.userId, recipe: { id: recipe.id, title: recipe.title }, createdAt: l.createdAt });
        }
      }
      feed.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      return feed.slice(0, limit);
    },

    // ===================== 同步 =====================
    currentVersion() { return data.version || 0; },

    syncChanges(sinceVersion) {
      const since = Number(sinceVersion) || 0;
      const v = data.version || 0;
      if (since >= v) {
        return {
          version: v,
          users: this.listUsers(),
          recipes: this.listRecipes(),
          favorites: data.favorites.map(f => ({ userId: f.userId, recipeId: f.recipeId, favoritedAt: f.createdAt })),
          changed: false
        };
      }
      // 增量返回：菜谱 + 收藏（用户列表也全量，量小）
      return {
        version: v,
        users: this.listUsers(),
        recipes: this.listRecipes(),
        favorites: data.favorites.map(f => ({ userId: f.userId, recipeId: f.recipeId, favoritedAt: f.createdAt })),
        since: since,
        changed: true
      };
    },

    // ===================== 初始化 =====================
    setInitialized(v) { data.initialized = v; this.save(); },
    isInitialized() { return data.initialized === true; }
  };

  return db;
}
