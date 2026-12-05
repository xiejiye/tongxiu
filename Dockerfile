# 认知修炼系统 · CloudBase 云托管 / 任意 Docker 平台
# 2026-12-05：官方 FAQ 明确「常规项目推荐 CloudBase 等一站式部署平台」，
#   AiWorks 限「前端+Node、不含数据库写入」，本项目是 Python FastAPI + sqlite，故走 Docker。
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# 依赖层单独缓存
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# 应用代码
COPY server ./server
COPY web ./web
COPY docs ./docs
COPY README.md Procfile ./

# 运行时数据目录（容器内临时；CloudBase 如需持久化可挂 CFS 到 /app/server/data）
RUN mkdir -p /app/server/data

ENV PORT=8000
EXPOSE 8000

# 云托管会注入 PORT；本地默认 8000
CMD ["sh", "-c", "uvicorn server.main:app --host 0.0.0.0 --port ${PORT:-8000}"]