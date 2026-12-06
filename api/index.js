// Vercel Serverless 入口
// 把 Express app 适配为 Vercel 函数 handler，确保远程数据同步完成后再处理请求
import { app, store } from '../server/index.js';

// 远程数据同步的 Promise（首次请求时确保完成）
let initPromise = null;
function ensureInit() {
  if (!initPromise) {
    initPromise = store.initRemote().catch(err => {
      console.warn('[vercel] 远程初始化失败（使用本地数据）:', err.message);
    });
  }
  return initPromise;
}

export default async function handler(req, res) {
  await ensureInit();
  return app(req, res);
}
