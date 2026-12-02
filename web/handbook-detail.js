// 手册详情层（2026-11-29）
// 点手册里的功能卡 → 打开大图 + 分步 + 解锁前后对比。
// 所有插图都是内联 SVG，画的是这个功能在界面里真实的样子，不是装饰。

(function () {
  var INK = '#8a5a2b';
  var LINE = '#c9bfae';
  var TXT = '#4a453d';

  function svg(body, h) {
    return '<svg viewBox="0 0 560 ' + (h || 240) + '" width="100%" style="display:block">' + body + '</svg>';
  }
  function box(x, y, w, h, r, extra) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r || 6) +
      '" fill="#fff" stroke="' + LINE + '" ' + (extra || '') + '/>';
  }
  function label(x, y, t, size, color, anchor) {
    return '<text x="' + x + '" y="' + y + '" font-size="' + (size || 12) + '" fill="' + (color || TXT) +
      '" text-anchor="' + (anchor || 'start') + '" font-family="system-ui,sans-serif">' + t + '</text>';
  }
  function lockIcon(x, y) {
    return '<g transform="translate(' + x + ',' + y + ')" stroke="' + LINE + '" fill="none" stroke-width="1.4">'
      + '<rect x="0" y="6" width="14" height="11" rx="2.5"/><path d="M3 6V3.5a4 4 0 0 1 8 0V6"/></g>';
  }

  // 每个功能一张"界面真实长相"的示意图
  var MOCK = {
    persona: function () {
      var b = '';
      b += box(10, 30, 170, 90, 8) + label(20, 52, '先生', 12, INK) + label(20, 72, '「你说它有用——凭什么？」', 10.5);
      b += box(196, 30, 170, 90, 8) + label(206, 52, '阿修', 12, INK) + label(206, 72, '「我也卡在这儿，我那次…」', 10.5);
      b += box(382, 30, 168, 90, 8) + label(392, 52, '月见', 12, INK) + label(392, 72, '「这道理，说的是我们。」', 10.5);
      b += label(10, 20, '顶部切换 → 三个独立面板，互不串台', 11.5, '#6b6459');
      b += box(10, 140, 540, 60, 8) + label(22, 165, '同一句话问三次：', 11.5, '#6b6459');
      b += label(22, 186, '「我把费曼法收藏了三个月，一次没打开」', 11.5);
      return svg(b, 215);
    },
    swipe: function () {
      var b = label(10, 18, '一张卡 = 一屏，左右滑', 11.5, '#6b6459');
      b += box(60, 34, 200, 150, 10) + label(74, 62, '02 / 05', 11, '#8a8378');
      b += label(74, 90, '你以为你什么都收藏，', 12);
      b += label(74, 110, '其实有偏好', 12);
      b += label(74, 140, '知识管理 2 · 学习策略 1', 10.5, '#6b6459');
      b += box(280, 34, 200, 150, 10, 'stroke-dasharray="4 4"') + label(296, 62, '→ 下一屏', 11, '#8a8378')
        + label(296, 92, '下一面镜子 · 时间', 11.5);
      b += label(10, 210, '底部计数 1/5，点右侧箭头或滑屏；Esc 退出', 11, '#6b6459');
      return svg(b, 225);
    },
    graph: function () {
      var b = label(10, 18, '读过之后，技能会连成结构', 11.5, '#6b6459');
      var cx = 280, cy = 130;
      var pts = [[120, 70], [120, 190], [280, 60], [280, 200], [440, 70], [440, 190]];
      pts.forEach(function (p) {
        b += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="' + LINE + '" stroke-width="1"/>';
        b += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="18" fill="#fff" stroke="' + LINE + '"/>';
      });
      b += '<circle cx="' + cx + '" cy="' + cy + '" r="30" fill="#fdf6ec" stroke="' + INK + '" stroke-width="1.6"/>';
      b += label(cx, cy + 4, '枢纽', 11.5, INK, 'middle');
      b += label(10, 225, '连得最多的技能标「枢纽」；节点可拖动，三种布局切换', 11, '#6b6459');
      return svg(b, 240);
    },
    ladder: function () {
      var b = label(10, 18, '同一篇分四层，越往下越难解锁', 11.5, '#6b6459');
      var ys = [36, 84, 132, 180];
      var names = ['L1 现象层 · 发生了什么', 'L2 机制层 · 为什么会这样', 'L3 结构层 · 它在系统里的位置', 'L4 范式层 · 什么前提必须被推翻'];
      var open = [1, 1, 1, 0];
      names.forEach(function (n, i) {
        b += box(20, ys[i], 500, 38, 7, open[i] ? '' : 'stroke-dasharray="5 4"');
        b += label(34, ys[i] + 24, n, 11.5, open[i] ? TXT : '#a89e8d');
        if (!open[i]) {
          b += lockIcon(478, ys[i] + 12);
          b += label(430, ys[i] + 24, 'Lv6', 10.5, '#a89e8d', 'end');
        } else {
          b += label(506, ys[i] + 24, '✓', 12, INK, 'end');
        }
      });
      b += label(10, 236, 'Lv3 开 L2 · Lv5 开 L3 · Lv6 开 L4；每层有一次免费试读', 11, '#6b6459');
      return svg(b, 250);
    },
    chat: function () {
      var b = label(10, 18, '写下你自己的那句话，才会生成草稿', 11.5, '#6b6459');
      b += box(10, 32, 250, 70, 8) + label(22, 56, '你写的：', 10.5, '#8a8378');
      b += label(22, 78, '「费曼法不是技巧，是逼你', 11);
      b += label(22, 94, '把话说到别人能复述」', 11);
      b += box(290, 32, 260, 150, 8) + label(302, 54, '生成的知乎回答草稿', 10.5, '#8a8378');
      b += label(302, 78, '我以前一直觉得它是个技巧…', 10.5);
      b += label(302, 98, '（400–600 字，第一人称）', 10.5, '#a89e8d');
      b += box(302, 150, 120, 26, 13) + label(362, 167, '复制', 10.5, INK, 'middle');
      b += label(10, 205, '没写过理解时不会生成 —— 不替你编经历', 11, '#6b6459');
      return svg(b, 220);
    },
    list: function () {
      var b = label(10, 18, '收藏摊成时间河，越左越老', 11.5, '#6b6459');
      b += '<line x1="20" y1="120" x2="540" y2="120" stroke="' + LINE + '"/>';
      var xs = [60, 150, 240, 330, 420, 500];
      var ds = ['400天', '300天', '171天', '90天', '30天', '5天'];
      xs.forEach(function (x, i) {
        b += '<circle cx="' + x + '" cy="120" r="5" fill="' + (i === 0 ? INK : '#fff') + '" stroke="' + (i === 0 ? INK : LINE) + '"/>';
        b += label(x, 145, ds[i], 10, '#8a8378', 'middle');
      });
      b += label(60, 105, '最早一篇', 10.5, INK, 'middle');
      b += label(10, 185, '点任意节点能看到那天你收的那一篇', 11, '#6b6459');
      return svg(b, 200);
    },
    graph2: function () { return MOCK.graph(); }
  };

  // ★ 2026-11-29：插图换成**真截图**（我作为用户把功能真跑了一遍截下来的），
  //   不再用示意图。脚本生成的 SVG 留在下面作兜底（图片加载失败时用）。
  var IMGS = {
    persona: [
      {src: 'guide/p-xiansheng.png', cap: '先生：拆你的前提，不直接给答案'},
      {src: 'guide/p-tongban.png', cap: '阿修（同伴）：先自曝自己的卡点，再陪你啃'},
      {src: 'guide/p-yueren.png', cap: '月见（恋人）：把道理绑在你们之间的事上'}
    ],
    swipe: [
      {src: 'guide/imm-1.png', cap: '第 1 屏：你收藏了 5 篇，最久 14 天'},
      {src: 'guide/imm-2.png', cap: '第 2 屏：镜子——平均每 3 天收一篇'}
    ],
    insight: [{src: 'guide/insight.png', cap: '侧栏洞察链：两篇其实是同一件事'}],
    graph: [{src: 'guide/starmap.png', cap: '认知星图：技能连成结构，枢纽被标出'}],
    ladder: [
      {src: 'guide/ladder-2.png', cap: 'L2 机制层（Lv3 解锁）'},
      {src: 'guide/ladder-4.png', cap: 'L4 范式层（Lv6 解锁）—— 我确实是升到 6 级才截到的'}
    ],
    chat: [{src: 'guide/publish.png', cap: '回写知乎：生成的草稿可直接复制'}],
    list: [{src: 'guide/arch.png', cap: '收藏夹考古：时间轴上是你的收藏'}],
    memory: [{src: 'guide/memory.png', cap: '记忆曲线：哪些技能快忘了'}]
  };

  function realShot(key) {
    var arr = IMGS[key];
    if (!arr || !arr.length) return null;
    return arr.map(function (m) {
      return '<figure class="shot"><img src="/' + m.src + '" alt="' + m.cap + '" loading="lazy">'
        + '<figcaption>' + m.cap + '</figcaption></figure>';
    }).join('');
  }

  // 覆盖：优先真截图
  var _mockPersona = MOCK.persona, _mockSwipe = MOCK.swipe, _mockGraph = MOCK.graph,
      _mockLadder = MOCK.ladder, _mockChat = MOCK.chat, _mockList = MOCK.list;
  MOCK.persona = function () { return realShot('persona') || _mockPersona(); };
  MOCK.swipe = function () { return realShot('swipe') || _mockSwipe(); };
  MOCK.graph = function () { return realShot('graph') || _mockGraph(); };
  MOCK.ladder = function () { return realShot('ladder') || _mockLadder(); };
  MOCK.chat = function () { return realShot('chat') || _mockChat(); };
  MOCK.list = function () { return realShot('list') || _mockList(); };
  MOCK.insight = function () { return realShot('insight'); };
  MOCK.memory = function () { return realShot('memory'); };
  MOCK.persona = function () { return realShot('persona') || _mockPersona(); };

  // 每个功能的详情：步骤 + 解锁说明
  var DETAIL = {
    '三个人格 · 同题三种教法': {
      mock: 'persona',
      steps: ['点顶部「先生 / 阿修（同伴） / 月见（恋人）」切换', '三个面板各自保存上下文，不会串', '同一句话分别问一次，对比三种反应'],
      unlock: '开始就能用，不需要任何条件。'
    },
    '沉浸式回顾 · 5–10 屏': {
      mock: 'swipe',
      steps: ['侧栏点「沉浸式回顾 → 开始」', '左右滑或点箭头翻屏，Esc 退出', '最后一屏会点名一篇，直接进入讲解'],
      unlock: '开始就能用。有收藏时是 5 屏，读过之后会变成 10 屏。'
    },
    '洞察链 · 两篇其实是同一件事': {
      mock: 'insight',
      steps: ['首屏会自动跑一次（约 2 秒）', '也能点侧栏「洞察链」手动触发', '它给出两篇标题 + 它们共同在问的问题'],
      unlock: '收藏 ≥3 篇才出现。少于 3 篇没有可比的东西。'
    },
    '认知阶梯 · 四层深读': {
      mock: 'ladder',
      steps: ['侧栏「认知阶梯」点任意一层', '每层给你：这一层在问什么 + 一句话 + 一个钩子', '读完一层，下一层的钩子会换成你真正没想通的那个问题'],
      unlock: 'Lv3 解锁 L2 · Lv5 解锁 L3 · Lv6 解锁 L4。每层有一次免费试读，试读用完后要升级。'
    },
    '回写知乎 · 学完能发': {
      mock: 'chat',
      steps: ['先读一层，写下你自己的一句理解', '点「回写知乎」，生成 400–600 字草稿', '点「复制」，粘到知乎回答框里发出去'],
      unlock: '需要先写下过一句自己的理解。没写过就不生成——这个产品不替你编经历。'
    },
    '收藏夹考古 · 时间线': {
      mock: 'list',
      steps: ['侧栏点「收藏夹考古」', '看时间轴上最早的那篇放了多久', '点节点进入那一篇的讲解'],
      unlock: '开始就能用。'
    },
    '认知星图 · 技能关系': {
      mock: 'graph',
      steps: ['侧栏点「认知星图」', '拖动节点看技能之间怎么连', '连得最多的标「枢纽」——那是你的能力结构'],
      unlock: '读过 ≥2 篇后节点才会连起来。没读过时只有孤立的点。'
    },
    '记忆曲线 · 该复习了': {
      mock: 'memory',
      steps: ['侧栏「记忆曲线」看待复习队列', '点「一键复习」，选「忘了 / 想起来了 / 很轻松」', '系统按遗忘曲线安排下次复习时间'],
      unlock: '读过 ≥1 篇后出现待复习项。'
    }
  };

  var css = ''
    + '.hd-mask{position:fixed;inset:0;background:rgba(28,22,16,.5);z-index:10000;display:none}'
    + '.hd-mask.on{display:block}'
    + '.hd{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(720px,94vw);'
    + 'max-height:88vh;overflow:auto;background:#fbf7f0;border-radius:14px;padding:22px 24px 18px;'
    + 'z-index:10001;display:none;box-shadow:0 24px 70px rgba(0,0,0,.3)}'
    + '.hd.on{display:block}'
    + '.hd h3{margin:0 0 2px;font-size:17px}'
    + '.hd .sub{font-size:12px;color:#8a8378;margin:0 0 12px}'
    + '.hd .mock{border:1px solid #e6ded1;border-radius:10px;background:#fff;padding:8px;margin-bottom:14px}'
    + '.hd figure.shot{margin:0}'
    + '.hd figure.shot img{width:100%;display:block;border-radius:6px;max-height:360px;object-fit:cover;object-position:top}'
    + '.hd figure.shot figcaption{font-size:12px;color:#8a8378;margin-top:6px;text-align:center}'
    + '.hd .sec{font-size:12.5px;color:#8a5a2b;letter-spacing:1px;margin:14px 0 6px}'
    + '.hd ol{margin:0;padding-left:20px;font-size:13px;line-height:1.9;color:#4a453d}'
    + '.hd .unlock{font-size:12.5px;line-height:1.7;color:#4a453d;background:#f6efe2;'
    + 'border-radius:8px;padding:10px 12px}'
    + '.hd .foot{display:flex;justify-content:space-between;align-items:center;margin-top:16px}'
    + '.hd .back{border:1px solid #d6ccbb;background:none;border-radius:999px;padding:8px 16px;'
    + 'font-size:13px;cursor:pointer;font-family:inherit;color:#4a453d}'
    + '.hd .x{position:absolute;right:14px;top:12px;border:0;background:none;font-size:20px;'
    + 'color:#a09a8f;cursor:pointer}';

  function ensure() {
    if (document.getElementById('hdBox')) return;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    var mask = document.createElement('div'); mask.className = 'hd-mask'; mask.id = 'hdMask';
    var box = document.createElement('div'); box.className = 'hd'; box.id = 'hdBox';
    document.body.appendChild(mask); document.body.appendChild(box);
    mask.onclick = close;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && box.classList.contains('on')) close();
    });
  }
  function close() {
    var m = document.getElementById('hdMask'), b = document.getElementById('hdBox');
    if (m) m.classList.remove('on');
    if (b) b.classList.remove('on');
  }
  window.__hbOpenDetail = function (title) {
    ensure();
    var d = DETAIL[title];
    if (!d) return;
    var m = document.getElementById('hdMask'), b = document.getElementById('hdBox');
    var mockFn = MOCK[d.mock] || MOCK.persona;
    b.innerHTML = '<button class="hd x" aria-label="关闭">×</button>'
      + '<h3>' + title + '</h3>'
      + '<p class="sub">下面画的，就是这个功能在界面里真实的样子</p>'
      + '<div class="mock">' + mockFn() + '</div>'
      + '<div class="sec">怎么用</div>'
      + '<ol>' + d.steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>'
      + '<div class="sec">怎么解锁</div>'
      + '<div class="unlock">' + d.unlock + '</div>'
      + '<div class="foot"><button class="back" id="hdBack">← 返回手册</button>'
      + '<button class="back" id="hdClose">关闭</button></div>';
    b.querySelector('.x').onclick = close;
    b.querySelector('#hdClose').onclick = close;
    b.querySelector('#hdBack').onclick = function () {
      close();
      if (window.__openHandbook) window.__openHandbook();
    };
    m.classList.add('on'); b.classList.add('on'); b.scrollTop = 0;
  };
})();