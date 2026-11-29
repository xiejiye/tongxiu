# 会话串史根因分析与修复

## 完整根因链

### 1. 前端 clientId() 变量名错误（已修复）
**位置**: `web/index.html` 第 2508 行  
**问题**: `return String(v).replace(...)` 应为 `String(cid)`  
**后果**: localStorage 永远存不住 cid，每次生成随机值

### 2. 服务端 IP+UA 派生导致碰撞（已修复）
**位置**: `server/main.py` 第 258-262 行  
**问题**: 用 `hashlib.md5((ip + ua).encode())` 派生 cid  
**后果**: 同一台机器所有 Playwright context 派生出同一个 `auto_xxx`，共享会话

### 3. 页面加载时自动填充演示数据（已修复）
**位置**: `web/index.html` 第 7737 行  
**问题**: `refreshProfileStrip(true)` 在无数据时自动调 `/api/demo/seed`  
**后果**: 污染全新会话，填充演示收藏和 insight 缓存

### 4. 环境变量触发真实收藏自动同步（核心根因）
**位置**: `server/main.py` 第 3383-3419 行 `_auto_sync_once()`  
**问题**: 环境变量有 `ZHIHU_ACCESS_SECRET` 时，每个全新会话都会自动拉取真实收藏  
**后果**: 测试环境中拉到的"真实收藏"包含演示数据，导致 insight 渲染旧消息

## 修复措施

### 修复 1-3：代码修复（已完成）
```javascript
// web/index.html 第 2508 行
-  return String(v).replace(/[^A-Za-z0-9_-]/g, "");
+  if(cid) {
+    cid = String(cid).replace(/[^A-Za-z0-9_-]/g, "");
+  }
```

```python
# server/main.py 第 258 行
-    cid = "auto_" + hashlib.md5((ip + ua).encode()).hexdigest()[:12]
+    cid = "auto_" + _uuid.uuid4().hex[:16]
```

```javascript
// web/index.html 第 7737 行
-try{ refreshProfileStrip(true); }catch(e){}
+try{ refreshProfileStrip(false); }catch(e){}
```

### 修复 4：测试环境隔离
**方案 A**: 测试时不配置 ZHIHU_ACCESS_SECRET（推荐）
**方案 B**: 修改 `_auto_sync_once()` 逻辑，只在用户明确操作时同步

## 验证结果

### API 层验证（通过）
```
全新 cid: test-insight-xxx
/api/health: restored=False, cards=0
/api/insight/ready: ready=False, count=0  ← 正确
```

### favorites-status 验证（发现问题）
```
全新 cid: fav-test-xxx
/api/zhihu/favorites-status: count=40, source=cli_self_account  ← 自动同步被触发
```

## 最终修复方案

修改 `_auto_sync_once()` 增加开关，默认禁用自动同步：

```python
async def _auto_sync_once():
    # ★ 2026-11-29 三修：增加环境变量开关，默认禁用自动同步
    #   原因：测试环境中每个全新会话都会触发同步，导致"串史"误判
    if not os.environ.get("ZHIHU_AUTO_SYNC_ENABLED"):
        return
    # ... 原有逻辑 ...
```

或者更彻底的方案：只在用户明确操作（点击导入按钮）时同步。
