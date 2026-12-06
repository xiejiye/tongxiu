// ✨ UGC 自定义人格工坊（用户可 10 秒捏出「十日终焉·齐夏」「鲁迅」「查理·芒格」或任意知乎答主风格）
// 持久化于 localStorage（tx_custom_personas_v1），一次锻造，自动打通：
//   1. 🪑 圆桌辩论（特邀席位入桌，头顶冒实时反应想法气泡，与 10 位看山同桌互辩）
//   2. ⚔️ 辩论场（人格玩法直接选 TA 出反击招）
//   3. 🎭 人格共读（1v1 深度拆解知乎文章与自由对话）
(function () {
  const LS_KEY = 'tx_custom_personas_v1';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const callApi = (path, opts) => (typeof window.api === 'function' ? window.api(path, opts) : Promise.reject(new Error('api unavailable')));

  const AVATAR_CHOICES = [
    { label: '冷峻墨镜', src: 'assets/personas/jichen.webp' },
    { label: '文言书卷', src: 'assets/personas/xiansheng.webp' },
    { label: '犀利辩手', src: 'assets/personas/luzheng.webp' },
    { label: '热血搭子', src: 'assets/personas/axiu.webp' },
    { label: '洞察眼镜', src: 'assets/personas/sujin.webp' },
    { label: '贴吧老哥', src: 'assets/personas/laoge.webp' },
    { label: '反串乐子', src: 'assets/personas/qile.webp' },
    { label: '温柔陪伴', src: 'assets/personas/yuejian.webp' },
  ];

  const PRESET_EXAMPLES = [
    {
      label: '🎲 齐夏（十日终焉）',
      name: '齐夏',
      source: '十日终焉',
      lens: 'rational',
      avatar: 'assets/personas/jichen.webp',
      samples: '我听到了回响。\n你以为你在做选择，其实你只是在按别人定好的规则下注。\n如果局本身就是骗局，按规则赢下去才是最蠢的死法。',
    },
    {
      label: '🎲 鲁迅（犀利杂文）',
      name: '鲁迅',
      source: '杂文家',
      lens: 'rational',
      avatar: 'assets/personas/xiansheng.webp',
      samples: '从来如此，便对么？\n不在沉默中爆发，就在沉默中灭亡。\n我向来是不惮以最坏的恶意来推测人心的，然而我还料不到竟会下劣凶残到这地步。',
    },
    {
      label: '🎲 查理·芒格',
      name: '查理·芒格',
      source: '多元思维模型',
      lens: 'rational',
      avatar: 'assets/personas/sujin.webp',
      samples: '反过来想，总是反过来想。\n手里拿着铁锤的人，看什么都像钉子。\n告诉我我会死在哪里，我就永远不去那个地方。',
    },
    {
      label: '🎲 喂知乎答主语料',
      name: '知乎硬核答主',
      source: '一线行业实战派',
      lens: 'viral',
      avatar: 'assets/personas/luzheng.webp',
      samples: '谢邀，刚下飞机，利益相关先匿了。\n别看PPT画得漂亮，把真实账本摊开一算，现金流三个月就见底。\n外行看热闹，内行只看激励结构和退出成本。',
    },
  ];

  function loadCustomList() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.slice(0, 4) : [];
    } catch (e) {
      return [];
    }
  }

  function saveCustomList(list) {
    const clean = Array.isArray(list) ? list.slice(0, 4) : [];
    try { localStorage.setItem(LS_KEY, JSON.stringify(clean)); } catch (e) {}
    syncIntoGlobals(clean);
    return clean;
  }

  function syncIntoGlobals(list) {
    const base = (window.PERSONA_CATALOG || []).filter(p => !p.is_custom);
    const merged = [...base, ...list];
    window.PERSONA_CATALOG = merged;
    if (!window.PERSONA_SYS) window.PERSONA_SYS = {};
    if (!window.PH) window.PH = {};
    if (!window.PH_SUM) window.PH_SUM = {};
    list.forEach(cp => {
      if (cp && cp.id) {
        window.PERSONA_SYS[cp.id] = cp.sys || (`你扮演「${cp.name}」，${cp.role || ''}`);
        if (!Array.isArray(window.PH[cp.id])) window.PH[cp.id] = [];
        if (typeof window.PH_SUM[cp.id] !== 'string') window.PH_SUM[cp.id] = '';
      }
    });
    try { if (typeof window.renderPersonaPicker === 'function') window.renderPersonaPicker(); } catch (e) {}
    try { if (typeof window.__rerenderRoundtable === 'function') window.__rerenderRoundtable(); } catch (e) {}
    try { if (typeof window.__rerenderDebate === 'function') window.__rerenderDebate(); } catch (e) {}
  }

  function injectStyles() {
    if (document.getElementById('cpForgeStyles')) return;
    const st = document.createElement('style');
    st.id = 'cpForgeStyles';
    st.textContent = `
      .cpf-ov{position:fixed;inset:0;z-index:160;background:rgba(15,23,42,.52);backdrop-filter:blur(6px);
        display:none;align-items:center;justify-content:center;padding:14px;overflow-y:auto}
      .cpf-ov.show{display:flex}
      .cpf-box{width:min(580px,96vw);max-height:90dvh;overflow-y:auto;background:#fff;border:1px solid #d5e2f3;
        border-top:4px solid #0066db;border-radius:18px;padding:20px 22px 18px;box-shadow:0 24px 64px rgba(15,23,42,.22)}
      .cpf-h{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}
      .cpf-h h3{font-size:17px;font-weight:800;color:#0f172a}
      .cpf-x{border:none;background:#f1f5f9;color:#475569;width:30px;height:30px;border-radius:50%;font-size:18px;cursor:pointer;line-height:1}
      .cpf-x:hover{background:#e2e8f0;color:#0f172a}
      .cpf-sub{font-size:12.5px;color:#475569;line-height:1.55;margin-bottom:11px}
      .cpf-ex-row{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
      .cpf-ex{border:1px solid #cfe2ff;background:#f0f7ff;color:#0066db;border-radius:999px;padding:4px 10px;
        font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;transition:all .14s}
      .cpf-ex:hover{background:#0066db;color:#fff}
      .cpf-grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px}
      @media(max-width:560px){.cpf-grid2{grid-template-columns:1fr}}
      .cpf-f{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}
      .cpf-f label{font-size:11.5px;font-weight:800;color:#334155}
      .cpf-f input,.cpf-f textarea,.cpf-f select{border:1px solid #cbd5e1;border-radius:9px;padding:8px 11px;
        font-size:13px;font-family:inherit;color:#0f172a;outline:none;background:#fff}
      .cpf-f input:focus,.cpf-f textarea:focus{border-color:#0084ff;box-shadow:0 0 0 3px rgba(0,132,255,.1)}
      .cpf-f textarea{min-height:82px;resize:vertical;line-height:1.5}
      .cpf-avs{display:flex;gap:7px;flex-wrap:wrap}
      .cpf-av{border:2px solid #e2e8f0;background:#fff;border-radius:11px;padding:4px 7px;cursor:pointer;font-family:inherit;
        display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:#475569;transition:all .14s}
      .cpf-av img{width:24px;height:24px;border-radius:50%;object-fit:cover}
      .cpf-av.on{border-color:#0066db;background:#eff6ff;color:#0066db}
      .cpf-acts{display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap}
      .cpf-go{flex:1;min-width:200px;border:none;background:linear-gradient(135deg,#0084ff,#0066db);color:#fff;
        border-radius:11px;padding:11px 16px;font-size:13.5px;font-weight:800;cursor:pointer;font-family:inherit;
        box-shadow:0 6px 18px rgba(0,102,219,.24)}
      .cpf-go:disabled{opacity:.65;cursor:wait}
      .cpf-st{font-size:12px;color:#64748b;margin-top:6px;min-height:18px}
      .cpf-st.err{color:#dc2626}
      .cpf-st.ok{color:#059669;font-weight:700}
      .cpf-mine{margin-top:13px;padding-top:11px;border-top:1px dashed #e2e8f0}
      .cpf-mine-h{font-size:12px;font-weight:800;color:#334155;margin-bottom:7px;display:flex;justify-content:space-between}
      .cpf-mine-list{display:flex;flex-direction:column;gap:6px}
      .cpf-mitem{display:flex;align-items:center;gap:9px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:7px 10px}
      .cpf-mitem img{width:30px;height:30px;border-radius:50%;object-fit:cover;border:2px solid #0066db;flex-shrink:0}
      .cpf-mitem-b{flex:1;min-width:0}
      .cpf-mitem-b b{font-size:12.5px;color:#0f172a}
      .cpf-mitem-b span{display:block;font-size:11px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .cpf-mbtn{border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:8px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;font-family:inherit}
      .cpf-mbtn:hover{border-color:#0066db;color:#0066db}
      .cpf-mbtn.del:hover{border-color:#ef4444;color:#ef4444;background:#fef2f2}
    `;
    document.head.appendChild(st);
  }

  let _onCreatedCb = null;
  let _chosenAvatar = AVATAR_CHOICES[0].src;

  function ensureModal() {
    injectStyles();
    let ov = document.getElementById('cpForgeOverlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'cpForgeOverlay';
    ov.className = 'cpf-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', '自定义人格工坊');
    ov.innerHTML = `<div class="cpf-box">
      <div class="cpf-h">
        <h3>✨ 捏一个你的专属人格（UGC 人格工坊）</h3>
        <button class="cpf-x" id="cpfClose" type="button" aria-label="关闭">×</button>
      </div>
      <p class="cpf-sub">想听<b>《十日终焉》齐夏</b>、<b>鲁迅</b>、<b>查理·芒格</b>或你喜欢的<b>知乎答主</b>上桌辩论？填名字或粘 2-3 句台词/知乎语料，AI 立刻锻造成专属人格，<b>圆桌辩论 · 辩论场 · 人格共读</b>全站通用！</p>
      <div class="cpf-ex-row" id="cpfExRow">
        ${PRESET_EXAMPLES.map((ex, i) => `<button class="cpf-ex" data-ex="${i}" type="button">${esc(ex.label)}</button>`).join('')}
      </div>
      <div class="cpf-grid2">
        <div class="cpf-f">
          <label for="cpfName">角色名称 *</label>
          <input id="cpfName" maxlength="16" placeholder="例如：齐夏 / 鲁迅 / 某知乎答主">
        </div>
        <div class="cpf-f">
          <label for="cpfSource">出处 / 身份标签（选填）</label>
          <input id="cpfSource" maxlength="28" placeholder="例如：十日终焉 / 资深产品经理">
        </div>
      </div>
      <div class="cpf-f">
        <label for="cpfSamples">喂语料 / 代表台词 / 知乎回答片段（选填，越贴近本人越传神）</label>
        <textarea id="cpfSamples" maxlength="480" placeholder="直接粘贴 2-5 句 TA 的经典台词、口头禅，或直接复制某位知乎答主的高赞段落…"></textarea>
      </div>
      <div class="cpf-grid2">
        <div class="cpf-f">
          <label for="cpfLens">思维透镜倾向</label>
          <select id="cpfLens">
            <option value="rational">🔬 理性拆解透镜（拆局 / 逻辑 / 博弈 / 前提）</option>
            <option value="viral">⚡ 大众破壁透镜（网感 / 犀利 / 共情 / 玩梗）</option>
          </select>
        </div>
        <div class="cpf-f">
          <label>挑选看山底模头像</label>
          <div class="cpf-avs" id="cpfAvs"></div>
        </div>
      </div>
      <div class="cpf-acts">
        <button class="cpf-go" id="cpfGoBtn" type="button">✨ 锻造人格并立即入席</button>
      </div>
      <div class="cpf-st" id="cpfSt"></div>
      <div class="cpf-mine" id="cpfMine"></div>
    </div>`;
    document.body.appendChild(ov);

    ov.onclick = (e) => { if (e.target === ov) closeForge(); };
    document.getElementById('cpfClose').onclick = closeForge;
    document.getElementById('cpfExRow').querySelectorAll('.cpf-ex').forEach(b => {
      b.onclick = () => {
        const ex = PRESET_EXAMPLES[+b.dataset.ex];
        if (!ex) return;
        document.getElementById('cpfName').value = ex.name;
        document.getElementById('cpfSource').value = ex.source;
        document.getElementById('cpfSamples').value = ex.samples;
        document.getElementById('cpfLens').value = ex.lens;
        _chosenAvatar = ex.avatar;
        renderAvatars();
      };
    });
    document.getElementById('cpfGoBtn').onclick = submitForge;
    return ov;
  }

  function renderAvatars() {
    const box = document.getElementById('cpfAvs');
    if (!box) return;
    box.innerHTML = AVATAR_CHOICES.map(a => `
      <button class="cpf-av ${a.src === _chosenAvatar ? 'on' : ''}" data-src="${esc(a.src)}" type="button">
        <img src="${esc(a.src)}" alt=""><span>${esc(a.label)}</span>
      </button>`).join('');
    box.querySelectorAll('.cpf-av').forEach(b => {
      b.onclick = () => { _chosenAvatar = b.dataset.src; renderAvatars(); };
    });
  }

  function renderMine() {
    const box = document.getElementById('cpfMine');
    if (!box) return;
    const list = loadCustomList();
    if (!list.length) {
      box.innerHTML = '<div style="font-size:11.5px;color:#94a3b8">你还没有自建人格——点上方「🎲 齐夏（十日终焉）」可 3 秒一键体验！</div>';
      return;
    }
    box.innerHTML = `<div class="cpf-mine-h"><span>已喂养的专属人格（${list.length} / 4）</span><span style="font-weight:500;color:#64748b">已自动入席圆桌 · 辩论场 · 共读</span></div>
      <div class="cpf-mine-list">
        ${list.map(cp => `
          <div class="cpf-mitem">
            <img src="${esc(cp.avatar)}" alt="">
            <div class="cpf-mitem-b">
              <b>${esc(cp.name)} <span style="display:inline;color:#0066db;font-weight:700">· ${esc(cp.badge)}</span></b>
              <span>“${esc(cp.sample_quote)}”</span>
            </div>
            <button class="cpf-mbtn use" data-pid="${esc(cp.id)}" type="button">去聊</button>
            <button class="cpf-mbtn del" data-pid="${esc(cp.id)}" type="button">删除</button>
          </div>`).join('')}
      </div>`;
    box.querySelectorAll('.cpf-mbtn.use').forEach(b => {
      b.onclick = () => {
        const pid = b.dataset.pid;
        closeForge();
        if (typeof window.__switchMode === 'function') window.__switchMode('workbench');
        if (typeof window.setPersona === 'function') window.setPersona(pid);
      };
    });
    box.querySelectorAll('.cpf-mbtn.del').forEach(b => {
      b.onclick = () => {
        window.deleteCustomPersona(b.dataset.pid);
        renderMine();
      };
    });
  }

  function closeForge() {
    const ov = document.getElementById('cpForgeOverlay');
    if (ov) ov.classList.remove('show');
  }

  async function submitForge() {
    const name = (document.getElementById('cpfName').value || '').trim();
    const source = (document.getElementById('cpfSource').value || '').trim();
    const samples = (document.getElementById('cpfSamples').value || '').trim();
    const lens = (document.getElementById('cpfLens').value || 'rational').trim();
    const st = document.getElementById('cpfSt');
    const btn = document.getElementById('cpfGoBtn');
    if (!name) {
      st.className = 'cpf-st err';
      st.textContent = '先填一个角色名（例如：齐夏、鲁迅）！';
      return;
    }
    btn.disabled = true;
    btn.textContent = '⚡ 正在提炼思维模型与语言指纹…';
    st.className = 'cpf-st';
    st.textContent = '正在用 AI 为「' + name + '」生成圆桌声线与共读人设…';
    try {
      const r = await callApi('/api/persona/forge', {
        method: 'POST',
        body: { name, source, samples, lens, avatar: _chosenAvatar },
      });
      if (!r || !r.ok || !r.persona) {
        throw new Error((r && r.error) || '锻造失败，请重试');
      }
      const cp = r.persona;
      const cur = loadCustomList().filter(x => x.id !== cp.id && x.name !== cp.name);
      const next = [cp, ...cur].slice(0, 4);
      saveCustomList(next);
      st.className = 'cpf-st ok';
      st.textContent = `✓ 「${cp.name}（${cp.badge}）」已锻造完成并加入全站！`;
      renderMine();
      if (window.SFX) window.SFX.aha();
      if (window.DOPAMINE) {
        window.DOPAMINE.praise(`「${cp.name}」已入席！`, '现在就可以在圆桌辩论点 TA 发言，或在辩论场/人格共读直接召唤 TA！', 'UGC 自定义人格', '✨');
      }
      const cb = _onCreatedCb;
      setTimeout(() => {
        closeForge();
        if (typeof cb === 'function') cb(cp);
      }, 420);
    } catch (e) {
      st.className = 'cpf-st err';
      st.textContent = '锻造遇到波动：' + (e.message || e);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ 锻造人格并立即入席';
    }
  }

  window.getCustomPersonas = function () {
    return loadCustomList();
  };

  window.deleteCustomPersona = function (pid) {
    const next = loadCustomList().filter(x => x.id !== pid);
    saveCustomList(next);
  };

  window.openPersonaForge = function (opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    _onCreatedCb = typeof o.onCreated === 'function' ? o.onCreated : null;
    const ov = ensureModal();
    renderAvatars();
    renderMine();
    const st = document.getElementById('cpfSt');
    if (st) { st.className = 'cpf-st'; st.textContent = ''; }
    ov.classList.add('show');
  };

  // 启动时自动把 localStorage 里的用户自定义人格同步进全局 catalog
  syncIntoGlobals(loadCustomList());
})();
