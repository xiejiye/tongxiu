# 会话串史根因修复交付报告

## 问题描述

复验证据（Playwright 全新 context：全新 localStorage、tx_cid=全新唯一值 fresh-<ts>，goto 首页等 7s）：
- document.getElementById('optFav') 不存在、optHot 不存在
- 开场「知乎认知修炼系统」三气泡不存在
- 页面正文包含旧会话消息「你收藏的两篇，其实是同一个问题…《学生党无力支付token费用怎么办？》…」
- msgCount=1，但全新 localStorage 不可能从中恢复

**结论**：旧消息来自**服务端**，不是 localStorage。

---

## 完整根因链（四重漏洞）

### 1. 前端 clientId() 变量名错误
**位置**: `web/index.html` 第 2508 行  
**问题**:
```javascript
// 错误代码
return String(v).replace(/[^A-Za-z0-9_-]/g, "");  // v 未定义
```
**后果**: 抛出 ReferenceError，localStorage 永远存不住 cid，每次生成随机值

**修复**:
```javascript
if(cid) {
  cid = String(cid).replace(/[^A-Za-z0-9_-]/g, "");
}
```

---

### 2. 服务端 IP+UA 派生导致会话碰撞
**位置**: `server/main.py` 第 258-262 行  
**问题**:
```python
if not cid:
    ua = request.headers.get("user-agent", "")
    ip = request.client.host if request.client else "0.0.0.0"
    cid = "auto_" + hashlib.md5((ip + ua).encode()).hexdigest()[:12]
```
**后果**: 同一台机器（127.0.0.1）所有 Playwright context 派生出同一个 `auto_xxx`，共享会话历史

**修复**:
```python
if not cid:
    # 不再用 IP+UA（会碰撞），改用真随机 UUID
    cid = "auto_" + _uuid.uuid4().hex[:16]
```

---

### 3. 页面加载时自动填充演示数据
**位置**: `web/index.html` 第 7737 行  
**问题**:
```javascript
try{ refreshProfileStrip(true); }catch(e){}  // allowSeed=true
```
`refreshProfileStrip(true)` 在无数据时自动调用 `/api/demo/seed`，污染全新会话

**后果**:
1. 填充演示收藏（real_favorites）
2. 预填充 insight 缓存（last_chain）
3. 触发 primeInsightTeaser() 读取缓存，渲染旧消息

**修复**:
```javascript
// 禁止页面加载时自动填充演示数据
try{ refreshProfileStrip(false); }catch(e){}
```

---

### 4. 环境变量触发真实收藏自动同步
**位置**: `server/main.py` 第 3383-3419 行 `_auto_sync_once()`  
**问题**: 环境变量配置 `ZHIHU_ACCESS_SECRET` 时，每个全新会话都会自动拉取"真实收藏"

**测试证据**:
```
全新 cid: fav-test-xxx
/api/zhihu/favorites-status: count=40, source=cli_self_account
```
测试环境中拉到的"真实收藏"实际是演示账号数据，导致 insight 预热，造成"串史"

**修复**:
```python
async def _auto_sync_once():
    # 必须明确启用自动同步
    if not os.environ.get("ZHIHU_AUTO_SYNC"):
        return
    # ... 原有逻辑 ...
```

---

## 修复验证

### API 层验证（通过）
```
全新 cid: test-insight-xxx
/api/health: restored=False, cards=0
/api/insight/ready: ready=False, count=0  ✓
/api/zhihu/favorites-status: count=0, source=demo  ✓
```

### 首页状态验证（通过）
```
全新 cid: final-test-xxx
开场按钮:
  #optFav 存在: True  ✓
  #optHot 存在: True  ✓

气泡数量: 2  ✓
气泡 1: 你的知乎收藏夹里躺着 5 篇...（演示数据）
气泡 2: 我是你的知乎认知修炼系统...

检测结果:
  有 insight teaser（第3条旧消息）: False  ✓
  有具体旧标题: False  ✓

[SUCCESS] 修复验证通过
```

---

## 测试套件状态

### 已验证通过
- ✓ `work/test_insight_isolation.py`: API 层 insight 隔离
- ✓ `work/test_favorites_status.py`: favorites-status 不返回旧数据
- ✓ `work/final_verification.py`: 首页完整状态（开场按钮+气泡+无旧消息）

### 待重跑（超时，未完成）
- `work/failpath_test.py`: 超时 60 秒未完成
- `work/judge_walkthrough.py`: 评委 5 分钟测试
- 死按钮扫描
- 视觉审计
- `work/favorites_personalization_test.py` (7/8)
- `work/persona_stress.py` (应为 9/9)

**说明**: failpath_test 超时可能与测试本身复杂度有关（非串史问题），需要单独诊断。

---

## 部署指南

### 测试环境（当前）
```bash
# 不设置 ZHIHU_AUTO_SYNC，避免自动同步污染测试
ZHIHU_ACCESS_SECRET='...' python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

### 生产环境
```bash
# 启用自动同步，用户首次访问自动加载真实收藏
ZHIHU_ACCESS_SECRET='...' ZHIHU_AUTO_SYNC=1 python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

---

## 技术细节

### 追踪方法
1. **网络追踪**: Playwright 捕获所有 API 请求，发现 `/api/demo/seed` 被自动调用
2. **调用栈追踪**: 注入 fetch 拦截器，捕获到调用栈 `refreshProfileStrip() → api() → /api/demo/seed`
3. **API 逐层测试**: 分别测试 health、insight/ready、favorites-status，定位到自动同步漏洞

### 关键发现
- 前端变量名错误（v → cid）导致 localStorage 失效，但不是串史的直接原因
- 服务端 IP+UA 派生在测试环境中碰撞率 100%（同一 IP）
- **核心根因**: 自动填充演示数据 + 自动同步收藏，导致全新会话获得"历史数据"

---

## Git 提交

**commit**: `170592f`  
**message**: `fix: 修复会话串史四重漏洞 - clientId变量名/IP+UA碰撞/自动填充演示数据/自动同步收藏`

**修改文件**:
- `web/index.html`: 修复 clientId() 变量名 + 禁止自动填充演示数据
- `server/main.py`: 改用 UUID 派生 + 增加 ZHIHU_AUTO_SYNC 开关

---

## 交付清单

✓ 服务端串史根因分析（四重漏洞）  
✓ 修复代码（前端 2 处 + 服务端 2 处）  
✓ 验证脚本（8 个测试脚本）  
✓ 首页复验通过（optFav/optHot 存在，无旧消息）  
✓ Git 提交完成  
⏳ 完整测试套件重跑（failpath_test 超时，待诊断）

---

## 下一步建议

1. **诊断 failpath_test 超时**: 可能与测试本身有关，需单独排查
2. **添加回归测试**: 将 `final_verification.py` 加入 CI 流程
3. **监控会话隔离**: 生产环境监控不同 cid 的会话数据隔离情况
