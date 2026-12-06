// 零延迟 Web Audio 顿悟音效 + 多巴胺粒子与高情商夸奖引擎
// 纯前端零外部依赖：不加载慢速 MP3，Apple/Linear 级克制高级微交互质感
(function () {
  const LS_KEY = 'tx_sfx_on';
  let enabled = true;
  try {
    const saved = localStorage.getItem(LS_KEY);
    if (saved === '0') enabled = false;
  } catch (e) {}

  let ctx = null;
  function ensureCtx() {
    if (!enabled) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) {
      return null;
    }
  }

  function tone(freq, dur, opts) {
    const c = ensureCtx();
    if (!c) return;
    const o = opts || {};
    const t0 = c.currentTime + (o.delay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    }
    const vol = o.vol || 0.08;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  const SFX = {
    isOn() { return enabled; },
    toggle() {
      enabled = !enabled;
      try { localStorage.setItem(LS_KEY, enabled ? '1' : '0'); } catch (e) {}
      if (enabled) SFX.click();
      return enabled;
    },
    click() {
      tone(660, 0.055, { type: 'triangle', vol: 0.055, slideTo: 880 });
    },
    swipe() {
      tone(320, 0.09, { type: 'sine', vol: 0.05, slideTo: 540 });
      tone(580, 0.07, { type: 'triangle', vol: 0.04, delay: 0.035, slideTo: 420 });
    },
    scan() {
      // 科技激光 CT 扫描脉冲
      [440, 554.37, 659.25, 880].forEach((f, i) => {
        tone(f, 0.11, { type: 'sine', vol: 0.05, delay: i * 0.055 });
      });
    },
    aha() {
      // 颅内高潮 E 大调晶体共鸣和弦（清脆通透）
      const notes = [659.25, 830.61, 987.77, 1318.51];
      notes.forEach((f, i) => {
        tone(f, 0.34, { type: 'sine', vol: 0.075 - i * 0.01, delay: i * 0.045 });
        tone(f * 2, 0.22, { type: 'triangle', vol: 0.02, delay: i * 0.045 + 0.01 });
      });
    },
    combo(n) {
      // 连击递增音高（越连击越昂扬）
      const semi = Math.min(10, Math.max(0, (n || 1) - 1));
      const base = 523.25 * Math.pow(2, semi / 12);
      tone(base, 0.14, { type: 'triangle', vol: 0.07 });
      tone(base * 1.25, 0.18, { type: 'sine', vol: 0.075, delay: 0.065 });
      tone(base * 1.5, 0.28, { type: 'sine', vol: 0.08, delay: 0.13 });
    },
    ko() {
      // 辩论击穿防线胜利和弦
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        tone(f, 0.42, { type: 'triangle', vol: 0.075, delay: i * 0.06 });
      });
    },
  };

  // ---- 多巴胺粒子爆裂 + 高情商精准夸奖浮条 ----
  let praiseTimer = null;

  function ensureStyles() {
    if (document.getElementById('dopamineStyles')) return;
    const st = document.createElement('style');
    st.id = 'dopamineStyles';
    st.textContent = `
      .dp-spark{position:fixed;pointer-events:none;z-index:9999;width:8px;height:8px;border-radius:50%;
        will-change:transform,opacity;transition:transform .68s cubic-bezier(.16,.84,.32,1),opacity .68s ease}
      .dp-toast{position:fixed;top:66px;right:20px;left:auto;transform:translateX(28px) scale(.97);opacity:0;
        pointer-events:none;z-index:9500;width:min(410px,90vw);
        background:#ffffff;color:#121212;
        border:1px solid rgba(0,132,255,.34);border-left:4px solid #0084ff;border-radius:12px;
        box-shadow:0 16px 42px rgba(15,23,42,.16),0 0 0 1px rgba(0,132,255,.08);
        padding:12px 16px;display:flex;align-items:flex-start;gap:11px;
        transition:transform .3s cubic-bezier(.2,.9,.3,1.1),opacity .25s ease}
      .dp-toast.show{opacity:1;transform:translateX(0) scale(1);pointer-events:auto}
      .dp-toast-ico{width:34px;height:34px;border-radius:10px;flex-shrink:0;
        background:linear-gradient(135deg,#0084ff,#2563eb);color:#fff;
        display:flex;align-items:center;justify-content:center;font-size:17px;
        box-shadow:0 4px 12px rgba(0,132,255,.32)}
      .dp-toast-body{min-width:0;flex:1}
      .dp-toast-top{display:flex;align-items:center;gap:8px;margin-bottom:3px;flex-wrap:wrap}
      .dp-toast-t{font-size:13px;font-weight:800;color:#0f172a}
      .dp-toast-b{font-size:10.5px;font-weight:700;padding:1px 8px;border-radius:999px;
        background:rgba(245,158,11,.15);color:#b45309}
      .dp-toast-txt{font-size:12.5px;color:#334155;line-height:1.55}
    `;
    document.head.appendChild(st);
  }

  function burst(x, y, colors) {
    ensureStyles();
    const cx = typeof x === 'number' ? x : window.innerWidth / 2;
    const cy = typeof y === 'number' ? y : window.innerHeight / 2;
    const palette = colors || ['#0084ff', '#38bdf8', '#f59e0b', '#10b981', '#6366f1'];
    const count = 20;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'dp-spark';
      const size = 5 + Math.random() * 6;
      p.style.width = size + 'px';
      p.style.height = size + 'px';
      p.style.left = (cx - size / 2) + 'px';
      p.style.top = (cy - size / 2) + 'px';
      p.style.background = palette[i % palette.length];
      p.style.boxShadow = '0 0 8px ' + palette[i % palette.length];
      document.body.appendChild(p);
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 48 + Math.random() * 78;
      const dx = Math.cos(ang) * dist;
      const dy = Math.sin(ang) * dist - 18;
      requestAnimationFrame(() => {
        p.style.transform = `translate(${dx}px, ${dy}px) scale(0.15)`;
        p.style.opacity = '0';
      });
      setTimeout(() => { try { p.remove(); } catch (e) {} }, 720);
    }
  }

  function praise(title, text, badge, icon) {
    ensureStyles();
    let el = document.getElementById('dpToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'dpToast';
      el.className = 'dp-toast';
      el.onclick = () => el.classList.remove('show');
      document.body.appendChild(el);
    }
    const esc0 = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    el.innerHTML = `<div class="dp-toast-ico">${icon || '⚡'}</div>
      <div class="dp-toast-body">
        <div class="dp-toast-top">
          <span class="dp-toast-t">${esc0(title || '认知暴击')}</span>
          ${badge ? `<span class="dp-toast-b">${esc0(badge)}</span>` : ''}
        </div>
        <div class="dp-toast-txt">${esc0(text || '')}</div>
      </div>`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    if (praiseTimer) clearTimeout(praiseTimer);
    praiseTimer = setTimeout(() => { el.classList.remove('show'); }, 4800);
  }

  window.SFX = SFX;
  window.DOPAMINE = { burst, praise };
})();
