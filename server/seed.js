// 种子数据模块 —— 首次启动时初始化平台菜谱库
// 可被 server/index.js 自动调用，也可独立运行

import { createDB } from './db.js';
import { SecureStore } from './store.js';
import { randomBytes } from 'crypto';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

export const platformRecipes = [
  {
    title: '番茄炒蛋', category: '家常菜',
    description: '经典家常菜，酸甜开胃，10分钟搞定。',
    ingredients: [{ name: '番茄', amount: '2个' }, { name: '鸡蛋', amount: '3个' }, { name: '盐', amount: '适量' }, { name: '糖', amount: '1小勺' }, { name: '葱花', amount: '少许' }],
    steps: ['鸡蛋打散加少许盐搅匀。', '热油下蛋液炒至凝固盛出。', '番茄切块下锅炒出汁。', '加糖和盐，倒回鸡蛋翻炒。', '撒葱花出锅。'],
    image: '/images/tomato-egg.png'
  },
  {
    title: '宫保鸡丁', category: '川菜',
    description: '川菜经典，鸡肉嫩滑，花生香脆，微辣回甜。',
    ingredients: [{ name: '鸡胸肉', amount: '300g' }, { name: '花生米', amount: '50g' }, { name: '干辣椒', amount: '8个' }, { name: '花椒', amount: '1小把' }, { name: '生抽', amount: '2勺' }, { name: '醋', amount: '2勺' }, { name: '糖', amount: '1勺' }],
    steps: ['鸡胸肉切丁，加生抽、淀粉腌制15分钟。', '调宫保汁：生抽、醋、糖、水淀粉。', '热油爆香干辣椒和花椒。', '下鸡丁滑炒至变色。', '倒宫保汁，下花生米，大火收汁。'],
    image: '/images/kungpao-chicken.png'
  },
  {
    title: '清蒸鲈鱼', category: '粤菜',
    description: '鲜嫩清蒸，原汁原味，老少皆宜。',
    ingredients: [{ name: '鲈鱼', amount: '1条' }, { name: '姜', amount: '几片' }, { name: '葱', amount: '2根' }, { name: '蒸鱼豉油', amount: '3勺' }, { name: '食用油', amount: '2勺' }],
    steps: ['鲈鱼处理干净，背部划刀。', '铺姜片葱段，水开后蒸8分钟。', '倒掉盘中汁水，铺葱丝。', '淋蒸鱼豉油，浇热油。'],
    image: '/images/steamed-fish.png'
  },
  {
    title: '麻婆豆腐', category: '川菜',
    description: '麻辣鲜香，豆腐嫩滑，下饭神器。',
    ingredients: [{ name: '嫩豆腐', amount: '1盒' }, { name: '猪肉末', amount: '100g' }, { name: '豆瓣酱', amount: '1勺' }, { name: '花椒粉', amount: '适量' }, { name: '蒜末', amount: '适量' }, { name: '水淀粉', amount: '适量' }],
    steps: ['豆腐切块，焯水去豆腥。', '热油炒肉末至变色。', '下豆瓣酱和蒜末炒出红油。', '加水，下豆腐煮3分钟。', '勾芡，撒花椒粉。'],
    image: '/images/mapo-tofu.png'
  },
  {
    title: '可乐鸡翅', category: '家常菜',
    description: '甜咸适口，色泽红亮，小朋友最爱。',
    ingredients: [{ name: '鸡翅', amount: '8个' }, { name: '可乐', amount: '1罐' }, { name: '生抽', amount: '2勺' }, { name: '姜', amount: '几片' }, { name: '料酒', amount: '1勺' }],
    steps: ['鸡翅两面划刀，焯水去腥。', '热油煎至两面金黄。', '加料酒、生抽、姜片。', '倒可乐没过鸡翅，小火炖15分钟。', '大火收汁。'],
    image: '/images/cola-wings.png'
  },
  {
    title: '蒜蓉西兰花', category: '素食',
    description: '清爽脆嫩，蒜香浓郁，健康低脂。',
    ingredients: [{ name: '西兰花', amount: '1颗' }, { name: '蒜', amount: '4瓣' }, { name: '盐', amount: '适量' }, { name: '蚝油', amount: '1勺' }],
    steps: ['西兰花掰小朵，焯水1分钟。', '热油爆香蒜末。', '下西兰花大火快炒。', '加盐和蚝油调味。'],
    image: '/images/garlic-broccoli.png'
  },
  {
    title: '红烧肉', category: '家常菜',
    description: '肥而不腻，入口即化，经典硬菜。',
    ingredients: [{ name: '五花肉', amount: '500g' }, { name: '冰糖', amount: '20g' }, { name: '生抽', amount: '3勺' }, { name: '老抽', amount: '1勺' }, { name: '八角', amount: '2个' }, { name: '桂皮', amount: '1小段' }],
    steps: ['五花肉切块，冷水下锅焯水。', '小火炒糖色。', '下肉块翻炒上色。', '加生抽老抽、八角桂皮和热水。', '小火炖1小时，大火收汁。'],
    image: '/images/braised-pork.png'
  },
  {
    title: '酸辣土豆丝', category: '家常菜',
    description: '酸辣爽脆，快手小炒。',
    ingredients: [{ name: '土豆', amount: '2个' }, { name: '干辣椒', amount: '4个' }, { name: '醋', amount: '2勺' }, { name: '盐', amount: '适量' }, { name: '花椒', amount: '少许' }],
    steps: ['土豆切细丝，泡水去淀粉。', '热油爆香花椒和干辣椒。', '下土豆丝大火快炒。', '淋醋，加盐，炒匀。'],
    image: '/images/hot-sour-potato.png'
  },
  {
    title: '紫菜蛋花汤', category: '汤羹',
    description: '清淡鲜美，5分钟快手汤。',
    ingredients: [{ name: '紫菜', amount: '1小把' }, { name: '鸡蛋', amount: '2个' }, { name: '虾皮', amount: '少许' }, { name: '盐', amount: '适量' }, { name: '香油', amount: '几滴' }],
    steps: ['水烧开，下紫菜和虾皮。', '淋入蛋液成蛋花。', '加盐，滴香油。'],
    image: '/images/seaweed-soup.png'
  },
  {
    title: '鱼香肉丝', category: '川菜',
    description: '咸甜酸辣兼备，鱼香味十足。',
    ingredients: [{ name: '里脊肉', amount: '250g' }, { name: '木耳', amount: '适量' }, { name: '胡萝卜', amount: '半根' }, { name: '泡椒', amount: '2勺' }, { name: '鱼香汁', amount: '适量' }],
    steps: ['肉丝加盐淀粉腌制。', '调鱼香汁（生抽、醋、糖、水淀粉）。', '滑炒肉丝至变色盛出。', '炒泡椒、木耳、胡萝卜丝。', '回锅肉丝，倒鱼香汁收汁。'],
    image: '/images/yuxiang-pork.png'
  }
];

/**
 * 向已有 db 实例写入平台菜谱种子数据（幂等：已初始化则跳过）
 */
export function seedPlatformRecipes(db) {
  if (db.isInitialized()) return 0;
  let n = 0;
  for (const r of platformRecipes) {
    db.createRecipe({ ...r, source: 'platform' });
    n++;
  }
  db.setInitialized(true);
  return n;
}

// 独立运行时：创建存储并写入种子
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const DATA_DIR = process.env.DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
  function getMasterKey() {
    const keyFile = path.join(DATA_DIR, '.masterkey');
    if (process.env.MASTER_KEY) return Buffer.from(process.env.MASTER_KEY, 'hex');
    if (fs.existsSync(keyFile)) return Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    const key = randomBytes(32);
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(keyFile, key.toString('hex'), 'utf8');
    return key;
  }
  const store = new SecureStore({ dataDir: DATA_DIR, masterKey: getMasterKey() });
  const db = createDB(store);
  const n = seedPlatformRecipes(db);
  console.log(n ? `已写入 ${n} 条平台菜谱` : '数据已初始化，跳过');
  console.log(`当前数据版本: ${db.currentVersion()}`);
}
