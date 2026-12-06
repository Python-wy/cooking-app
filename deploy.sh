#!/usr/bin/env bash
# 做菜App — 一键推送 GitHub 部署脚本
# 用法:
#   ./deploy.sh <GitHub用户名> <PersonalAccessToken> <仓库名>
# 示例:
#   ./deploy.sh myuser ghp_xxxxxxxxxxxx cooking-app
set -e

GITHUB_USER="${1:-}"
GH_TOKEN="${2:-}"
REPO_NAME="${3:-cooking-app}"

echo "============================================"
echo "做菜App — 部署到 Render"
echo "============================================"

# 校验参数
if [ -z "$GITHUB_USER" ] || [ -z "$GH_TOKEN" ]; then
  echo "❌ 缺少参数。用法:"
  echo "   ./deploy.sh <GitHub用户名> <PersonalAccessToken>"
  echo ""
  echo "   获取 Token:"
  echo "   1. 访问 https://github.com/settings/tokens?type=beta"
  echo "   2. 点 Generate new token，勾选 repo 权限"
  echo "   3. 复制 token 粘贴到第二参数"
  exit 1
fi

cd "$(dirname "$0")"

echo ""
echo "📦 步骤 1: 检查代码状态..."
git status --short
if [ -n "$(git status --porcelain)" ]; then
  echo "   ⚠️  有未提交的改动，先提交..."
  git add -A
  git commit -m "更新部署代码"
fi

echo ""
echo "🔗 步骤 2: 设置 GitHub 远端..."
# 带 token 的远端 URL（推送后凭证已缓存）
REMOTE_URL="https://${GH_TOKEN}@github.com/${GITHUB_USER}/${REPO_NAME}.git"
# 测试远端是否已存在（允许新建）
if git ls-remote "$REMOTE_URL" >/dev/null 2>&1; then
  echo "   ✅ 远端仓库已存在"
else
  echo "   ⚠️  远端仓库 ${GITHUB_USER}/${REPO_NAME} 可能不存在"
  echo "   请先到 https://github.com/new 创建同名仓库（选 Private，不加 README）"
  echo "   然后重新运行本脚本。"
  exit 1
fi

if git remote | grep -q origin; then
  git remote set-url origin "$REMOTE_URL"
else
  git remote add origin "$REMOTE_URL"
fi

echo ""
echo "🚀 步骤 3: 推送代码到 GitHub..."
git branch -M main
git push -u origin main 2>&1 | sed 's/https:\/\/[^@]*@/https:\/\/****@/g'

echo ""
echo "🧹 步骤 4: 清除本地凭证缓存..."
# 避免 token 留在 URL 里
git remote set-url origin "https://github.com/${GITHUB_USER}/${REPO_NAME}.git"
git credential approve <<EOF
protocol=https
host=github.com
EOF
git config credential.helper store 2>/dev/null || true

echo ""
echo "============================================"
echo "✅ 推送完成！"
echo "============================================"
echo ""
echo "📋 下一步（需你在 Render 网页操作，约 2 分钟）:"
echo ""
echo "   1. 访问 https://render.com"
echo "      （若未注册，用 GitHub 账号注册并授权）"
echo ""
echo "   2. 访问 https://dashboard.render.com/select-repo"
echo ""
echo "   3. 点击 Connect 选择仓库: ${GITHUB_USER}/${REPO_NAME}"
echo ""
echo "   4. 确认配置（render.yaml 已自动读取）:"
echo "      - Plan: Free"
echo "      - Build: npm install"
echo "      - Start: npm start"
echo "      - 磁盘: 已配置 1GB 持久磁盘"
echo ""
echo "   5. 点 Create Web Service，等 3-5 分钟部署完成"
echo ""
echo "   6. 拿到地址后（形如 https://xxx.onrender.com），"
echo "      告诉我，我帮你更新 APK 并重新打包"
echo ""
echo "============================================"