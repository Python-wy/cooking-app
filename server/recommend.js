// AI 推荐引擎 —— 本地优先 + 可切换外部大模型接口位
// 本地引擎：基于口味标签、收藏历史、食材相似度做推荐
// LLM 引擎：预留接口位（配置 API Key 后可启用）

// 口味标签 → 关键词映射（用于匹配菜谱名称/食材/分类）
const TASTE_TAGS = {
  '辣': ['辣', '麻辣', '香辣', '酸辣', '泡椒', '豆瓣', '辣椒', '花椒'],
  '甜': ['甜', '糖', '可乐', '冰糖', '蜂蜜'],
  '酸': ['酸', '醋', '柠檬', '酸辣', '鱼香', '番茄'],
  '咸鲜': ['盐', '酱油', '生抽', '蚝油', '鲜', '清蒸'],
  '清淡': ['清蒸', '水煮', '白灼', '凉拌', '蒸'],
  '香辣': ['麻辣', '香辣', '干锅', '爆炒', '辣椒'],
  '酸甜': ['糖醋', '鱼香', '番茄', '酸辣'],
  '下饭': ['肉', '鸡', '鱼', '豆腐', '炒'],
  '快手': ['炒', '拌', '汤', '5分钟'],
  '素食': ['素', '菜', '豆腐', '西兰花', '蘑菇']
};

// 口味标签 → 推荐分类/关键词
const TAG_TO_FOOD = {
  '辣': ['川菜', '麻辣', '香辣'],
  '甜': ['糖醋', '甜', '可乐'],
  '酸': ['酸', '鱼香', '醋'],
  '清淡': ['清蒸', '蒸', '清淡'],
  '下饭': ['肉', '家常', '炒'],
  '素食': ['素', '菜', '豆腐']
};

/**
 * 本地推荐引擎
 * @param {Array} allRecipes 全部菜谱（含平台+用户）
 * @param {Object} options { userId, favorites, history }
 * @param {number} limit
 * @returns {Array} 推荐菜谱列表
 */
export function localRecommend(allRecipes = [], { userId, favorites = [], history = [], limit = 6 } = {}) {
  if (!allRecipes.length) return [];

  // 1. 依据收藏历史提取用户偏好口味
  const favIds = new Set(favorites.map(f => f.recipeId));
  const favRecipes = allRecipes.filter(r => favIds.has(r.id));
  const preferredTags = inferTasteTags(favRecipes, allRecipes);

  // 2. 评分每个菜谱
  const scored = allRecipes.map(r => {
    let score = 0;
    // 基础分：有收藏者高
    if (favIds.has(r.id)) score += 10;
    // 口味匹配加分
    for (const tag of preferredTags) {
      if (matchesTag(r, tag)) score += 4;
    }
    // 食材相似度加分（与收藏菜谱食材重合）
    for (const fav of favRecipes) {
      const overlap = ingredientOverlap(r, fav);
      score += overlap * 2;
    }
    // 平台菜谱优先（更规范）
    if (r.source === 'platform') score += 1;
    // 新近菜谱小加分
    if (r.createdAt) score += 0.5;
    return { recipe: r, score };
  });

  // 3. 排序取前 N
  scored.sort((a, b) => b.score - a.score || (b.recipe.updatedAt || '').localeCompare(a.recipe.updatedAt || ''));
  return scored.slice(0, limit).map(s => ({ ...s.recipe, score: Math.round(s.score) }));
}

// 从收藏菜谱推断口味标签
function inferTasteTags(favRecipes, allRecipes) {
  const tags = new Set();
  for (const r of favRecipes) {
    const text = recipeText(r);
    for (const tag in TASTE_TAGS) {
      if (TASTE_TAGS[tag].some(kw => text.includes(kw))) tags.add(tag);
    }
  }
  return [...tags];
}

// 判断菜谱是否匹配某口味标签
function matchesTag(recipe, tag) {
  const text = recipeText(recipe);
  return (TASTE_TAGS[tag] || []).some(kw => text.includes(kw));
}

function recipeText(r) {
  return [
    r.title, r.category, r.description,
    ...(r.ingredients || []).map(i => i.name),
    ...(r.steps || []).join(' ')
  ].join(' ').toLowerCase();
}

// 食材重合度（0-1）
function ingredientOverlap(a, b) {
  const setA = new Set((a.ingredients || []).map(i => i.name));
  const setB = new Set((b.ingredients || []).map(i => i.name));
  let overlap = 0;
  setA.forEach(n => { if (setB.has(n)) overlap++; });
  const total = Math.max(setA.size, setB.size);
  return total ? overlap / total : 0;
}

/**
 * LLM 推荐引擎（预留接口位）
 * 配置 LLM_API_KEY / LLM_ENDPOINT 后可启用真实调用
 */
export async function llmRecommend(allRecipes = [], options = {}) {
  const { limit = 6 } = options;
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    // 未配置时降级到本地推荐
    return { engine: 'llm-fallback', recipes: localRecommend(allRecipes, options) };
  }
  // 预留：在此接入外部大模型 API
  // 返回格式需与本地引擎一致
  throw new Error('LLM 推荐引擎尚未接入外部 API，请配置 LLM_API_KEY 并实现调用');
}

/**
 * 推荐入口：根据配置选择引擎
 * @param {'local'|'llm'} engine
 */
export async function recommend(allRecipes, options = {}, engine = 'local') {
  if (engine === 'llm') {
    try {
      const result = await llmRecommend(allRecipes, options);
      return result;
    } catch (e) {
      // LLM 失败自动降级本地
      return { engine: 'local-fallback', reason: e.message, recipes: localRecommend(allRecipes, options) };
    }
  }
  return { engine: 'local', recipes: localRecommend(allRecipes, options) };
}

export { TASTE_TAGS };
