// 营养分析模块 —— 内置食材营养成分表（每100g）+ 菜谱营养估算引擎
// 数据参考中国食物成分表常见食材（简化版，单位：每100g可食部）

// 营养成分表：每 100g 的热量(kcal)、蛋白质(g)、脂肪(g)、碳水化合物(g)
const FOOD_NUTRITION = {
  // 蔬菜
  '番茄': { kcal: 18, protein: 0.9, fat: 0.2, carb: 3.9 },
  '西红柿': { kcal: 18, protein: 0.9, fat: 0.2, carb: 3.9 },
  '土豆': { kcal: 77, protein: 2.0, fat: 0.2, carb: 17.2 },
  '西兰花': { kcal: 33, protein: 4.1, fat: 0.6, carb: 4.3 },
  '胡萝卜': { kcal: 32, protein: 1.0, fat: 0.2, carb: 7.7 },
  '青椒': { kcal: 22, protein: 1.0, fat: 0.2, carb: 5.4 },
  '洋葱': { kcal: 40, protein: 1.1, fat: 0.2, carb: 9.0 },
  '黄瓜': { kcal: 15, protein: 0.8, fat: 0.2, carb: 2.9 },
  '木耳': { kcal: 27, protein: 1.5, fat: 0.2, carb: 6.0 },
  '香菇': { kcal: 26, protein: 2.2, fat: 0.3, carb: 5.2 },
  '蘑菇': { kcal: 26, protein: 2.2, fat: 0.3, carb: 5.2 },
  '白菜': { kcal: 20, protein: 1.5, fat: 0.1, carb: 3.2 },
  '芹菜': { kcal: 22, protein: 1.2, fat: 0.2, carb: 4.5 },
  '菠菜': { kcal: 24, protein: 2.6, fat: 0.3, carb: 4.5 },
  '茄子': { kcal: 23, protein: 1.1, fat: 0.2, carb: 4.9 },
  '冬瓜': { kcal: 11, protein: 0.4, fat: 0.2, carb: 2.6 },
  '南瓜': { kcal: 22, protein: 0.7, fat: 0.1, carb: 5.3 },
  '山药': { kcal: 57, protein: 1.9, fat: 0.2, carb: 12.4 },

  // 肉类
  '猪肉': { kcal: 331, protein: 13.2, fat: 30.6, carb: 2.4 },
  '五花肉': { kcal: 331, protein: 13.2, fat: 30.6, carb: 2.4 },
  '里脊': { kcal: 155, protein: 20.2, fat: 7.9, carb: 0.7 },
  '里脊肉': { kcal: 155, protein: 20.2, fat: 7.9, carb: 0.7 },
  '鸡肉': { kcal: 167, protein: 19.3, fat: 9.4, carb: 1.3 },
  '鸡胸肉': { kcal: 133, protein: 19.4, fat: 5.0, carb: 2.5 },
  '鸡胸': { kcal: 133, protein: 19.4, fat: 5.0, carb: 2.5 },
  '鸡翅': { kcal: 194, protein: 17.4, fat: 11.8, carb: 4.6 },
  '鸭肉': { kcal: 240, protein: 15.5, fat: 19.7, carb: 0.2 },
  '牛肉': { kcal: 106, protein: 20.2, fat: 2.3, carb: 1.2 },
  '羊肉': { kcal: 203, protein: 19.0, fat: 14.1, carb: 0.0 },
  '火腿': { kcal: 320, protein: 16.0, fat: 28.0, carb: 0.0 },
  '香肠': { kcal: 508, protein: 24.1, fat: 40.7, carb: 11.2 },

  // 水产
  '鲈鱼': { kcal: 105, protein: 18.6, fat: 3.4, carb: 0.0 },
  '鱼': { kcal: 105, protein: 18.6, fat: 3.4, carb: 0.0 },
  '虾': { kcal: 93, protein: 18.6, fat: 0.8, carb: 2.8 },
  '虾仁': { kcal: 93, protein: 18.6, fat: 0.8, carb: 2.8 },
  '三文鱼': { kcal: 139, protein: 17.2, fat: 7.8, carb: 0.0 },
  '带鱼': { kcal: 127, protein: 17.7, fat: 4.9, carb: 3.1 },

  // 蛋奶
  '鸡蛋': { kcal: 144, protein: 13.3, fat: 8.8, carb: 2.8 },
  '蛋': { kcal: 144, protein: 13.3, fat: 8.8, carb: 2.8 },
  '鸭蛋': { kcal: 180, protein: 12.6, fat: 13.0, carb: 3.1 },
  '牛奶': { kcal: 54, protein: 3.0, fat: 3.2, carb: 3.4 },
  '酸奶': { kcal: 72, protein: 2.5, fat: 2.7, carb: 9.3 },

  // 豆制品
  '豆腐': { kcal: 84, protein: 6.6, fat: 5.3, carb: 3.4 },
  '嫩豆腐': { kcal: 61, protein: 5.0, fat: 3.7, carb: 2.7 },
  '豆干': { kcal: 142, protein: 14.9, fat: 7.4, carb: 4.5 },
  '腐竹': { kcal: 461, protein: 44.6, fat: 21.7, carb: 22.3 },

  // 主食
  '米饭': { kcal: 116, protein: 2.6, fat: 0.3, carb: 25.9 },
  '米': { kcal: 116, protein: 2.6, fat: 0.3, carb: 25.9 },
  '面条': { kcal: 110, protein: 3.9, fat: 0.4, carb: 22.8 },
  '面粉': { kcal: 366, protein: 11.2, fat: 1.5, carb: 73.6 },
  '馒头': { kcal: 223, protein: 7.0, fat: 1.1, carb: 47.0 },
  '玉米': { kcal: 112, protein: 4.0, fat: 1.2, carb: 22.8 },
  '红薯': { kcal: 90, protein: 1.1, fat: 0.2, carb: 23.1 },

  // 调料/其他
  '花生': { kcal: 563, protein: 24.8, fat: 44.3, carb: 21.7 },
  '花生米': { kcal: 563, protein: 24.8, fat: 44.3, carb: 21.7 },
  '糖': { kcal: 400, protein: 0.0, fat: 0.0, carb: 99.0 },
  '冰糖': { kcal: 400, protein: 0.0, fat: 0.0, carb: 99.0 },
  '蜂蜜': { kcal: 321, protein: 0.4, fat: 1.9, carb: 75.6 },
  '油': { kcal: 899, protein: 0.0, fat: 99.0, carb: 0.0 },
  '食用油': { kcal: 899, protein: 0.0, fat: 99.0, carb: 0.0 },
  '酱油': { kcal: 63, protein: 5.6, fat: 0.1, carb: 10.1 },
  '生抽': { kcal: 63, protein: 5.6, fat: 0.1, carb: 10.1 },
  '老抽': { kcal: 63, protein: 5.6, fat: 0.1, carb: 10.1 },
  '醋': { kcal: 31, protein: 2.1, fat: 0.3, carb: 4.9 },
  '淀粉': { kcal: 346, protein: 1.2, fat: 0.1, carb: 85.0 },
  '花椒': { kcal: 258, protein: 6.7, fat: 8.9, carb: 37.7 },
  '干辣椒': { kcal: 212, protein: 12.5, fat: 11.5, carb: 52.7 },
  '辣椒': { kcal: 22, protein: 1.0, fat: 0.2, carb: 5.4 },
  '蒜': { kcal: 128, protein: 4.5, fat: 0.2, carb: 27.6 },
  '大蒜': { kcal: 128, protein: 4.5, fat: 0.2, carb: 27.6 },
  '姜': { kcal: 41, protein: 1.3, fat: 0.6, carb: 7.6 },
  '葱': { kcal: 30, protein: 1.6, fat: 0.2, carb: 6.5 },
  '葱花': { kcal: 30, protein: 1.6, fat: 0.2, carb: 6.5 },
  '紫菜': { kcal: 250, protein: 26.7, fat: 1.1, carb: 44.1 },
  '虾皮': { kcal: 153, protein: 30.7, fat: 2.2, carb: 2.5 },
  '豆瓣酱': { kcal: 181, protein: 13.6, fat: 6.8, carb: 17.1 },
  '蚝油': { kcal: 114, protein: 4.0, fat: 0.3, carb: 25.0 },
  '可乐': { kcal: 43, protein: 0.0, fat: 0.0, carb: 10.6 },
  '料酒': { kcal: 66, protein: 0.6, fat: 0.0, carb: 15.9 },
  '香油': { kcal: 898, protein: 0.0, fat: 99.7, carb: 0.0 },
  '盐': { kcal: 0, protein: 0.0, fat: 0.0, carb: 0.0 },
  '桂皮': { kcal: 199, protein: 3.9, fat: 0.9, carb: 47.3 },
  '八角': { kcal: 281, protein: 3.8, fat: 5.6, carb: 55.2 }
};

