# 参考项目调研 · 间隔重复与记忆层

> 调研时间：2026-11-26
> 目的：We 的产品「学完即结束」，缺少遗忘曲线。查成熟开源项目怎么做的。

---

## 一、找到的关键项目（GitHub API 实搜，星数为实测）

| 项目 | 星 | 做了什么 | 对我们有用的部分 |
|---|---|---|---|
| `mem0ai/mem0` | ★69,495 | AI Agent 记忆层 | 记忆的增删改查抽象 |
| `memvid/memvid` | ★17,441 | 单文件记忆层，替代复杂 RAG | 轻量存储思路 |
| `AgriciDaniel/claude-obsidian` | ★16,774 | 自组织 AI 第二大脑 | 知识自组织 |
| `EverMind-AI/EverOS` | ★14,010 | 本地优先、Markdown 原生记忆层 | 用户拥有数据 |
| **`pieralukasz/true-recall`** | ★68 | **FSRS v6 间隔重复 + AI 生成闪卡** | **★ 核心参考** |
| `hluaguo/learn-faster-kit` | ★410 | AI 学习教练 + 间隔重复 + FASTER 框架 | 学习流程设计 |

---

## 二、最重要发现：FSRS v6

`true-recall` 用的是 **FSRS（Free Spaced Repetition Scheduler）v6**，目前公认最先进的间隔重复算法，替代了老旧的 SM-2（Anki 早期用过）。

### 它比 SM-2 强在哪
- **21 个可训练参数**，而不是 SM-2 的固定公式
- 用用户的真实复习历史训练参数，400+ 次复习后完成个性化
- 三要素模型：**Stability（稳定性）/ Difficulty（难度）/ Retrievability（可提取性）**

### 核心概念（从源码读到的实际字段）
```
Card = {
  stability: number      // 记忆稳定性（天）：遗忘到 90% 所需时间
  difficulty: number     // 难度 1-10
  reps: number           // 复习次数
  lapses: number         // 遗忘次数
  state: New | Learning | Review | Relearning
  due: Date              // 下次到期
  scheduled_days: number
  last_review: Date
}
```

### 关键公式（FSRS 的记忆衰减模型）
```
R(t, S) = (1 + FACTOR * t / S) ^ DECAY

其中：
  R = 可提取性（回忆成功的概率）
  t = 距上次复习的天数
  S = 稳定性
  DECAY = -0.5   （FSRS v6 默认）
  FACTOR = 19/81 （使 R(S, S) = 0.9，即稳定性定义为「保留率降到 90% 的天数」）
```

验证：t = S 时，R = (1 + 19/81 * 1)^(-0.5) = (100/81)^(-0.5) = 9/10 = **0.9** ✓

### 难度更新（成功复习时提高稳定性）
```
S' = S * (1 + e^(w8) * (11 - D) * S^(-w9) * (e^(w10*(1-R)) - 1) * hardPenalty * easyBonus)
```
其中 w8..w10 是可训练权重，D 是难度，R 是当前可提取性。

---

## 三、我们的产品问题

当前实现：**学完 → 得技能卡 → 结束**。没有任何复习机制。

学员 7 天后忘掉 70%，产品却认为「已掌握」。这是学习类产品的根本缺陷，评委会问：
> 「你凭什么说他学会了？一周后还记得吗？」

### 应当补什么
1. **每张技能卡有 FSRS 状态**（stability / difficulty / due）
2. **首页显示「今天该复习的 N 张卡」**
3. **复习时用轻档验证**（一句话反问）判定 R 是否还高
4. **可提取性衰减可视化**（让用户看到「这张卡快忘了」）

---

## 四、实现方案（纯 Python，无外部依赖）

不引入 ts-fsrs（Node 生态），用 Python 实现核心子集：

```python
DECAY = -0.5
FACTOR = 19 / 81

def retrievability(elapsed_days, stability):
    """当前可提取性（0-1）"""
    if stability <= 0: return 0.0
    return (1 + FACTOR * elapsed_days / stability) ** DECAY

def init_stability(rating):
    """首次学习：按评分给初始稳定性"""
    # rating: 1=Again 2=Hard 3=Good 4=Easy
    return {1: 0.5, 2: 1.5, 3: 3.0, 4: 8.0}[rating]

def next_stability(S, D, R, rating):
    """复习后的新稳定性"""
    if rating == 1:  # 忘了：稳定性重置并降低
        return max(0.3, S * 0.3)
    bonus = {2: 0.8, 3: 1.0, 4: 1.3}[rating]
    # 简化版：R 越低（越接近忘），间隔增长越多
    growth = 1 + (2.5 - 1.5 * R) * (11 - D) / 10
    return max(S + 0.1, S * growth * bonus)

def next_interval(S, target_R=0.9):
    """按目标保留率算下次间隔（天）"""
    return max(1, round(S / FACTOR * (target_R ** (1/DECAY) - 1)))
```

这比完整 FSRS 简化，但保留了核心：**稳定性随成功复习增长、随遗忘重置、检索越难增长越大**。

---

## 五、诚实说明实现边界

- 完整 FSRS v6 有 21 个权重 + 参数训练（需要 400+ 复习记录）。我们**不做参数训练**，用固定权重。
- 我们**不复刻完整公式**（w8..w10 的具体数值需从 ts-fsrs 源码取，本次因 API 限流未取到），只实现衰减模型 + 简化增长规则。
- 这样做的取舍：对黑客松 Demo 足够（能演示「越久越容易忘」「复习后间隔变长」），但不是学术级精确。
