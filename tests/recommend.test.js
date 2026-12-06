// V2-2 测试：AI 推荐引擎（本地优先 + 可切换）
import { test } from 'node:test';
import assert from 'node:assert';
import { localRecommend, recommend, TASTE_TAGS } from '../server/recommend.js';

const allRecipes = [
  { id: 'r1', title: '麻辣香锅', category: '川菜', ingredients: [{ name: '辣椒' }, { name: '花椒' }], source: 'platform', updatedAt: '2026-01-01' },
  { id: 'r2', title: '番茄炒蛋', category: '家常菜', ingredients: [{ name: '番茄' }, { name: '鸡蛋' }], source: 'platform', updatedAt: '2026-01-02' },
  { id: 'r3', title: '清蒸鲈鱼', category: '粤菜', ingredients: [{ name: '鲈鱼' }, { name: '姜' }], source: 'platform', updatedAt: '2026-01-03' },
  { id: 'r4', title: '宫保鸡丁', category: '川菜', ingredients: [{ name: '鸡胸肉' }, { name: '辣椒' }], source: 'platform', updatedAt: '2026-01-04' },
  { id: 'r5', title: '清炒时蔬', category: '素食', ingredients: [{ name: '西兰花' }], source: 'platform', updatedAt: '2026-01-05' }
];

test('口味标签表已定义', () => {
  assert.ok(TASTE_TAGS['辣']);
  assert.ok(TASTE_TAGS['清淡']);
  assert.ok(TASTE_TAGS['甜']);
});

test('无收藏时推荐返回全部菜谱（按分排序）', () => {
  const recs = localRecommend(allRecipes, { limit: 6 });
  assert.equal(recs.length, 5);
});

test('收藏川菜后推荐更偏辣味', () => {
  const recs = localRecommend(allRecipes, {
    favorites: [{ recipeId: 'r1' }],  // 收藏麻辣香锅
    limit: 6
  });
  // 收藏的菜应该在结果里，且辣味菜（宫保鸡丁）应排前面
  const titles = recs.map(r => r.title);
  assert.ok(titles.includes('麻辣香锅'), '应包含收藏的菜');
  // 宫保鸡丁（辣）评分应高于清蒸鲈鱼（清淡）
  const gongbaoIdx = titles.indexOf('宫保鸡丁');
  const fishIdx = titles.indexOf('清蒸鲈鱼');
  assert.ok(gongbaoIdx < fishIdx, '辣味菜应排在清淡菜前面');
});

test('推荐返回菜谱含评分字段', () => {
  const recs = localRecommend(allRecipes, { limit: 3 });
  for (const r of recs) {
    assert.ok(typeof r.score === 'number', '应有 score 字段');
    assert.ok(r.id && r.title);
  }
});

test('limit 限制返回数量', () => {
  const recs = localRecommend(allRecipes, { limit: 2 });
  assert.equal(recs.length, 2);
});

test('空菜谱返回空数组', () => {
  assert.deepEqual(localRecommend([], { limit: 6 }), []);
});

test('默认 local 引擎返回本地推荐结果', async () => {
  const result = await recommend(allRecipes, { limit: 3 }, 'local');
  assert.equal(result.engine, 'local');
  assert.ok(result.recipes.length > 0);
});

test('llm 引擎无 Key 时降级到本地', async () => {
  // 确保没有 LLM_API_KEY 环境变量
  const result = await recommend(allRecipes, { limit: 3 }, 'llm');
  assert.equal(result.engine, 'llm-fallback');
  assert.ok(result.recipes.length > 0);
});
