# -*- coding: utf-8 -*-
"""
修炼系统 · 持久化层（SQLite）

为什么需要：
原来所有学习数据（技能卡、知识地图、记忆状态、长期记忆）都在进程内存里。
服务一重启、容器一重建，用户几周的修炼全没了。
评委在现场刷新页面/重启服务就会看到「数据消失」——这是产品级和 Demo 级的分水岭。

设计：
- 单文件 SQLite（server/data/tongxiu.db），零外部依赖
- WAL 模式（读写不阻塞）+ busy_timeout（避免并发锁）
- 按 client_id 分区，与会话隔离一致
- 提供 save/load 两个原语 + 全量快照

注意：SQLite 只持久化「有价值的长期资产」，
不放临时状态（如当前对话历史，那是会话级数据，放内存即可）。
"""
import json
import os
import sqlite3
import threading
import time
from typing import Dict, List, Optional

# ★ 2026-12-05 SCF 部署：代码目录 /var/user 只读，只有 /tmp 可写。
#   用 COG_DATA_DIR 环境变量指到 /tmp/cog_data；本地不设则沿用 server/data。
_DB_DIR = os.environ.get("COG_DATA_DIR") or os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "data")
_DB_PATH = os.path.join(_DB_DIR, "tongxiu.db")

_lock = threading.Lock()
_ready = False


def _conn() -> sqlite3.Connection:
    os.makedirs(_DB_DIR, exist_ok=True)
    c = sqlite3.connect(_DB_PATH, timeout=15, check_same_thread=False)
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA synchronous=NORMAL")
    c.execute("PRAGMA busy_timeout=8000")
    return c


def init():
    """建表（幂等）"""
    global _ready
    with _lock:
        c = _conn()
        try:
            c.execute("""
                CREATE TABLE IF NOT EXISTS user_state (
                    client_id TEXT PRIMARY KEY,
                    payload   TEXT NOT NULL,
                    updated   REAL NOT NULL
                )
            """)
            c.execute("""
                CREATE TABLE IF NOT EXISTS skill_cards (
                    id        INTEGER PRIMARY KEY AUTOINCREMENT,
                    client_id TEXT NOT NULL,
                    skill     TEXT NOT NULL,
                    article   TEXT,
                    payload   TEXT NOT NULL,
                    created   REAL NOT NULL
                )
            """)
            c.execute("CREATE INDEX IF NOT EXISTS idx_cards_client ON skill_cards(client_id)")
            c.commit()
            _ready = True
        finally:
            c.close()


# 需要跨会话保留的字段（临时状态不存）
PERSIST_FIELDS = (
    "xp", "level", "persona",
    "cards",            # 技能卡（带稀有度）
    "memory_cards",     # FSRS 记忆状态
    "knowledge_map",    # 知识地图
    "long_memory",      # 结构化长期记忆
    "tree_lit",         # 点亮的技能节点
    "real_favorites",   # OAuth 拉到的真实收藏
    "real_user",
    "fav_source",       # 收藏来源（cli_self_account / import / oauth / demo）
    "fav_from_user",    # 是否用户本人真实数据（seed 不得覆盖）
    "stance_map",       # play4 Sprint2 玩法③：立场坐标（话题 → 我站的哪边 + 依据）
)


def save(client_id: str, session: Dict) -> bool:
    """把会话里有价值的字段落盘（整包快照，简单可靠）"""
    if not _ready:
        init()
    try:
        payload = {}
        for k in PERSIST_FIELDS:
            if k in session:
                v = session[k]
                # set 不能直接 JSON 化
                if isinstance(v, set):
                    v = sorted(v)
                payload[k] = v
        data = json.dumps(payload, ensure_ascii=False)
        with _lock:
            c = _conn()
            try:
                c.execute(
                    "INSERT INTO user_state(client_id, payload, updated) VALUES(?,?,?) "
                    "ON CONFLICT(client_id) DO UPDATE SET payload=excluded.payload, updated=excluded.updated",
                    (client_id, data, time.time()),
                )
                c.commit()
            finally:
                c.close()
        return True
    except Exception:
        return False


def load(client_id: str) -> Optional[Dict]:
    """读回会话快照（不存在返回 None）"""
    if not _ready:
        init()
    try:
        with _lock:
            c = _conn()
            try:
                row = c.execute(
                    "SELECT payload FROM user_state WHERE client_id=?", (client_id,)
                ).fetchone()
            finally:
                c.close()
        if not row:
            return None
        d = json.loads(row[0])
        # tree_lit 还原成 set
        if isinstance(d.get("tree_lit"), list):
            d["tree_lit"] = set(d["tree_lit"])
        return d
    except Exception:
        return None


def stats() -> Dict:
    """持久化层自检信息（给 /api/health 或监控用）"""
    if not _ready:
        init()
    try:
        with _lock:
            c = _conn()
            try:
                users = c.execute("SELECT COUNT(*) FROM user_state").fetchone()[0]
                size = os.path.getsize(_DB_PATH) if os.path.exists(_DB_PATH) else 0
            finally:
                c.close()
        return {"enabled": True, "users": users, "db_kb": round(size / 1024, 1),
                "path": _DB_PATH}
    except Exception as e:
        return {"enabled": False, "error": str(e)[:100]}


def clear(client_id: str) -> bool:
    """清空某个客户端的持久化数据（重置用）"""
    if not _ready:
        init()
    try:
        with _lock:
            c = _conn()
            try:
                c.execute("DELETE FROM user_state WHERE client_id=?", (client_id,))
                c.commit()
            finally:
                c.close()
        return True
    except Exception:
        return False
