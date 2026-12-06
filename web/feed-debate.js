// 抖音级刷知乎认知流（全站口味新文 + 实时热榜 + 沉睡收藏 | 抖音右侧互动栏 + AI 观点 + 评论区直通辩论场）
// + 知友辩论场（⚖️ 客观公正默认 / 🎭 9 大心理学与文言人格 / 🤡 串子整活 + 收藏/点赞/热榜三源 + 无限轮连续实战 & 真人评论区外挂）
// 架构边界：纯展示与交互层，核心算法封装在后端 domain/feed_algo.py、domain/debate.py、domain/persona_catalog.py。
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const callApi = (path, opts) => (typeof window.api === 'function' ? window.api(path, opts) : Promise.reject(new Error('api unavailable')));

  function zhLinks(title, url) {
    const u = String(url || '').trim();
    const t = String(title || '').trim();
    if (/^https?:\/\//i.test(u)) {
      const base = u.split('#')[0];
      const comment = base + '#comment';
      const m = base.match(/zhihu\.com\/question\/(\d+)\/answer\/\d+/i);
      return { zhihu: base, comment, question: m ? `https://www.zhihu.com/question/${m[1]}` : base };
    }
    const q = `https://www.zhihu.com/search?type=content&q=${encodeURIComponent((t || '知乎').slice(0, 48))}`;
    return { zhihu: q, comment: q, question: q };
  }

  let currentMode = 'workbench'; // 'feed' | 'debate' | 'roundtable' | 'workbench'
  let feedFilter = 'all';        // 'all' | 'fresh' | 'favorites'
  let feedCommentsOpen = false;  // 多方争议透视默认收起（像评论区一样按需展开）
  let feedCard = null;
  let feedSnap = null;
  let feedTasteTop = [];
  let feedNextPrev = null;
  let feedAlgoState = null;
  const feedQueues = { all: [], fresh: [], favorites: [] };
  const feedEnrichedMap = new Map();
  const BANDIT_LS = 'tx_bandit_state_v1';
  const LIKES_LS = 'tx_liked_articles_v1';
  const FAVS_LS = 'tx_favs_cache_v1';
  const TRIO_LS = 'tx_debate_trio_v1';

  try { const _s = localStorage.getItem(BANDIT_LS); if (_s) feedAlgoState = JSON.parse(_s); } catch (e) {}
  function saveAlgoState(st) {
    if (!st || typeof st !== 'object') return;
    feedAlgoState = st;
    try { localStorage.setItem(BANDIT_LS, JSON.stringify(st)); } catch (e) {}
  }

  let localLikes = [];
  try { const _lk = localStorage.getItem(LIKES_LS); if (_lk) localLikes = JSON.parse(_lk) || []; } catch (e) {}
  function saveLocalLikes(arr) {
    localLikes = Array.isArray(arr) ? arr.slice(0, 30) : [];
    try { localStorage.setItem(LIKES_LS, JSON.stringify(localLikes)); } catch (e) {}
  }
  function isLikedTitle(title) {
    const t = String(title || '').trim();
    return !!t && localLikes.some(x => (x.topic || '').trim() === t);
  }

  let debateMode = 'objective'; // 'objective'（默认客观公正）| 'personas'（9人格自选3位）| 'chuanzi'（串子整活）
  let debateTrio = ['先生', '反驳型', '串子'];
  try {
    const _tr = localStorage.getItem(TRIO_LS);
    if (_tr) {
      const arr = JSON.parse(_tr);
      if (Array.isArray(arr) && arr.length === 3) debateTrio = arr;
    }
  } catch (e) {}
  function saveDebateTrio() {
    try { localStorage.setItem(TRIO_LS, JSON.stringify(debateTrio)); } catch (e) {}
  }

  let feedShownAt = Date.now();
  let feedBusy = false;

  let debateSources = { favorites: [], likes: [], hot: [] };
  let debateSrcTab = 'favorites';
  let debatePersonas = (window.PERSONA_CATALOG || []).slice();
  let debateScan = null;
  let debateHistory = [];
  let debateHp = 100;
  let debateRound = 0;
  let debateBest = null;
  let debateBusy = false;
  let debateAmmoRound = 1;
  let debateCoachBanner = '';

  function injectStyles() {
    if (document.getElementById('fdStyles')) return;
    const st = document.createElement('style');
    st.id = 'fdStyles';
    st.textContent = `
      /* 顶栏知乎原生 3 模式导航 */
      .zh-modes{display:inline-flex;align-items:center;gap:2px;background:#f3f5f8;border:1px solid #e5eaf0;border-radius:999px;padding:3px;flex-shrink:0}
      .zh-mode{border:none;background:transparent;color:#525d72;font-size:12px;font-weight:700;padding:6px 12px;border-radius:999px;cursor:pointer;font-family:inherit;white-space:nowrap;transition:all .18s}
      .zh-mode:hover{color:#0084ff}
      .zh-mode.on{background:#0066db;color:#fff;box-shadow:0 3px 10px rgba(0,102,219,.25)}
      .sfx-btn{border:1px solid var(--line-strong);background:#fff;color:var(--dim);border-radius:999px;padding:5px 10px;font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit;white-space:nowrap;flex-shrink:0;transition:all .18s}
      .sfx-btn.on{border-color:#0084ff;color:#0084ff;background:#f0f7ff}

      /* 极简模式隐藏冗余说明小字，开启解说模式后自动浮现 */
      body.ui-simple .exp-only{display:none!important}

      /* 独立模式舞台（彻底隐藏侧栏、对话栏、底栏与浮动板书） */
      .mode-stage{display:none;flex:1;overflow-y:auto;background:linear-gradient(180deg,#f6f8fb 0%,#eef3f9 100%);padding:14px 22px 34px}
      .mode-stage.show{display:block}
      .app.mode-alt .main .profile-strip,
      .app.mode-alt .main .chat-persona-bar,
      .app.mode-alt .main .hero-deck,
      .app.mode-alt .main .thread-bar,
      .app.mode-alt .main .interrupt,
      .app.mode-alt .main .msgs,
      .app.mode-alt .main .composer-tools,
      .app.mode-alt .main .input-bar,
      .app.mode-alt .main .mtabs,
      .app.mode-alt .main .personas,
      .app.mode-alt .side,
      body.mode-alt .board,
      body.mode-alt #board{display:none!important}
      .app.mode-alt .header{justify-content:flex-start}

      /* ===== 模式 1：🔥 刷知乎（杂志级清爽精读排版 + 折叠争议抽屉 + 快捷键浮栏） ===== */
      .tk-shell{max-width:960px;margin:0 auto}
      .tk-topbar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;flex-wrap:wrap}
      .tk-filters{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}
      .tk-ftab{border:1px solid #dbe4f0;background:#fff;color:#475569;border-radius:999px;padding:7px 16px;font-size:13.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:all .15s}
      .tk-ftab:hover{border-color:#0084ff;color:#0066db}
      .tk-ftab.on{background:#0066db;color:#fff;border-color:#0066db;box-shadow:0 4px 12px rgba(0,102,219,.22)}
      .tk-kb-tip{font-size:12px;color:#64748b;display:inline-flex;align-items:center;gap:6px}
      .tk-kb-tip kbd{background:#fff;border:1px solid #cbd5e1;border-bottom-width:2px;border-radius:5px;padding:1px 6px;font-size:11px;font-weight:700;color:#334155;font-family:ui-monospace,monospace}

      .tk-layout{display:grid;grid-template-columns:minmax(0,790px) 84px;justify-content:center;gap:18px;align-items:start}
      @media(max-width:720px){
        .tk-layout{grid-template-columns:1fr;gap:12px}
        .tk-kb-tip{display:none}
      }

      .feed-card{background:#fff;border:1px solid #dce6f4;border-top:4px solid #0066db;border-radius:20px;overflow:hidden;
        box-shadow:0 16px 42px rgba(15,23,42,.07);position:relative;transition:transform .22s ease,opacity .18s ease;
        animation:tkSlideUp .24s cubic-bezier(.16,1,.3,1)}
      @keyframes tkSlideUp{from{opacity:0;transform:translateY(18px) scale(.99)}to{opacity:1;transform:none}}
      .feed-card.flip-out{transform:translateY(-24px) scale(.97);opacity:.1}
      .feed-ai-badge{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:700;padding:2px 9px;border-radius:999px;background:#ecfdf5;color:#047857;margin-left:auto}
      .feed-ai-badge.syncing{background:#eff6ff;color:#0066db}
      .db-pchip img{width:20px;height:20px;border-radius:50%;object-fit:cover;flex-shrink:0}
      .feed-card.scanning::after{content:"";position:absolute;inset:0;pointer-events:none;
        background:linear-gradient(180deg,transparent 0%,rgba(0,132,255,.12) 50%,transparent 100%);
        animation:fdScan .9s ease-in-out infinite}
      @keyframes fdScan{0%{transform:translateY(-100%)}100%{transform:translateY(100%)}}

      .feed-head{padding:16px 26px 0;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
      .feed-meta-pills{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
      .fd-pill{display:inline-flex;align-items:center;gap:4px;padding:3px 11px;border-radius:999px;font-size:12px;font-weight:700}
      .fd-pill.fresh{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0}
      .fd-pill.hot{background:#fff7ed;color:#c2410c;border:1px solid #fed7aa}
      .fd-pill.fav{background:#eff6ff;color:#0066db;border:1px solid #bfdbfe}
      .fd-pill.topic{background:#f1f5f9;color:#334155;border:1px solid #e2e8f0}
      .feed-ext-links{display:inline-flex;align-items:center;gap:7px;flex-wrap:wrap}
      .zh-link-pill{display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;font-size:12px;font-weight:700;
        color:#0066db;background:#eef6ff;border:1px solid #cce3ff;text-decoration:none;transition:all .15s}
      .zh-link-pill:hover{background:#0066db;color:#fff;border-color:#0066db}
      .zh-link-pill.cmt{color:#6d28d9;background:#f5f3ff;border-color:#ddd6fe}
      .zh-link-pill.cmt:hover{background:#6d28d9;color:#fff;border-color:#6d28d9}

      .feed-body{padding:14px 26px 22px}
      .feed-hook{font-size:23px;font-weight:800;color:#0f172a;line-height:1.36;margin-bottom:6px;letter-spacing:-.25px}
      .feed-origin{font-size:13px;color:#64748b;margin-bottom:16px;line-height:1.5}

      /* 视觉主角：📖 原文核心精读（大字号、舒展行距、核心要点一目了然） */
      .fd-summary{background:#f8fafd;border:1px solid #dce6f5;border-left:4px solid #0066db;border-radius:14px;padding:16px 20px;margin-bottom:14px}
      .fd-tag{font-size:13px;font-weight:800;margin-bottom:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .fd-summary .fd-tag{color:#0f172a}
      .fd-summary-lead{font-size:16px;color:#1e293b;line-height:1.82;margin-bottom:12px;font-weight:500}
      .fd-kpoints{list-style:none;margin:0;padding:10px 0 0;border-top:1px dashed #d8e3f2;display:flex;flex-direction:column;gap:8px}
      .fd-kpoints li{display:flex;align-items:flex-start;gap:9px;font-size:14.5px;color:#334155;line-height:1.68}
      .fd-kp-num{width:21px;height:21px;border-radius:50%;background:#0066db;color:#fff;font-size:11.5px;font-weight:800;
        display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px}
      .fd-src-badge{background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:11px;padding:2px 8px;border-radius:999px;font-weight:700}
      .fd-author-pill{background:#e2e8f0;color:#1e293b;font-size:11.5px;padding:2px 9px;border-radius:999px;font-weight:700}

      /* 次级高光：⚡ AI 锐评（简洁精炼，不抢原文风头） */
      .fd-ai-box{background:linear-gradient(135deg,#f0f7ff 0%,#ffffff 100%);border:1px solid #cfe2ff;
        border-radius:14px;padding:14px 18px;margin-bottom:14px}
      .fd-ai-box .fd-tag{color:#0066db;margin-bottom:7px}
      .fd-ai-flip{font-size:15px;font-weight:700;color:#0f172a;line-height:1.68;margin-bottom:9px}
      .fd-ai-one{display:inline-block;font-size:13px;font-weight:700;color:#92400e;background:#fffbeb;border:1px solid #fde68a;padding:4px 12px;border-radius:9px}

      /* 评论区风格折叠抽屉：默认收起，点一下或按 C 展开多方争议 */
      .fd-cmt-drawer{border:1px solid #e2e8f2;border-radius:14px;background:#fafbfd;overflow:hidden;margin-bottom:12px}
      .fd-cmt-tog{width:100%;border:none;background:transparent;padding:11px 16px;cursor:pointer;font-family:inherit;
        display:flex;align-items:center;justify-content:space-between;gap:10px;text-align:left;transition:background .15s}
      .fd-cmt-tog:hover{background:#f0f6ff}
      .fd-cmt-tog-l{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:800;color:#0f172a}
      .fd-cmt-cnt{font-size:12px;font-weight:700;color:#0066db;background:#eaf3ff;padding:2px 9px;border-radius:999px}
      .fd-cmt-tog-r{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;color:#475569}
      .fd-cmt-tog-r kbd{background:#fff;border:1px solid #cbd5e1;border-bottom-width:2px;border-radius:5px;padding:1px 6px;font-size:11px;font-family:ui-monospace,monospace}
      .fd-cmt-panel{padding:4px 16px 14px;border-top:1px dashed #e2e8f2;display:flex;flex-direction:column;gap:8px}
      .fd-cmt{background:#fff;border:1px solid #e5ebf4;border-radius:11px;padding:11px 14px;display:flex;align-items:center;justify-content:space-between;gap:12px}
      .fd-cmt-b{min-width:0;flex:1}
      .fd-cmt-meta{display:flex;align-items:center;gap:7px;font-size:12px;color:#64748b;margin-bottom:4px;flex-wrap:wrap}
      .fd-cmt-meta b{color:#0f172a}
      .fd-cmt-st{padding:2px 8px;border-radius:999px;background:#fff7ed;color:#c2410c;font-weight:700;font-size:11px}
      .fd-cmt-txt{font-size:14px;color:#334155;line-height:1.6}
      .fd-cmt-acts{display:flex;gap:6px;flex-shrink:0;align-items:center}
      .fd-cmt-go{border:1px solid #fdba74;background:#fff7ed;color:#c2410c;border-radius:9px;padding:6px 11px;
        font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap;transition:all .15s}
      .fd-cmt-go:hover{background:#ea580c;color:#fff;border-color:#ea580c}
      .fd-cmt-rt{border:1px solid #93c5fd;background:#eff6ff;color:#0066db;border-radius:9px;padding:6px 10px;
        font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap;transition:all .15s}
      .fd-cmt-rt:hover{background:#0066db;color:#fff;border-color:#0066db}

      .fd-next-bar{padding:9px 14px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;
        display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:#475569;gap:10px;flex-wrap:wrap}
      .fd-next-bar b{color:#0f172a}
      .fd-next-key{color:#0066db;font-weight:700;display:inline-flex;align-items:center;gap:5px}
      .fd-next-key kbd{background:#fff;border:1px solid #bfdbfe;border-bottom-width:2px;border-radius:5px;padding:1px 7px;font-size:11px;font-family:ui-monospace,monospace;color:#0066db}

      /* 右侧竖排互动浮栏（每个图标下方直接标出快捷键角标） */
      .tk-rail{display:flex;flex-direction:column;align-items:center;gap:12px;padding-top:8px;position:sticky;top:14px}
      @media(max-width:720px){.tk-rail{flex-direction:row;justify-content:space-around;position:static;padding-top:4px;flex-wrap:wrap;gap:8px}}
      .tk-rbtn{width:76px;border:none;background:transparent;cursor:pointer;font-family:inherit;display:flex;flex-direction:column;align-items:center;gap:3px;color:#334155;font-size:12px;font-weight:700;padding:0;transition:transform .14s}
      .tk-rbtn:hover{transform:translateY(-2px);color:#0066db}
      .tk-rbtn:active{transform:scale(.94)}
      .tk-rico{width:48px;height:48px;border-radius:50%;background:#fff;border:1.5px solid #dbe4f0;display:flex;align-items:center;justify-content:center;
        font-size:20px;box-shadow:0 6px 16px rgba(15,23,42,.08);transition:all .18s}
      .tk-rbtn.aha .tk-rico{background:linear-gradient(135deg,#0084ff,#0066db);color:#fff;border-color:#0066db;box-shadow:0 8px 20px rgba(0,102,219,.28)}
      .tk-rbtn.liked .tk-rico{background:#0066db;color:#fff;border-color:#0066db}
      .tk-rbtn.cmt-on .tk-rico{background:#eff6ff;color:#0066db;border-color:#0084ff}
      .tk-rbtn.debate .tk-rico{background:linear-gradient(135deg,#fff7ed,#ffedd5);border-color:#fdba74}
      .tk-rbtn.next .tk-rico{background:#0f172a;color:#fff;border-color:#0f172a}
      .tk-rkey{font-size:10.5px;font-weight:800;font-family:ui-monospace,SFMono-Regular,monospace;color:#64748b;
        background:#fff;border:1px solid #cbd5e1;border-bottom-width:2px;border-radius:5px;padding:0 6px;line-height:17px;margin-top:1px}
      .tk-rbtn:hover .tk-rkey{border-color:#0084ff;color:#0066db;background:#f0f7ff}
      @media(max-width:720px){.tk-rkey{display:none}}

      /* 右侧实时算法驾驶舱（按需展开，不干扰清爽阅读） */
      .algo-panel{background:#fff;border:1px solid #e3e9f2;border-radius:16px;padding:16px;box-shadow:0 10px 30px rgba(15,23,42,.06)}
      .algo-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
      .algo-h h3{font-size:13.5px;font-weight:800;color:#0f172a;display:flex;align-items:center;gap:5px}
      .algo-combo{padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:800;background:#fff7ed;color:#c2410c;border:1px solid #fed7aa}
      .algo-combo.hot{background:linear-gradient(135deg,#f59e0b,#ea580c);color:#fff;border-color:transparent}
      .algo-kpi{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}
      .ak-box{background:#f8fafc;border:1px solid #e5eaf0;border-radius:9px;padding:9px 10px}
      .ak-v{font-size:17px;font-weight:800;color:#0066db}
      .ak-l{font-size:10.5px;color:#64748b;margin-top:2px}
      .algo-sec{margin-bottom:12px}
      .algo-sec-t{font-size:11px;font-weight:700;color:#475569;margin-bottom:6px;display:flex;justify-content:space-between}
      .zpd-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
      .zpd-step{padding:5px 3px;border-radius:6px;text-align:center;font-size:10.5px;font-weight:700;background:#f1f5f9;color:#64748b;border:1px solid #e2e8f0}
      .zpd-step.on{background:#0066db;color:#fff;border-color:#0066db}
      .ee-bar{height:8px;border-radius:999px;background:#fef3c7;overflow:hidden;display:flex}
      .ee-exploit{background:linear-gradient(90deg,#0084ff,#2563eb);height:100%;transition:width .4s ease}
      .ee-explore{background:linear-gradient(90deg,#f59e0b,#fbbf24);height:100%;transition:width .4s ease}
      .wt-row{margin-bottom:6px}
      .wt-top{display:flex;justify-content:space-between;font-size:11px;color:#334155;margin-bottom:2px}
      .wt-bar{height:5px;border-radius:999px;background:#eef2f7;overflow:hidden}
      .wt-bar i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#0084ff,#38bdf8);transition:width .45s ease}
      .algo-foot{font-size:11px;color:#64748b;padding-top:9px;border-top:1px dashed #e2e8f0;line-height:1.5}

      /* ===== 模式 2：⚔️ 知友辩论场（客观公正 / 9 人格玩法 / 串子整活） ===== */
      .db-wrap{max-width:1180px;margin:0 auto}
      .db-hero{position:relative;border-radius:16px;overflow:hidden;margin-bottom:13px;border:1px solid #dce6f4;
        background:#fff;min-height:94px;display:flex;align-items:center;padding:13px 22px;
        box-shadow:0 8px 26px rgba(15,23,42,.05)}
      .db-hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.78;pointer-events:none}
      .db-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(255,255,255,.97) 0%,rgba(255,255,255,.88) 58%,rgba(255,255,255,.16) 100%);pointer-events:none}
      .db-hero-in{position:relative;z-index:2;max-width:740px}
      .db-hero h2{font-size:19px;font-weight:800;color:#0f172a;margin-bottom:3px}
      .db-hero p{font-size:12.5px;color:#475569;line-height:1.5}

      .db-input-card{background:#fff;border:1px solid #e3e9f2;border-radius:14px;padding:14px 18px;margin-bottom:14px;
        box-shadow:0 6px 20px rgba(15,23,42,.04)}
      .db-top-bars{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
      .db-src-tabs,.db-mode-tabs{display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap}
      .db-stab{border:1px solid #dce5f2;background:#f8fafc;color:#475569;border-radius:999px;padding:4px 12px;
        font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;transition:all .15s}
      .db-stab.on{background:#0f172a;color:#fff;border-color:#0f172a}
      .db-mtab{border:1px solid #d5e2f2;background:#fff;color:#475569;border-radius:999px;padding:5px 12px;
        font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;transition:all .15s}
      .db-mtab.on{background:#0066db;color:#fff;border-color:#0066db;box-shadow:0 3px 10px rgba(0,102,219,.22)}
      .db-mtab.cz.on{background:#ea580c;border-color:#ea580c;box-shadow:0 3px 10px rgba(234,88,12,.24)}

      .db-presets{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:10px}
      .db-pre{border:1px solid #d8e2ef;background:#f8fafc;color:#334155;border-radius:999px;padding:4px 11px;
        font-size:12px;font-weight:600;cursor:pointer;font-family:inherit;max-width:270px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .db-pre:hover{border-color:#0084ff;color:#0066db;background:#f0f7ff}
      .db-like-add{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;border-radius:10px;background:#f8fbff;border:1px dashed #93c5fd}
      .db-like-add input{flex:1;min-width:170px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:7px;font-size:12px;font-family:inherit;outline:none}
      .db-like-add button{border:none;background:#0066db;color:#fff;border-radius:7px;padding:6px 13px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}

      .db-trio-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;border-radius:10px;background:#f8fafc;border:1px solid #e6edf5}
      .db-trio-lab{font-size:11.5px;font-weight:700;color:#475569;margin-right:4px;white-space:nowrap}
      .db-pchip{border:1px solid #d5dfec;background:#fff;color:#475569;border-radius:999px;padding:3px 9px;font-size:11.5px;font-weight:600;
        cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:4px;transition:all .15s}
      .db-pchip i{font-style:normal;width:16px;height:16px;border-radius:50%;color:#fff;font-size:10px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}
      .db-pchip.on{border-color:#0066db;background:#eaf3ff;color:#0066db;font-weight:700}

      .db-row{display:flex;gap:10px;align-items:stretch}
      @media(max-width:760px){.db-row{flex-direction:column}}
      .db-ta{flex:1;min-height:58px;padding:10px 13px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;
        color:#0f172a;font-family:inherit;font-size:13.5px;line-height:1.58;resize:vertical;outline:none}
      .db-ta:focus{border-color:#0084ff;box-shadow:0 0 0 3px rgba(0,132,255,.12)}
      .db-scan-btn{border:none;background:linear-gradient(135deg,#0084ff,#0058c4);color:#fff;border-radius:10px;
        padding:0 20px;font-size:13.5px;font-weight:800;cursor:pointer;font-family:inherit;min-height:46px;
        white-space:nowrap;box-shadow:0 6px 20px rgba(0,102,219,.25)}
      .db-scan-btn:disabled{opacity:.6;cursor:wait}

      .db-topic-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;
        padding:9px 14px;border-radius:10px;background:#fff;border:1px solid #e2e8f0;font-size:12.5px}
      .db-ct-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px;margin-bottom:11px}
      @media(max-width:860px){.db-ct-grid{grid-template-columns:1fr}}
      .ct-box{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:11px 13px}
      .ct-box.fallacy{border-left:4px solid #ef4444;background:#fff8f8}
      .ct-box.premise{border-left:4px solid #f59e0b;background:#fffdf5}
      .ct-box.weak{border-left:4px solid #0084ff;background:#f5faff}
      .ct-k{font-size:11px;font-weight:800;color:#64748b;margin-bottom:3px}
      .ct-v{font-size:13px;font-weight:700;color:#0f172a;line-height:1.55}
      .db-sharp{background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fff;border-radius:11px;padding:10px 15px;
        margin-bottom:11px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13.5px;font-weight:700}
      .db-ammo-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap}
      .db-ammo-head h4{font-size:13px;font-weight:800;color:#0f172a;display:flex;align-items:center;gap:6px}
      .db-round-badge{padding:2px 9px;border-radius:999px;background:#eaf3ff;color:#0066db;font-size:11px;font-weight:800}
      .db-ammo-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:14px}
      @media(max-width:960px){.db-ammo-grid{grid-template-columns:1fr}}
      .ammo-card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:13px 14px;display:flex;flex-direction:column;gap:7px;
        box-shadow:0 4px 14px rgba(15,23,42,.04);transition:border-color .2s,transform .18s}
      .ammo-card:hover{border-color:#0084ff;transform:translateY(-2px)}
      .ammo-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
      .ammo-nm{font-size:13px;font-weight:800;color:#0f172a}
      .ammo-up{font-size:11px;font-weight:700;color:#0066db;background:#eaf3ff;padding:2px 8px;border-radius:999px;white-space:nowrap}
      .ammo-tag{font-size:11px;color:#64748b}
      .ammo-txt{font-size:13px;color:#1e293b;line-height:1.66;flex:1;background:#f8fafc;border-radius:8px;padding:10px 12px;border:1px solid #eef2f7}
      .ammo-acts{display:flex;gap:8px}
      .ammo-btn{flex:1;border:1px solid #0066db;background:#0066db;color:#fff;border-radius:8px;padding:7px 8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
      .ammo-btn.ghost{background:#fff;color:#0066db}

      .spar-grid{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(300px,.95fr);gap:16px;align-items:start}
      @media(max-width:940px){.spar-grid{grid-template-columns:1fr}}
      .spar-arena,.spar-judge{background:#fff;border:1px solid #e3e9f2;border-radius:14px;padding:15px 17px;box-shadow:0 8px 24px rgba(15,23,42,.05)}
      .hp-bar-wrap{margin-bottom:10px}
      .hp-top{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;color:#0f172a;margin-bottom:5px;gap:8px}
      .hp-track{height:10px;border-radius:999px;background:#fee2e2;overflow:hidden}
      .hp-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#ef4444,#f97316);transition:width .55s cubic-bezier(.2,.8,.2,1)}
      .hp-fill.ko{background:linear-gradient(90deg,#10b981,#059669)}
      .spar-log{display:flex;flex-direction:column;gap:9px;max-height:270px;overflow-y:auto;margin-bottom:11px;padding-right:4px}
      .spar-msg{padding:10px 13px;border-radius:10px;font-size:13px;line-height:1.64}
      .spar-msg.opp{background:#fff5f5;border:1px solid #fecdd3;color:#334155}
      .spar-msg.me{background:#eaf3ff;border:1px solid #bfdbfe;color:#0f172a;align-self:flex-end;max-width:92%}
      .spar-msg b{display:block;font-size:11px;margin-bottom:3px;opacity:.8}
      .spar-compose{display:flex;gap:8px;margin-bottom:10px}
      .spar-inp{flex:1;padding:9px 12px;border-radius:9px;border:1px solid #cbd5e1;font-family:inherit;font-size:13px;outline:none}
      .spar-inp:focus{border-color:#0084ff}
      .spar-send{border:none;background:#0066db;color:#fff;border-radius:9px;padding:0 16px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
      .spar-send:disabled{opacity:.6;cursor:wait}

      .fu-box{background:linear-gradient(135deg,#f8fbff,#f5f3ff);border:1px solid #c7d2fe;border-radius:11px;padding:10px 12px}
      .fu-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap}
      .fu-head b{font-size:12px;color:#3730a3}
      .fu-head span{font-size:11px;color:#64748b}
      .fu-row{display:flex;gap:8px}
      @media(max-width:640px){.fu-row{flex-direction:column}}
      .fu-inp{flex:1;padding:8px 11px;border-radius:8px;border:1px solid #c7d2fe;background:#fff;font-family:inherit;font-size:12.5px;outline:none}
      .fu-btn{border:none;background:linear-gradient(135deg,#4f46e5,#0066db);color:#fff;border-radius:8px;padding:0 13px;min-height:36px;
        font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
      .fu-btn:disabled{opacity:.6;cursor:wait}
      .ko-rematch{border:1px solid #10b981;background:#ecfdf5;color:#047857;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit}
      .radar-box{display:flex;justify-content:center;margin:6px 0 10px}
      .praise-card{background:linear-gradient(135deg,#f0f7ff,#fffbeb);border:1px solid #bfdbfe;border-radius:10px;padding:11px 13px;margin-bottom:10px}
      .praise-move{display:inline-block;padding:2px 9px;border-radius:999px;background:#0066db;color:#fff;font-size:11px;font-weight:800;margin-bottom:5px}
      .praise-text{font-size:12.5px;color:#1e293b;line-height:1.62;font-weight:600}
      .praise-tip{font-size:11.5px;color:#0066db;margin-top:5px}
      .spar-end-acts{display:flex;flex-direction:column;gap:8px;margin-top:10px}
      .spar-cta{width:100%;border:1px solid #0066db;background:#0066db;color:#fff;border-radius:9px;padding:9px 12px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit}
      .spar-cta.ghost{background:#fff;color:#0066db}

      /* ===== 移动端适配（390x844 单栏流畅触控，留出底部导航安全距） ===== */
      @media(max-width:740px){
        .mode-stage{padding:10px 10px 84px}
        .tk-topbar{gap:6px;margin-bottom:8px}
        .tk-filters{flex-wrap:nowrap;overflow-x:auto;width:100%;padding-bottom:2px;-webkit-overflow-scrolling:touch;scrollbar-width:none}
        .tk-filters::-webkit-scrollbar{display:none}
        .tk-ftab{flex-shrink:0;padding:5px 10px;font-size:11.5px}
        .tk-algo-tog{width:100%;justify-content:center;padding:6px 10px;font-size:11.5px}
        .feed-card{border-radius:14px}
        .feed-hero{height:64px}
        .feed-body{padding:10px 12px 12px}
        .feed-hook{font-size:16.5px}
        .fd-ai-flip{font-size:13px}
        .fd-cmt{flex-direction:column;align-items:stretch;gap:7px}
        .fd-cmt-acts{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:6px}
        .fd-cmt-go,.fd-cmt-rt{text-align:center;padding:7px 8px}
        .tk-rail{flex-direction:row;justify-content:space-between;position:static;padding:8px 6px;background:#fff;
          border:1px solid #e2e8f0;border-radius:14px;width:100%;margin-top:8px;gap:2px}
        .tk-rbtn{width:auto;flex:1;font-size:10.5px}
        .tk-rico{width:38px;height:38px;font-size:16px}
        .db-hero{min-height:auto;padding:12px 14px;border-radius:13px}
        .db-hero h2{font-size:16.5px}
        .db-input-card{padding:12px}
        .db-top-bars{gap:8px}
        .db-src-tabs,.db-mode-tabs{width:100%;overflow-x:auto;flex-wrap:nowrap;padding-bottom:2px;scrollbar-width:none}
        .db-stab,.db-mtab{flex-shrink:0;font-size:11.5px}
        .db-scan-btn{width:100%;padding:10px}
      }
    `;
    document.head.appendChild(st);
  }

  function renderRadarSvg(scores) {
    const s = scores || { logic: 0, dimension: 0, evidence: 0, zhihu_impact: 0 };
    const vals = [s.logic || 0, s.dimension || 0, s.evidence || 0, s.zhihu_impact || 0];
    const labels = [
      `逻辑锐度 ${vals[0]}`,
      `视角维度 ${vals[1]}`,
      `证据扎实 ${vals[2]}`,
      `知乎赞同力 ${vals[3]}`,
    ];
    const cx = 180, cy = 110, R = 60;
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const ring = (k) => dirs.map(([dx, dy]) => `${cx + dx * R * k},${cy + dy * R * k}`).join(' ');
    const poly = dirs.map(([dx, dy], i) => {
      const r = Math.max(0.12, (vals[i] / 100)) * R;
      return `${cx + dx * r},${cy + dy * r}`;
    }).join(' ');
    return `<svg viewBox="0 0 360 220" width="100%" style="max-width:340px;height:auto;display:block">
      <polygon points="${ring(1)}" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>
      <polygon points="${ring(0.66)}" fill="none" stroke="#e2e8f0" stroke-width="1"/>
      <polygon points="${ring(0.33)}" fill="none" stroke="#e2e8f0" stroke-width="1"/>
      <line x1="${cx}" y1="${cy - R}" x2="${cx}" y2="${cy + R}" stroke="#e2e8f0"/>
      <line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="#e2e8f0"/>
      <polygon points="${poly}" fill="rgba(0,132,255,.22)" stroke="#0066db" stroke-width="2.4"/>
      ${dirs.map(([dx, dy], i) => {
        const r = Math.max(0.12, (vals[i] / 100)) * R;
        return `<circle cx="${cx + dx * r}" cy="${cy + dy * r}" r="4" fill="#0066db"/>`;
      }).join('')}
      <text x="${cx}" y="26" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">${labels[0]}</text>
      <text x="${cx + R + 12}" y="${cy + 4}" text-anchor="start" font-size="12" font-weight="700" fill="#0f172a">${labels[1]}</text>
      <text x="${cx}" y="${cy + R + 24}" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">${labels[2]}</text>
      <text x="${cx - R - 12}" y="${cy + 4}" text-anchor="end" font-size="12" font-weight="700" fill="#0f172a">${labels[3]}</text>
    </svg>`;
  }

  function renderAlgoPanel(snap) {
    const s = snap || {
      total_pulls: 0, target_depth: 2.0, target_layer: 2, target_layer_name: 'L2 机制层',
      explore_rate_pct: 30, exploit_rate_pct: 70, combo: 0, aha_count: 0, top_weights: []
    };
    const layer = s.target_layer || 2;
    const weights = s.top_weights || [];
    return `<div class="algo-panel">
      <div class="algo-h">
        <h3>⚡ 实时推荐算法</h3>
        <span class="algo-combo ${s.combo >= 2 ? 'hot' : ''}">🔥 连击 ${s.combo || 0}</span>
      </div>
      <div class="algo-kpi">
        <div class="ak-box"><div class="ak-v">${s.aha_count || 0}</div><div class="ak-l">累计爽到</div></div>
        <div class="ak-box"><div class="ak-v">${esc(s.target_layer_name || 'L2 机制层')}</div><div class="ak-l">当前深度</div></div>
      </div>
      ${feedTasteTop.length ? `<div style="font-size:11.5px;color:#475569;margin-bottom:10px">🎯 从你的收藏+点赞识别口味：<b>${esc(feedTasteTop.join(' · '))}</b></div>` : ''}
      <div class="algo-sec">
        <div class="algo-sec-t"><span>自适应阅读深度</span><span>${(s.target_depth || 2).toFixed(1)} / 4.0</span></div>
        <div class="zpd-steps">
          ${[1, 2, 3, 4].map(l => `<div class="zpd-step ${l <= layer ? 'on' : ''}">L${l} ${['现象', '机制', '结构', '范式'][l - 1]}</div>`).join('')}
        </div>
      </div>
      <div class="algo-sec">
        <div class="algo-sec-t"><span>口味命中 ${s.exploit_rate_pct || 70}%</span><span>跨界探索 ${s.explore_rate_pct || 30}%</span></div>
        <div class="ee-bar">
          <div class="ee-exploit" style="width:${s.exploit_rate_pct || 70}%"></div>
          <div class="ee-explore" style="width:${s.explore_rate_pct || 30}%"></div>
        </div>
      </div>
      <div class="algo-sec">
        <div class="algo-sec-t"><span>在线 Bandit 话题权重</span><span>实时重排</span></div>
        ${weights.length ? weights.map(w => `
          <div class="wt-row">
            <div class="wt-top"><b>${esc(w.topic)}</b><span>${w.weight_pct}% · ${w.pulls}次</span></div>
            <div class="wt-bar"><i style="width:${w.weight_pct}%"></i></div>
          </div>`).join('') : '<div style="font-size:11.5px;color:#64748b;padding:4px 0">点「🔥 爽到了」或「⏭ 下一篇」，算法立刻重排你的口味权重。</div>'}
      </div>
      <div class="algo-foot exp-only">
        <b>知乎可吸收架构</b>：UCB1 在线 Bandit 算法独立封装于 <code>domain/feed_algo.py</code>，接入知乎全站内容池零改动。
      </div>
    </div>`;
  }

  function renderFeedStage(card, snap, nextPrev) {
    const stage = document.getElementById('feedStage');
    if (!stage) return;

    const topBar = `<div class="tk-topbar">
      <div class="tk-filters">
        <button class="tk-ftab ${feedFilter === 'all' ? 'on' : ''}" data-ff="all" type="button">✨ 精选推荐</button>
        <button class="tk-ftab ${feedFilter === 'fresh' ? 'on' : ''}" data-ff="fresh" type="button">🆕 知乎新文</button>
        <button class="tk-ftab ${feedFilter === 'favorites' ? 'on' : ''}" data-ff="favorites" type="button">📚 我的收藏</button>
      </div>
      <div class="tk-kb-tip">快捷键：<kbd>Space</kbd> 下一篇 · <kbd>F</kbd> 爽到了 · <kbd>L</kbd> 点赞 · <kbd>C</kbd> 争议</div>
    </div>`;

    if (!card) {
      stage.innerHTML = `<div class="tk-shell">${topBar}<div class="tk-layout">
        <div class="feed-card scanning"><div class="feed-body" style="padding:54px 28px;text-align:center">
          <div style="font-size:19px;font-weight:800;color:#0f172a;margin-bottom:8px">⚡ 正在为你挑下一篇知乎好文…</div>
          <div style="font-size:14px;color:#64748b">正在整理原文核心精读与重点摘要</div>
        </div></div>
        <div></div>
      </div></div>`;
      bindFeedChrome();
      return;
    }

    const sk = card.source_kind || 'favorite';
    const srcPillCls = sk === 'fresh' ? 'fresh' : (sk === 'hot' ? 'hot' : 'fav');
    const srcText = sk === 'fresh' ? '🆕 知乎新文' : (sk === 'hot' ? '🔥 知乎热榜' : (card.days_ago ? `📚 沉睡 ${card.days_ago} 天收藏` : '📚 我的收藏'));
    const links = zhLinks(card.title, card.zhihu_url || card.url);
    const liked = isLikedTitle(card.title);
    const summaryTxt = card.article_summary || card.excerpt || `原文围绕《${card.title}》剖析了核心事实与底层因果，可点右上角直达知乎原文精读。`;
    const keyPoints = Array.isArray(card.key_points) && card.key_points.length ? card.key_points.slice(0, 3) : [];
    const comments = Array.isArray(card.comments) ? card.comments : [];

    stage.innerHTML = `<div class="tk-shell">${topBar}
      <div class="tk-layout">
        <div>
          <div class="feed-card" id="fdCard">
            <div class="feed-head">
              <div class="feed-meta-pills">
                <span class="fd-pill ${srcPillCls}">${esc(srcText)}</span>
                <span class="fd-pill topic">${esc(card.topic || '知乎精选')}</span>
              </div>
              <div class="feed-ext-links">
                <a class="zh-link-pill" href="${esc(links.zhihu)}" target="_blank" rel="noopener">📖 知乎原文 ↗</a>
                <a class="zh-link-pill cmt" href="${esc(links.comment)}" target="_blank" rel="noopener">💬 评论区 ↗</a>
              </div>
            </div>
            <div class="feed-body">
              <h2 class="feed-hook">${esc(card.hook_title || card.title)}</h2>
              <div class="feed-origin">原题：《${esc(card.title)}》</div>

              <div class="fd-summary">
                <div class="fd-tag">
                  <span>📖 原文在讲什么</span>
                  ${card.has_real_excerpt ? '<span class="fd-src-badge">✓ 知乎原文溯源</span>' : ''}
                  ${card.author ? `<span class="fd-author-pill">@${esc(card.author)}</span>` : ''}
                  ${card.instant ? '<span class="feed-ai-badge syncing">精读提炼中…</span>' : '<span class="feed-ai-badge">✓ 已精读</span>'}
                </div>
                <p class="fd-summary-lead">${esc(summaryTxt)}</p>
                ${keyPoints.length ? `<ul class="fd-kpoints">
                  ${keyPoints.map((pt, idx) => `<li><span class="fd-kp-num">${idx + 1}</span><span>${esc(pt)}</span></li>`).join('')}
                </ul>` : ''}
              </div>

              <div class="fd-ai-box">
                <div class="fd-tag">⚡ AI 锐评 · 看穿底层逻辑</div>
                <div class="fd-ai-flip">${esc(card.aha_flip)}</div>
                <span class="fd-ai-one">✦ 一句话记住：${esc(card.one_liner)}</span>
              </div>

              ${comments.length ? `
              <div class="fd-cmt-drawer">
                <button class="fd-cmt-tog" id="fdCmtToggle" type="button" aria-expanded="${feedCommentsOpen ? 'true' : 'false'}">
                  <span class="fd-cmt-tog-l">
                    <span>💬 多方争议透视</span>
                    <span class="fd-cmt-cnt">${comments.length} 条观点</span>
                  </span>
                  <span class="fd-cmt-tog-r">
                    <span>${feedCommentsOpen ? '收起' : '展开看分歧 / 开辩'}</span>
                    <kbd>C</kbd>
                    <span>${feedCommentsOpen ? '▴' : '▾'}</span>
                  </span>
                </button>
                ${feedCommentsOpen ? `
                <div class="fd-cmt-panel">
                  ${comments.map((cm, ci) => `
                    <div class="fd-cmt">
                      <div class="fd-cmt-b">
                        <div class="fd-cmt-meta">
                          <span class="fd-cmt-st">${esc(cm.stance)}</span>
                          <b>${esc(cm.author)}</b>
                        </div>
                        <div class="fd-cmt-txt">${esc(cm.text)}</div>
                      </div>
                      <div class="fd-cmt-acts">
                        <button class="fd-cmt-go" data-ci="${ci}" type="button">⚔️ 1v1开辩</button>
                        <button class="fd-cmt-rt" data-ci="${ci}" type="button">🪑 圆桌辩</button>
                      </div>
                    </div>`).join('')}
                </div>` : ''}
              </div>` : ''}

              ${nextPrev ? `<div class="fd-next-bar">
                <span>下一篇：<b>《${esc(nextPrev.title)}》</b></span>
                <span class="fd-next-key">按 <kbd>Space</kbd> 秒切</span>
              </div>` : ''}
            </div>
          </div>
        </div>

        <div class="tk-rail" aria-label="快捷互动">
          <button class="tk-rbtn aha" id="fdAha" type="button" title="爽到了（快捷键 F）">
            <span class="tk-rico">🔥</span><span>爽到了</span><kbd class="tk-rkey">F</kbd>
          </button>
          <button class="tk-rbtn ${liked ? 'liked' : ''}" id="fdLikeBtn" type="button" title="点赞并存入辩论库（快捷键 L）">
            <span class="tk-rico">👍</span><span>${liked ? '已点赞' : '点赞'}</span><kbd class="tk-rkey">L</kbd>
          </button>
          <button class="tk-rbtn ${feedCommentsOpen ? 'cmt-on' : ''}" id="fdCmtRailBtn" type="button" title="展开/收起多方争议透视（快捷键 C）">
            <span class="tk-rico">💬</span><span>${feedCommentsOpen ? '收起争议' : '看争议'}</span><kbd class="tk-rkey">C</kbd>
          </button>
          <button class="tk-rbtn debate" id="fdDebate" type="button" title="进入 1v1 辩论场（快捷键 D）">
            <span class="tk-rico">⚔️</span><span>去辩论</span><kbd class="tk-rkey">D</kbd>
          </button>
          <button class="tk-rbtn" id="fdRoundtable" type="button" title="拉进 10+N 人格圆桌（快捷键 R）">
            <span class="tk-rico">🪑</span><span>圆桌辩</span><kbd class="tk-rkey">R</kbd>
          </button>
          <button class="tk-rbtn next" id="fdSkip" type="button" title="下一篇（快捷键 Space 或 ↓）">
            <span class="tk-rico">↓</span><span>下一篇</span><kbd class="tk-rkey">Space</kbd>
          </button>
        </div>
      </div>
    </div>`;

    bindFeedChrome();
    const bind = (id, fn) => { const b = document.getElementById(id); if (b) b.onclick = fn; };
    const toggleComments = () => {
      feedCommentsOpen = !feedCommentsOpen;
      if (window.SFX) window.SFX.click();
      renderFeedStage(feedCard, feedSnap, feedNextPrev);
    };
    bind('fdCmtToggle', toggleComments);
    bind('fdCmtRailBtn', toggleComments);
    bind('fdAha', (ev) => handleFeedAction('aha', ev));
    bind('fdSkip', (ev) => handleFeedAction('skip', ev));
    bind('fdLikeBtn', (ev) => handleLikeArticle({
      title: card.title,
      topic_tag: card.topic,
      url: links.zhihu,
      excerpt: card.debate_spark || card.article_summary || card.excerpt,
    }, ev));
    bind('fdDebate', (ev) => jumpCommentToDebate(card, card.debate_spark || card.old_myth, ev));
    bind('fdRoundtable', (ev) => {
      if (window.SFX) window.SFX.aha();
      if (ev && window.DOPAMINE) window.DOPAMINE.burst(ev.clientX, ev.clientY, ['#0084ff', '#f59e0b', '#06b6d4']);
      switchMode('roundtable', {
        topic: card.title,
        context: card.article_summary || card.excerpt || card.aha_flip,
        url: links.zhihu,
      });
    });
    stage.querySelectorAll('.fd-cmt-go').forEach(btn => {
      btn.onclick = (ev) => {
        const cm = comments[+btn.dataset.ci];
        jumpCommentToDebate(card, (cm && cm.text) || card.debate_spark, ev);
      };
    });
    stage.querySelectorAll('.fd-cmt-rt').forEach(btn => {
      btn.onclick = (ev) => {
        const cm = comments[+btn.dataset.ci];
        if (window.SFX) window.SFX.aha();
        if (ev && window.DOPAMINE) window.DOPAMINE.burst(ev.clientX, ev.clientY, ['#0084ff', '#f59e0b', '#06b6d4']);
        switchMode('roundtable', {
          topic: card.title,
          context: (cm && cm.text) || card.article_summary || card.excerpt,
          url: links.zhihu,
        });
      };
    });
  }

  function jumpCommentToDebate(card, claimText, ev) {
    if (window.SFX) window.SFX.scan();
    if (ev && window.DOPAMINE) window.DOPAMINE.burst(ev.clientX, ev.clientY, ['#f59e0b', '#0084ff', '#ef4444']);
    const links = zhLinks(card.title, card.zhihu_url || card.url);
    callApi('/api/feed/feedback', {
      method: 'POST',
      body: { title: card.title, topic: card.topic, action: 'debate', one_liner: card.one_liner, dwell_ms: Date.now() - feedShownAt, algo_state: feedAlgoState }
    }).then(fb => { if (fb && fb.algo_state) saveAlgoState(fb.algo_state); if (fb && fb.snapshot) feedSnap = fb.snapshot; }).catch(() => {});
    switchMode('debate', {
      topic: card.title,
      opponent_claim: claimText,
      context: card.article_summary || card.excerpt || card.aha_flip,
      url: links.zhihu,
      autoScan: true,
    });
  }

  function bindFeedChrome() {
    const stage = document.getElementById('feedStage');
    if (!stage) return;
    stage.querySelectorAll('.tk-ftab').forEach(b => {
      b.onclick = () => {
        const nf = b.dataset.ff || 'all';
        if (nf === feedFilter) return;
        feedFilter = nf;
        if (window.SFX) window.SFX.click();
        loadNextFeedCard(feedSnap);
      };
    });
    const tog = document.getElementById('tkAlgoTog');
    if (tog) {
      tog.onclick = () => {
        feedAlgoOpen = !feedAlgoOpen;
        if (window.SFX) window.SFX.click();
        renderFeedStage(feedCard, feedSnap, feedNextPrev);
      };
    }
  }

  async function handleLikeArticle(item, ev) {
    if (!item || !item.title) return;
    if (window.SFX) window.SFX.click();
    if (ev && window.DOPAMINE) window.DOPAMINE.burst(ev.clientX, ev.clientY, ['#0084ff', '#38bdf8', '#f59e0b']);
    const links = zhLinks(item.title, item.url);
    const row = {
      topic: item.title,
      topic_tag: item.topic_tag || '点赞弹药',
      opponent_claim: (item.excerpt || '').slice(0, 140) || `关于「${item.title}」，评论区最容易吵翻的观点其实暗藏漏洞。`,
      context: item.excerpt || '',
      url: links.zhihu,
      zhihu_url: links.zhihu,
      comment_url: links.comment,
      question_url: links.question,
      source: 'liked',
    };
    const next = [row, ...localLikes.filter(x => x.topic !== row.topic)];
    saveLocalLikes(next);
    debateSources.likes = next;
    try {
      await callApi('/api/likes/add', { method: 'POST', body: { title: item.title, url: links.zhihu, excerpt: item.excerpt, topic_tag: item.topic_tag } });
      callApi('/api/feed/feedback', {
        method: 'POST',
        body: { title: item.title, topic: item.topic_tag || '综合', action: 'like', dwell_ms: Date.now() - feedShownAt, algo_state: feedAlgoState }
      }).then(fb => { if (fb && fb.algo_state) saveAlgoState(fb.algo_state); if (fb && fb.snapshot) feedSnap = fb.snapshot; }).catch(() => {});
    } catch (e) {}
    if (window.DOPAMINE) {
      window.DOPAMINE.praise('已点赞并收入辩论库', `《${item.title.slice(0, 22)}》已保存，后续随时可去辩论场开辩。`, '👍 已点赞', '👍');
    }
    if (currentMode === 'feed' && feedCard) renderFeedStage(feedCard, feedSnap, feedNextPrev);
    if (currentMode === 'debate') renderDebateStage();
  }

  function enrichCardInBackground(card) {
    if (!card || !card.title || !card.instant) return;
    const key = `${card.title}|L${card.target_layer || 2}`;
    if (feedEnrichedMap.has(key)) {
      const cached = feedEnrichedMap.get(key);
      if (cached && feedCard && feedCard.title === card.title) {
        feedCard = { ...feedCard, ...cached, instant: false };
        if (currentMode === 'feed') renderFeedStage(feedCard, feedSnap, feedNextPrev);
      }
      return;
    }
    feedEnrichedMap.set(key, null);
    callApi('/api/feed/enrich', {
      method: 'POST',
      body: {
        title: card.title, topic: card.topic, excerpt: card.excerpt,
        url: card.zhihu_url || card.url, days_ago: card.days_ago,
        source_kind: card.source_kind, layer: card.target_layer || 2,
        target_layer_name: card.target_layer_name, algo_trace: card.algo_trace,
      }
    }).then(r => {
      if (r && r.ok && r.card) {
        const enriched = { ...r.card, instant: false };
        feedEnrichedMap.set(key, enriched);
        // 若用户仍在看这张卡，无缝升级成深度 AI 锐评
        if (feedCard && feedCard.title === card.title) {
          feedCard = { ...feedCard, ...enriched, instant: false };
          if (currentMode === 'feed') renderFeedStage(feedCard, feedSnap, feedNextPrev);
        }
        // 也顺手更新预载队列里的同篇卡，保证下次 0ms 秒出就是 AI 精炼版
        Object.keys(feedQueues).forEach(fk => {
          feedQueues[fk] = (feedQueues[fk] || []).map(x => x.title === card.title ? { ...x, ...enriched, instant: false } : x);
        });
      }
    }).catch(() => { feedEnrichedMap.delete(key); });
  }

  async function refillFeedQueue(filterKey) {
    const fk = filterKey || feedFilter || 'all';
    try {
      const r = await callApi('/api/feed/batch', {
        method: 'POST',
        body: { algo_state: feedAlgoState, feed_filter: fk, liked_articles: localLikes.slice(0, 12), count: 6 }
      });
      if (r && r.ok && Array.isArray(r.cards) && r.cards.length) {
        if (r.algo_state) saveAlgoState(r.algo_state);
        if (Array.isArray(r.taste_top)) feedTasteTop = r.taste_top;
        if (r.algo_snapshot) feedSnap = r.algo_snapshot;
        const curT = feedCard ? feedCard.title : '';
        const existing = new Set((feedQueues[fk] || []).map(x => x.title));
        r.cards.forEach(c => {
          const key = `${c.title}|L${c.target_layer || 2}`;
          const prevEnr = feedEnrichedMap.get(key);
          const item = prevEnr ? { ...c, ...prevEnr, instant: false } : c;
          if (item.title !== curT && !existing.has(item.title)) {
            feedQueues[fk].push(item);
            existing.add(item.title);
          }
        });
        // 悄悄预精炼队首那张，确保点「下一篇」0ms 拿到的直接就是 AI 精炼完的好卡！
        if (feedQueues[fk][0] && feedQueues[fk][0].instant) {
          enrichCardInBackground(feedQueues[fk][0]);
        }
      }
    } catch (e) {}
  }

  async function loadNextFeedCard(prevSnap) {
    const fk = feedFilter || 'all';
    const q = feedQueues[fk] || [];
    // ★ 抖音级 0ms 瞬滑：只要预载队列有卡，零等待直接弹出渲染！
    if (q.length > 0) {
      const nextCard = q.shift();
      const peek = q[0] || null;
      feedCard = nextCard;
      feedCommentsOpen = false;
      feedSnap = prevSnap || feedSnap;
      feedNextPrev = peek ? { title: peek.title.slice(0, 30), topic: peek.topic || '知乎精选' } : null;
      feedShownAt = Date.now();
      // 记录 seen_titles 保证不重复
      if (feedAlgoState && typeof feedAlgoState === 'object') {
        const seen = Array.isArray(feedAlgoState.seen_titles) ? feedAlgoState.seen_titles.slice() : [];
        if (!seen.includes(nextCard.title)) {
          seen.push(nextCard.title);
          saveAlgoState({ ...feedAlgoState, seen_titles: seen.slice(-40) });
        }
      }
      renderFeedStage(feedCard, feedSnap, feedNextPrev);
      if (nextCard.instant) enrichCardInBackground(nextCard);
      if (peek && peek.instant) setTimeout(() => enrichCardInBackground(peek), 250);
      if (q.length <= 2) refillFeedQueue(fk);
      return;
    }

    if (feedBusy) return;
    feedBusy = true;
    const oldCard = document.getElementById('fdCard');
    if (oldCard) oldCard.classList.add('flip-out');
    renderFeedStage(null, prevSnap, null);
    try {
      await refillFeedQueue(fk);
      const q2 = feedQueues[fk] || [];
      if (q2.length > 0) {
        feedBusy = false;
        await loadNextFeedCard(prevSnap);
        return;
      }
      const r = await callApi('/api/feed/next', {
        method: 'POST',
        body: { algo_state: feedAlgoState, feed_filter: fk, liked_articles: localLikes.slice(0, 12) }
      });
      if (r && r.ok && r.card) {
        feedCard = r.card;
        feedCommentsOpen = false;
        if (r.algo_state) saveAlgoState(r.algo_state);
        if (Array.isArray(r.taste_top)) feedTasteTop = r.taste_top;
        feedSnap = r.algo_snapshot || feedSnap;
        feedNextPrev = r.next_preview || null;
        feedShownAt = Date.now();
        renderFeedStage(feedCard, feedSnap, feedNextPrev);
        if (feedCard.instant) enrichCardInBackground(feedCard);
      } else {
        const stage = document.getElementById('feedStage');
        if (stage) stage.innerHTML = `<div style="text-align:center;padding:60px;color:#64748b">暂时没拉到下一篇，点下方重试。<br><button class="db-scan-btn" style="margin-top:14px" onclick="window.__loadFeedNext()">重新加载</button></div>`;
      }
    } catch (e) {
      const stage = document.getElementById('feedStage');
      if (stage) stage.innerHTML = `<div style="text-align:center;padding:60px;color:#64748b">网络打了个盹：${esc(e.message || '')}<br><button class="db-scan-btn" style="margin-top:14px" onclick="window.__loadFeedNext()">再试一次</button></div>`;
    } finally {
      feedBusy = false;
    }
  }

  async function handleFeedAction(action, ev) {
    if (!feedCard) return;
    const cur = feedCard;
    const dwell = Date.now() - feedShownAt;
    if (action === 'aha') {
      if (window.SFX) window.SFX.aha();
      if (window.DOPAMINE && ev) window.DOPAMINE.burst(ev.clientX, ev.clientY);
    } else {
      if (window.SFX) window.SFX.swipe();
    }
    // ★ 不再干等 /api/feed/feedback 网络返回才切下一张：立刻 0ms 切卡，反馈后台静默上报并弹夸奖！
    callApi('/api/feed/feedback', {
      method: 'POST',
      body: { title: cur.title, topic: cur.topic, action, one_liner: cur.one_liner, dwell_ms: dwell, algo_state: feedAlgoState }
    }).then(fb => {
      if (fb && fb.ok) {
        if (fb.algo_state) saveAlgoState(fb.algo_state);
        if (fb.snapshot) feedSnap = fb.snapshot;
        const tog = document.getElementById('tkAlgoTog');
        if (tog && feedSnap) {
          const showAlgo = feedAlgoOpen || !document.body.classList.contains('ui-simple');
          tog.textContent = `🔥 连击 ${feedSnap.combo || 0} · ${showAlgo ? '收起算法 ▾' : '查看推荐算法 ▸'}`;
        }
        if (window.DOPAMINE && fb.praise && action === 'aha') {
          window.DOPAMINE.praise('爽到了 · 正在推同口味好文', fb.praise, `🔥 ${fb.combo} 连击`, '🔥');
        }
        if (fb.combo >= 2 && action === 'aha' && window.SFX) {
          setTimeout(() => window.SFX.combo(fb.combo), 200);
        }
      }
    }).catch(() => {});
    await loadNextFeedCard(feedSnap);
  }

  async function handleFeedDeeper(ev) {
    if (!feedCard || feedBusy) return;
    if (feedCard.target_layer >= 4) {
      if (window.DOPAMINE) window.DOPAMINE.praise('已挖到最深层', '这篇的底层逻辑已经挖穿，点「⚔️ 去辩论」或刷下一篇吧！', 'L4 满级', '👑');
      if (window.SFX) window.SFX.combo(4);
      return;
    }
    feedBusy = true;
    const cardEl = document.getElementById('fdCard');
    if (cardEl) cardEl.classList.add('scanning');
    if (window.SFX) window.SFX.scan();
    try {
      const r = await callApi('/api/feed/deeper', {
        method: 'POST',
        body: {
          title: feedCard.title, topic: feedCard.topic, excerpt: feedCard.excerpt,
          url: feedCard.zhihu_url || feedCard.url, days_ago: feedCard.days_ago, source_kind: feedCard.source_kind,
          layer: feedCard.target_layer || 2, algo_state: feedAlgoState
        }
      });
      if (r && r.ok && r.card) {
        feedCard = r.card;
        feedCommentsOpen = false;
        if (r.algo_state) saveAlgoState(r.algo_state);
        feedSnap = r.snapshot || feedSnap;
        if (window.SFX) window.SFX.aha();
        if (window.DOPAMINE) {
          window.DOPAMINE.burst(ev.clientX, ev.clientY, ['#0084ff', '#6366f1', '#f59e0b']);
          window.DOPAMINE.praise(`深入至 ${r.card.target_layer_name}`, r.praise || '挖穿表层，直达更深一层机制！', `L${r.card.target_layer}`, '💎');
        }
        renderFeedStage(feedCard, feedSnap, feedNextPrev);
      }
    } catch (e) {} finally {
      feedBusy = false;
    }
  }

  // ===== 模式 2：⚔️ 知友辩论场（默认客观公正 + 可选 9 人格玩法 + 可选串子整活） =====
  function mergedLikes() {
    const map = new Map();
    [...localLikes, ...(debateSources.likes || [])].forEach(x => {
      if (x && x.topic && !map.has(x.topic)) map.set(x.topic, x);
    });
    return Array.from(map.values());
  }

  function renderDebateStage() {
    const stage = document.getElementById('debateStage');
    if (!stage) return;
    const sc = debateScan;
    const bestScores = (debateBest && debateBest.scores) || { logic: 0, dimension: 0, evidence: 0, zhihu_impact: 0 };
    const likesList = mergedLikes();
    const curPresets = debateSrcTab === 'likes'
      ? likesList
      : (debateSrcTab === 'hot' ? (debateSources.hot || []) : (debateSources.favorites || []));
    const personas = (window.PERSONA_CATALOG && window.PERSONA_CATALOG.length) ? window.PERSONA_CATALOG : debatePersonas;
    const scLinks = sc ? zhLinks(sc.topic, sc.zhihu_url || sc.url) : null;
    const modeLabel = debateMode === 'objective'
      ? '⚖️ 客观公正模式（理性有据）'
      : (debateMode === 'chuanzi' ? '🤡 串子整活模式（高级反串）' : '🎭 人格玩法模式（自选 3 位）');

    stage.innerHTML = `<div class="db-wrap">
      <div class="db-hero">
        <img class="db-hero-bg" src="assets/hero_debate_arena.jpg" alt="">
        <div class="db-hero-in">
          <h2>⚔️ 知友辩论场</h2>
          <p>贴入对手观点，一键拆穿逻辑漏洞，支持客观公正、10+N 人格与串子整活三风格陪辩。</p>
        </div>
      </div>

      <div class="db-input-card">
        <div class="db-top-bars">
          <div class="db-src-tabs">
            <button class="db-stab ${debateSrcTab === 'favorites' ? 'on' : ''}" data-st="favorites" type="button">⭐ 我的收藏 (${(debateSources.favorites || []).length})</button>
            <button class="db-stab ${debateSrcTab === 'likes' ? 'on' : ''}" data-st="likes" type="button">👍 点赞文章 (${likesList.length})</button>
            <button class="db-stab ${debateSrcTab === 'hot' ? 'on' : ''}" data-st="hot" type="button">🔥 知乎热榜 (${(debateSources.hot || []).length})</button>
          </div>
          <div class="db-mode-tabs" role="radiogroup" aria-label="选择辩论风格">
            <button class="db-mtab ${debateMode === 'objective' ? 'on' : ''}" data-dm="objective" type="button" title="默认推荐：理性客观、重事实与逻辑边界">⚖️ 客观公正</button>
            <button class="db-mtab ${debateMode === 'personas' ? 'on' : ''}" data-dm="personas" type="button" title="从 10 位看山认知透镜里自选 3 位出招">🎭 人格玩法</button>
            <button class="db-mtab cz ${debateMode === 'chuanzi' ? 'on' : ''}" data-dm="chuanzi" type="button" title="高级反串阴阳整活（幽默归谬、零脏话）">🤡 串子整活</button>
          </div>
        </div>

        ${debateSrcTab === 'likes' ? `
          <div class="db-like-add">
            <input id="dbLikeTitle" placeholder="贴入你在知乎刚点赞的文章标题 / 观点">
            <input id="dbLikeUrl" placeholder="可选：贴入知乎原文链接" style="max-width:260px">
            <button id="dbLikeAddBtn" type="button">＋ 存入点赞库</button>
          </div>` : ''}

        <div class="db-presets" id="dbPresets">
          ${curPresets.map((p, i) => `<button class="db-pre" data-pi="${i}" title="${esc(p.topic)}">${esc(p.topic_tag || '知乎')} · ${esc((p.topic || '').slice(0, 22))}</button>`).join('')
            || (debateSrcTab === 'likes'
              ? '<span style="font-size:12px;color:#64748b">还没有点赞文章——上方可快速存入，或在「🔥 刷知乎」点 👍 点赞自动收进来。</span>'
              : '<span style="font-size:12px;color:#94a3b8">加载中…</span>')}
        </div>

        ${debateMode === 'personas' ? `
        <div class="db-trio-bar" id="dbTrioBar">
          <span class="db-trio-lab">🎭 10+N 看山认知透镜（任选 3 位 · ${debateTrio.length}/3）：</span>
          ${personas.map(p => {
            const on = debateTrio.includes(p.id);
            const av = p.avatar || ((window.PERSONA_CATALOG || []).find(x => x.id === p.id) || {}).avatar || '';
            return `<button class="db-pchip ${on ? 'on' : ''}" data-pid="${esc(p.id)}" type="button" title="${esc(p.role)}">
              ${av ? `<img src="${esc(av)}" alt="">` : `<i style="background:${esc(p.color || '#0066db')}">${esc(p.emblem || p.name[0])}</i>`}${esc(p.name)}·${esc(p.short_tag || p.badge)}
            </button>`;
          }).join('')}
          <button class="db-pchip" id="dbForgeBtn" type="button" style="border-style:dashed;border-color:#0066db;color:#0066db;background:#f0f7ff">✨ + 捏新人格（如齐夏）</button>
        </div>` : ''}

        <div class="db-row">
          <textarea id="dbOppInput" class="db-ta" placeholder="粘贴对手的知乎评论或观点，例如：稳定币毫无长期价值，迟早全部归零，买的人都是交智商税。">${esc((sc && sc.opponent_claim) || '')}</textarea>
          <button id="dbScanBtn" class="db-scan-btn">⚡ 帮我拆招<br><span style="font-size:11px;font-weight:500;opacity:.9">${debateMode === 'objective' ? '生成客观公正反击' : (debateMode === 'chuanzi' ? '生成高级串子反串' : '召唤 3 位人格出招')}</span></button>
        </div>
      </div>

      ${sc ? `
      <div class="db-topic-bar">
        <span>🎯 议题：<b>《${esc(sc.topic)}》</b> <span style="color:#64748b;font-size:11.5px;margin-left:6px">${esc(modeLabel)}</span></span>
        <span style="display:flex;gap:7px;flex-wrap:wrap">
          <a class="zh-link-pill" href="${esc(scLinks.zhihu)}" target="_blank" rel="noopener">📖 知乎原文 ↗</a>
          <a class="zh-link-pill cmt" href="${esc(scLinks.comment)}" target="_blank" rel="noopener">💬 知乎评论区 ↗</a>
          <button class="zh-link-pill" id="dbToRoundtable" type="button" style="cursor:pointer;font-family:inherit;background:#fff7ed;color:#c2410c;border-color:#fdba74">🪑 拉到 10 人格圆桌</button>
        </span>
      </div>
      <div class="db-ct-grid">
        <div class="ct-box fallacy"><div class="ct-k">⚠️ 核心逻辑漏洞</div><div class="ct-v">${esc(sc.fallacy_type)}</div></div>
        <div class="ct-box premise"><div class="ct-k">🎯 对方隐含前提</div><div class="ct-v">${esc(sc.hidden_premise)}</div></div>
        <div class="ct-box weak"><div class="ct-k">📉 破防突破口</div><div class="ct-v">${esc(sc.weak_spot)}</div></div>
      </div>
      <div class="db-sharp">
        <span>✦ 一句话反击金句：${esc(sc.sharp_quote)}</span>
        <span class="exp-only" style="font-size:11.5px;opacity:.85">${esc(debateCoachBanner || '打完自动生成下一轮追击弹药')}</span>
      </div>

      <div class="db-ammo-head">
        <h4>🎯 反击方案 <span class="db-round-badge">第 ${debateAmmoRound} 轮 · ${esc(modeLabel)}</span></h4>
      </div>
      <div class="db-ammo-grid">
        ${(sc.ammo || []).map((a, i) => `
          <div class="ammo-card">
            <div class="ammo-top"><span class="ammo-nm">${esc(a.name)}</span><span class="ammo-up">${esc(a.pred_upvotes)}</span></div>
            <div class="ammo-tag">${esc(a.tag)}</div>
            <div class="ammo-txt">${esc(a.reply)}</div>
            <div class="ammo-acts">
              <button class="ammo-btn ghost db-copy" data-ai="${i}">📋 复制去知乎</button>
              <button class="ammo-btn db-fire" data-ai="${i}">⚔️ 用这招开打</button>
            </div>
          </div>`).join('')}
      </div>

      <div class="spar-grid">
        <div class="spar-arena">
          <div class="hp-bar-wrap">
            <div class="hp-top">
              <span>🛡️ 对手逻辑防线${debateHp === 0 ? '（已击穿 · KO！）' : ''}</span>
              <span style="display:flex;align-items:center;gap:8px">
                ${debateHp === 0 ? '<button id="dbRematch" class="ko-rematch" type="button">🔥 加时续战</button>' : ''}
                <span style="color:${debateHp === 0 ? '#059669' : '#dc2626'}">${debateHp} / 100</span>
              </span>
            </div>
            <div class="hp-track"><div class="hp-fill ${debateHp === 0 ? 'ko' : ''}" style="width:${debateHp}%"></div></div>
          </div>
          <div class="spar-log" id="sparLog">
            ${debateHistory.map(h => `
              <div class="spar-msg ${h.role === 'user' ? 'me' : 'opp'}">
                <b>${h.role === 'user' ? '我方反击' : (h.real ? '知乎评论区对手（最新回复）' : '模拟对手')}</b>
                ${esc(h.text)}
              </div>`).join('')}
          </div>
          <div class="spar-compose">
            <input id="sparInp" class="spar-inp" placeholder="输入你的反驳和 AI 模拟对练，或直接点上方「⚔️ 用这招开打」…">
            <button id="sparSend" class="spar-send">出招模拟 ⚔️</button>
          </div>
          <div class="fu-box">
            <div class="fu-head">
              <b>💬 真人评论区连续陪辩</b>
              <span>知乎对手又回怼你了？粘进来继续生成下一轮反击！</span>
            </div>
            <div class="fu-row">
              <input id="fuOppInp" class="fu-inp" placeholder="粘贴知乎对手刚刚回复你的最新原话…">
              <button id="fuSendBtn" class="fu-btn" type="button">⚡ 生成下轮反击</button>
            </div>
          </div>
        </div>

        <div class="spar-judge">
          <div style="font-size:13.5px;font-weight:800;color:#0f172a;margin-bottom:4px">📊 战力雷达 &amp; 裁判点评</div>
          <div class="radar-box">${renderRadarSvg(bestScores)}</div>
          ${debateBest ? `
            <div class="praise-card">
              <span class="praise-move">⚡ ${esc(debateBest.move_name)} · ${debateBest.avg_score} 分 · 破防 -${debateBest.damage}</span>
              <div class="praise-text">${esc(debateBest.praise)}</div>
              <div class="praise-tip">💡 下回合建议：${esc(debateBest.next_tip)}</div>
            </div>` : `<div class="praise-card"><div class="praise-text" style="color:#64748b">发出第一招反击，解锁你的 4 维战力雷达与下一回合新弹药！</div></div>`}
          <div class="spar-end-acts">
            <button class="spar-cta" id="dbToWrite">✍️ 把这场辩论整理成知乎回答</button>
            <button class="spar-cta ghost" id="dbPoster">🖼️ 导出辩论战报卡 (PNG)</button>
          </div>
        </div>
      </div>` : ''}
    </div>`;

    stage.querySelectorAll('.db-stab').forEach(b => {
      b.onclick = () => { debateSrcTab = b.dataset.st; renderDebateStage(); };
    });
    stage.querySelectorAll('.db-mtab').forEach(b => {
      b.onclick = () => {
        const nm = b.dataset.dm || 'objective';
        if (nm === debateMode) return;
        debateMode = nm;
        if (window.SFX) window.SFX.click();
        renderDebateStage();
      };
    });
    const likeAddBtn = document.getElementById('dbLikeAddBtn');
    if (likeAddBtn) {
      likeAddBtn.onclick = () => {
        const tEl = document.getElementById('dbLikeTitle');
        const uEl = document.getElementById('dbLikeUrl');
        const t = (tEl && tEl.value || '').trim();
        const u = (uEl && uEl.value || '').trim();
        if (!t && !u) return;
        handleLikeArticle({ title: t || u.slice(0, 36), url: u, excerpt: t, topic_tag: '点赞弹药' });
      };
    }
    stage.querySelectorAll('.db-pre').forEach(b => {
      b.onclick = () => {
        const p = curPresets[+b.dataset.pi];
        if (!p) return;
        const ta = document.getElementById('dbOppInput');
        if (ta) ta.value = p.opponent_claim;
        runDebateScan(p.topic, p.opponent_claim, p.context, p.zhihu_url || p.url);
      };
    });
    stage.querySelectorAll('.db-pchip').forEach(b => {
      b.onclick = () => {
        const pid = b.dataset.pid;
        if (!pid) return;
        if (debateTrio.includes(pid)) {
          if (debateTrio.length <= 1) return;
          debateTrio = debateTrio.filter(x => x !== pid);
        } else {
          if (debateTrio.length >= 3) debateTrio = debateTrio.slice(1);
          debateTrio.push(pid);
        }
        saveDebateTrio();
        if (window.SFX) window.SFX.click();
        renderDebateStage();
      };
    });
    const dbForge = document.getElementById('dbForgeBtn');
    if (dbForge) {
      dbForge.onclick = () => {
        if (typeof window.openPersonaForge === 'function') {
          window.openPersonaForge({
            onCreated: (cp) => {
              if (cp && cp.id && !debateTrio.includes(cp.id)) {
                debateTrio = [...debateTrio.slice(-2), cp.id];
                saveDebateTrio();
              }
              renderDebateStage();
            },
          });
        }
      };
    }
    const scanBtn = document.getElementById('dbScanBtn');
    if (scanBtn) {
      scanBtn.onclick = () => {
        const ta = document.getElementById('dbOppInput');
        const txt = (ta && ta.value || '').trim();
        runDebateScan(txt.slice(0, 26), txt, '', (sc && sc.zhihu_url) || '');
      };
    }
    stage.querySelectorAll('.db-copy').forEach(b => {
      b.onclick = async (ev) => {
        const a = sc && sc.ammo && sc.ammo[+b.dataset.ai];
        if (!a) return;
        try { await navigator.clipboard.writeText(a.reply); } catch (e) {}
        if (window.SFX) window.SFX.click();
        if (window.DOPAMINE) {
          window.DOPAMINE.burst(ev.clientX, ev.clientY);
          window.DOPAMINE.praise('已复制到剪贴板', '直接去知乎评论区粘贴！对方若再回怼，粘进下方「真人评论区连续陪辩」继续反杀。', a.pred_upvotes, '📋');
        }
      };
    });
    stage.querySelectorAll('.db-fire').forEach(b => {
      b.onclick = (ev) => {
        const a = sc && sc.ammo && sc.ammo[+b.dataset.ai];
        if (!a) return;
        runDebateSpar(a.reply, ev);
      };
    });
    const sparSend = document.getElementById('sparSend');
    const sparInp = document.getElementById('sparInp');
    if (sparSend && sparInp) {
      const fire = (ev) => { const v = sparInp.value.trim(); if (v) runDebateSpar(v, ev); };
      sparSend.onclick = fire;
      sparInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fire(e); } };
    }
    const fuBtn = document.getElementById('fuSendBtn');
    const fuInp = document.getElementById('fuOppInp');
    if (fuBtn && fuInp) {
      const goFu = (ev) => { const v = fuInp.value.trim(); if (v) runDebateFollowup(v, ev); };
      fuBtn.onclick = goFu;
      fuInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); goFu(e); } };
    }
    const rematch = document.getElementById('dbRematch');
    if (rematch) {
      rematch.onclick = () => {
        debateHp = 100;
        if (window.SFX) window.SFX.scan();
        renderDebateStage();
      };
    }
    const toWrite = document.getElementById('dbToWrite');
    if (toWrite && sc) {
      toWrite.onclick = () => {
        const lastUser = [...debateHistory].reverse().find(h => h.role === 'user');
        if (typeof window.afOpen === 'function') {
          window.afOpen({
            title: sc.topic,
            stance: (lastUser && lastUser.text) || sc.sharp_quote,
            evidence: sc.hidden_premise ? `针对对方隐含前提「${sc.hidden_premise}」，核心突破口：${sc.weak_spot}` : '',
            excerpt: sc.opponent_claim,
            url: sc.zhihu_url || sc.url || '',
          });
        }
      };
    }
    const toRtBtn = document.getElementById('dbToRoundtable');
    if (toRtBtn && sc) {
      toRtBtn.onclick = (ev) => {
        if (window.SFX) window.SFX.aha();
        if (ev && window.DOPAMINE) window.DOPAMINE.burst(ev.clientX, ev.clientY, ['#0084ff', '#f59e0b']);
        switchMode('roundtable', {
          topic: sc.topic,
          context: sc.opponent_claim || sc.context || '',
          url: scLinks.zhihu,
        });
      };
    }
    const posterBtn = document.getElementById('dbPoster');
    if (posterBtn && sc) posterBtn.onclick = () => exportDebatePoster();
    const log = document.getElementById('sparLog');
    if (log) log.scrollTop = log.scrollHeight;
  }

  // 本地收藏缓存（确保切换进辩论场/圆桌时「⭐ 我的收藏」0ms 秒出，绝不出现 0 篇！）
  try {
    const _cf = localStorage.getItem(FAVS_LS);
    if (_cf) {
      const arr = JSON.parse(_cf);
      if (Array.isArray(arr) && arr.length) debateSources.favorites = arr;
    }
  } catch (e) {}

  async function ensureDebatePresets(force) {
    if (!force && debateSources.favorites.length && debateSources.hot.length) return;
    try {
      const r = await callApi('/api/debate/presets');
      if (r && r.ok) {
        if (Array.isArray(r.favorites) && r.favorites.length) {
          debateSources.favorites = r.favorites;
          try { localStorage.setItem(FAVS_LS, JSON.stringify(r.favorites.slice(0, 12))); } catch (e) {}
        }
        if (Array.isArray(r.likes) && r.likes.length) debateSources.likes = r.likes;
        if (Array.isArray(r.hot) && r.hot.length) debateSources.hot = r.hot;
        if (Array.isArray(r.personas) && r.personas.length) debatePersonas = r.personas;
      }
    } catch (e) {}
    // 二重兜底：若仍为空，直接从 /api/zhihu/my-favorites 补齐
    if (!debateSources.favorites.length) {
      try {
        const mf = await callApi('/api/zhihu/my-favorites');
        const list = (mf && mf.favorites) || [];
        if (list.length) {
          debateSources.favorites = list.slice(0, 12).map(f => {
            const lk = zhLinks(f.title, f.url);
            return {
              topic: f.title, topic_tag: '我的收藏', days_ago: f.days_ago,
              opponent_claim: (f.excerpt && f.excerpt.length >= 20) ? f.excerpt.slice(0, 115) : `关于「${f.title}」，多数人觉得结论已经定死了，你敢反驳吗？`,
              context: f.excerpt || '', url: lk.zhihu, zhihu_url: lk.zhihu, comment_url: lk.comment, source_kind: 'favorite'
            };
          });
          try { localStorage.setItem(FAVS_LS, JSON.stringify(debateSources.favorites)); } catch (e) {}
        }
      } catch (e) {}
    }
  }

  async function runDebateScan(topic, claim, context, url) {
    if (debateBusy) return;
    if (!claim || claim.length < 4) {
      if (window.DOPAMINE) window.DOPAMINE.praise('先粘贴一句对手观点', '输入至少 4 个字，或点上方收藏/点赞/热榜胶囊一键拆招！', '提示', '⚔️');
      return;
    }
    debateBusy = true;
    if (window.SFX) window.SFX.scan();
    const btn = document.getElementById('dbScanBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '⚡ 拆招分析中…'; }
    try {
      const r = await callApi('/api/debate/scan', {
        method: 'POST',
        body: {
          topic: topic || claim.slice(0, 26),
          opponent_claim: claim,
          context: context || '',
          url: url || '',
          mode: debateMode,
          personas: debateTrio,
          custom_personas: (typeof window.getCustomPersonas === 'function') ? window.getCustomPersonas() : [],
        }
      });
      if (r && r.ok && r.scan) {
        debateScan = r.scan;
        debateHp = 100;
        debateRound = 0;
        debateAmmoRound = 1;
        debateBest = null;
        debateCoachBanner = '第 1 轮反击方案已就绪';
        debateHistory = [{ role: 'opponent', text: r.scan.opponent_claim }];
        if (window.SFX) window.SFX.aha();
        if (window.DOPAMINE) {
          window.DOPAMINE.praise(`已锁定漏洞：${r.scan.fallacy_type}`, '反击方案已按你选的模式装填完毕，打完自动刷新下一轮！', '拆招完成', '🎯');
        }
        renderDebateStage();
      }
    } catch (e) {
      if (window.DOPAMINE) window.DOPAMINE.praise('暂时没连上', '请再点一次重试。', '网络波动', '⚠️');
    } finally {
      debateBusy = false;
    }
  }

  async function runDebateSpar(userReply, ev) {
    if (debateBusy || !debateScan) return;
    debateBusy = true;
    const btn = document.getElementById('sparSend');
    if (btn) { btn.disabled = true; btn.textContent = '交锋中…'; }
    if (window.SFX) window.SFX.click();
    try {
      const r = await callApi('/api/debate/spar', {
        method: 'POST',
        body: {
          user_reply: userReply,
          topic: debateScan.topic,
          opponent_claim: debateScan.opponent_claim,
          opponent_hp: debateHp,
          round: debateRound,
          history: debateHistory,
          mode: debateMode,
          personas: debateTrio,
          custom_personas: (typeof window.getCustomPersonas === 'function') ? window.getCustomPersonas() : [],
        }
      });
      if (r && r.ok) {
        debateHistory.push({ role: 'user', text: userReply });
        debateHistory.push({ role: 'opponent', text: r.opponent_counter });
        debateHp = r.opponent_hp;
        debateRound = r.round || (debateRound + 1);
        debateBest = r;
        if (Array.isArray(r.next_ammo) && r.next_ammo.length) {
          debateScan.ammo = r.next_ammo;
          debateAmmoRound = debateRound + 1;
          debateCoachBanner = `已针对对手第 ${debateRound} 轮新回复更新 3 招续打弹药`;
        }
        const x = (ev && ev.clientX) || window.innerWidth * 0.6;
        const y = (ev && ev.clientY) || window.innerHeight * 0.45;
        if (r.ko) {
          if (window.SFX) window.SFX.ko();
          if (window.DOPAMINE) {
            window.DOPAMINE.burst(x, y, ['#10b981', '#0084ff', '#f59e0b', '#fbbf24']);
            window.DOPAMINE.praise(`🏆 完美 KO！招式「${r.move_name}」`, r.praise, `综合 ${r.avg_score} 分`, '🏆');
          }
        } else {
          if (window.SFX) window.SFX.combo(r.round || 1);
          if (window.DOPAMINE) {
            window.DOPAMINE.burst(x, y);
            window.DOPAMINE.praise(`⚡ 漂亮反击 ·「${r.move_name}」`, r.praise, `破防 -${r.damage} · 下轮已刷新`, '⚔️');
          }
        }
        renderDebateStage();
      }
    } catch (e) {} finally {
      debateBusy = false;
    }
  }

  async function runDebateFollowup(newOppReply, ev) {
    if (debateBusy || !debateScan) return;
    debateBusy = true;
    const btn = document.getElementById('fuSendBtn');
    if (btn) { btn.disabled = true; btn.textContent = '⚡ 分析新回复…'; }
    if (window.SFX) window.SFX.scan();
    try {
      const r = await callApi('/api/debate/followup', {
        method: 'POST',
        body: {
          topic: debateScan.topic,
          new_opponent_reply: newOppReply,
          history: debateHistory,
          round: debateRound,
          mode: debateMode,
          personas: debateTrio,
          custom_personas: (typeof window.getCustomPersonas === 'function') ? window.getCustomPersonas() : [],
        }
      });
      if (r && r.ok && r.followup) {
        const fu = r.followup;
        debateHistory.push({ role: 'opponent', text: newOppReply, real: true });
        debateRound = r.round || (debateRound + 1);
        debateAmmoRound = debateRound + 1;
        debateScan.fallacy_type = fu.fallacy_type;
        debateScan.hidden_premise = fu.hidden_premise;
        debateScan.weak_spot = fu.weak_spot;
        debateScan.sharp_quote = fu.sharp_quote;
        debateScan.ammo = fu.ammo || debateScan.ammo;
        debateCoachBanner = `真人评论区第 ${debateAmmoRound} 轮续打就绪`;
        if (window.SFX) window.SFX.aha();
        if (window.DOPAMINE) {
          const x = (ev && ev.clientX) || window.innerWidth * 0.55;
          const y = (ev && ev.clientY) || window.innerHeight * 0.5;
          window.DOPAMINE.burst(x, y, ['#6366f1', '#0084ff', '#f59e0b']);
          window.DOPAMINE.praise(`识破新漏洞：${fu.fallacy_type}`, fu.coach_note, `第 ${debateAmmoRound} 轮续打`, '🎯');
        }
        renderDebateStage();
      }
    } catch (e) {
      if (window.DOPAMINE) window.DOPAMINE.praise('续打稍慢', '网络波动，再点一次试试！', '重试', '⚠️');
    } finally {
      debateBusy = false;
    }
  }

  function exportDebatePoster() {
    if (!debateScan) return;
    if (window.SFX) window.SFX.aha();
    const cv = document.createElement('canvas');
    cv.width = 960; cv.height = 1200;
    const g = cv.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 960, 1200);
    bg.addColorStop(0, '#0b1630'); bg.addColorStop(1, '#112a5e');
    g.fillStyle = bg; g.fillRect(0, 0, 960, 1200);
    g.strokeStyle = 'rgba(96,165,250,.35)'; g.lineWidth = 3;
    g.strokeRect(32, 32, 896, 1136);
    g.fillStyle = '#60a5fa'; g.font = '700 22px sans-serif';
    g.fillText('ZHIHU DEBATE ARENA · 知友辩论战报', 72, 108);
    g.fillStyle = '#ffffff'; g.font = '800 42px sans-serif';
    g.fillText(`《${(debateScan.topic || '知乎思辨交锋').slice(0, 18)}》`, 72, 178);
    const sc = (debateBest && debateBest.avg_score) || 92;
    const mv = (debateBest && debateBest.move_name) || '前提手术刀';
    g.fillStyle = '#fbbf24'; g.font = '800 76px sans-serif';
    g.fillText(`${sc}`, 72, 296);
    g.fillStyle = '#cbd5e1'; g.font = '600 24px sans-serif';
    g.fillText(`/ 100 综合逻辑锐度  ·  「${mv}」`, 188, 286);
    g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(72, 350, 816, 180);
    g.fillStyle = '#93c5fd'; g.font = '700 20px sans-serif';
    g.fillText(`⚠️ 击穿漏洞：${debateScan.fallacy_type}`, 102, 398);
    g.fillStyle = '#f8fafc'; g.font = '600 24px sans-serif';
    const quote = debateScan.sharp_quote || '';
    g.fillText(quote.slice(0, 26), 102, 452);
    if (quote.length > 26) g.fillText(quote.slice(26, 54), 102, 492);
    const pr = (debateBest && debateBest.praise) || '以事实与逻辑边界服人，这是知乎前排高赞的硬核打法。';
    g.fillStyle = '#38bdf8'; g.font = '700 22px sans-serif';
    g.fillText('✦ 裁判评语', 72, 608);
    g.fillStyle = '#e2e8f0'; g.font = '500 26px sans-serif';
    for (let i = 0; i < 4; i++) {
      const seg = pr.slice(i * 28, (i + 1) * 28);
      if (seg) g.fillText(seg, 72, 662 + i * 44);
    }
    g.fillStyle = '#94a3b8'; g.font = '600 20px sans-serif';
    g.fillText('知辩 · 刷知乎真知 · 辩底层逻辑 · 知乎黑客松 S3', 72, 1110);
    const a = document.createElement('a');
    a.download = `知乎辩论战报-${Date.now()}.png`;
    a.href = cv.toDataURL('image/png');
    document.body.appendChild(a); a.click(); a.remove();
    if (window.DOPAMINE) window.DOPAMINE.praise('辩论战报已下载', '高清 PNG 战报已保存到本地！', '2x 高清', '🖼️');
  }

  async function switchMode(mode, payload) {
    currentMode = mode;
    const app = document.querySelector('.app');
    const fs = document.getElementById('feedStage');
    const ds = document.getElementById('debateStage');
    const rs = document.getElementById('roundtableStage');
    const isAlt = mode !== 'workbench';
    document.querySelectorAll('.zh-mode').forEach(b => b.classList.toggle('on', b.dataset.m === mode));
    if (app) app.classList.toggle('mode-alt', isAlt);
    document.body.classList.toggle('mode-alt', isAlt);
    if (isAlt && typeof window.hideBoard === 'function') {
      try { window.hideBoard(); } catch (e) {}
    }
    if (fs) fs.classList.toggle('show', mode === 'feed');
    if (ds) ds.classList.toggle('show', mode === 'debate');
    if (rs) rs.classList.toggle('show', mode === 'roundtable');

    if (window.SFX) window.SFX.click();
    if (mode === 'feed') {
      if (!feedCard) await loadNextFeedCard(feedSnap);
      else renderFeedStage(feedCard, feedSnap, feedNextPrev);
    } else if (mode === 'debate') {
      renderDebateStage();
      await ensureDebatePresets();
      renderDebateStage();
      if (payload && payload.opponent_claim) {
        const ta = document.getElementById('dbOppInput');
        if (ta) ta.value = payload.opponent_claim;
        if (payload.autoScan) {
          await runDebateScan(payload.topic || '', payload.opponent_claim, payload.context || '', payload.url || '');
        }
      }
    } else if (mode === 'roundtable') {
      if (typeof window.__openRoundtable === 'function') {
        await window.__openRoundtable(payload);
      }
    }
  }

  function boot() {
    injectStyles();
    document.querySelectorAll('.zh-mode').forEach(b => {
      b.onclick = () => switchMode(b.dataset.m);
    });
    const sfxBtn = document.getElementById('sfxToggle');
    if (sfxBtn && window.SFX) {
      const paint = () => {
        const on = window.SFX.isOn();
        sfxBtn.classList.toggle('on', on);
        sfxBtn.textContent = on ? '🔊 音效' : '🔇 静音';
      };
      paint();
      sfxBtn.onclick = () => { window.SFX.toggle(); paint(); };
    }
    document.addEventListener('keydown', (e) => {
      if (currentMode !== 'feed') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable)) return;
      // 打开任意弹窗时屏蔽刷流快捷键
      if (document.querySelector('.um-mask.show,.cp-mask.show,.auth-gate:not(.gone),.splash:not(.gone)')) return;
      const k = (e.key || '').toLowerCase();
      if (e.code === 'Space' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        const b = document.getElementById('fdSkip'); if (b) b.click();
      } else if (k === 'f' || e.key === 'ArrowUp') {
        e.preventDefault();
        const b = document.getElementById('fdAha'); if (b) b.click();
      } else if (k === 'l') {
        e.preventDefault();
        const b = document.getElementById('fdLikeBtn'); if (b) b.click();
      } else if (k === 'c') {
        e.preventDefault();
        const b = document.getElementById('fdCmtToggle') || document.getElementById('fdCmtRailBtn'); if (b) b.click();
      } else if (k === 'd') {
        e.preventDefault();
        const b = document.getElementById('fdDebate'); if (b) b.click();
      } else if (k === 'r') {
        e.preventDefault();
        const b = document.getElementById('fdRoundtable'); if (b) b.click();
      }
    });
    // 页面刚打开立刻在后台静默预热收藏池 + 全部 3 组刷知乎队列（让用户无论点哪个筛选都是 0ms 秒出！）
    setTimeout(() => {
      ensureDebatePresets().catch(() => {});
      refillFeedQueue('all').then(() => {
        if (!feedCard && feedQueues.all.length && currentMode === 'feed') {
          loadNextFeedCard(feedSnap);
        }
      }).catch(() => {});
      setTimeout(() => refillFeedQueue('fresh').catch(() => {}), 700);
      setTimeout(() => refillFeedQueue('favorites').catch(() => {}), 1400);
    }, 350);
  }

  window.__rerenderDebate = function () {
    if (currentMode === 'debate') renderDebateStage();
  };
  window.__switchMode = switchMode;
  window.__loadFeedNext = () => loadNextFeedCard(feedSnap);
  window.__likeArticle = handleLikeArticle;
  window.__zhLinks = zhLinks;
  window.__getDebateSources = () => ({ favorites: debateSources.favorites || [], likes: mergedLikes(), hot: debateSources.hot || [] });
  window.__ensureDebateSources = ensureDebatePresets;
  window.__rerenderFeedDebate = () => {
    if (currentMode === 'feed') renderFeedStage(feedCard, feedSnap, feedNextPrev);
    if (currentMode === 'debate') renderDebateStage();
    if (currentMode === 'roundtable' && typeof window.__rerenderRoundtable === 'function') window.__rerenderRoundtable();
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
