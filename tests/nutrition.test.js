// V2-1 测试：营养分析模块（内置营养库 + 估算引擎）
import { test } from 'node:test';
import assert from 'node:assert';
import { calculateNutrition, lookupNutrition, parseAmount, FOOD_NUTRITION } from '../server/nutrition.js';

test('内置营养库包含常见食材', () => {
  assert.ok(FOOD_NUTRITION['番茄'], '应包含番茄');
  assert.ok(FOOD_NUTRITION['鸡蛋'], '应包含鸡蛋');
  assert.ok(FOOD_NUTRITION['鸡胸肉'], '应包含鸡胸肉');
  assert.ok(FOOD_NUTRITION['五花肉'], '应包含五花肉');
});

test('查询已知食材返回营养值', () => {
  const t = lookupNutrition('番茄');
  assert.equal(t.matched, '番茄');
  assert.equal(t.kcal, 18);
});

test('模糊匹配：食材名含关键词也能查', () => {
  const r = lookupNutrition('新鲜番茄');
  assert.ok(r, '应能匹配到番茄');
  assert.equal(r.matched, '番茄');
});

test('未知食材返回 null', () => {
  assert.equal(lookupNutrition('外星食材'), null);
});

test('解析克数', () => {
  assert.equal(parseAmount('500g'), 500);
  assert.equal(parseAmount('2斤'), 1000);
  assert.equal(parseAmount('150克'), 150);
});

test('解析"适量"为30g', () => {
  assert.equal(parseAmount('适量'), 30);
  assert.equal(parseAmount('少许'), 30);
});

test('解析"个/勺"等估算', () => {
  assert.equal(parseAmount('3个'), 300);
  assert.equal(parseAmount('2勺'), 30);
});

test('计算菜谱营养：番茄炒蛋', () => {
  const result = calculateNutrition([
    { name: '番茄', amount: '2个' },   // 200g 番茄
    { name: '鸡蛋', amount: '3个' },   // 300g 鸡蛋
  ]);
  assert.ok(result.kcal > 0, '热量应为正');
  assert.ok(result.protein > 0);
  assert.ok(result.fat > 0);
  assert.ok(result.carb > 0);
  assert.equal(result.knownCount, 2);
  assert.equal(result.complete, true);
  // 番茄 200g = 18*2=36, 鸡蛋 300g = 144*3=432 → 总 468
  assert.equal(result.kcal, 468);
  // 蛋白：0.9*2 + 13.3*3 = 1.8 + 39.9 = 41.7
  assert.equal(result.protein, 41.7);
});

test('计算无负数、无NaN', () => {
  const result = calculateNutrition([{ name: '盐', amount: '适量' }]);
  assert.ok(result.kcal >= 0);
  assert.ok(result.protein >= 0);
  assert.ok(result.fat >= 0);
  assert.ok(result.carb >= 0);
  assert.ok(!Number.isNaN(result.kcal));
});

test('空食材返回全零', () => {
  const result = calculateNutrition([]);
  assert.equal(result.kcal, 0);
  assert.equal(result.complete, false);
});

test('部分已知食材标记 incomplete', () => {
  const result = calculateNutrition([
    { name: '番茄', amount: '1个' },
    { name: '神秘食材', amount: '100g' }
  ]);
  assert.equal(result.knownCount, 1);
  assert.equal(result.totalCount, 2);
  assert.equal(result.complete, false);
});
