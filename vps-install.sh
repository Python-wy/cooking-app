#!/usr/bin/env bash
# 做菜App VPS 一键安装脚本（Ubuntu/Debian 通用）
# 用法：上传到 VPS 后执行 bash vps-install.sh

set -e
echo "=========================================="
echo "做菜App VPS 安装脚本"
echo "=========================================="

# 检查 root
if [ "$(id -u)" -ne 0 ]; then
  echo "❌ 请用 root 执行（或 sudo bash vps-install.sh）"
  exit 1
fi

echo ""
echo "📦 步骤 1/5：安装 Node.js 20"
if command -v node >/dev/null 2>&1; then
  echo "  Node 已安装：$(node -v)"
else
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
  echo "  ✅ Node 安装完成：$(node -v)"
fi

echo ""
echo "📂 步骤 2/5：部署应用目录"
APP_DIR="/opt/cooking-app"
mkdir -p "$APP_DIR"
cp -r package.json package-lock.json server public "$APP_DIR/"
cd "$APP_DIR"

echo ""
echo "🔧 步骤 3/5：安装依赖"
npm install --production --omit=dev

echo ""
echo "🔑 步骤 4/5：配置环境变量"
if [ ! -f .env ]; then
  cat > .env <<'ENVEOF'
PORT=3000
SUPABASE_URL=https://ciycurrpnensfdponnmk.supabase.co
SUPABASE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNpeWN1cnJwbmVuc2ZkcG9ubm1rIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NjU0NDAxNywiZXhwIjoyMTEyMTIwMDE3fQ.QlI6VzIYmWgFf8j4_uzX-IaS13GUi5fxHKR1qTp4Ah8
SUPABASE_BUCKET=cooking
SUPABASE_FILE=db.json.enc
MASTER_KEY=2ac037f799fd00641de1e7d6b826355f6f7a42773ecc8c31936cb66ea658b85f
ADMIN_TOKEN=fba224496d4cc691fede0b6fb094edf6
ENVEOF
  echo "  ✅ .env 已创建（含 Supabase 持久化配置）"
fi

echo ""
echo "⚙️  步骤 5/5：配置 systemd 自启动"
cat > /etc/systemd/system/cooking-app.service <<'SERVICEEOF'
[Unit]
Description=Cooking App Backend
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/cooking-app
EnvironmentFile=/opt/cooking-app/.env
ExecStart=/usr/bin/node server/index.js
Restart=always
RestartSec=5
User=root

[Install]
WantedBy=multi-user.target
SERVICEEOF

systemctl daemon-reload
systemctl enable cooking-app
systemctl restart cooking-app

sleep 2
echo ""
echo "=========================================="
echo "✅ 安装完成！"
echo "=========================================="
echo ""
echo "服务状态："
systemctl status cooking-app --no-pager | head -10
echo ""
echo "访问地址：http://$(curl -s ifconfig.me):3000"
echo ""
echo "常用命令："
echo "  systemctl status cooking-app    # 查看状态"
echo "  systemctl restart cooking-app   # 重启"
echo "  journalctl -u cooking-app -f    # 查看日志"