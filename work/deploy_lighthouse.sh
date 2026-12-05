#!/usr/bin/env bash
# 认知修炼系统 · Linux 服务器一键部署（腾讯云轻量 / 阿里云 / 任意 Ubuntu 22.04+）
#
# 用法（在服务器上，把本仓库上传到 /opt/tongxiu 后）：
#   cd /opt/tongxiu && sudo bash work/deploy_lighthouse.sh
#
# 可选环境变量：
#   PORT=8000                    对外端口（默认 8000）
#   ZHIHU_ACCESS_SECRET=xxx      知乎 Access Secret（必填才能读本人收藏）
#   ZHIHU_OAUTH_APP_ID=xxx       OAuth（可选）
#   ZHIHU_OAUTH_APP_KEY=xxx
#   ZHIHU_OAUTH_REDIRECT_URI=https://你的域名/api/zhihu/oauth-callback
set -euo pipefail

PORT="${PORT:-8000}"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IMAGE="tongxiu:latest"
CONTAINER="tongxiu"

echo "==> 应用目录: $APP_DIR"
echo "==> 对外端口: $PORT"

if ! command -v docker >/dev/null 2>&1; then
  echo "==> 安装 Docker ..."
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y
    apt-get install -y docker.io
  elif command -v yum >/dev/null 2>&1; then
    yum install -y docker
  else
    echo "!! 无法自动安装 Docker，请手动安装后重跑"; exit 1
  fi
  systemctl enable --now docker
fi

echo "==> 构建镜像（首次约 2-4 分钟）..."
docker build -t "$IMAGE" "$APP_DIR"

echo "==> 重建容器 ..."
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true

ENV_ARGS=(-e "PORT=$PORT")
for k in ZHIHU_ACCESS_SECRET ZHIHU_OAUTH_APP_ID ZHIHU_OAUTH_APP_KEY ZHIHU_OAUTH_REDIRECT_URI; do
  v="${!k:-}"
  if [ -n "$v" ]; then ENV_ARGS+=(-e "$k=$v"); echo "    已注入 $k"; fi
done

# 数据目录持久化（sqlite）：容器内 /app/server/data ↔ 宿主机 ./server-data
mkdir -p "$APP_DIR/server-data"

docker run -d --name "$CONTAINER" --restart unless-stopped \
  -p "$PORT:$PORT" \
  "${ENV_ARGS[@]}" \
  -v "$APP_DIR/server-data:/app/server/data" \
  "$IMAGE"

echo "==> 等待启动 ..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PORT/api/health" || true)
  if [ "$code" = "200" ]; then break; fi
  sleep 2
done

IP=$(curl -s -m 5 ifconfig.me 2>/dev/null || echo "<服务器公网IP>")
echo
echo "=============================================="
echo " 部署完成"
echo " 健康检查: $(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/health")"
echo " 访问地址: http://$IP:$PORT/"
echo " OAuth回调: http://$IP:$PORT/api/zhihu/oauth-callback"
echo "=============================================="
echo "提示：云厂商安全组需放行 $PORT 端口；查看日志：docker logs -f $CONTAINER"