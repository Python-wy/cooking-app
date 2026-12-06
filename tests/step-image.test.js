// 步骤图片功能 —— 数据层 + API + 前端资源测试
import { test, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'stepimg-'));

let app, db, server, BASE;

before(async () => {
  process.env.DATA_DIR = TEST_DATA;
  process.env.MASTER_KEY = 'a'.repeat(64);
  process.env.ADMIN_TOKEN = 't';
  ({ app, db } = await import(path.join(ROOT, 'server/index.js')));
  server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(TEST_DATA, { recursive: true, force: true });
});

test('sanitizeSteps 兼容字符串与对象、过滤空步骤', () => {
  const s = db.sanitizeSteps(['打蛋', '   ', { text: ' 炒蛋 ', image: '/uploads/x.png' }, '', { text: '' }]);
  assert.equal(s.length, 2);
  assert.deepEqual(s[0], { text: '打蛋', image: '' });
  assert.deepEqual(s[1], { text: '炒蛋', image: '/uploads/x.png' });
});

test('API 创建菜谱保存带图步骤并读取', async () => {
  const reg = await (await fetch(`${BASE}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'step', email: 'step@x.com', password: '123456' })
  })).json();
  const token = reg.data.token;
  const created = await (await fetch(`${BASE}/api/recipes`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({
      title: '步骤图菜谱', category: '家常菜',
      ingredients: [{ name: '面粉', amount: '200', unit: 'g' }],
      steps: [
        { text: '和面', image: '/uploads/step1.png' },
        { text: '醒发', image: '' },
        '直接字符串步骤'
      ]
    })
  })).json();
  const id = created.data.id;
  const detail = (await (await fetch(`${BASE}/api/recipes/${id}`)).json()).data;
  assert.equal(detail.steps.length, 3, '应有3步');
  assert.equal(detail.steps[0].text, '和面');
  assert.equal(detail.steps[0].image, '/uploads/step1.png', '步骤应带图');
  assert.equal(detail.steps[1].image, '', '无图步骤应为空字符串');
  assert.equal(detail.steps[2].text, '直接字符串步骤', '旧字符串步骤应兼容');
});

test('前端含步骤编辑器资源与步骤图展示', async () => {
  const js = await (await fetch(`${BASE}/js/app.js`)).text();
  assert.ok(js.includes('initStepEditor'), '应有步骤编辑器初始化');
  assert.ok(js.includes('addStep'), '应有添加步骤');
  assert.ok(js.includes('removeStep'), '应有删除步骤');
  assert.ok(js.includes('onStepImgPick'), '应有步骤图片上传');
  assert.ok(js.includes('collectSteps'), '应有收集步骤');
  assert.ok(js.includes('step-row'), '应使用步骤行类名');
  assert.ok(js.includes('step-text-input'), '应有步骤文本输入');
  assert.ok(js.includes('step-img'), '应有步骤图展示');

  const css = await (await fetch(`${BASE}/css/style.css`)).text();
  assert.ok(css.includes('.step-row'), '应有步骤编辑器样式');
  assert.ok(css.includes('.step-img-btn'), '应有步骤加图按钮样式');
  assert.ok(css.includes('.step-preview'), '应有步骤预览样式');
  assert.ok(css.includes('.step-text-input'), '应有步骤输入样式');
});

test('onStepImgPick 正确解构 url 字符串（防图片不显示回归）', async () => {
  const js = await (await fetch(`${BASE}/js/app.js`)).text();
  // 步骤图上传必须解构出 url 字符串，不能直接把整个返回对象赋给 image
  const idx = js.indexOf('async function onStepImgPick');
  const block = js.slice(idx, idx + 300);
  assert.ok(block.includes('const { url } = await uploadImage'), '应解构 url 字符串');
  // 错误模式：直接把返回对象赋给 image（会渲染成 [object Object]）
  assert.ok(!block.includes('const url = await uploadImage'), '不应直接把对象赋给 image');
});

test('步骤图自适应原始比例（不裁剪）', async () => {
  const css = await (await fetch(`${BASE}/css/style.css`)).text();
  const idx = css.indexOf('.step-item .step-img img');
  const block = css.slice(idx, idx + 200);
  // 应保持原始比例，不裁切
  assert.ok(block.includes('object-fit: contain'), '步骤图应 object-fit:contain 不裁切');
  // 不应再用固定 4:3 裁剪
  const wrapperIdx = css.indexOf('.step-item .step-img {');
  const wrapperBlock = css.slice(wrapperIdx, wrapperIdx + 300);
  assert.ok(!wrapperBlock.includes('aspect-ratio: 4/3'), '不应强制 4:3 裁剪');
  assert.ok(wrapperBlock.includes('cursor: zoom-in'), '应有放大光标提示');
});

test('步骤图文纵向排版（图独占一行，文字在下方占满宽度）', async () => {
  const js = await (await fetch(`${BASE}/js/app.js`)).text();
  const css = await (await fetch(`${BASE}/css/style.css`)).text();

  // 结构：每步用 .step-item 容器包裹图片与文字
  const stepIdx = js.indexOf('class="step-item"');
  assert.ok(stepIdx > 0, '应有 .step-item 步骤容器');
  const stepBlock = js.slice(stepIdx, stepIdx + 400);
  assert.ok(stepBlock.includes('step-img'), '容器内应有步骤图');
  assert.ok(stepBlock.includes('step-text'), '容器内应有步骤文字');

  // 纵向流：图与文字上下堆叠，不再挤在同一行内联流
  assert.ok(css.includes('.step-item { display: flex; flex-direction: column;'), '步骤容器应纵向堆叠');
  // 文字独占一行、正常换行
  const textIdx = css.indexOf('.step-item .step-text {');
  const textBlock = css.slice(textIdx, textIdx + 250);
  assert.ok(textBlock.includes('width: 100%'), '文字应占满宽度');
  assert.ok(textBlock.includes('word-break: break-word'), '文字应正常换行');
  // li 本身不应是 flex（避免与编号圆点的绝对定位冲突）
  const liIdx = css.indexOf('.step-list li {');
  assert.ok(!css.slice(liIdx, liIdx + 200).includes('flex-direction'), 'li 不应改为纵向 flex');
});

test('图片灯箱（无损放大查看原图）', async () => {
  const js = await (await fetch(`${BASE}/js/app.js`)).text();
  assert.ok(js.includes('function openLightbox'), '应有灯箱打开函数');
  assert.ok(js.includes('function closeLightbox'), '应有灯箱关闭函数');
  assert.ok(js.includes('window.openLightbox'), '灯箱应暴露为全局');
  assert.ok(js.includes('window.closeLightbox'), '关闭应暴露为全局');
  // 详情页步骤图应可点击放大
  const stepImgIdx = js.indexOf('class="step-img"');
  const stepImgBlock = js.slice(stepImgIdx, stepImgIdx + 200);
  assert.ok(stepImgBlock.includes('openLightbox'), '步骤图应可点击放大');

  const css = await (await fetch(`${BASE}/css/style.css`)).text();
  assert.ok(css.includes('.lightbox'), '应有灯箱遮罩样式');
  assert.ok(css.includes('.lightbox img'), '应有灯箱图片样式');
  assert.ok(css.includes('.lightbox-close'), '应有灯箱关闭按钮样式');
  assert.ok(css.includes('.lightbox.show'), '应有显示态样式');
});
