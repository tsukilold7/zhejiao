/* ============================================================
   折角 · 坚果云 WebDAV 同步
   —— 每人用「自己的坚果云账号」同步「自己的数据」，互不干扰。
   在 APP 里点「☁ 同步」填写一次账号 + 应用密码即可，无需注册其它服务。

   注意：网页版直连坚果云可能被浏览器跨域拦截；APK 走原生网络无此限制。
   ============================================================ */
(function () {
  'use strict';

  var DAV_BASE = 'https://dav.jianguoyun.com/dav/';
  var CFG_KEY = 'zhejiao-webdav-cfg';
  var TS_KEY = 'zhejiao-sync-ts';
  var PREV_KEY = 'shuyingyin-cloud-prev';

  var pushTimer = 0;
  var busy = false;
  var lastSync = 0;

  /* ---------- 配置存取 ---------- */
  function getCfg() { try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (_) { return null; } }
  function setCfg(c) { try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (_) {} }
  function clearCfg() { try { localStorage.removeItem(CFG_KEY); localStorage.removeItem(TS_KEY); } catch (_) {} }
  function getTs() { try { return +localStorage.getItem(TS_KEY) || 0; } catch (_) { return 0; } }
  function setTs(t) { try { localStorage.setItem(TS_KEY, String(t)); } catch (_) {} }

  function b64(s) {
    try { return btoa(unescape(encodeURIComponent(s))); }
    catch (_) { return btoa(s); }
  }

  function buildUrl(c) {
    var p = (c.path || '/折角/ledger.json');
    if (p.charAt(0) !== '/') p = '/' + p;
    return DAV_BASE + p.split('/').map(encodeURIComponent).join('/');
  }

  function authHeader(c) { return 'Basic ' + b64((c.account || '') + ':' + (c.password || '')); }

  async function davGet(c) {
    var r = await fetch(buildUrl(c), { method: 'GET', headers: { 'Authorization': authHeader(c) } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('坚果云读取失败（HTTP ' + r.status + '），请检查账号/密码/路径');
    var txt = await r.text();
    try { return JSON.parse(txt); } catch (_) { return null; }
  }

  async function davPut(c, payload) {
    var r = await fetch(buildUrl(c), {
      method: 'PUT',
      headers: { 'Authorization': authHeader(c), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) throw new Error('坚果云写入失败（HTTP ' + r.status + '），请检查账号/密码/路径');
  }

  function toast(msg) { if (typeof showToast === 'function') showToast(msg); }

  function buildPayload() {
    return {
      items: (typeof items !== 'undefined' && Array.isArray(items)) ? items : [],
      lists: (typeof userLists !== 'undefined' && Array.isArray(userLists)) ? userLists : [],
      goals: (typeof goals !== 'undefined' && goals && typeof goals === 'object') ? goals : {},
      updatedAt: Date.now()
    };
  }

  /* ---------- 推送 / 拉取 ---------- */
  async function pushNow() {
    var c = getCfg();
    if (!c || !c.account || !c.password) return;
    if (busy) return;
    busy = true;
    try {
      var payload = buildPayload();
      await davPut(c, payload);
      setTs(payload.updatedAt);
      lastSync = Date.now();
      updateStatus();
    } catch (e) {
      console.warn('[坚果云同步] 推送失败', e);
    } finally { busy = false; }
  }

  async function pullAndMerge() {
    var c = getCfg();
    if (!c || !c.account || !c.password) return false;
    var remote = await davGet(c);
    var localTs = getTs();
    if (remote && remote.items && Array.isArray(remote.items) && (remote.updatedAt || 0) > localTs) {
      try {
        localStorage.setItem(PREV_KEY, JSON.stringify({
          items: (typeof items !== 'undefined') ? items : [],
          userLists: (typeof userLists !== 'undefined') ? userLists : [],
          goals: (typeof goals !== 'undefined') ? goals : {}
        }));
      } catch (_) {}
      if (typeof items !== 'undefined') items = remote.items;
      if (typeof userLists !== 'undefined') userLists = Array.isArray(remote.lists) ? remote.lists : [];
      if (typeof goals !== 'undefined') goals = (remote.goals && typeof remote.goals === 'object') ? remote.goals : {};
      if (typeof saveLocal === 'function') saveLocal();
      if (typeof saveLists === 'function') saveLists();
      if (typeof saveGoals === 'function') saveGoals();
      if (typeof render === 'function') render();
      setTs(remote.updatedAt);
      toast('已从坚果云取回 ' + remote.items.length + ' 条记录');
      return true;
    }
    return false;
  }

  async function syncNow() {
    var c = getCfg();
    if (!c || !c.account || !c.password) { openModal(true); return; }
    setErr('');
    try {
      var pulled = await pullAndMerge();
      if (!pulled) {
        await pushNow();
        toast('已同步到坚果云（' + (typeof items !== 'undefined' ? items.length : 0) + ' 条记录）');
      }
      lastSync = Date.now();
      updateStatus();
    } catch (e) {
      setErr(friendly(e));
    }
  }

  function schedulePush() {
    var c = getCfg();
    if (!c || !c.account) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushNow, 900);
  }

  /* ---------- UI ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }

  function buildModal() {
    var old = document.getElementById('zjc-modal');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.id = 'zjc-modal';
    ov.className = 'dlg';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.style.cssText = 'position:fixed;inset:0;z-index:120;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.42);backdrop-filter:blur(6px);padding:16px;';
    ov.innerHTML =
      '<div class="dlgb" style="width:min(380px,100%);max-height:88vh;overflow:auto;border-radius:18px;border:1px solid var(--gl-bdr,var(--line));background:var(--card);padding:18px 18px 16px;">' +
      '<h3 style="margin:0 0 6px;font-size:1.05rem;font-weight:700;">☁ 坚果云同步</h3>' +
      '<p class="cap" style="margin:0 0 14px;font-size:.78rem;color:var(--mut);">每个使用者填自己的坚果云账号，数据各存各的。账号与密码只保存在本机。</p>' +
      '<div id="zjc-form">' +
      '  <label style="margin-bottom:10px;">坚果云账号（邮箱）<input id="zjc-account" type="text" autocomplete="username" placeholder="you@example.com" style="margin-top:4px;"></label>' +
      '  <label style="margin-bottom:6px;">应用密码<input id="zjc-pass" type="password" autocomplete="off" placeholder="坚果云里生成的应用密码" style="margin-top:4px;"></label>' +
      '  <label style="margin-bottom:10px;">同步文件路径<input id="zjc-path" type="text" placeholder="/折角/ledger.json" style="margin-top:4px;"></label>' +
      '  <p id="zjc-err" style="margin:4px 0 8px;font-size:.8rem;color:#FF3B30;min-height:1.2em;"></p>' +
      '  <div style="display:flex;gap:8px;">' +
      '    <button id="zjc-save" class="btn main" type="button" style="flex:1;">保存并同步</button>' +
      '    <button id="zjc-clear" class="btn" type="button">清除</button>' +
      '  </div>' +
      '  <p style="margin:10px 0 0;font-size:.72rem;color:var(--mut);text-align:center;">应用密码在坚果云「账户信息 → 安全选项 → 第三方应用管理」里生成</p>' +
      '</div>' +
      '<div id="zjc-panel" style="display:none;">' +
      '  <p style="margin:0 0 6px;font-size:.9rem;">已配置：<b id="zjc-who"></b></p>' +
      '  <p style="margin:0 0 12px;font-size:.78rem;color:var(--mut);" id="zjc-status"></p>' +
      '  <div style="display:flex;gap:8px;flex-wrap:wrap;">' +
      '    <button id="zjc-syncnow" class="btn" type="button" style="flex:1;">立即同步</button>' +
      '    <button id="zjc-edit" class="btn" type="button">改配置</button>' +
      '    <button id="zjc-logout" class="btn danger" type="button">清除配置</button>' +
      '  </div>' +
      '</div>' +
      '<button id="zjc-close" type="button" style="margin:12px auto 0;display:block;border:0;background:none;color:var(--mut);font-size:.82rem;cursor:pointer;">关闭</button>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
    document.getElementById('zjc-close').onclick = closeModal;
    document.getElementById('zjc-save').onclick = onSaveClick;
    document.getElementById('zjc-clear').onclick = onClearClick;
    document.getElementById('zjc-syncnow').onclick = function () { syncNow().then(function () {}); };
    document.getElementById('zjc-edit').onclick = function () { showForm(); };
    document.getElementById('zjc-logout').onclick = onClearClick;
    ['zjc-account', 'zjc-pass'].forEach(function (id) {
      document.getElementById(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') onSaveClick(); });
    });
  }

  function showForm() {
    document.getElementById('zjc-form').style.display = 'block';
    document.getElementById('zjc-panel').style.display = 'none';
    var c = getCfg();
    document.getElementById('zjc-account').value = c ? c.account : '';
    document.getElementById('zjc-pass').value = c ? c.password : '';
    document.getElementById('zjc-path').value = c ? (c.path || '/折角/ledger.json') : '/折角/ledger.json';
  }

  function showPanel() {
    document.getElementById('zjc-form').style.display = 'none';
    document.getElementById('zjc-panel').style.display = 'block';
    var c = getCfg();
    document.getElementById('zjc-who').textContent = c ? c.account : '';
    updateStatus();
  }

  function openModal(forceForm) {
    buildModal();
    var ov = document.getElementById('zjc-modal');
    ov.style.display = 'flex';
    if (forceForm || !getCfg()) showForm(); else showPanel();
  }

  function closeModal() { var ov = document.getElementById('zjc-modal'); if (ov) ov.style.display = 'none'; }
  function setErr(s) { var e = document.getElementById('zjc-err'); if (e) e.textContent = s || ''; }

  function onSaveClick() {
    var account = document.getElementById('zjc-account').value.trim();
    var password = document.getElementById('zjc-pass').value.trim();
    var path = document.getElementById('zjc-path').value.trim() || '/折角/ledger.json';
    if (!account || !password) { setErr('请填写坚果云账号和应用密码'); return; }
    setCfg({ account: account, password: password, path: path });
    setErr('正在同步…');
    syncNow().then(function () {
      if (getCfg()) showPanel();
      else closeModal();
    });
  }

  function onClearClick() {
    clearCfg();
    showForm();
    toast('已清除坚果云配置（本地数据保留）');
  }

  function friendly(e) {
    var m = (e && e.message) || String(e);
    m = String(m);
    if (/401|Unauthorized|认证失败|账号|密码/i.test(m)) return '账号或应用密码错误（注意：要用「应用密码」，不是登录密码）';
    if (/404|不存在|Not Found/i.test(m)) return '同步文件不存在或路径有误';
    if (/CORS|cross-origin|跨域|Failed to fetch|NetworkError/i.test(m)) return '网络/跨域受限：网页版可能被拦，请用 APP（APK）同步';
    if (/network|网络|timeout|超时/i.test(m)) return '网络异常，请稍后再试';
    return m.length > 60 ? m.slice(0, 60) + '…' : m;
  }

  function updateStatus() {
    var el = document.getElementById('zjc-status');
    if (!el) return;
    if (lastSync) el.textContent = '上次同步：' + new Date(lastSync).toLocaleString();
    else el.textContent = '尚未同步，保存记录后会自动同步';
  }

  /* ---------- 挂载 + 钩子 ---------- */
  function mountButton() {
    var acts = document.querySelector('.hero-acts');
    if (!acts || document.getElementById('zjc-btn')) return;
    var b = document.createElement('button');
    b.id = 'zjc-btn';
    b.className = 'lang';
    b.type = 'button';
    b.textContent = '☁ 同步';
    b.onclick = function () { openModal(false); };
    acts.insertBefore(b, acts.firstChild);
  }

  function hookSaves() {
    function wrap(orig) {
      return function () {
        var r = orig.apply(this, arguments);
        schedulePush();
        return r;
      };
    }
    if (typeof saveLocal === 'function') saveLocal = wrap(saveLocal);
    if (typeof saveLists === 'function') saveLists = wrap(saveLists);
    if (typeof saveGoals === 'function') saveGoals = wrap(saveGoals);
  }

  function start() {
    mountButton();
    hookSaves();
    // 打开 APP 时若已配置，自动从坚果云拉取一次（静默）
    var c = getCfg();
    if (c && c.account && c.password) {
      pullAndMerge().catch(function (e) { console.warn('[坚果云同步] 自动拉取失败', e); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
