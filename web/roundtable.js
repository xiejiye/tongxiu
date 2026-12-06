// 🪑 10 人格看山圆桌大辩论（AI × 知识与探索 · 多视角观点碰撞）
// 交互机制：10 位看山形象人格围坐知乎思辨圆桌，头顶冒出实时想法气泡（💭）
// → 用户点击任意想法气泡即请该人格起立发言 → 发言后其余 9 位人格立刻刷新全新想法继续交锋！
// 未来方向：开放圆桌空席邀请真实知友加入，实现真人 × 多人格同桌辩论。
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const callApi = (path, opts) => (typeof window.api === 'function' ? window.api(path, opts) : Promise.reject(new Error('api unavailable')));

  const TOP_SEATS = ['先生', '毒舌极简', '反驳型', '高敏感', '同伴'];
  const BOT_SEATS = ['贴吧', '串子', '依恋型', '讨好型', '恋人'];
  const RT_LS = 'tx_roundtable_state_v1';

  let rtTopic = '';
  let rtContext = '';
  let rtUrl = '';
  let rtSrcTab = 'favorites';
  let rtThoughts = {};
  let rtHistory = [];
  let rtCurrentSpeech = null;
  let rtBusy = false;
  let rtSpeakingId = '';
  let rtRound = 0;
  let rtInitDone = false;

  function saveRtState() {
    try {
      localStorage.setItem(RT_LS, JSON.stringify({
        topic: rtTopic,
        context: rtContext,
        url: rtUrl,
        thoughts: rtThoughts,
        history: rtHistory.slice(-24),
        currentSpeech: rtCurrentSpeech,
        speakingId: rtSpeakingId,
        round: rtRound,
      }));
    } catch (e) {}
  }
  function loadRtState() {
    try {
      const raw = localStorage.getItem(RT_LS);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (d && d.topic && d.thoughts && Object.keys(d.thoughts).length) return d;
    } catch (e) {}
    return null;
  }

  function getCatalog() {
    return (window.PERSONA_CATALOG && window.PERSONA_CATALOG.length) ? window.PERSONA_CATALOG : [];
  }
  function getCustomList() {
    return (typeof window.getCustomPersonas === 'function') ? window.getCustomPersonas() : [];
  }
  function getMeta(pid) {
    return getCatalog().find(x => x.id === pid) || {
      id: pid, name: pid, badge: '', short_tag: '', color: '#0066db', emblem: pid[0] || '修', avatar: 'assets/personas/xiansheng.webp'
    };
  }
  function zhLinks(title, url) {
    if (typeof window.__zhLinks === 'function') return window.__zhLinks(title, url);
    const q = `https://www.zhihu.com/search?type=content&q=${encodeURIComponent((title || '知乎').slice(0, 48))}`;
    return { zhihu: url || q, comment: url ? (url.split('#')[0] + '#comment') : q };
  }

  function injectStyles() {
    if (document.getElementById('rtStyles')) return;
    const st = document.createElement('style');
    st.id = 'rtStyles';
    st.textContent = `
      .rt-wrap{max-width:1240px;margin:0 auto}
      .rt-top{background:#fff;border:1px solid #e2e8f2;border-radius:13px;padding:5px 11px;margin-bottom:6px;
        box-shadow:0 4px 14px rgba(15,23,42,.04);display:flex;flex-direction:column;gap:4px}
      .rt-top-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
      .rt-tabs{display:inline-flex;gap:5px;flex-wrap:wrap;align-items:center}
      .rt-tab{border:1px solid #dbe4f0;background:#f8fafc;color:#475569;border-radius:999px;padding:3px 10px;font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit}
      .rt-tab.on{background:#0066db;color:#fff;border-color:#0066db}
      .rt-custom{display:flex;gap:6px;flex:1;min-width:220px;max-width:420px}
      .rt-custom input{flex:1;border:1px solid #d5e0ee;border-radius:999px;padding:4px 11px;font-size:11.5px;font-family:inherit;outline:none;background:#fafcff}
      .rt-custom input:focus{border-color:#0084ff;background:#fff}
      .rt-custom button{border:none;background:#0066db;color:#fff;border-radius:999px;padding:4px 12px;font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
      .rt-custom button:hover{background:#0052b3}
      .rt-forge-btn{border:1px solid #93c5fd;background:linear-gradient(135deg,#eff6ff,#e0f2fe);color:#0066db;
        border-radius:999px;padding:4px 11px;font-size:11.5px;font-weight:800;cursor:pointer;font-family:inherit;white-space:nowrap;transition:all .15s}
      .rt-forge-btn:hover{background:#0066db;color:#fff;border-color:#0066db}
      .rt-guests{background:linear-gradient(135deg,#f8fbff,#f5f3ff);border:1px dashed #93c5fd;border-radius:12px;
        padding:6px 9px;display:flex;align-items:center;gap:8px;overflow-x:auto}
      .rt-g-label{font-size:10.5px;font-weight:800;color:#4f46e5;white-space:nowrap;flex-shrink:0}
      .rt-g-chip{display:inline-flex;align-items:center;gap:7px;background:#fff;border:1.5px solid var(--sc,#0284c7);
        border-radius:11px;padding:5px 9px;cursor:pointer;font-family:inherit;text-align:left;flex-shrink:0;
        max-width:250px;box-shadow:0 3px 10px rgba(15,23,42,.06);transition:transform .14s}
      .rt-g-chip:hover{transform:translateY(-2px);background:#fafdff}
      .rt-g-chip img{width:30px;height:30px;border-radius:50%;object-fit:cover;border:2px solid var(--sc,#0284c7);flex-shrink:0}
      .rt-g-b{min-width:0}
      .rt-g-b b{display:block;font-size:11px;color:#0f172a;white-space:nowrap}
      .rt-g-b span{display:block;font-size:10.5px;color:#334155;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:175px}
      .rt-chips{display:flex;gap:5px;overflow-x:auto;padding-bottom:1px;scrollbar-width:thin}
      .rt-chip{flex-shrink:0;border:1px solid #e2e8f0;background:#f8fafc;color:#334155;border-radius:999px;padding:3px 10px;font-size:11px;cursor:pointer;font-family:inherit;max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:all .14s}
      .rt-chip:hover,.rt-chip.on{border-color:#0084ff;color:#0066db;background:#eff6ff;font-weight:700}

      .rt-grid{display:grid;grid-template-columns:minmax(0,1.76fr) minmax(230px,.58fr);gap:10px;align-items:start}
      @media(max-width:920px){.rt-grid{grid-template-columns:1fr}}

      /* 圆形知乎思辨大圆桌舞台（紧凑排布，680px 笔记本首屏一眼看全 10 人格 + 全部 10 个想法气泡！） */
      .rt-stage{background:radial-gradient(ellipse at 50% 50%, #f0f7ff 0%, #f8fafd 58%, #ffffff 100%);
        border:1px solid #d9e6f6;border-radius:18px;padding:6px 11px;box-shadow:0 10px 28px rgba(15,23,42,.06);
        display:flex;flex-direction:column;gap:4px}
      .rt-lens-bar{font-size:10px;font-weight:800;color:#475569;line-height:1.15;display:flex;align-items:center;gap:6px;padding:0 2px;letter-spacing:.2px;margin:0}
      .rt-lens-bar.hot{color:#b45309}
      .rt-row{display:grid;grid-template-columns:repeat(5, minmax(0, 1fr));gap:7px;align-items:end}
      .rt-row.bot{align-items:start}

      .rt-seat{display:flex;flex-direction:column;align-items:center;gap:3px;position:relative;transition:transform .16s}
      .rt-seat.speaking .rt-av-wrap{box-shadow:0 0 0 2.5px #fff, 0 0 0 5px var(--sc,#0066db), 0 6px 16px rgba(0,102,219,.3);transform:scale(1.06)}
      .rt-seat.loading .rt-av-wrap{animation:rtPulse 1s ease-in-out infinite}
      @keyframes rtPulse{0%,100%{transform:scale(1);box-shadow:0 0 0 2.5px #fff,0 0 0 4.5px var(--sc,#0066db)}50%{transform:scale(1.07);box-shadow:0 0 0 2.5px #fff,0 0 0 8px rgba(0,132,255,.35)}}

      /* 头顶悬浮可点击想法气泡 */
      .rt-thought{width:100%;border:1.5px solid #d5e3f6;border-left:3px solid var(--sc,#0066db);background:#fff;
        color:#1e293b;border-radius:10px;padding:4px 7px;font-size:10.5px;line-height:1.3;text-align:left;cursor:pointer;
        font-family:inherit;position:relative;box-shadow:0 3px 10px rgba(15,23,42,.06);transition:all .16s;min-height:36px;
        display:flex;flex-direction:column;justify-content:space-between;gap:2px}
      .rt-thought:hover{transform:translateY(-2px);border-color:var(--sc,#0066db);box-shadow:0 6px 16px rgba(0,102,219,.16);background:#fafdff}
      .rt-thought.fresh{animation:rtBubblePop .34s cubic-bezier(.16,1,.3,1)}
      .rt-thought.muted{opacity:.7;background:#f8fafc;border-style:dashed}
      .rt-thought:disabled{cursor:wait;opacity:.65}
      @keyframes rtBubblePop{from{opacity:0;transform:translateY(8px) scale(.94)}to{opacity:1;transform:none}}
      .rt-th-txt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600}
      .rt-th-cta{font-size:9.5px;color:var(--sc,#0066db);font-weight:800;display:flex;align-items:center;justify-content:space-between}

      .rt-av-btn{border:none;background:transparent;padding:0;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px;font-family:inherit}
      .rt-av-wrap{width:40px;height:40px;border-radius:50%;overflow:hidden;border:2.5px solid var(--sc,#0066db);background:#fff;
        box-shadow:0 3px 10px rgba(15,23,42,.1);transition:all .16s;flex-shrink:0}
      .rt-av-wrap img{width:100%;height:100%;object-fit:cover;display:block}
      .rt-av-btn:hover .rt-av-wrap{transform:scale(1.07)}
      .rt-name{font-size:11px;font-weight:800;color:#0f172a;display:flex;align-items:center;gap:3px;white-space:nowrap}
      .rt-tag{font-size:9px;padding:1px 5px;border-radius:999px;background:#eef5ff;color:#0066db;font-weight:700}

      /* 桌面中央聚光灯发言台 */
      .rt-center{background:linear-gradient(135deg,#ffffff 0%,#f4f9ff 100%);border:2px solid #bfdbfe;border-radius:22px;
        padding:7px 13px;box-shadow:inset 0 0 24px rgba(0,132,255,.06), 0 6px 20px rgba(0,102,219,.08);
        display:flex;flex-direction:column;gap:4px}
      .rt-c-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;border-bottom:1px dashed #dbe8fa;padding-bottom:4px}
      .rt-c-topic{font-size:13px;font-weight:800;color:#0f172a;flex:1;min-width:160px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .rt-c-meta{display:inline-flex;align-items:center;gap:5px;flex-wrap:wrap}
      .rt-rnd-pill{font-size:10.5px;font-weight:800;padding:2px 8px;border-radius:999px;background:#0066db;color:#fff}
      .rt-reset-btn{border:1px solid #dbe4f0;background:#fff;color:#475569;border-radius:999px;padding:2px 8px;font-size:10.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:all .14s}
      .rt-reset-btn:hover{border-color:#0084ff;color:#0066db;background:#f0f7ff}
      .rt-spot{min-height:64px;display:flex;align-items:center;gap:11px}
      .rt-spot-av{width:54px;height:54px;border-radius:50%;overflow:hidden;border:2.5px solid var(--sc,#0066db);flex-shrink:0;background:#fff;
        box-shadow:0 5px 14px rgba(15,23,42,.12)}
      .rt-spot-av img{width:100%;height:100%;object-fit:cover;display:block}
      .rt-spot-b{flex:1;min-width:0}
      .rt-spot-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:3px}
      .rt-spot-top b{font-size:13.5px;color:#0f172a}
      .rt-spot-badge{font-size:10.5px;font-weight:700;padding:1px 7px;border-radius:999px;background:#eff6ff;color:#0066db}
      .rt-spot-punch{font-size:10.5px;font-weight:800;padding:1px 7px;border-radius:999px;background:#fffbeb;color:#b45309;border:1px solid #fde68a}
      .rt-spot-txt{font-size:12.8px;line-height:1.58;color:#1e293b}
      .rt-spot-empty{width:100%;display:flex;align-items:center;justify-content:center;gap:12px;padding:4px 4px;text-align:left}
      .rt-spot-ks{height:56px;width:auto;flex-shrink:0;filter:drop-shadow(0 4px 10px rgba(0,102,219,.18))}
      .rt-spot-empty-b{flex:1;min-width:0}
      .rt-spot-empty h4{font-size:13px;color:#0066db;margin-bottom:2px}
      .rt-spot-empty p{font-size:11.5px;color:#64748b;margin-bottom:5px}
      .rt-ks-host{height:28px;width:auto;flex-shrink:0;filter:drop-shadow(0 2px 5px rgba(0,102,219,.15))}
      .rt-rand-btn{border:none;background:linear-gradient(135deg,#0084ff,#0066db);color:#fff;border-radius:999px;padding:5px 14px;
        font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;box-shadow:0 4px 12px rgba(0,102,219,.24)}
      .rt-rand-btn:hover{filter:brightness(1.06)}

      .rt-interject{display:flex;gap:6px;padding-top:5px;border-top:1px dashed #dbe8fa}
      .rt-interject input{flex:1;border:1px solid #cbdcf3;border-radius:9px;padding:5px 11px;font-size:12px;font-family:inherit;outline:none;background:#fff}
      .rt-interject input:focus{border-color:#0084ff;box-shadow:0 0 0 3px rgba(0,132,255,.1)}
      .rt-interject button{border:none;background:#0f172a;color:#fff;border-radius:9px;padding:5px 12px;font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
      .rt-interject button:hover{background:#0066db}
      .rt-interject button.rt-relay-btn{background:#0066db}
      .rt-interject button.rt-relay-btn:hover{background:#0052b3}
      .rt-interject button:disabled{opacity:.5;cursor:wait}

      /* 右侧圆桌发言实录 */
      .rt-log{background:#fff;border:1px solid #e2e8f2;border-radius:18px;padding:13px 14px;box-shadow:0 8px 24px rgba(15,23,42,.05);
        display:flex;flex-direction:column;gap:9px;max-height:555px}
      .rt-log-h{display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:800;color:#0f172a}
      .rt-log-h span{font-size:11px;font-weight:600;color:#64748b}
      .rt-log-list{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px}
      .rt-log-item{background:#f8fafc;border:1px solid #e7edf5;border-left:3px solid var(--sc,#0066db);border-radius:10px;padding:8px 10px}
      .rt-log-item.user{background:#eff6ff;border-color:#bfdbfe;border-left-color:#0066db}
      .rt-log-top{display:flex;align-items:center;gap:6px;margin-bottom:4px}
      .rt-log-av{width:22px;height:22px;border-radius:50%;object-fit:cover;flex-shrink:0}
      .rt-log-top b{font-size:12px;color:#0f172a}
      .rt-log-top span{font-size:10.5px;color:#64748b;margin-left:auto}
      .rt-log-txt{font-size:12px;line-height:1.58;color:#334155}
      .rt-log-acts{display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid #edf2f7}
      .rt-act-btn{width:100%;border:1px solid #cfe2ff;background:#f0f7ff;color:#0066db;border-radius:10px;padding:8px 10px;
        font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;transition:all .15s}
      .rt-act-btn:hover{background:#0066db;color:#fff}
      .rt-act-btn.ghost{background:#fff;border-color:#dbe4f0;color:#334155}
      .rt-act-btn.ghost:hover{background:#f0f7ff;border-color:#0084ff;color:#0066db}
      .rt-future-note{font-size:11px;line-height:1.5;color:#475569;background:#fffbeb;border:1px dashed #fcd34d;border-radius:9px;padding:7px 9px}

      /* ===== 移动端适配（390x844 上下横滑圆桌席位 + 堆叠导播输入区） ===== */
      @media(max-width:740px){
        .rt-wrap,.rt-grid,.rt-stage,.rt-center,.rt-spot,.rt-spot-b,.rt-log{min-width:0;max-width:100%;width:100%;box-sizing:border-box}
        .rt-top{padding:8px 10px}
        .rt-tabs{width:100%;overflow-x:auto;flex-wrap:nowrap;padding-bottom:2px;scrollbar-width:none}
        .rt-tab{flex-shrink:0}
        .rt-custom{min-width:0;max-width:none;width:100%}
        .rt-stage{padding:8px 9px;gap:7px;border-radius:14px;overflow:hidden}
        .rt-lens-bar{flex-wrap:wrap;white-space:normal;line-height:1.35}
        .rt-row{display:flex;width:100%;min-width:0;max-width:100%;overflow-x:auto;gap:8px;padding:2px 2px 6px;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:thin}
        .rt-seat{flex:0 0 128px;scroll-snap-align:start}
        .rt-center{padding:10px 11px;border-radius:16px;overflow:hidden}
        .rt-c-topic{white-space:normal;font-size:12.5px;min-width:0}
        .rt-c-meta{flex-wrap:wrap}
        .rt-spot{flex-direction:column;align-items:flex-start;gap:8px}
        .rt-spot-av{width:44px;height:44px}
        .rt-spot-txt{word-break:break-word}
        .rt-interject{flex-wrap:wrap}
        .rt-interject input{flex:1 1 100%;min-width:0;padding:8px 10px}
        .rt-interject button{flex:1;padding:8px 10px;text-align:center}
        .rt-log{max-height:380px}
      }
    `;
    document.head.appendChild(st);
  }

  function renderSeat(pid, isTop) {
    const m = getMeta(pid);
    const th = rtThoughts[pid] || { thought: '点我看看我的角度…', fresh: false };
    const isSpeaking = rtSpeakingId === pid;
    const isMuted = !th.fresh && rtRound > 0 && isSpeaking;
    const bubbleHtml = `<button class="rt-thought ${th.fresh ? 'fresh' : ''} ${isMuted ? 'muted' : ''}" data-rt-p="${esc(pid)}" style="--sc:${esc(m.color)}" ${rtBusy ? 'disabled' : ''} type="button" title="点击让 ${esc(m.name)} 就这个想法起立发言">
      <span class="rt-th-txt">💭 ${esc(th.thought)}</span>
      <span class="rt-th-cta"><span>${esc(th.mood || m.short_tag)}</span><span>点TA说 →</span></span>
    </button>`;
    const avHtml = `<button class="rt-av-btn" data-rt-p="${esc(pid)}" ${rtBusy ? 'disabled' : ''} type="button" title="让 ${esc(m.name)}（${esc(m.badge)}）发言">
      <span class="rt-av-wrap"><img src="${esc(m.avatar || 'assets/personas/xiansheng.webp')}" alt="${esc(m.name)}"></span>
      <span class="rt-name">${esc(m.name)}<span class="rt-tag">${esc(m.id === '贴吧' ? '贴吧' : (m.id === '串子' ? '串子' : m.short_tag.slice(0, 2)))}</span></span>
    </button>`;
    return `<div class="rt-seat ${isSpeaking ? 'speaking' : ''} ${rtBusy && isSpeaking ? 'loading' : ''}" style="--sc:${esc(m.color)}">
      ${isTop ? (bubbleHtml + avHtml) : (avHtml + bubbleHtml)}
    </div>`;
  }

  function getSourceLists() {
    if (typeof window.__getDebateSources === 'function') {
      return window.__getDebateSources();
    }
    return { favorites: [], likes: [], hot: [] };
  }

  function render() {
    const stage = document.getElementById('roundtableStage');
    if (!stage) return;
    const srcs = getSourceLists();
    const list = srcs[rtSrcTab] || [];
    const links = zhLinks(rtTopic, rtUrl);

    let spotHtml = '';
    if (rtBusy && rtSpeakingId) {
      const sm = getMeta(rtSpeakingId);
      spotHtml = `<div class="rt-spot" style="--sc:${esc(sm.color)}">
        <div class="rt-spot-av"><img src="${esc(sm.avatar)}" alt="${esc(sm.name)}"></div>
        <div class="rt-spot-b">
          <div class="rt-spot-top"><b>🎙️ ${esc(sm.name)} 正在起立发言…</b><span class="rt-spot-badge">${esc(sm.badge)}</span></div>
          <div class="rt-spot-txt" style="color:#64748b">正在展开他的观点，同时其余 9 位看山人格正在酝酿全新想法气泡…</div>
        </div>
      </div>`;
    } else if (rtCurrentSpeech) {
      const s = rtCurrentSpeech;
      spotHtml = `<div class="rt-spot" style="--sc:${esc(s.speaker_color || '#0066db')}">
        <div class="rt-spot-av"><img src="${esc(s.speaker_avatar || getMeta(s.speaker_id).avatar)}" alt="${esc(s.speaker_name)}"></div>
        <div class="rt-spot-b">
          <div class="rt-spot-top">
            <b>${esc(s.speaker_name)}</b>
            <span class="rt-spot-badge">${esc(s.speaker_badge || '')}</span>
            ${s.punchline ? `<span class="rt-spot-punch">✦ ${esc(s.punchline)}</span>` : ''}
          </div>
          <div class="rt-spot-txt">${esc(s.speech)}</div>
        </div>
      </div>`;
    } else {
      spotHtml = `<div class="rt-spot-empty">
        <img class="rt-spot-ks" src="assets/icons/kanshan_guide.webp" alt="看山导播">
        <div class="rt-spot-empty-b">
          <h4>🪑 看山导播已就位，10 位人格围桌待命！</h4>
          <p>点击周围<b>任意人格头顶的「💭 想法气泡」</b>请 TA 起立发言；说完瞬间引爆全场 9 位全新反击想法！</p>
          <button class="rt-rand-btn" id="rtRandStart" type="button">🎲 让看山随机点一位开炮</button>
        </div>
      </div>`;
    }

    stage.innerHTML = `<div class="rt-wrap">
      <div class="rt-top">
        <div class="rt-top-row">
          <div class="rt-tabs">
            <button class="rt-tab ${rtSrcTab === 'favorites' ? 'on' : ''}" data-rts="favorites" type="button">⭐ 我的收藏 (${(srcs.favorites || []).length})</button>
            <button class="rt-tab ${rtSrcTab === 'likes' ? 'on' : ''}" data-rts="likes" type="button">👍 点赞文章 (${(srcs.likes || []).length})</button>
            <button class="rt-tab ${rtSrcTab === 'hot' ? 'on' : ''}" data-rts="hot" type="button">🔥 知乎热榜 (${(srcs.hot || []).length})</button>
          </div>
          <div class="rt-custom">
            <input id="rtCustomTopic" type="text" placeholder="或输入任意话题，让 10 人格围桌开辩…" value="">
            <button id="rtCustomGo" type="button">换题开桌</button>
          </div>
          <button class="rt-forge-btn" id="rtForgeBtn" type="button" title="自定义喂养一个专属人格（如：十日终焉·齐夏 / 鲁迅 / 知乎答主）上桌参与辩论！">✨ + 捏新人格入席</button>
        </div>
        <div class="rt-chips">
          ${list.length ? list.slice(0, 10).map((it, i) => `
            <button class="rt-chip ${it.topic === rtTopic ? 'on' : ''}" data-rti="${i}" type="button" title="${esc(it.topic)}">${esc(it.topic)}</button>
          `).join('') : '<span style="font-size:11.5px;color:#94a3b8">点上方输入框直接开任意话题，或先去「🔥 刷知乎」点赞喜欢的文章～</span>'}
        </div>
      </div>

      <div class="rt-grid">
        <div class="rt-stage">
          <div class="rt-lens-bar">🔬 理性拆解透镜 · 拆前提 / 第一性原理 / 逻辑压测 / 潜台词 / 同伴落地</div>
          <div class="rt-row top">
            ${TOP_SEATS.map(pid => renderSeat(pid, true)).join('')}
          </div>

          <div class="rt-center">
            <div class="rt-c-head">
              <div class="rt-c-topic">🔥 圆桌议题：《${esc(rtTopic || 'AI 时代普通人最稀缺的能力是什么？')}》</div>
              <div class="rt-c-meta">
                <span class="rt-rnd-pill">第 ${rtRound} 轮交锋</span>
                <button class="rt-reset-btn" id="rtResetBtn" type="button" title="清空记录并重新开一局当前议题">🔄 重开一局</button>
                <a class="zh-link-pill" href="${esc(links.zhihu)}" target="_blank" rel="noopener">📖 原文 ↗</a>
                <a class="zh-link-pill cmt" href="${esc(links.comment)}" target="_blank" rel="noopener">💬 评论区 ↗</a>
              </div>
            </div>
            ${spotHtml}
            <div class="rt-interject">
              <img class="rt-ks-host" src="assets/icons/kanshan_guide.webp" alt="看山导播" title="看山导播台：插话或点右侧接力">
              <input id="rtUserInp" type="text" placeholder="🙋 你作为主持人也可以随时插一句（比如：但是普通人哪有试错成本？），全场 10 人格立刻回应你…" ${rtBusy ? 'disabled' : ''}>
              <button id="rtUserSend" type="button" ${rtBusy ? 'disabled' : ''}>🙋 插话引爆全场</button>
              <button id="rtAutoRelay" class="rt-relay-btn" type="button" ${rtBusy ? 'disabled' : ''} title="导播点将：自动挑选另一位看山人格接力发言">⚡ 导播接力</button>
            </div>
          </div>

          <div class="rt-row bot">
            ${BOT_SEATS.map(pid => renderSeat(pid, false)).join('')}
          </div>
          <div class="rt-lens-bar hot">⚡ 大众破壁透镜 · 贴吧去魅 / 高级归谬 / 费曼追问 / 情绪降维 / 温润共情</div>
          ${(() => {
            const gs = getCustomList();
            if (!gs.length) return '';
            return `<div class="rt-guests">
              <span class="rt-g-label">✨ 特邀自建席位（点TA发言）</span>
              ${gs.map(g => {
                const th = rtThoughts[g.id] || { thought: `按${g.name}的逻辑，这局有破绽…` };
                return `<button class="rt-g-chip" data-rt-p="${esc(g.id)}" style="--sc:${esc(g.color || '#0284c7')}" ${rtBusy ? 'disabled' : ''} type="button">
                  <img src="${esc(g.avatar || 'assets/personas/jichen.webp')}" alt="${esc(g.name)}">
                  <div class="rt-g-b">
                    <b>${esc(g.name)} · ${esc(g.short_tag || '特邀')}</b>
                    <span>💭 ${esc(th.thought)}</span>
                  </div>
                </button>`;
              }).join('')}
            </div>`;
          })()}
        </div>

        <div class="rt-log">
          <div class="rt-log-h"><span>📜 圆桌发言实录</span><span>共 ${rtHistory.length} 条</span></div>
          <div class="rt-log-list" id="rtLogList">
            ${rtHistory.length ? rtHistory.map((h, idx) => {
              const isU = h.speaker_id === '__user__';
              const m = isU ? null : getMeta(h.speaker_id);
              return `<div class="rt-log-item ${isU ? 'user' : ''}" style="--sc:${esc(isU ? '#0066db' : m.color)}">
                <div class="rt-log-top">
                  ${isU ? '<span>🙋</span>' : `<img class="rt-log-av" src="${esc(m.avatar)}" alt="">`}
                  <b>${esc(h.name)}</b>
                  <span>#${idx + 1}</span>
                </div>
                <div class="rt-log-txt">${esc(h.text)}</div>
              </div>`;
            }).join('') : '<div style="font-size:12px;color:#94a3b8;text-align:center;padding:24px 8px;line-height:1.6">点左侧任意看山人格头顶的「💭 想法气泡」<br>辩论实录会实时记录在这里</div>'}
          </div>
          <div class="rt-log-acts">
            <button class="rt-act-btn ghost" id="rtCopyLog" type="button">📋 复制圆桌纪要</button>
            <button class="rt-act-btn" id="rtToAnswer" type="button">✍️ 把这场圆桌高光整理成知乎回答</button>
            <div class="rt-future-note exp-only">
              <b>🚀 未来演化方向（计划书）</b>：开放圆桌空席给真实知友加入，形成「真人知友 × 10 位看山 AI 人格」同桌实时激辩与观众投票社区！
            </div>
          </div>
        </div>
      </div>
    </div>`;

    bindEvents(stage, list);
    const logList = document.getElementById('rtLogList');
    if (logList) logList.scrollTop = logList.scrollHeight;
  }

  function bindEvents(stage, list) {
    stage.querySelectorAll('.rt-tab').forEach(b => {
      b.onclick = () => {
        rtSrcTab = b.dataset.rts || 'favorites';
        if (window.SFX) window.SFX.click();
        render();
      };
    });
    stage.querySelectorAll('.rt-chip').forEach(b => {
      b.onclick = () => {
        const it = list[+b.dataset.rti];
        if (it) startTopic(it.topic, it.context || it.opponent_claim || '', it.url || '');
      };
    });
    const cGo = document.getElementById('rtCustomGo');
    const cInp = document.getElementById('rtCustomTopic');
    if (cGo && cInp) {
      const goCustom = () => {
        const t = cInp.value.trim();
        if (t.length >= 2) startTopic(t, '', '');
      };
      cGo.onclick = goCustom;
      cInp.onkeydown = (e) => { if (e.key === 'Enter') goCustom(); };
    }
    stage.querySelectorAll('[data-rt-p]').forEach(btn => {
      btn.onclick = (ev) => triggerSpeak(btn.dataset.rtP, ev);
    });
    const randBtn = document.getElementById('rtRandStart');
    if (randBtn) {
      randBtn.onclick = (ev) => {
        const picks = ['贴吧', '反驳型', '先生', '串子', '毒舌极简'];
        const pick = picks[Math.floor(Math.random() * picks.length)];
        triggerSpeak(pick, ev);
      };
    }
    const uSend = document.getElementById('rtUserSend');
    const uInp = document.getElementById('rtUserInp');
    if (uSend && uInp) {
      const sendUser = () => {
        const t = uInp.value.trim();
        if (t.length >= 2) userInterject(t);
      };
      uSend.onclick = sendUser;
      uInp.onkeydown = (e) => { if (e.key === 'Enter') sendUser(); };
    }
    const resetBtn = document.getElementById('rtResetBtn');
    if (resetBtn) {
      resetBtn.onclick = () => {
        if (!rtBusy) startTopic(rtTopic, rtContext, rtUrl);
      };
    }
    const forgeBtn = document.getElementById('rtForgeBtn');
    if (forgeBtn) {
      forgeBtn.onclick = () => {
        if (typeof window.openPersonaForge === 'function') {
          window.openPersonaForge({
            onCreated: (cp) => {
              if (cp && cp.id) {
                rtThoughts[cp.id] = { persona_id: cp.id, name: cp.name, thought: `按${cp.name}的看法，这局的破绽在暗处…`, mood: cp.short_tag || '特邀', fresh: true };
                saveRtState();
              }
              render();
            },
          });
        }
      };
    }
    const relayBtn = document.getElementById('rtAutoRelay');
    if (relayBtn) {
      relayBtn.onclick = (ev) => {
        if (rtBusy) return;
        const customIds = getCustomList().map(g => g.id);
        const allSeats = [...TOP_SEATS, ...BOT_SEATS, ...customIds];
        const wasTop = TOP_SEATS.includes(rtSpeakingId);
        const altPool = rtSpeakingId ? (wasTop ? [...BOT_SEATS, ...customIds] : [...TOP_SEATS, ...customIds]) : allSeats;
        const pool = altPool.filter(pid => pid !== rtSpeakingId);
        const freshPool = pool.filter(pid => rtThoughts[pid] && rtThoughts[pid].fresh);
        const cand = freshPool.length ? freshPool : (pool.length ? pool : allSeats);
        const nextPid = cand[Math.floor(Math.random() * cand.length)];
        triggerSpeak(nextPid, ev);
      };
    }
    const copyLogBtn = document.getElementById('rtCopyLog');
    if (copyLogBtn) {
      copyLogBtn.onclick = async () => {
        const md = [
          '【知乎看山 10 人格圆桌纪要】',
          `议题：《${rtTopic || 'AI 时代普通人最稀缺的能力是什么？'}》`,
          '',
          ...(rtHistory.length
            ? rtHistory.map((h, i) => `${i + 1}. ${h.name}：${h.text}`)
            : ['（尚无发言记录，可先点击任意看山人格想法气泡开辩）']),
        ].join('\n');
        try { await navigator.clipboard.writeText(md); } catch (e) {}
        if (window.SFX) window.SFX.click();
        if (window.DOPAMINE) window.DOPAMINE.praise('圆桌纪要已复制', '可直接粘贴到知乎想法、笔记或群聊分享！', '已复制', '📋');
      };
    }
    const toAns = document.getElementById('rtToAnswer');
    if (toAns) {
      toAns.onclick = () => {
        const summary = rtHistory.slice(-4).map(h => `${h.name}：${h.text}`).join('；');
        if (typeof window.__switchMode === 'function') window.__switchMode('workbench');
        if (typeof window.afOpen === 'function') {
          window.afOpen({ title: rtTopic, evidence: summary.slice(0, 260), url: rtUrl });
        }
      };
    }
  }

  async function startTopic(topic, context, url) {
    rtTopic = String(topic || '').trim() || 'AI 时代普通人最稀缺的能力是什么？';
    rtContext = String(context || '').trim();
    rtUrl = String(url || '').trim();
    rtHistory = [];
    rtCurrentSpeech = null;
    rtSpeakingId = '';
    rtRound = 0;
    rtBusy = false;
    rtInitDone = true;
    if (window.SFX) window.SFX.click();
    try {
      const r = await callApi('/api/roundtable/init', {
        method: 'POST',
        body: { topic: rtTopic, context: rtContext, custom_personas: getCustomList() }
      });
      if (r && r.ok && r.thoughts) {
        rtThoughts = r.thoughts;
      }
    } catch (e) {}
    saveRtState();
    render();
  }

  async function triggerSpeak(personaId, ev) {
    if (rtBusy) return;
    rtBusy = true;
    rtSpeakingId = personaId;
    const thObj = rtThoughts[personaId] || {};
    const thought = thObj.thought || '我有个关键角度想插一句';
    if (window.SFX) window.SFX.scan();
    if (ev && window.DOPAMINE) {
      const m = getMeta(personaId);
      window.DOPAMINE.burst(ev.clientX, ev.clientY, [m.color, '#0084ff', '#f59e0b']);
    }
    render();
    try {
      const r = await callApi('/api/roundtable/speak', {
        method: 'POST',
        body: {
          persona_id: personaId,
          thought: thought,
          topic: rtTopic,
          context: rtContext,
          history: rtHistory.slice(-8),
          round: rtRound + 1,
          custom_personas: getCustomList(),
        }
      });
      if (r && r.ok) {
        rtRound = r.round || (rtRound + 1);
        rtCurrentSpeech = r;
        rtHistory.push({
          speaker_id: r.speaker_id,
          name: r.speaker_name,
          text: r.speech,
        });
        if (r.thoughts) rtThoughts = r.thoughts;
        if (window.SFX) window.SFX.aha();
        if (window.DOPAMINE && rtRound === 1) {
          window.DOPAMINE.praise(`${r.speaker_name} 抢先开炮！`, '其他 9 位看山人格头顶已经冒出全新反击想法——快点下一位接着撕！', '圆桌交锋开启', '🪑');
        }
        saveRtState();
      }
    } catch (e) {
      if (window.DOPAMINE) window.DOPAMINE.praise('网络抖了一下', '再点一次想法气泡即可继续发言～', '重试', '⚡');
    } finally {
      rtBusy = false;
      render();
    }
  }

  async function userInterject(text) {
    if (rtBusy) return;
    rtBusy = true;
    rtSpeakingId = '';
    rtHistory.push({ speaker_id: '__user__', name: '我（圆桌主持人）', text: text });
    rtCurrentSpeech = {
      speaker_id: '__user__',
      speaker_name: '我（圆桌主持人）',
      speaker_badge: '真人下场插话',
      speaker_color: '#0066db',
      speaker_avatar: 'assets/personas/xiansheng.webp',
      punchline: '主持人亲自定调',
      speech: text,
    };
    if (window.SFX) window.SFX.aha();
    render();
    try {
      const r = await callApi('/api/roundtable/user-interject', {
        method: 'POST',
        body: { topic: rtTopic, text: text, history: rtHistory.slice(-8), round: rtRound + 1, custom_personas: getCustomList() }
      });
      if (r && r.ok && r.thoughts) {
        rtRound = r.round || (rtRound + 1);
        rtThoughts = r.thoughts;
        if (window.DOPAMINE) {
          window.DOPAMINE.praise('全场 10 位看山都被你点燃了！', '看看大家头顶冒出的新想法，点谁就能听 TA 专门回应你！', '全场响应', '🔥');
        }
      }
    } catch (e) {}
    finally {
      rtBusy = false;
      saveRtState();
      render();
    }
  }

  window.__openRoundtable = async function (payload) {
    injectStyles();
    if (typeof window.__ensureDebateSources === 'function') {
      try { await window.__ensureDebateSources(); } catch (e) {}
    }
    const p = payload && typeof payload === 'object' ? payload : {};
    if (p.topic) {
      await startTopic(p.topic, p.context || p.opponent_claim || '', p.url || '');
      return;
    }
    if (!rtInitDone) {
      const saved = loadRtState();
      if (saved) {
        rtTopic = saved.topic;
        rtContext = saved.context || '';
        rtUrl = saved.url || '';
        rtThoughts = saved.thoughts || {};
        rtHistory = Array.isArray(saved.history) ? saved.history : [];
        rtCurrentSpeech = saved.currentSpeech || null;
        rtSpeakingId = saved.speakingId || '';
        rtRound = saved.round || 0;
        rtInitDone = true;
        render();
        return;
      }
      const srcs = getSourceLists();
      const first = (srcs.favorites && srcs.favorites[0]) || (srcs.hot && srcs.hot[0]) || null;
      await startTopic(
        first ? first.topic : 'AI 时代普通人最稀缺的能力是什么？',
        first ? (first.context || first.opponent_claim || '') : '',
        first ? (first.url || '') : ''
      );
    } else {
      render();
    }
  };
  window.__rerenderRoundtable = function () {
    if (rtInitDone) render();
  };
})();
