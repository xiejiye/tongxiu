// 入门手册（2026-11-29）
// 目的：评委第一次打开时，10 秒看懂「这产品有哪些东西、哪些还没解锁、怎么解锁」。
// 规则：首次自动弹一次，可关闭且永不自动再弹；之后从顶栏「手册」随时打开。
// 设计约束：不碰 index.html 的结构（运行时注入），避免把 7500 行主文件改崩。

(function () {
  var SEEN_KEY = 'tx_handbook_seen_v1';

  // 小插图：用最少的线条表达"这功能长什么样"，不用外部图片
  function art(kind) {
    var s = '<svg viewBox="0 0 120 56" width="120" height="56" aria-hidden="true">';
    var st = 'fill="none" stroke="currentColor" stroke-width="1.2"';
    if (kind === 'chat') {
      s += '<rect x="6" y="10" width="52" height="20" rx="7" ' + st + '/>';
      s += '<rect x="54" y="26" width="52" height="20" rx="7" ' + st + '/>';
      s += '<circle cx="18" cy="20" r="2.2" fill="currentColor"/>';
      s += '<circle cx="66" cy="36" r="2.2" fill="currentColor"/>';
    } else if (kind === 'persona') {
      s += '<circle cx="24" cy="28" r="11" ' + st + '/><circle cx="60" cy="28" r="11" ' + st + '/>';
      s += '<circle cx="96" cy="28" r="11" ' + st + '/>';
      s += '<path d="M20 28h8M56 28h8M92 28h8" ' + st + '/>';
    } else if (kind === 'swipe') {
      s += '<rect x="34" y="8" width="52" height="40" rx="6" ' + st + '/>';
      s += '<path d="M46 20h28M46 28h28M46 36h18" ' + st + '/>';
      s += '<path d="M22 28h6M92 28h6" ' + st + '/>';
    } else if (kind === 'graph') {
      s += '<circle cx="60" cy="28" r="6" ' + st + '/>';
      s += '<circle cx="24" cy="14" r="4" ' + st + '/><circle cx="96" cy="14" r="4" ' + st + '/>';
      s += '<circle cx="24" cy="44" r="4" ' + st + '/><circle cx="96" cy="44" r="4" ' + st + '/>';
      s += '<path d="M56 25 27 16M64 25l29-9M56 31 27 42M64 31l29 11" ' + st + '/>';
    } else if (kind === 'ladder') {
      s += '<path d="M20 46h80M20 46V10M20 36h20M20 26h34M20 16h48" ' + st + '/>';
      s += '<circle cx="20" cy="46" r="2.4" fill="currentColor"/>';
      s += '<circle cx="68" cy="16" r="2.4" fill="currentColor"/>';
    } else if (kind === 'list') {
      s += '<rect x="14" y="10" width="92" height="12" rx="4" ' + st + '/>';
      s += '<rect x="14" y="26" width="92" height="12" rx="4" ' + st + '/>';
      s += '<rect x="14" y="42" width="60" height="8" rx="4" ' + st + '/>';
    } else if (kind === 'lock') {
      s += '<rect x="42" y="24" width="36" height="24" rx="5" ' + st + '/>';
      s += '<path d="M50 24v-6a10 10 0 0 1 20 0v6" ' + st + '/>';
      s += '<circle cx="60" cy="36" r="2.6" fill="currentColor"/>';
    } else {
      s += '<rect x="14" y="12" width="92" height="32" rx="6" ' + st + '/>';
    }
    return s + '</svg>';
  }

  var FEATURES = [
    {
      t: '三个人格 · 同题三种教法', art: 'persona', unlock: '开始就能用',
      what: '先生拆前提、阿修陪你自曝卡点、月见是懂你情绪的赛博恋人。AI 时代情感需求同样重要——有人陪着读，学得更久、也更暖。',
      how: '顶部切换「先生 / 阿修（同伴） / 月见（恋人）」，三个面板互不串台。'
    },
    {
      t: '沉浸式回顾 · 5–10 屏', art: 'swipe', unlock: '开始就能用',
      what: '把你收藏夹变成一条可滑的认知剖面：你收了什么、卡在哪、最久没动的是哪篇。',
      how: '侧栏「沉浸式回顾 → 开始」，或顶栏「3 分钟路线」第一站。'
    },
    {
      t: '洞察链 · 两篇其实是同一件事', art: 'graph', unlock: '≥3 篇收藏自动出现',
      what: '从你自己的收藏里找出两篇看着无关、其实在问同一个问题的文章。首屏会自动跑一次。',
      how: '首屏第一条消息；也可点侧栏「洞察链」。'
    },
    {
      t: '认知阶梯 · 四层深读', art: 'ladder', unlock: 'Lv3 起解锁 L2；Lv5 解锁 L3；Lv6 解锁 L4',
      what: '同一篇文章分四层读：发生了什么 → 为什么 → 在系统里什么位置 → 什么前提必须被推翻。',
      how: '侧栏「认知阶梯」点任意一层；每层有一次免费试读。'
    },
    {
      t: '回写知乎 · 学完能发', art: 'chat', unlock: '写下过一句自己的理解',
      what: '把你刚想通的东西写成一篇能发回知乎的回答草稿。没写过理解就不生成——不替你编。',
      how: '学完一层后点「回写知乎」；生成的草稿可复制粘贴。'
    },
    {
      t: '写成回答 · 四格框架', art: 'chat', unlock: '有话题就能用',
      what: '立场 / 依据 / 反方 / 例子四个格子先搭好，再写成 400-600 字能发的回答。没写下依据就不生成——判据不绕过，例子不替你编。',
      how: '「写成回答」chip、速览层「写成回答」、观点场「我站这边」都能进；草稿复制去知乎回答框，不代发。'
    },
    {
      t: '问个好问题 · 磨想法', art: 'chat', unlock: '开始就能用',
      what: '模糊想法磨成 3 个候选问法 + 问题描述模板 + 话题标签，顺手查重相似问题（只列真实命中）。',
      how: '「搜问题」chip 弹层里点「问知乎」；复制标题去知乎提问框，发不发由你。'
    },
    {
      t: '磨评论 · 三条声线', art: 'persona', unlock: '收藏有摘要就能用',
      what: '一句大概意思，先生 / 阿修 / 月见各磨一条像样评论：追问前提 / 自曝同类 / 接住戳点。',
      how: '速览层「磨评论」；复制去原文评论区贴，不代发。'
    },
    {
      t: '观点场盘点 · 大家怎么看', art: 'graph', unlock: '开始就能用',
      what: '把公开讨论盘成 2-3 个立场，引文可溯源。拿不到评论区数据就诚实降级——搜索讨论绝不冒充评论区。',
      how: '速览层「看大家怎么看」；看完可磨评论回应，或站边写成回答。'
    },
    {
      t: '选题推荐 · 值得答的问题', art: 'list', unlock: '开始就能用',
      what: '知乎官方推荐（你的画像 / 收藏话题）+ 今日热榜，每条标来源——不编题；推荐拿不到就诚实降级到热榜或空态。',
      how: '侧栏「03 进阶工具 → 知乎参与 → 选题推荐」；点「搭四格」直接写成回答。'
    },
    {
      t: '我的评论区 · 本人创作下', art: 'list', unlock: '配置 Access Secret 后可用',
      what: '只读你自己发布过的创作下的评论。别人文章下的评论拿不到——能力边界如实标注，不编数据。',
      how: '侧栏「03 进阶工具 → 知乎参与 → 我的评论区」；回复请去知乎原文下，不代发。'
    },
    {
      t: '收藏夹考古 · 时间线', art: 'list', unlock: '开始就能用',
      what: '把你的收藏摊成一条时间长河：最早的一篇埋在哪天、这些年你反复在意什么。',
      how: '侧栏「收藏夹考古」。'
    },
    {
      t: '认知星图 · 技能关系', art: 'graph', unlock: '读过 ≥2 篇后节点才连起来',
      what: '每个技能是一颗星，跨领域连接的技能会被标成「枢纽」——那是你真正的能力结构。',
      how: '侧栏「认知星图」；节点可拖动，三种布局切换。'
    },
    {
      t: '记忆曲线 · 该复习了', art: 'ladder', unlock: '读过 ≥1 篇后出现待复习',
      what: '按遗忘曲线算出「今天该复习哪几篇」，不是打卡，是防止你真的忘掉。',
      how: '侧栏「记忆曲线」→ 一键复习（忘了 / 想起来了 / 很轻松）。'
    }
  ];

  var css = ''
    + '.hb-mask{position:fixed;inset:0;background:rgba(28,22,16,.46);backdrop-filter:blur(3px);z-index:9998;display:none}'
    + '.hb-mask.on{display:block}'
    + '.hb{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(880px,94vw);max-height:86vh;'
    + 'overflow:auto;background:var(--card,#fbf7f0);color:var(--text,#2b2b2b);z-index:9999;'
    + 'border-radius:14px;padding:22px 24px 18px;box-shadow:0 24px 70px rgba(0,0,0,.28);display:none}'
    + '.hb.on{display:block}'
    + '.hb-h{display:flex;align-items:baseline;gap:10px;margin-bottom:4px}'
    + '.hb-h h2{margin:0;font-size:19px;letter-spacing:.5px}'
    + '.hb-h span{font-size:12px;color:var(--dim,#8a8378)}'
    + '.hb-sub{font-size:13px;color:var(--dim,#8a8378);margin:0 0 14px}'
    + '.hb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px}'
    + '.hb-card{border:1px solid var(--line,rgba(0,0,0,.09));border-radius:10px;padding:12px 13px;background:#fff}'
    + '.hb-card .top{display:flex;align-items:center;gap:10px;margin-bottom:8px}'
    + '.hb-card .art{color:#8a5a2b;flex:0 0 auto}'
    + '.hb-card h3{margin:0;font-size:14px;line-height:1.35}'
    + '.hb-card p{margin:6px 0 0;font-size:12.5px;line-height:1.65;color:#4a453d}'
    + '.hb-card .how{margin-top:6px;font-size:12px;color:#6b6459}'
    + '.hb-tag{display:inline-block;margin-top:8px;font-size:11px;padding:2px 8px;border-radius:999px;'
    + 'border:1px solid rgba(138,90,43,.35);color:#8a5a2b}'
    + '.hb-tag.lock{border-color:rgba(0,0,0,.18);color:#8a8378}'
    + '.hb-foot{display:flex;justify-content:space-between;align-items:center;margin-top:16px;'
    + 'padding-top:12px;border-top:1px solid var(--line,rgba(0,0,0,.09))}'
    + '.hb-foot .tip{font-size:12px;color:#8a8378}'
    + '.hb-btn{border:0;border-radius:999px;padding:10px 20px;font-size:13.5px;cursor:pointer;'
    + 'font-family:inherit;background:#8a5a2b;color:#fff}'
    + '.hb-x{position:absolute;right:14px;top:12px;border:0;background:none;font-size:20px;'
    + 'color:#a09a8f;cursor:pointer;line-height:1}'
    + '.hb-entry{border:1px solid var(--line-strong,rgba(0,0,0,.15));background:transparent;'
    + 'border-radius:999px;padding:6px 12px;font-size:12.5px;cursor:pointer;font-family:inherit;'
    + 'color:var(--text,#2b2b2b)}'
    + '.hb-entry:hover{background:rgba(0,0,0,.04)}';

  function build() {
    var st = document.createElement('style');
    st.textContent = css;
    document.head.appendChild(st);

    var mask = document.createElement('div');
    mask.className = 'hb-mask';
    var box = document.createElement('div');
    box.className = 'hb';

    var cards = FEATURES.map(function (f) {
      var locked = f.unlock.indexOf('Lv') === 0;
      return '<div class="hb-card" data-t="' + f.t + '">'
        + '<div class="top"><div class="art">' + art(f.art) + '</div>'
        + '<h3>' + f.t + '</h3></div>'
        + '<p>' + f.what + '</p>'
        + '<div class="how">怎么用：' + f.how + '</div>'
        + '<span class="hb-tag' + (locked ? ' lock' : '') + '">' + f.unlock + '</span>'
        + '</div>';
    }).join('');

    box.innerHTML = '<button class="hb-x" aria-label="关闭">×</button>'
      + '<div class="hb-h"><h2>入门手册</h2><span>这个产品能做什么 · 哪些还没解锁</span></div>'
      + '<p class="hb-sub">每一项都能真点开。带「Lv」的是等级解锁项，下面写了条件。</p>'
      + '<div class="hb-grid">' + cards + '</div>'
      + '<div class="hb-foot"><span class="tip">下次不想看？关掉就不会再自动弹，随时从顶栏「手册」打开。</span>'
      + '<button class="hb-btn" id="hbClose">知道了</button></div>';

    document.body.appendChild(mask);
    document.body.appendChild(box);

    box.querySelectorAll('.hb-card').forEach(function (c) {
      c.style.cursor = 'pointer';
      c.onclick = function () {
        var t = c.getAttribute('data-t');
        mask.classList.remove('on');
        box.classList.remove('on');
        if (window.__hbOpenDetail) window.__hbOpenDetail(t);
        else console.warn('handbook-detail.js 未加载');
      };
    });

    // 点卡片 → 打开该功能的详细插图
    box.querySelectorAll('.hb-card').forEach(function (c) {
      c.style.cursor = 'pointer';
      c.onclick = function () {
        var t = c.getAttribute('data-t');
        mask.classList.remove('on');
        box.classList.remove('on');
        if (window.__hbOpenDetail) window.__hbOpenDetail(t);
      };
    });

    function close() {
      mask.classList.remove('on');
      box.classList.remove('on');
      try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {}
    }
    mask.onclick = close;
    box.querySelector('.hb-x').onclick = close;
    box.querySelector('#hbClose').onclick = close;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && box.classList.contains('on')) close();
    });

    window.__openHandbook = function () {
      mask.classList.add('on');
      box.classList.add('on');
      box.scrollTop = 0;
    };
    return { open: window.__openHandbook };
  }

  function mountEntryButton() {
    if (document.getElementById('hbEntry')) return;
    var route = document.getElementById('btnRoute');
    var host = route && route.parentNode;
    if (!host) {
      // 兜底：找不到顶栏就挂在 body 右上
      host = document.body;
    }
    var b = document.createElement('button');
    b.id = 'hbEntry';
    b.className = 'hb-entry';
    b.type = 'button';
    b.textContent = '手册';
    b.title = '入门手册：所有功能、解锁条件、怎么用';
    b.onclick = function () { window.__openHandbook && window.__openHandbook(); };
    if (route && route.parentNode) host.insertBefore(b, route);
    else host.appendChild(b);
  }

  function boot() {
    build();
    mountEntryButton();
    var seen = false;
    try { seen = !!localStorage.getItem(SEEN_KEY); } catch (e) {}
    // ★ 2026-11-29：自动化环境（Playwright/Puppeteer 的 navigator.webdriver）
    //   不自动弹。否则遮罩会拦截所有点击 —— 实测把 12 个测试套件挡成 0/0。
    //   真人访问行为不变；测试仍可通过顶栏「手册」按钮打开。
    var isBot = false;
    try { isBot = !!navigator.webdriver; } catch (e) {}
    if (!seen && !isBot) {
      setTimeout(function () {
        if (window.__openHandbook) window.__openHandbook();
      }, 1400);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();