// 默认食材（未收录时）每100g营养值
const DEFAULT_NUTRITION = { kcal: 40, protein: 2.0, fat: 1.0, carb: 6.0 };

// 解析食材用量字符串为克数（支持 "500g" / "2个" / "适量" / "1勺" 等）
function parseAmount(amount) {
  if (!amount) return null;
  const s = String(amount).trim();
  // 数字直接跟 g/克
  const gMatch = s.match(/(\d+(?:\.\d+)?)\s*(g|克|kg|千克|斤|两|毫克)/i);
  if (gMatch) {
    const v = parseFloat(gMatch[1]);
    const unit = gMatch[2].toLowerCase();
    if (unit === 'kg' || unit === '千克') return v * 1000;
    if (unit === '斤') return v * 500;
    if (unit === '两') return v * 50;
    if (unit === '毫克') return v / 10;
    return v; // g / 克
  }
  // "适量" / "少许" 视为 30g
  if (/适量|少许|少量|一点/.test(s)) return 30;
  // "1勺" / "2汤匙" 视为 15g/勺
  const spoonMatch = s.match(/(\d+(?:\.\d+)?)\s*(勺|汤匙|茶匙|匙)/i);
  if (spoonMatch) return parseFloat(spoonMatch[1]) * (spoonMatch[2].includes('茶') ? 5 : 15);
  // 纯数字（无单位），按 g 处理
  const numMatch = s.match(/^(\d+(?:\.\d+)?)$/);
  if (numMatch) return parseFloat(numMatch[1]);
  // "2个" / "1条" / "8个" 等：按 100g/个 估算
  const pieceMatch = s.match(/(\d+(?:\.\d+)?)\s*(个|条|只|颗|把|根|片|块|瓣)/);
  if (pieceMatch) return parseFloat(pieceMatch[1]) * 100;
  return null;
}

