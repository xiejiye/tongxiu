// 知辩（ZhiBian）· 顶栏「📖 使用手册」图文交互式弹窗
// 主界面保持极致简洁，全部功能详解、配图实景与快捷键速查统一收纳在此，按需随时打开查看。
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const SECTIONS = [
    {
      id: 'overview',
      tab: '✨ 产品总览',
      title: '知辩 · 刷知乎真知 · 辩底层逻辑',
      lead: '把吃灰的知乎收藏与全站高赞回答，重构为「极速精读 → 1v1 拆逻辑 → 10+N 人格圆桌 → 自定义人格工坊」四步思辨闭环。',
      img: 'assets/manual/cover.webp',
      caption: '知辩全景：0ms 刷知乎 + 1v1 辩论场 + 10+N 看山圆桌 + 自定义人格工坊',
      steps: [
        ['1. 真实知乎账号登录', '支持知乎官方 OAuth 一键登录（只读同步个人收藏，绝不代发任何内容），也可免登直接体验。'],
        ['2. 官方「看山」全程引导', '登录页、开场页与圆桌导播台由知乎官方吉祥物「看山」担任引导员，随时指引下一步玩法。'],
        ['3. 一键回流知乎原站', '每篇卡片与圆桌议题右上角均保留「📖 知乎原文 ↗」与「💬 评论区 ↗」，绝不伪造点赞与热评。'],
      ],
    },
    {
      id: 'feed',
      tab: '🔥 刷知乎与快捷键',
      title: '🔥 刷知乎 · 杂志级原文精读 + 键盘极速体验',
      lead: '把重点还给「原文在讲什么」：大字号结构化精读 + 3 条核心要点 + AI 锐评金句；多方争议透视默认像评论区一样收起，需要再一键展开。',
      img: 'assets/manual/feed.webp',
      caption: '刷知乎界面：顶部三源切换（精选推荐 / 知乎新文 / 我的收藏），右侧竖排快捷互动栏',
      hotkeys: [
        ['Space / ↓', '0ms 切下一篇'],
        ['F / ↑', '🔥 爽到了（同口味深挖）'],
        ['L', '👍 点赞并存入辩论库'],
        ['C', '💬 展开 / 收起多方争议透视'],
        ['D', '⚔️ 带当前话题进入 1v1 辩论场'],
        ['R', '🪑 拉进 10+N 人格看山圆桌'],
      ],
      steps: [
        ['三源随心切', '「精选推荐」兼顾新文与收藏；「知乎新文」实时抓取站内热议；「我的收藏」唤醒吃灰好文。'],
        ['隐式品味学习', '系统在后台默默结合你的停留时长、点赞与「爽到了」动态优化推荐，绝不弹出杂乱参数打扰阅读。'],
      ],
    },
    {
      id: 'debate',
      tab: '⚔️ 1v1 辩论场',
      title: '⚔️ 知友辩论场 · 拆穿逻辑漏洞的评论区外挂',
      lead: '在知乎评论区看到偷换概念或情绪抬杠，粘贴进来秒出逻辑 CT 扫描（漏洞 / 隐含前提 / 破防点）与可直接复制去知乎的高赞回复。',
      img: 'assets/hero_debate_arena.jpg',
      caption: '支持「⚖️ 客观公正（默认）」「🎭 10+N 人格玩法」「🤡 串子整活」三种辩论风格',
      steps: [
        ['三源一键开辩', '直接从「我的收藏 / 点赞文章 / 知乎热榜」挑选话题，或手动粘贴任意知乎评论开辩。'],
        ['真人评论区无限轮陪辩', '对手在知乎回复你后，把他的新回复粘进「真人评论区续辩」，军师团持续逐轮给反击弹药。'],
        ['一键带走成果', '每条回复支持「📋 复制去知乎」，也支持导出战报图、转送圆桌或整理成完整知乎回答草稿。'],
      ],
    },
    {
      id: 'roundtable',
      tab: '🪑 圆桌 & 捏人格',
      title: '🪑 10+N 看山圆桌 + ✨ 自定义人格工坊',
      lead: '10 位性格迥异的认知透镜按「🔬 理性拆解」与「⚡ 大众破壁」双排围坐；你是圆桌导播，点谁头顶的「💭 想法气泡」，谁就起立发言并瞬间引爆全场连锁反应！',
      img: 'assets/manual/roundtable.webp',
      caption: '导播式圆桌实景：10 位常驻人格 + 底部「✨ 特邀自建席位」（演示现场锻造《十日终焉》齐夏）',
      steps: [
        ['导播点将 & 随时插话', '点击任意气泡请 TA 发言，或在中间看山导播台直接插话、点「⚡ 导播接力」自动跨阵营交锋。'],
        ['10 秒捏出任意新人格', '点击顶栏「✨ + 捏新人格入席」，输入角色名（如齐夏、鲁迅、查理·芒格）或贴 2–5 句知乎答主语料，10 秒锻造专属人格，圆桌/辩论场/共读全站通用！'],
        ['纪要与创作闭环', '圆桌讨论自动保存在本地浏览器不丢现场，支持一键「📋 复制圆桌纪要」或「✍️ 整理成知乎回答」。'],
      ],
    },
    {
      id: 'mobile',
      tab: '📱 手机端 & 共读',
      title: '🎭 人格共读 · 认知地图 · 全端移动适配',
      lead: '想把某篇好文聊透，可切到「🎭 人格共读」与任意内置或自建人格 1v1 深聊，沉淀个人认知星图；手机端同样完整适配，通勤也能随时刷知乎、看圆桌。',
      img: 'assets/manual/mobile.webp',
      isMobileImg: true,
      caption: '手机端 390×844 原生底部导航栏 + 横滑圆桌席位实景截图',
      steps: [
        ['1v1 单格清爽深读', '在「人格共读」顶部随时切换浅近文言先生、齐夏等任意人格，提供「30 秒看懂兴趣偏好」与「我的知识地图」。'],
        ['桌面 + 手机无缝切换', '手机访问自动切换底部导航栏与横滑圆桌队列，单手大拇指即可流畅刷知乎与主持圆桌。'],
      ],
    },
  ];

  let activeId = 'overview';

  function injectStyles() {
    if (document.getElementById('umStyles')) return;
    const st = document.createElement('style');
    st.id = 'umStyles';
    st.textContent = `
      .um-head-btn{border:1px solid #bfdbfe;background:#eff6ff;color:#0066db;border-radius:999px;padding:5px 12px;
        font-size:12px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap;flex-shrink:0;
        display:inline-flex;align-items:center;gap:4px;transition:all .16s}
      .um-head-btn:hover{background:#0066db;color:#fff;border-color:#0066db;box-shadow:0 4px 12px rgba(0,102,219,.22)}
      .um-mask{position:fixed;inset:0;z-index:220;background:rgba(15,23,42,.56);backdrop-filter:blur(6px);
        display:none;align-items:center;justify-content:center;padding:18px}
      .um-mask.show{display:flex}
      .um-modal{width:min(940px,96vw);max-height:90vh;background:#fff;border-radius:20px;border:1px solid #d7e3f4;
        box-shadow:0 28px 80px rgba(15,23,42,.26);display:flex;flex-direction:column;overflow:hidden;
        animation:rise .24s cubic-bezier(.16,1,.3,1)}
      .um-top{padding:16px 22px;background:linear-gradient(135deg,#f5f9ff 0%,#ffffff 100%);border-bottom:1px solid #e2eaf6;
        display:flex;align-items:center;justify-content:space-between;gap:12px}
      .um-top-l{display:flex;align-items:center;gap:10px}
      .um-top-l img{height:34px;width:auto}
      .um-top-l h3{font-size:17px;font-weight:800;color:#0f172a;margin:0}
      .um-top-l span{font-size:12px;color:#64748b;display:block}
      .um-close{border:1px solid #dbe4f0;background:#fff;color:#475569;border-radius:999px;padding:6px 14px;
        font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit}
      .um-close:hover{border-color:#0084ff;color:#0066db;background:#f0f7ff}
      .um-tabs{display:flex;gap:6px;padding:10px 22px;background:#f8fafd;border-bottom:1px solid #e6edf7;overflow-x:auto;flex-shrink:0}
      .um-tab{border:1px solid #dbe4f0;background:#fff;color:#475569;border-radius:999px;padding:6px 14px;
        font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap;transition:all .15s}
      .um-tab:hover{border-color:#0084ff;color:#0066db}
      .um-tab.on{background:#0066db;color:#fff;border-color:#0066db;box-shadow:0 3px 10px rgba(0,102,219,.22)}
      .um-body{padding:20px 24px 24px;overflow-y:auto;flex:1}
      .um-sec-title{font-size:20px;font-weight:800;color:#0f172a;margin:0 0 8px}
      .um-sec-lead{font-size:14.5px;color:#475569;line-height:1.7;margin:0 0 16px}
      .um-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:20px;align-items:start}
      @media(max-width:760px){.um-grid{grid-template-columns:1fr}}
      .um-fig{background:#f8fafd;border:1px solid #e2eaf5;border-radius:14px;padding:10px;text-align:center}
      .um-fig img{width:100%;height:auto;border-radius:10px;display:block;box-shadow:0 6px 18px rgba(15,23,42,.08)}
      .um-fig img.mob{max-width:210px;margin:0 auto}
      .um-fig figcaption{margin-top:8px;font-size:12px;color:#64748b;line-height:1.5}
      .um-steps{display:flex;flex-direction:column;gap:10px}
      .um-step{background:#f8fafd;border:1px solid #e2eaf5;border-left:3.5px solid #0066db;border-radius:11px;padding:11px 14px}
      .um-step b{display:block;font-size:14px;color:#0f172a;margin-bottom:4px}
      .um-step p{margin:0;font-size:13.5px;color:#334155;line-height:1.62}
      .um-hk-box{margin-bottom:12px;background:#f0f7ff;border:1px solid #bfdbfe;border-radius:12px;padding:12px 14px}
      .um-hk-t{font-size:13px;font-weight:800;color:#0066db;margin-bottom:8px}
      .um-hk-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 12px}
      @media(max-width:540px){.um-hk-grid{grid-template-columns:1fr}}
      .um-hk-row{display:flex;align-items:center;gap:8px;font-size:13px;color:#1e293b}
      .um-hk-row kbd{background:#fff;border:1px solid #93c5fd;border-bottom-width:2px;border-radius:6px;padding:2px 8px;
        font-size:11.5px;font-weight:800;color:#0066db;font-family:ui-monospace,monospace;white-space:nowrap;min-width:48px;text-align:center}
      .um-foot{padding:12px 22px;border-top:1px solid #e6edf7;background:#fafbfd;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .um-foot span{font-size:12.5px;color:#64748b}
      .um-go-btn{border:none;background:#0066db;color:#fff;border-radius:999px;padding:7px 18px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit}
      .um-go-btn:hover{background:#0052b3}
    `;
    document.head.appendChild(st);
  }

  function ensureModal() {
    let mask = document.getElementById('userManualMask');
    if (mask) return mask;
    mask = document.createElement('div');
    mask.id = 'userManualMask';
    mask.className = 'um-mask';
    mask.setAttribute('role', 'dialog');
    mask.setAttribute('aria-label', '知辩图文使用手册');
    mask.onclick = (e) => { if (e.target === mask) closeManual(); };
    document.body.appendChild(mask);
    return mask;
  }

  function render() {
    const mask = ensureModal();
    const cur = SECTIONS.find(s => s.id === activeId) || SECTIONS[0];
    const modeGo = cur.id === 'feed' ? 'feed' : (cur.id === 'debate' ? 'debate' : (cur.id === 'roundtable' ? 'roundtable' : ''));
    const modeGoLabel = cur.id === 'feed' ? '立即去刷知乎 →' : (cur.id === 'debate' ? '立即去辩论场 →' : (cur.id === 'roundtable' ? '立即开圆桌 →' : '关闭手册开始体验'));

    mask.innerHTML = `<div class="um-modal">
      <div class="um-top">
        <div class="um-top-l">
          <img src="assets/icons/kanshan_guide.webp" alt="看山">
          <div>
            <h3>📖 知辩 · 图文使用手册</h3>
            <span>随时按需查阅全站功能与快捷键，主界面保持清爽无打扰</span>
          </div>
        </div>
        <button class="um-close" id="umCloseBtn" type="button">✕ 关闭 (Esc)</button>
      </div>
      <div class="um-tabs">
        ${SECTIONS.map(s => `<button class="um-tab ${s.id === cur.id ? 'on' : ''}" data-ums="${s.id}" type="button">${esc(s.tab)}</button>`).join('')}
      </div>
      <div class="um-body">
        <h4 class="um-sec-title">${esc(cur.title)}</h4>
        <p class="um-sec-lead">${esc(cur.lead)}</p>
        <div class="um-grid">
          <figure class="um-fig">
            <img class="${cur.isMobileImg ? 'mob' : ''}" src="${esc(cur.img)}" alt="${esc(cur.title)}">
            <figcaption>${esc(cur.caption)}</figcaption>
          </figure>
          <div>
            ${cur.hotkeys ? `<div class="um-hk-box">
              <div class="um-hk-t">⌨️ 刷知乎全套快捷键</div>
              <div class="um-hk-grid">
                ${cur.hotkeys.map(([k, d]) => `<div class="um-hk-row"><kbd>${esc(k)}</kbd><span>${esc(d)}</span></div>`).join('')}
              </div>
            </div>` : ''}
            <div class="um-steps">
              ${cur.steps.map(([h, t]) => `<div class="um-step"><b>${esc(h)}</b><p>${esc(t)}</p></div>`).join('')}
            </div>
          </div>
        </div>
      </div>
      <div class="um-foot">
        <span>提示：任何页面点击顶栏「📖 使用手册」都可随时唤出本说明</span>
        <button class="um-go-btn" id="umGoBtn" type="button">${esc(modeGoLabel)}</button>
      </div>
    </div>`;

    const closeBtn = document.getElementById('umCloseBtn');
    if (closeBtn) closeBtn.onclick = closeManual;
    const goBtn = document.getElementById('umGoBtn');
    if (goBtn) {
      goBtn.onclick = () => {
        closeManual();
        if (modeGo && typeof window.__switchMode === 'function') window.__switchMode(modeGo);
      };
    }
    mask.querySelectorAll('.um-tab').forEach(b => {
      b.onclick = () => {
        activeId = b.dataset.ums || 'overview';
        if (window.SFX) window.SFX.click();
        render();
      };
    });
  }

  function openManual(secId) {
    injectStyles();
    if (secId && SECTIONS.some(s => s.id === secId)) activeId = secId;
    render();
    ensureModal().classList.add('show');
    if (window.SFX) window.SFX.click();
  }

  function closeManual() {
    const m = document.getElementById('userManualMask');
    if (m) m.classList.remove('show');
  }

  function boot() {
    injectStyles();
    const btn = document.getElementById('userManualBtn');
    if (btn) btn.onclick = () => openManual();
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeManual();
    });
  }

  window.__openUserManual = openManual;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
