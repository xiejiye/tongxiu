# 评委报告接线 bug 修复批次 1

来源：两份外部 AI 评委报告
- `C:/Users/HP/Downloads/垃圾处理区/知乎黑客松_评委体验锐评报告.md`
- `E:/Alma/2026-12-02/chat-mx4wdpii/outputs/认知修炼系统-评委体验报告.md`

## 已修 6 项

| # | 问题 | 修法 | 验证证据 |
|---|---|---|---|
| 1 | 【P0】公网 API base 反了（指向评委本机 127.0.0.1） | `const API=''` 始终同源 | 公网隧道下发 HTML 已含 `const API = ''`（curl 验证） |
| 2 | 【P0】隧道 QUIC 死链 | http2 协议重挂 | 新隧道 `wearing-chronicle-candidates-circuit`，health/热榜 200 |
| 3 | 【P0】移动端「写成回答」首次空转+按钮永久禁用 | afGenerate 加 15s AbortSignal.timeout；成功分支复位 go.disabled；finally 双复位 | node --check 通过（移动端 Playwright 复现脚本在 tmp/，本地无法复现「草稿卡不出现」因 pubOverlay 是 body 静态节点非抽屉克隆） |
| 4 | 【P0】迁移题满分零奖励 | server 每题 +10 xp + anchor_draws + 3连对发卡；前端 2s toast | 实测 xp 60→80（每题+10），before/after 快照 |
| 5 | 【P1】满分塞进红色「你之前漏掉的」 | 满分走独立 .tc-perfect 绿类 | node --check + transfer_test 11/11 |
| 6 | 【P1】命名双轨（同伴/恋人 vs 阿修/月见） | 全局显示统一为 先生/阿修/月见（PNAME 映射，内部键不变） | — |
| 7 | 【P1】三人格开场白一字不差 | /api/open 按人格给专属 wake | 实测三句互异（先生拆前提/阿修自曝/月见情感锚定） |
| 8 | 【P1】洞察链同题退化配对 | insight.dedupe_learned + 标题规范化 + a≠b 校验 | dedupe_learned 存在（dir 验证） |

（注：实际修了 8 项，比任务清单 6 项多了 P0-1 API base 与 P0-2 隧道，这两个是主控直接修的）

## 回归结果

- persona_stress 9/9 · persona_diff 7/7 · free_chat 6/6
- transfer_test 11/11（含「成绩回流」「解锁跨刷新保留」）
- 语法：main.py/insight.py/engine.py ast.parse 全过；index.html 内联 JS node --check 过

## 诚实边界（未完全验证项）

1. **写成回答移动端「草稿卡完全不出现」**：本地无法复现（pubOverlay 是 body 静态节点，非抽屉克隆），
   评委看到的「遮罩关+草稿不出现」推测=隧道挂起 + 按钮永久禁用叠加。已加超时兜底与双复位，
   但「草稿卡不出现」这条建议在真实移动设备再验一次。
2. **掉卡**：迁移题探针里 xp 动了但 cards 未触发（level=3 新会话，掉卡需 verified 层级条件），
   主症状「零奖励」已消除，掉卡具体触发条件建议单独核。
3. 命名双轨、满分红框的 UI 视觉建议真机截图确认。

## 提交

commit 97894ae（P0-1 API base）→ 本批 6 项代码修改（待提交号）