// 在食材名称中查找营养信息（支持模糊包含匹配）
function lookupNutrition(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  // 精确匹配
  if (FOOD_NUTRITION[n]) return { ...FOOD_NUTRITION[n], matched: n };
  // 模糊：找包含关系的食材名
  for (const key in FOOD_NUTRITION) {
    if (n.includes(key) || key.includes(n)) {
      return { ...FOOD_NUTRITION[key], matched: key };
    }
  }
  return null;
}

/**
 * 计算菜谱营养
 * @param {Array} ingredients 食材列表 [{name, amount}]
 * @returns {Object} 营养估算结果
 */
export function calculateNutrition(ingredients = []) {
  const totals = { kcal: 0, protein: 0, fat: 0, carb: 0 };
  const details = [];
  let knownCount = 0;
  let realCount = 0;

  for (const ing of ingredients) {
    // 跳过合并行（制作部分介绍，如"腌制""调味"）
    if (ing?.merged) continue;
    realCount++;
    const name = ing?.name || '';
    // 兼容旧格式 amount="2个" 与新格式 amount="2" unit="个"
    const amountStr = ing?.unit ? String(ing.amount || '') + String(ing.unit) : String(ing?.amount || '');
    const grams = parseAmount(amountStr);
    const info = lookupNutrition(name);

    if (!info) {
      details.push({ name, amount: amountStr, grams, known: false, kcal: 0, protein: 0, fat: 0, carb: 0 });
      continue;
    }

    const factor = (grams || 100) / 100; // 每100g为基准
    const kcal = round(info.kcal * factor);
    const protein = round(info.protein * factor);
    const fat = round(info.fat * factor);
    const carb = round(info.carb * factor);

    totals.kcal += kcal;
    totals.protein += protein;
    totals.fat += fat;
    totals.carb += carb;
    knownCount++;
    details.push({ name, amount: amountStr, grams, known: true, kcal, protein, fat, carb, matched: info.matched });
  }

  return {
    kcal: round(totals.kcal),
    protein: round(totals.protein),
    fat: round(totals.fat),
    carb: round(totals.carb),
    knownCount,
    totalCount: realCount,
    complete: knownCount === realCount && realCount > 0,
    details
  };
}

function round(n) {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

export { FOOD_NUTRITION, lookupNutrition, parseAmount };
