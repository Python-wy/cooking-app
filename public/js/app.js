// 厨之宝 前端逻辑 —— SPA + API + 实时同步
(function () {
  'use strict';

  // ============ 状态 ============
  const state = {
    token: localStorage.getItem('cook_token') || '',
    user: null,
    recipes: [],
    categories: ['全部'],
    favorites: [],
    currentCategory: '全部',
    keyword: '',
    page: 'home',
    syncVersion: 0,
    sse: null,
    sseConnected: false
  };

  // ============ 工具 ============
  // 可能用到的厨房工具（用户可选）—— 每个工具配专属自绘 SVG 图标（语义精准，不依赖 FontAwesome 是否有该字形）
  const TOOLS_LIST = [
    { name: '烤箱',   icon: 'oven' },
    { name: '打粉器', icon: 'sifter' },
    { name: '厨师机', icon: 'standmixer' },
    { name: '压面器', icon: 'roller' },
    { name: '压面机', icon: 'press' }
  ];

  // 自绘 SVG 图标（线性，24 视窗）
  const TOOL_ICONS = {
    oven: '<path d="M4 4h16v16H4z"/><path d="M4 9h16"/><path d="M7 13v3M11 13v3"/><path d="M17 6.5h.01M17 13a2 2 0 0 1 0 4 2 2 0 0 1 0-4z"/>',
    sifter: '<path d="M4 5h16"/><path d="M5 5l1.5 12h11L19 5"/><path d="M9 9l1 1M13 9l1 1M11 12l1 1M8 17v2M16 17v2"/>',
    standmixer: '<path d="M5 21h14"/><path d="M7 21V8a3 3 0 0 1 3-3h4"/><path d="M10 5l4-2"/><path d="M14 3v5h-4V8"/><path d="M8 12h8v5a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z"/>',
    roller: '<rect x="3" y="7" width="18" height="6" rx="3"/><path d="M7 7V5h10v2"/><path d="M5 13v6M19 13v6M9 13v6M15 13v6"/>',
    press: '<path d="M3 4h18v6H3z"/><path d="M6 10v4h12v-4"/><path d="M8 14v5h8v-5"/><path d="M11 4v6M13 4v6"/>'
  };

  // 根据工具名取 SVG 图标
  function toolIcon(name) {
    const t = TOOLS_LIST.find(x => x.name === name);
    return t ? TOOL_ICONS[t.icon] || '' : '';
  }
  // 生成工具图标 SVG 字符串（供 HTML 内联）
  function toolSvg(name, cls = '') {
    return `<svg class="tool-svg ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${toolIcon(name)}</svg>`;
  }

  const $ = sel => document.querySelector(sel);
  const view = () => $('#view');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg, type = '') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast ' + type;
    setTimeout(() => t.className = 'toast hidden', 2200);
  }

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
    const res = await fetch(path, { ...opts, headers });
    const body = await res.json().catch(() => ({}));
    if (!body.ok) {
      const err = new Error(body.error || '请求失败');
      err.status = res.status;
      throw err;
    }
    return body.data;
  }

  function setTitle(t) {
    // 新布局 header 为搜索栏，标题改到浏览器标签
    document.title = t + ' - 厨之宝';
  }
  function showBack(cb) {
    // 在 view 顶部插入/移除返回条
    const v = $('#view');
    let bar = v.querySelector('.back-bar');
    if (!cb) { bar?.remove(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'back-bar';
      v.prepend(bar);
    }
    bar.innerHTML = `<button class="btn btn-sm btn-ghost" id="backBtn"><i class="fas fa-arrow-left"></i> 返回</button>`;
    bar.querySelector('#backBtn').onclick = cb;
  }

  // ============ 登录态 ============
  function isLoggedIn() { return !!state.token && !!state.user; }
  async function loadMe() {
    if (!state.token) return;
    try {
      state.user = await api('/api/auth/me');
    } catch (e) {
      if (e.status === 401) {
        state.token = '';
        state.user = null;
        localStorage.removeItem('cook_token');
      }
    }
  }
  function requireLogin() {
    if (isLoggedIn()) return true;
    openAuthModal('login');
    toast('请先登录', 'error');
    return false;
  }

  // ============ 数据加载 ============
  async function loadRecipes() {
    const params = new URLSearchParams();
    if (state.currentCategory && state.currentCategory !== '全部') params.set('category', state.currentCategory);
    if (state.keyword) params.set('keyword', state.keyword);
    if (isLoggedIn()) params.set('_auth', '1');
    const qs = params.toString();
    state.recipes = await api('/api/recipes' + (qs ? '?' + qs : ''));
    return state.recipes;
  }
  async function loadCategories() {
    state.categories = await api('/api/recipes/categories');
  }
  async function loadFavorites() {
    if (!isLoggedIn()) { state.favorites = []; return []; }
    try { state.favorites = await api('/api/favorites'); }
    catch (e) { state.favorites = []; }
    return state.favorites;
  }

  // ============ 渲染：首页 ============
  async function renderHome() {
    setTitle('厨之宝');
    showBack(null);

    // 并行加载：热门菜谱 + AI 推荐
    const [hot, recommendRes] = await Promise.all([
      api('/api/recipes/hot'),
      (async () => {
        try {
          const headers = isLoggedIn() ? { Authorization: 'Bearer ' + state.token } : {};
          const res = await fetch('/api/recommend?limit=6', { headers });
          return await res.json();
        } catch (e) { return { data: { recipes: [] } }; }
      })()
    ]);
    const recommended = (recommendRes.data?.recipes || []);

    view().innerHTML = `
      <!-- 焦点横幅 -->
      <div class="hero-banner">
        <div>
          <div class="hero-title">今日食谱</div>
          <div class="hero-sub">为你的每一天，用心做一顿好饭</div>
        </div>
        <div class="hero-badge"><i class="fas fa-fire"></i> 心动早餐</div>
      </div>

      <!-- 分类 Tab -->
      <div class="cat-tabs" id="homeCats">
        <button class="cat-tab active">推荐</button>
        <button class="cat-tab">热门</button>
        <button class="cat-tab">减脂</button>
        <button class="cat-tab">家常</button>
        <button class="cat-tab">汤羹</button>
        <button class="cat-tab">素食</button>
      </div>

      <!-- 为你推荐 -->
      <div class="section-head">
        <span class="section-title">为你推荐</span>
        <span class="section-link" onclick="go('menu')">查看全部 <i class="fas fa-chevron-right"></i></span>
      </div>
      <div class="feed-grid" id="recGrid">
        ${recommended.length ? recommended.map(recipeCard).join('') : ''}
      </div>

      <!-- 热门菜谱 -->
      <div class="section-head">
        <span class="section-title">热门菜谱</span>
        <span class="section-link" onclick="go('menu')">更多 <i class="fas fa-chevron-right"></i></span>
      </div>
      <div class="feed-grid" id="hotGrid">
        ${hot.length ? hot.map(recipeCard).join('') : emptyState('fa-utensils', '暂无菜谱，去后台添加吧')}
      </div>
    `;
    bindRecipeCards('#hotGrid');
    if (recommended.length) bindRecipeCards('#recGrid');
    bindHomeCats();
  }

  // 首页分类 Tab 切换（简单过滤到菜单页）
  function bindHomeCats() {
    document.querySelectorAll('#homeCats .cat-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('#homeCats .cat-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        const label = tab.textContent.trim();
        const map = { '热门': '', '减脂': '素食', '家常': '家常菜', '汤羹': '汤羹', '素食': '素食' };
        if (map[label] !== undefined) {
          state.currentCategory = map[label] || '全部';
          state.keyword = '';
          go('menu');
        }
      });
    });
  }

  // ============ 渲染：菜单 ============
  async function renderMenu() {
    setTitle('菜单');
    showBack(null);
    await loadCategories();
    const list = await loadRecipes();
    view().innerHTML = `
      <div class="searchbar">
        <input id="searchInput" placeholder="搜索菜谱或食材..." value="${esc(state.keyword)}">
        <button class="btn" onclick="doSearch()"><i class="fas fa-search"></i></button>
      </div>
      <div class="chips" id="catChips">
        ${state.categories.map(c => `<button class="chip ${c === state.currentCategory ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      <div class="feed-grid" id="menuGrid">
        ${list.length ? list.map(recipeCard).join('') : emptyState('fa-search', '没有找到匹配的菜谱')}
      </div>
    `;
    bindRecipeCards('#menuGrid');
    $('#searchInput').addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });
    document.querySelectorAll('#catChips .chip').forEach(chip => {
      chip.addEventListener('click', () => {
        state.currentCategory = chip.dataset.cat;
        state.keyword = '';
        renderMenu();
      });
    });
  }

  function doSearch() {
    state.keyword = $('#searchInput')?.value || '';
    renderMenu();
  }

  // ============ 渲染：收藏 ============
  async function renderFavorites() {
    setTitle('收藏');
    showBack(null);
    if (!requireLogin()) return;
    await loadFavorites();
    const items = state.favorites;
    view().innerHTML = `
      <div class="section-head">
        <span class="section-title">我的收藏</span>
        <span class="section-link"><i class="fas fa-star"></i> ${items.length} 道</span>
      </div>
      <div class="feed-grid" id="favoritesGrid">
        ${items.length ? items.map(f => recipeCard(f.recipe, true)).join('') : emptyState('fa-star', '还没有收藏，去菜单里找找喜欢的菜吧')}
      </div>
    `;
    bindRecipeCards('#favoritesGrid');
  }

  // ============ 渲染：我的 ============
  async function renderProfile() {
    setTitle('我的');
    showBack(null);
    await loadMe();
    const user = state.user;
    let html = '';
    if (user) {
      html = `
        <div class="profile-head">
          <div class="avatar avatar-lg" id="profileAvatar">${user.avatar ? '<img src="' + esc(user.avatar) + '" alt="头像">' : '<i class="fas fa-utensils"></i>'}</div>
          <h2>${esc(user.username)}</h2>
          <p>${esc(user.email)}</p>
          <label class="btn btn-ghost btn-sm avatar-upload"><i class="fas fa-camera"></i> 更换头像<input type="file" accept="image/png,image/jpeg,image/webp" style="display:none;" onchange="onAvatarPick(this)"></label>
        </div>
        <div class="card">
          <h3 class="card-title">我的菜谱</h3>
          <button class="btn btn-block" style="margin-bottom:10px;" onclick="openRecipeEdit()"><i class="fas fa-plus"></i> 新建我的菜谱</button>
          <div id="myRecipes"></div>
        </div>
        <div class="section-head">
          <span class="section-title">关注动态</span>
          <span class="section-link"><i class="fas fa-rss"></i></span>
        </div>
        <div class="card" id="feedBox"><p style="font-size:13px;color:var(--text-muted);">加载中...</p></div>
        <div class="card">
          <button class="btn btn-block btn-danger" onclick="logout()"><i class="fas fa-sign-out-alt"></i> 退出登录</button>
        </div>
      `;
    } else {
      html = `
        <div class="profile-head">
          <div class="avatar"><i class="fas fa-user"></i></div>
          <h2>未登录</h2>
          <p>登录后可收藏、创建自己的菜谱</p>
        </div>
        <div class="card">
          <button class="btn btn-block" style="margin-bottom:10px;" onclick="openAuthModal('login')"><i class="fas fa-sign-in-alt"></i> 登录</button>
          <button class="btn btn-block btn-ghost" onclick="openAuthModal('register')"><i class="fas fa-user-plus"></i> 注册新账号</button>
        </div>
      `;
    }
    view().innerHTML = html;
    if (user) { loadMyRecipes(); loadFeedBox(); }
  }

  async function loadFeedBox() {
    const box = $('#feedBox');
    if (!box) return;
    const feed = await loadFeed();
    if (!feed.length) {
      box.innerHTML = '<p style="font-size:13px;color:var(--text-muted);text-align:center;padding:10px;">关注其他用户后，这里会显示他们的动态</p>';
      return;
    }
    const icon = { recipe: 'fa-utensils', comment: 'fa-comment', like: 'fa-heart' };
    box.innerHTML = feed.map(item => `
      <div class="feed-item">
        <div class="f-icon"><i class="fas ${icon[item.type] || 'fa-bell'}"></i></div>
        <div class="f-body">
          ${item.type === 'recipe' ? `<b>${esc(item.recipe.title)}</b> 更新了菜谱` : ''}
          ${item.type === 'comment' ? `评论了 <b>${esc(item.recipe.title)}</b>：${esc(item.comment.content)}` : ''}
          ${item.type === 'like' ? `点赞了 <b>${esc(item.recipe.title)}</b>` : ''}
          <div class="f-time">${esc((item.createdAt || '').slice(0, 16).replace('T', ' '))}</div>
        </div>
      </div>
    `).join('');
  }

  async function loadMyRecipes() {
    const mine = await api('/api/recipes?ownerId=' + state.user.id);
    const wrap = $('#myRecipes');
    if (!wrap) return;
    if (!mine.length) {
      wrap.innerHTML = '<div class="my-empty"><span class="my-empty-ico"><i class="fas fa-utensils"></i></span><p>还没有自建菜谱，点上方"新建我的菜谱"开始创作</p></div>';
      return;
    }
    wrap.innerHTML = '<div class="my-recipes-grid">' + mine.map(r => `
      <div class="my-recipe-card" data-id="${esc(r.id)}">
        <div class="my-thumb" onclick="openDetail('${esc(r.id)}')">
          ${r.image ? '<img src="' + esc(r.image) + '" alt="' + esc(r.title) + '">' : '<span class="my-thumb-ph"><i class="fas fa-utensils"></i></span>'}
        </div>
        <div class="my-info">
          <h4 onclick="openDetail('${esc(r.id)}')">${esc(r.title)}</h4>
          <div class="my-tags">
            <span class="my-tag cat">${esc(r.category)}</span>
            ${(r.tools || []).length ? r.tools.slice(0,2).map(t => `<span class="my-tag tool">${toolSvg(t)} ${esc(t)}</span>`).join('') : ''}
          </div>
          <div class="my-meta">
            <span><i class="fas fa-clock"></i> ${esc((r.updatedAt || '').slice(0,10))}</span>
            <span><i class="fas fa-heart"></i> ${r.likeCount ?? 0}</span>
          </div>
          <div class="my-actions">
            <button class="my-act" onclick="openDetail('${esc(r.id)}')" title="查看"><i class="fas fa-eye"></i> 查看</button>
            <button class="my-act" onclick="openRecipeEdit('${esc(r.id)}')" title="编辑"><i class="fas fa-edit"></i> 编辑</button>
            <button class="my-act danger" onclick="deleteRecipe('${esc(r.id)}')" title="删除"><i class="fas fa-trash"></i> 删除</button>
          </div>
        </div>
      </div>
    `).join('') + '</div>';
  }

  // ============ 菜谱卡片 ============
  function recipeCard(r, isFav = false) {
    const faved = isFav || state.favorites.some(f => f.recipeId === r.id);
    const img = r.image
      ? '<img src="' + esc(r.image) + '" alt="' + esc(r.title) + '">'
      : '<span class="ph">' + emojiFor(r.title) + '</span>';
    return `
      <div class="recipe-card" data-id="${esc(r.id)}">
        <div class="recipe-img">
          ${img}
          <span class="tag">${r.source === 'platform' ? '精选' : '我的'}</span>
        </div>
        <div class="recipe-body">
          <h3>${esc(r.title)}</h3>
          ${(r.tools && r.tools.length) ? `<div class="recipe-tools">${r.tools.slice(0,2).map(t => `<span class="tool-chip mini">${toolSvg(t)} ${esc(t)}</span>`).join('')}${r.tools.length > 2 ? `<span class="tool-chip mini">+${r.tools.length - 2}</span>` : ''}</div>` : ''}
          <div class="recipe-meta">
            <span class="cat">${esc(r.category)}</span>
            <button class="fav-btn ${faved ? 'faved' : ''}" onclick="toggleFav('${esc(r.id)}', event)" aria-label="收藏">
              <i class="fa${faved ? 's' : ''} fa-star"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function emojiFor(title) {
    const map = { '番茄': '🍅', '蛋': '🥚', '鸡': '🍗', '肉': '🥩', '鱼': '🐟', '菜': '🥬', '汤': '🍲', '饭': '🍚', '面': '🍜' };
    for (const k in map) if ((title || '').includes(k)) return map[k];
    return '🍽️';
  }

  function bindRecipeCards(selector) {
    document.querySelectorAll(selector + ' .recipe-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('.fav-btn')) return;
        openDetail(card.dataset.id);
      });
    });
  }

  // ============ 详情 ============
  async function openDetail(id) {
    const r = await api('/api/recipes/' + id);
    setTitle(r.title);
    showBack(() => render(state.page));
    const faved = state.favorites.some(f => f.recipeId === r.id);
    const likeCount = await api(`/api/recipes/${id}/likes`).catch(() => ({ count: 0 }));
    const heroImg = r.image
      ? '<img src="' + esc(r.image) + '" alt="' + esc(r.title) + '" style="width:100%;height:100%;object-fit:cover;">'
      : '<span class="ph">' + emojiFor(r.title) + '</span>';
    view().innerHTML = `
      <div class="detail-hero">
        <div class="recipe-img">${heroImg}</div>
      </div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h2 style="font-family:var(--serif, 'Playfair Display');font-size:22px;">${esc(r.title)}</h2>
          <button class="fav-btn ${faved ? 'faved' : ''}" onclick="toggleFav('${esc(r.id)}', event)" aria-label="收藏">
            <i class="fa${faved ? 's' : ''} fa-star"></i>
          </button>
        </div>
        <p style="color:var(--text-muted);font-size:13px;margin-top:6px;"><i class="fas fa-tag"></i> ${esc(r.category)} · ${r.source === 'platform' ? '平台菜谱' : '我的菜谱'}</p>
        ${r.description ? `<p style="margin-top:10px;font-size:14px;line-height:1.7;">${esc(r.description)}</p>` : ''}
        <div class="social-row">
          <button class="like-btn ${likeCount.count > 0 ? 'liked' : ''}" id="likeBtn" onclick="toggleLike('${esc(r.id)}')">
            <i class="fa${likeCount.count > 0 ? 's' : 'r'} fa-heart"></i> ${likeCount.count}
          </button>
          <button class="share-btn" onclick="shareRecipe({id:'${esc(r.id)}', title:'${esc(r.title)}'})">
            <i class="fas fa-share-nodes"></i> 分享
          </button>
        </div>
      </div>

      <div class="section-head"><span class="section-title">可能用到的工具</span><span class="section-link">${(r.tools || []).length} 件</span></div>
      <div class="card">
        ${(r.tools && r.tools.length)
          ? `<div class="tool-chips">${r.tools.map(t => `<span class="tool-chip">${toolSvg(t)} ${esc(t)}</span>`).join('')}</div>`
          : `<p class="empty-hint">未标注工具</p>`}
      </div>

      <div class="section-head"><span class="section-title">营养估算</span><span class="section-link"><i class="fas fa-leaf"></i></span></div>
      <div class="card"><div id="nutritionBox"><p style="font-size:13px;color:var(--text-muted);">加载中...</p></div></div>

      <div class="section-head"><span class="section-title">食材</span><span class="section-link">${r.ingredients.length} 种</span></div>
      <div class="card">
        <ul class="ing-list">
          ${r.ingredients.length ? r.ingredients.map(i => `<li><span>${esc(i.name || '')}</span><span style="color:var(--text-muted)">${esc(i.amount || '')}</span></li>`).join('') : '<li>无食材记录</li>'}
        </ul>
      </div>
      <div class="section-head"><span class="section-title">做法步骤</span><span class="section-link">${r.steps.length} 步</span></div>
      <div class="card">
        <ol class="step-list">
          ${r.steps.length ? r.steps.map(s => `<li>
            <div class="step-item">
            ${s.image ? `<div class="step-img" onclick="openLightbox('${esc(s.image)}')" title="点击放大"><img src="${esc(s.image)}" alt="步骤图" loading="lazy"></div>` : ''}
            <span class="step-text">${esc(s.text || s)}</span>
            </div>
          </li>`).join('') : '<li>无步骤记录</li>'}
        </ol>
      </div>

      <div class="section-head"><span class="section-title">评论</span><span class="section-link"><i class="fas fa-comments"></i></span></div>
      <div class="card"><div id="commentBox"><p style="font-size:13px;color:var(--text-muted);">加载中...</p></div></div>

      ${r.source === 'user' && r.ownerId === state.user?.id ? `
        <div style="display:flex;gap:10px;margin-top:16px;">
          <button class="btn btn-block btn-ghost" onclick="openRecipeEdit('${esc(r.id)}')"><i class="fas fa-edit"></i> 编辑</button>
          <button class="btn btn-block btn-danger" onclick="deleteRecipe('${esc(r.id)}')"><i class="fas fa-trash"></i> 删除</button>
        </div>
      ` : ''}
    `;
    loadNutrition(id);
    loadComments(id);
  }

  // ============ 收藏 ============
  async function toggleFav(id, e) {
    e?.stopPropagation();
    if (!requireLogin()) return;
    try {
      if (state.favorites.some(f => f.recipeId === id)) {
        await api('/api/favorites/' + id, { method: 'DELETE' });
        state.favorites = state.favorites.filter(f => f.recipeId !== id);
        toast('已取消收藏');
      } else {
        await api('/api/favorites/' + id, { method: 'POST' });
        state.favorites = (await api('/api/favorites'));
        toast('已收藏');
      }
      // 刷新当前页
      render(state.page);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // ============ 认证模态 ============
  function openAuthModal(mode) {
    const m = $('#modal');
    const isLogin = mode === 'login';
    m.innerHTML = `
      <div class="modal-box" style="position:relative;">
        <button class="modal-close" onclick="closeModal()">×</button>
        <h2>${isLogin ? '登录' : '注册'}</h2>
        <p class="sub">${isLogin ? '欢迎回来' : '创建新账号'}</p>
        ${!isLogin ? `
          <div class="field"><label>用户名</label><input id="regUser" placeholder="请输入用户名"></div>
          <div class="field"><label>邮箱</label><input id="regEmail" type="email" placeholder="请输入邮箱"></div>
        ` : `
          <div class="field"><label>用户名</label><input id="loginUser" placeholder="请输入用户名"></div>
        `}
        <div class="field"><label>密码</label><input id="passInput" type="password" placeholder="${isLogin ? '请输入密码' : '至少6位'}" ${!isLogin ? 'autocomplete="new-password"' : ''}></div>
        <div class="modal-actions">
          <button class="btn" onclick="${isLogin ? 'doLogin()' : 'doRegister()'}">${isLogin ? '登录' : '注册'}</button>
        </div>
        ${isLogin ? `
          <p style="text-align:center;margin-top:14px;font-size:13px;">
            <a href="javascript:void(0)" style="color:var(--primary);" onclick="openForgot()">忘记密码？</a>
            <span style="color:var(--text-muted)"> | </span>
            <a href="javascript:void(0)" style="color:var(--primary);" onclick="openAuthModal('register')">注册账号</a>
          </p>
        ` : `
          <p style="text-align:center;margin-top:14px;font-size:13px;">
            <a href="javascript:void(0)" style="color:var(--primary);" onclick="openAuthModal('login')">已有账号？去登录</a>
          </p>
        `}
      </div>
    `;
    m.classList.remove('hidden');
  }

  async function doLogin() {
    try {
      const data = await api('/api/auth/login', {
        method: 'POST', body: JSON.stringify({
          username: $('#loginUser').value.trim(),
          password: $('#passInput').value
        })
      });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('cook_token', data.token);
      closeModal();
      toast('登录成功', 'success');
      await loadFavorites();
      render(state.page);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function doRegister() {
    try {
      const data = await api('/api/auth/register', {
        method: 'POST', body: JSON.stringify({
          username: $('#regUser').value.trim(),
          email: $('#regEmail').value.trim(),
          password: $('#passInput').value
        })
      });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem('cook_token', data.token);
      closeModal();
      toast('注册成功', 'success');
      await loadFavorites();
      render(state.page);
    } catch (e) { toast(e.message, 'error'); }
  }

  function openForgot() {
    const m = $('#modal');
    m.innerHTML = `
      <div class="modal-box" style="position:relative;">
        <button class="modal-close" onclick="closeModal()">×</button>
        <h2>找回账号 / 密码</h2>
        <p class="sub">输入注册时使用的用户名和邮箱，设置新密码</p>
        <div class="field"><label>用户名</label><input id="fgUser" placeholder="注册时的用户名"></div>
        <div class="field"><label>邮箱</label><input id="fgEmail" type="email" placeholder="注册时的邮箱"></div>
        <div class="field"><label>新密码</label><input id="fgPass" type="password" placeholder="至少6位"></div>
        <div class="modal-actions">
          <button class="btn" onclick="doForgot()">重置密码</button>
        </div>
      </div>
    `;
  }

  async function doForgot() {
    try {
      await api('/api/auth/forgot', {
        method: 'POST', body: JSON.stringify({
          username: $('#fgUser').value.trim(),
          email: $('#fgEmail').value.trim(),
          newPassword: $('#fgPass').value
        })
      });
      toast('密码已重置，请登录', 'success');
      openAuthModal('login');
    } catch (e) { toast(e.message, 'error'); }
  }

  function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }

  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) {}
    state.token = '';
    state.user = null;
    state.favorites = [];
    localStorage.removeItem('cook_token');
    toast('已退出登录');
    render('profile');
  }

  // ============ 自建菜谱编辑 ============
  // ============ 食材表格 ============
  let ingRows = []; // 当前表格行：{name, amount, unit, merged, text}
  let stepRows = []; // 当前步骤行：{text, image}

  // ============ 步骤编辑器（每步可附图片） ============
  function initStepEditor(steps) {
    stepRows = (steps || []).map(s => {
      if (typeof s === 'string') return { text: s, image: '' };
      return { text: s.text || '', image: s.image || '' };
    });
    if (!stepRows.length) stepRows = [{ text: '', image: '' }];
    renderStepEditor();
  }

  function renderStepEditor() {
    const box = $('#stepEditor');
    if (!box) return;
    box.innerHTML = stepRows.map((s, i) => `
      <div class="step-row" data-i="${i}">
        <div class="step-row-head">
          <span class="step-num">${i + 1}</span>
          <span class="step-row-actions">
            <label class="step-img-btn"><i class="fas fa-image"></i> ${s.image ? '更换图' : '加图'}<input type="file" accept="image/png,image/jpeg,image/webp" data-i="${i}" onchange="onStepImgPick(this)"></label>
            <button type="button" class="icon-btn" onclick="removeStep(${i})" aria-label="删除步骤"><i class="fas fa-trash"></i></button>
          </span>
        </div>
        ${s.image ? `<div class="step-preview"><img src="${esc(s.image)}" alt="步骤预览"><button type="button" class="step-preview-del" onclick="clearStepImg(${i})"><i class="fas fa-times"></i></button></div>` : ''}
        <textarea class="step-text-input" placeholder="这一步怎么做？" data-i="${i}" data-f="text" rows="2">${esc(s.text)}</textarea>
      </div>
    `).join('');
    bindStepEditor();
  }

  function bindStepEditor() {
    const box = $('#stepEditor');
    if (!box) return;
    box.oninput = (e) => {
      const t = e.target;
      if (t.dataset && t.dataset.i !== undefined && t.dataset.f) {
        const i = Number(t.dataset.i);
        if (!Number.isNaN(i) && stepRows[i]) stepRows[i][t.dataset.f] = t.value;
      }
    };
  }

  function addStep() {
    stepRows.push({ text: '', image: '' });
    renderStepEditor();
  }

  function removeStep(i) {
    stepRows.splice(i, 1);
    if (!stepRows.length) stepRows = [{ text: '', image: '' }];
    renderStepEditor();
  }

  function clearStepImg(i) {
    if (stepRows[i]) { stepRows[i].image = ''; renderStepEditor(); }
  }

  async function onStepImgPick(input) {
    const i = Number(input.dataset.i);
    const file = input.files && input.files[0];
    if (!file || Number.isNaN(i) || !stepRows[i]) return;
    try {
      const { url } = await uploadImage(file);
      stepRows[i].image = url;
      renderStepEditor();
      toast('步骤图已上传', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  function collectSteps() {
    return stepRows
      .map(s => ({ text: (s.text || '').trim(), image: s.image || '' }))
      .filter(s => s.text);
  }

  // ============ 图片灯箱（无损放大查看原图） ============
  function openLightbox(src, caption) {
    let lb = document.querySelector('.lightbox');
    if (!lb) {
      lb = document.createElement('div');
      lb.className = 'lightbox';
      lb.innerHTML = `
        <button class="lightbox-close" onclick="closeLightbox()" aria-label="关闭"><i class="fas fa-times"></i></button>
        <img src="" alt="放大图">
        <div class="lightbox-caption"></div>
      `;
      document.body.appendChild(lb);
      // 点击遮罩关闭
      lb.addEventListener('click', (e) => { if (e.target === lb) closeLightbox(); });
    }
    lb.querySelector('img').src = src;
    lb.querySelector('.lightbox-caption').textContent = caption || '';
    requestAnimationFrame(() => lb.classList.add('show'));
  }

  function closeLightbox() {
    const lb = document.querySelector('.lightbox');
    if (!lb) return;
    lb.classList.remove('show');
    setTimeout(() => { lb.querySelector('img').src = ''; }, 250);
  }

  function initIngTable(ingredients) {
    // 兼容旧数据：只有 {name, amount}
    ingRows = (ingredients || []).map(i => {
      if (i.merged) return { merged: true, text: i.text || i.name || '', name: '', amount: '', unit: '' };
      const combined = String(i.amount || '');
      return { merged: false, name: i.name || '', amount: i.amount || '', unit: i.unit || '', text: '' };
    });
    if (!ingRows.length) ingRows = [{ merged: false, name: '', amount: '', unit: '', text: '' }];
    renderIngTable();
  }

  function renderIngTable() {
    const box = $('#ingTable');
    if (!box) return;
    box.innerHTML = `
      <table class="ing-table">
        <thead><tr><th style="width:38%;">食材</th><th style="width:20%;">数量</th><th style="width:20%;">单位</th><th style="width:22%;">合并 / 操作</th></tr></thead>
        <tbody>
          ${ingRows.map((r, i) => r.merged ? `
            <tr class="ing-row merged">
              <td colspan="2"><input class="ing-text" value="${esc(r.text)}" placeholder="如：腌制 / 调味 / 装盘" data-i="${i}" data-f="text"></td>
              <td colspan="2" class="ing-actions">
                <label class="ing-check"><input type="checkbox" checked onchange="toggleMerged(${i}, this.checked)"> 合并</label>
                <button type="button" class="icon-btn" onclick="removeIngRow(${i})" aria-label="删除"><i class="fas fa-trash"></i></button>
              </td>
            </tr>` : `
            <tr class="ing-row">
              <td><input value="${esc(r.name)}" placeholder="食材名" data-i="${i}" data-f="name"></td>
              <td><input value="${esc(r.amount)}" placeholder="如 200" data-i="${i}" data-f="amount"></td>
              <td><input value="${esc(r.unit)}" placeholder="如 g/个" data-i="${i}" data-f="unit"></td>
              <td class="ing-actions">
                <label class="ing-check"><input type="checkbox" onchange="toggleMerged(${i}, this.checked)"> 合并</label>
                <button type="button" class="icon-btn" onclick="removeIngRow(${i})" aria-label="删除"><i class="fas fa-trash"></i></button>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    `;
    bindIngTableEvents();
  }

  // 事件委托：在 #ingTable 容器上监听 input，通过 data-i/data-f 同步回 ingRows
  // 容器每次打开弹窗会重建，因此用节点标记避免同一节点重复绑定
  function bindIngTableEvents() {
    const box = $('#ingTable');
    if (!box || box._ingBound) return;
    box._ingBound = true;
    box.addEventListener('input', (e) => {
      const t = e.target;
      if (!t.dataset || t.dataset.i === undefined) return;
      const i = Number(t.dataset.i);
      const f = t.dataset.f;
      if (!Number.isNaN(i) && f && ingRows[i]) ingRows[i][f] = t.value;
    });
  }

  function addIngRow() {
    ingRows.push({ merged: false, name: '', amount: '', unit: '', text: '' });
    renderIngTable();
  }

  function toggleMerged(i, on) {
    if (on) {
      // 转成合并行：取食材名作为说明文字
      const r = ingRows[i];
      ingRows[i] = { merged: true, text: r.name || r.text || '制作说明', name: r.name, amount: '', unit: '' };
    } else {
      const r = ingRows[i];
      ingRows[i] = { merged: false, name: '', amount: '', unit: '', text: r.text || '' };
    }
    renderIngTable();
  }

  function removeIngRow(i) {
    ingRows.splice(i, 1);
    if (!ingRows.length) ingRows.push({ merged: false, name: '', amount: '', unit: '', text: '' });
    renderIngTable();
  }

  function collectIngredients() {
    return ingRows.map(r => r.merged
      ? { merged: true, text: r.text || r.name || '', name: r.text || r.name || '' }
      : { name: r.name.trim(), amount: r.amount.trim(), unit: r.unit.trim() }
    ).filter(r => (r.merged && r.text) || r.name);
  }

  function openRecipeEdit(id) {
    if (!requireLogin()) return;
    const m = $('#modal');
    if (id) {
      const r = state.recipes.find(x => x.id === id) || null;
      if (r) {
        m.innerHTML = editForm(r);
        initIngTable(r.ingredients);
        initStepEditor(r.steps);
        updateToolCount();
        m.classList.remove('hidden');
        return;
      }
    }
    m.innerHTML = editForm(null);
    initIngTable(null);
    initStepEditor(null);
    updateToolCount();
    m.classList.remove('hidden');
  }

  function editForm(r) {
    return `
      <div class="modal-box" style="position:relative;">
        <button class="modal-close" onclick="closeModal()">×</button>
        <h2>${r ? '编辑菜谱' : '新建菜谱'}</h2>
        <p class="sub">填写你的拿手菜</p>
        <div class="field"><label>菜名</label><input id="rcTitle" value="${esc(r?.title || '')}" placeholder="如：番茄炒蛋"></div>
        <div class="field">
          <label>菜品图片</label>
          <div class="img-picker">
            <div id="rcImgPrev" class="img-picker-preview">${r?.image ? '<img src="' + esc(r.image) + '" alt="菜品图">' : '<i class="fas fa-utensils"></i>'}</div>
            <div class="img-picker-actions">
              <label class="btn btn-ghost btn-sm"><i class="fas fa-cloud-arrow-up"></i> 选择图片<input type="file" id="rcImgFile" accept="image/png,image/jpeg,image/webp" style="display:none;" onchange="onRecipeImgPick(this)"></label>
              <span class="field-hint">JPG / PNG / WebP，≤2MB</span>
            </div>
          </div>
          <input type="hidden" id="rcImage" value="${esc(r?.image || '')}">
        </div>
        <div class="field"><label>分类</label><input id="rcCategory" value="${esc(r?.category || '家常菜')}" placeholder="如：家常菜"></div>
        <div class="field">
          <label>可能用到的工具 <span class="field-hint">（点击选择，可多选）</span><span class="tool-count" id="toolCount"></span></label>
          <div class="tool-picker" id="toolPicker">
            ${TOOLS_LIST.map((t, i) => {
              const sel = (r?.tools || []).includes(t.name);
              return `<button type="button" class="tool-pick ${sel ? 'active' : ''}" data-tool="${esc(t.name)}" onclick="toggleToolPick(this)" aria-pressed="${sel}">
                <span class="tool-ico">${toolSvg(t.name)}</span>
                <span class="tool-name">${esc(t.name)}</span>
                <span class="tool-check"><i class="fas fa-check"></i></span>
              </button>`;
            }).join('')}
          </div>
        </div>
        <div class="field"><label>简介</label><textarea id="rcDesc" placeholder="一句话介绍">${esc(r?.description || '')}</textarea></div>
        <div class="field">
          <label>食材 <span class="field-hint">（勾选"合并"作为制作部分介绍，如：腌制、调味）</span></label>
          <div id="ingTable"></div>
          <button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="addIngRow()">＋ 添加食材行</button>
        </div>
        <div class="field">
          <label>做法步骤 <span class="field-hint">（每步可附一张图片）</span></label>
          <div id="stepEditor"></div>
          <button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px;" onclick="addStep()"><i class="fas fa-plus"></i> 添加步骤</button>
        </div>
        <div class="modal-actions">
          <button class="btn" onclick="saveRecipe('${r?.id || ''}')">保存</button>
        </div>
      </div>
    `;
  }

  // 工具选择：点击切换选中态（标签式多选）
  function toggleToolPick(btn) {
    const active = btn.classList.toggle('active');
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    updateToolCount();
  }

  // 更新"已选 N 件"计数
  function updateToolCount() {
    const cnt = document.querySelectorAll('#toolPicker .tool-pick.active').length;
    const el = $('#toolCount');
    if (el) el.textContent = cnt > 0 ? `已选 ${cnt} 件` : '';
  }

  // 收集选中的工具
  function collectTools() {
    return Array.from(document.querySelectorAll('#toolPicker .tool-pick.active'))
      .map(b => b.dataset.tool);
  }

  async function saveRecipe(id) {
    const title = $('#rcTitle').value.trim();
    if (!title) { toast('请填写菜名', 'error'); return; }
    const ingredients = collectIngredients();
    if (!ingredients.length) { toast('请至少填写一个食材', 'error'); return; }
    const steps = collectSteps();
    const tools = collectTools();
    const body = {
      title, category: $('#rcCategory').value.trim() || '家常菜',
      description: $('#rcDesc').value.trim(),
      image: $('#rcImage').value.trim(),
      tools,
      ingredients, steps
    };
    try {
      if (id) {
        await api('/api/recipes/' + id, { method: 'PUT', body: JSON.stringify(body) });
        toast('已更新');
      } else {
        await api('/api/recipes', { method: 'POST', body: JSON.stringify(body) });
        toast('已创建', 'success');
      }
      closeModal();
      render(state.page);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function deleteRecipe(id) {
    if (!confirm('确定删除这道菜谱？')) return;
    try {
      await api('/api/recipes/' + id, { method: 'DELETE' });
      toast('已删除');
      render(state.page);
    } catch (e) { toast(e.message, 'error'); }
  }

  // ============ 图片上传（菜谱图 / 头像） ============
  // 通用：把文件上传到 /api/upload，返回 { url }
  async function uploadImage(file) {
    if (!file) throw new Error('未选择文件');
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) throw new Error('仅支持 JPG / PNG / WebP 图片');
    if (file.size > 2 * 1024 * 1024) throw new Error('图片不能超过 2MB');
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + state.token },
      body: fd
    });
    const body = await res.json().catch(() => ({}));
    if (!body.ok) throw new Error(body.error || '上传失败');
    return body.data;
  }

  // 菜谱图：选择文件后上传并预览
  async function onRecipeImgPick(input) {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const { url } = await uploadImage(file);
      $('#rcImage').value = url;
      $('#rcImgPrev').innerHTML = '<img src="' + esc(url) + '" alt="菜品图">';
      toast('图片已上传', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  // 头像：选择文件后上传并保存到用户
  async function onAvatarPick(input) {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const { url } = await uploadImage(file);
      const res = await api('/api/users/me/avatar', { method: 'POST', body: JSON.stringify({ avatar: url }) });
      state.user = res;
      renderAvatar();
      toast('头像已更新', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  // 渲染头像（顶部栏 + 我的页）
  function renderAvatar() {
    const img = $('#headerAvatar');
    if (img) {
      img.innerHTML = state.user?.avatar
        ? '<img src="' + esc(state.user.avatar) + '" alt="头像">'
        : '<i class="fas fa-user"></i>';
    }
    const prof = $('#profileAvatar');
    if (prof) {
      prof.innerHTML = state.user?.avatar
        ? '<img src="' + esc(state.user.avatar) + '" alt="头像">'
        : '<i class="fas fa-utensils"></i>';
    }
  }
  function connectSSE() {
    if (state.sse) { try { state.sse.close(); } catch (e) {} }
    const es = new EventSource('/api/events');
    state.sse = es;
    es.onopen = () => { state.sseConnected = true; };
    es.onmessage = ev => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'sync') {
          state.syncVersion = msg.version;
          refreshData();
        }
      } catch (e) {}
    };
    es.onerror = () => {
      state.sseConnected = false;
      // 自动重连（EventSource 默认重连）
    };
  }

  async function refreshData() {
    // 静默刷新当前数据（不打断用户操作）
    try {
      await loadCategories();
      await loadRecipes();
      if (isLoggedIn()) await loadFavorites();
      // 若在列表页则重渲染
      if (['home', 'menu', 'favorites'].includes(state.page)) render(state.page);
    } catch (e) {}
  }

  // ============ 主题切换 ============
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('cook_theme', theme);
    const btn = $('#themeToggle');
    if (btn) {
      // 深色时用太阳图标（表示切换到亮色），浅色时用月亮
      const icon = btn.querySelector('i');
      if (icon) icon.className = 'fas ' + (theme === 'dark' ? 'fa-sun' : 'fa-moon');
    }
  }

  function initTheme() {
    const saved = localStorage.getItem('cook_theme');
    const system = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(saved || system);
    $('#themeToggle')?.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });
  }

  // ============ 分享 ============
  async function shareRecipe(recipe) {
    const url = window.location.origin + '/#recipe=' + recipe.id;
    const shareData = { title: recipe.title, text: '看看这道菜：' + recipe.title, url };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch (e) {
      if (e.name === 'AbortError') return; // 用户取消
    }
    // 降级：复制链接
    try {
      await navigator.clipboard.writeText(url);
      toast('链接已复制，可粘贴分享', 'success');
    } catch (e) {
      // 再降级：手动选择
      window.prompt('复制此链接分享：', url);
    }
  }

  // ============ 营养 ============
  async function loadNutrition(recipeId) {
    const box = $('#nutritionBox');
    if (!box) return;
    try {
      const n = await api(`/api/recipes/${recipeId}/nutrition`);
      box.innerHTML = `
        <div class="nutri-grid">
          <div class="nutri-item"><div class="val">${n.kcal}</div><div class="label">热量 kcal</div></div>
          <div class="nutri-item"><div class="val">${n.protein}</div><div class="label">蛋白质 g</div></div>
          <div class="nutri-item"><div class="val">${n.fat}</div><div class="label">脂肪 g</div></div>
          <div class="nutri-item"><div class="val">${n.carb}</div><div class="label">碳水 g</div></div>
        </div>
        ${n.complete ? '' : `<p style="font-size:12px;color:var(--text-muted);margin-top:8px;">（部分食材未收录营养表，估算可能偏低）</p>`}
      `;
    } catch (e) {
      box.innerHTML = `<p style="font-size:13px;color:var(--text-muted);">暂无营养信息</p>`;
    }
  }

  // ============ 评论 ============
  async function loadComments(recipeId) {
    const box = $('#commentBox');
    if (!box) return;
    const list = await api(`/api/recipes/${recipeId}/comments`);
    if (!list.length) { box.innerHTML = `<p style="font-size:13px;color:var(--text-muted);text-align:center;padding:10px;">暂无评论，来发第一条吧</p>`; return; }
    const map = {};
    list.forEach(c => map[c.id] = c);
    const roots = list.filter(c => !c.parentId);
    const children = list.filter(c => c.parentId);
    box.innerHTML = `
      ${isLoggedIn() ? `
        <div class="card" style="padding:10px;margin-bottom:12px;">
          <textarea id="commentInput" placeholder="写下你的评论..." style="width:100%;min-height:60px;padding:8px;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font-size:14px;"></textarea>
          <div style="text-align:right;margin-top:6px;">
            <button class="btn btn-sm" onclick="submitComment('${recipeId}')">发表</button>
          </div>
        </div>
      ` : `<p style="font-size:13px;color:var(--text-muted);margin-bottom:10px;"><a href="javascript:void(0)" style="color:var(--primary)" onclick="openAuthModal('login')">登录</a> 后评论</p>`}
      ${roots.map(c => `
        <div class="comment-item">
          <div class="c-head"><span><b>${esc(c.username)}</b></span><span>${esc((c.createdAt || '').slice(0, 10))}</span></div>
          <div class="c-body">${esc(c.content)}</div>
          <button class="reply-btn" onclick="replyComment('${c.id}', '${recipeId}')">回复</button>
          ${children.filter(ch => ch.parentId === c.id).map(ch => `
            <div class="comment-item" style="margin:8px 0 0 16px;padding:8px 0;">
              <div class="c-head"><span><b>${esc(ch.username)}</b></span></div>
              <div class="c-body">${esc(ch.content)}</div>
            </div>
          `).join('')}
        </div>
      `).join('')}
    `;
  }

  async function submitComment(recipeId) {
    const inp = $('#commentInput');
    const content = inp?.value.trim();
    if (!content) { toast('请输入评论内容', 'error'); return; }
    try {
      await api(`/api/recipes/${recipeId}/comments`, { method: 'POST', body: JSON.stringify({ content }) });
      toast('评论成功', 'success');
      loadComments(recipeId);
    } catch (e) { toast(e.message, 'error'); }
  }

  async function replyComment(commentId, recipeId) {
    const content = window.prompt('回复内容：');
    if (!content || !content.trim()) return;
    try {
      await api(`/api/comments/${commentId}/replies`, { method: 'POST', body: JSON.stringify({ content: content.trim() }) });
      toast('回复成功', 'success');
      loadComments(recipeId);
    } catch (e) { toast(e.message, 'error'); }
  }

  // ============ 点赞 ============
  async function toggleLike(recipeId) {
    if (!isLoggedIn()) { openAuthModal('login'); toast('请先登录', 'error'); return; }
    try {
      const btn = $('#likeBtn');
      const liked = btn?.classList.contains('liked');
      if (liked) await api(`/api/recipes/${recipeId}/like`, { method: 'DELETE' });
      else await api(`/api/recipes/${recipeId}/like`, { method: 'POST' });
      // 更新按钮状态
      const r = await api(`/api/recipes/${recipeId}/likes`);
      if (btn) {
        const isNowLiked = r.count > 0 ? !liked : false;
        btn.classList.toggle('liked', isNowLiked);
        btn.innerHTML = `<i class="fa${isNowLiked ? 's' : 'r'} fa-heart"></i> ${r.count}`;
      }
    } catch (e) { toast(e.message, 'error'); }
  }

  // ============ 关注 ============
  async function toggleFollow(userId) {
    if (!isLoggedIn()) { openAuthModal('login'); toast('请先登录', 'error'); return; }
    try {
      const isFollow = await api(`/api/users/${userId}/following`);
      // 简化：直接切换
      const res = await api(`/api/users/${userId}/follow`, { method: 'POST' });
      toast(res.duplicate ? '已关注' : '关注成功', 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  async function loadFeed() {
    if (!isLoggedIn()) return [];
    try { return await api('/api/feed'); } catch (e) { return []; }
  }

  // ============ 路由 ============
  function go(page) {
    state.page = page;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.page === page));
    render(page);
  }

  async function render(page) {
    switch (page) {
      case 'home': return renderHome();
      case 'menu': return renderMenu();
      case 'favorites': return renderFavorites();
      case 'profile': return renderProfile();
      default: return renderHome();
    }
  }

  function emptyState(icon, text) {
    // icon 传入 FontAwesome 类名，如 'fa-utensils'
    return `<div class="empty" style="grid-column:1/-1;"><div class="icon"><i class="fas ${icon}"></i></div><p>${esc(text)}</p></div>`;
  }

  // ============ 初始化 ============
  function init() {
    document.querySelectorAll('.tab[data-page]').forEach(t => t.addEventListener('click', () => go(t.dataset.page)));

    // 中央加号按钮 → 新建菜谱
    $('#addBtn')?.addEventListener('click', () => {
      if (requireLogin()) openRecipeEdit();
    });

    // 顶部搜索栏 → 跳转菜单并搜索
    const gs = $('#globalSearch');
    if (gs) {
      gs.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          state.keyword = gs.value.trim();
          go('menu');
          gs.blur();
        }
      });
      gs.addEventListener('focus', () => { state.keyword = ''; });
    }

    // 菜单按钮 → 弹出快捷导航
    $('#menuBtn')?.addEventListener('click', () => openQuickNav());
    // 通知按钮 → 提示
    $('#notifBtn')?.addEventListener('click', () => toast('暂无新通知'));

    // 暴露全局
    window.go = go;
    window.openAuthModal = openAuthModal;
    window.closeModal = closeModal;
    window.doLogin = doLogin;
    window.doRegister = doRegister;
    window.openForgot = openForgot;
    window.doForgot = doForgot;
    window.logout = logout;
    window.openRecipeEdit = openRecipeEdit;
    window.saveRecipe = saveRecipe;
    window.deleteRecipe = deleteRecipe;
    window.addIngRow = addIngRow;
    window.removeIngRow = removeIngRow;
    window.toggleMerged = toggleMerged;
    window.toggleToolPick = toggleToolPick;
    window.updateToolCount = updateToolCount;
    window.toggleFav = toggleFav;
    window.doSearch = doSearch;
    window.openDetail = openDetail;
    // V2 新增
    window.shareRecipe = shareRecipe;
    window.submitComment = submitComment;
    window.replyComment = replyComment;
    window.toggleLike = toggleLike;
    window.toggleFollow = toggleFollow;
    // 图片上传（菜品图 / 头像）
    window.onRecipeImgPick = onRecipeImgPick;
    window.onAvatarPick = onAvatarPick;
    window.renderAvatar = renderAvatar;
    // 步骤编辑器（每步可附图片）
    window.addStep = addStep;
    window.removeStep = removeStep;
    window.clearStepImg = clearStepImg;
    window.onStepImgPick = onStepImgPick;
    // 图片灯箱（无损放大）
    window.openLightbox = openLightbox;
    window.closeLightbox = closeLightbox;

    // 深色模式
    initTheme();

    loadMe().then(() => {
      loadCategories();
      loadFavorites();
      renderAvatar();
      go('home');
      connectSSE();
    });
  }

  // 快捷导航弹窗
  function openQuickNav() {
    const m = $('#modal');
    m.innerHTML = `
      <div class="modal-box" style="position:relative;">
        <button class="modal-close" onclick="closeModal()">×</button>
        <h2>快速导航</h2>
        <p class="sub">前往常用页面</p>
        <div class="modal-actions" style="flex-wrap:wrap;">
          <button class="btn" style="flex:1 1 40%;" onclick="closeModal();go('home')"><i class="fas fa-home"></i> 首页</button>
          <button class="btn btn-ghost" style="flex:1 1 40%;" onclick="closeModal();go('menu')"><i class="fas fa-utensils"></i> 菜单</button>
          <button class="btn btn-ghost" style="flex:1 1 40%;" onclick="closeModal();go('favorites')"><i class="fas fa-star"></i> 收藏</button>
          <button class="btn btn-ghost" style="flex:1 1 40%;" onclick="closeModal();go('profile')"><i class="fas fa-user"></i> 我的</button>
        </div>
      </div>
    `;
    m.classList.remove('hidden');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
