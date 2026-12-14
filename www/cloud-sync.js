/* ============================================================
   折角 · 云同步（腾讯云开发 CloudBase）
   —— 邮箱 + 密码登录，跨设备自动同步「清单 / 书影单 / 目标」

   使用前只需填写下面 3 个配置（获取方式见 README.md / 对话里的注册步骤），
   其余无需改动。也可在引入本文件前用 `window.ZJ_CLOUD = {...}` 注入配置。
   SDK 未加载时静默降级，不影响本地正常使用。
   ============================================================ */
var ZJ_CLOUD = window.ZJ_CLOUD || {
  env: 'REPLACE_WITH_ENV_ID',   // ① 环境 ID，形如 zhejiao-1g2h3k4l
  region: 'ap-shanghai',        // ② 地域，一般上海
  accessKey: '',                // ③ Publishable Key（新版控制台「API Key 配置」里生成；旧版可留空）
  collection: 'ledger'          // 云数据库集合名（控制台里建这个集合）
};

(function () {
  'use strict';
  if (typeof cloudbase === 'undefined') {
    console.warn('[折角云同步] CloudBase SDK 未加载，云同步不可用（不影响本地使用）');
    return;
  }

  var app = null;
  var lastSync = 0;
  var pushTimer = 0;
  var busy = false;

  function initApp() {
    if (app) return app;
    var opts = { env: ZJ_CLOUD.env, region: ZJ_CLOUD.region };
    if (ZJ_CLOUD.accessKey) opts.accessKey = ZJ_CLOUD.accessKey;
    app = cloudbase.init(opts);
    return app;
  }

  function auth() { return initApp().auth(); }
  function db() { return initApp().database(); }

  function toast(msg) {
    if (typeof showToast === 'function') { showToast(msg); }
    else { try { console.log(msg); } catch (_) {} }
  }

  /* ---------- 认证：自适应新旧两套 API ---------- */
  async function cloudSignUp(email, password) {
    var a = auth();
    if (typeof a.signUpWithEmailAndPassword === 'function') {
      return a.signUpWithEmailAndPassword(email, password);
    }
    if (typeof a.signUp === 'function') {
      return a.signUp({ email: email, password: password });
    }
    throw new Error('当前 SDK 不支持邮箱注册');
  }

  async function cloudSignIn(email, password) {
    var a = auth();
    if (typeof a.signInWithEmailAndPassword === 'function') {
      return a.signInWithEmailAndPassword(email, password);
    }
    if (typeof a.signInWithPassword === 'function') {
      return a.signInWithPassword({ email: email, password: password });
    }
    throw new Error('当前 SDK 不支持邮箱登录');
  }

  async function cloudUid() {
    try {
      var a = auth();
      if (typeof a.getLoginState === 'function') {
        var s = await a.getLoginState();
        var u = s && s.user;
        return u && (u.uid || u._id || u.id) || null;
      }
      if (typeof a.getSession === 'function') {
        var r = await a.getSession();
        var d = r && (r.data || r);
        var su = d && d.session && d.session.user;
        return su && (su.id || su.uid) || null;
      }
    } catch (e) { /* 未登录或已过期 */ }
    return null;
  }

  async function cloudEmail() {
    try {
      var a = auth();
      if (typeof a.getLoginState === 'function') {
        var s = await a.getLoginState();
        var u = s && s.user;
        return (u && (u.email || u.emailAddress)) || '';
      }
      if (typeof a.getSession === 'function') {
        var r = await a.getSession();
        var d = r && (r.data || r);
        var su = d && d.session && d.session.user;
        return (su && (su.email || '')) || '';
      }
    } catch (e) { /* ignore */ }
    return '';
  }

  async function cloudSignOut() {
    var a = auth();
    if (typeof a.signOut === 'function') return a.signOut();
    return null;
  }

  /* ---------- 云数据读写 ---------- */
  async function pullNow() {
    var uid = await cloudUid();
    if (!uid) return null;
    var res = await db().collection(ZJ_CLOUD.collection).doc(uid).get();
    var d = res && res.data;
    if (Array.isArray(d)) d = d[0];
    return d || null;
  }

  async function pushNow() {
    var uid = await cloudUid();
    if (!uid || busy) return;
    busy = true;
    try {
      var payload = {
        items: (typeof items !== 'undefined' && Array.isArray(items)) ? items : [],
        lists: (typeof userLists !== 'undefined' && Array.isArray(userLists)) ? userLists : [],
        goals: (typeof goals !== 'undefined' && goals && typeof goals === 'object') ? goals : {},
        updatedAt: Date.now()
      };
      await db().collection(ZJ_CLOUD.collection).doc(uid).set(payload);
      lastSync = Date.now();
      updateStatus();
    } catch (e) {
      console.warn('[折角云同步] 推送失败', e);
    } finally {
      busy = false;
    }
  }

  function schedulePush() {
    if (!app) return;
    cloudUid().then(function (uid) {
      if (!uid) return;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(pushNow, 800);
    }).catch(function () {});
  }

  /* ---------- 登录后的首次对齐 ---------- */
  async function doLogin() {
    var uid = await cloudUid();
    if (!uid) return;
    try {
      var remote = await pullNow();
      var localN = (typeof items !== 'undefined' && Array.isArray(items)) ? items.length : 0;

      if (remote && Array.isArray(remote.items) && remote.items.length) {
        // 云端有数据：先备份本地，再用云端覆盖
        try {
          localStorage.setItem('shuyingyin-cloud-prev', JSON.stringify({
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
        toast('已从云端同步 ' + remote.items.length + ' 条记录');
      } else if (localN > 0) {
        // 云端空、本地有数据：推本地到云端
        await pushNow();
        toast('已把本地 ' + localN + ' 条记录上传到云端');
      } else {
        toast('已登录，数据将在保存时自动同步');
      }
      lastSync = Date.now();
      updateStatus();
    } catch (e) {
      console.warn('[折角云同步] 同步失败', e);
      toast('已登录，但同步失败：' + friendly(e) + '（可能集合未建或权限未开）');
    }
  }

  /* ---------- UI ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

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
      '<div class="dlgb" style="width:min(360px,100%);max-height:86vh;overflow:auto;border-radius:18px;border:1px solid var(--gl-bdr,var(--line));background:var(--card);padding:18px 18px 16px;">' +
      '<h3 style="margin:0 0 14px;font-size:1.05rem;font-weight:700;">☁ 云同步 · 登录</h3>' +
      '<p class="cap" style="margin:0 0 12px;font-size:.8rem;color:var(--mut);">登录后，记录会自动同步到云端，换设备登录同一邮箱即可取回。</p>' +
      '<div id="zjc-form">' +
      '  <label style="margin-bottom:10px;">邮箱<input id="zjc-email" type="email" autocomplete="email" placeholder="you@example.com" style="margin-top:4px;"></label>' +
      '  <label style="margin-bottom:6px;">密码<input id="zjc-pass" type="password" autocomplete="current-password" placeholder="至少 6 位" style="margin-top:4px;"></label>' +
      '  <p id="zjc-err" style="margin:4px 0 8px;font-size:.8rem;color:#FF3B30;min-height:1.2em;"></p>' +
      '  <div style="display:flex;gap:8px;">' +
      '    <button id="zjc-login" class="btn main" type="button" style="flex:1;">登录</button>' +
      '    <button id="zjc-signup" class="btn" type="button">注册</button>' +
      '  </div>' +
      '  <p style="margin:10px 0 0;font-size:.72rem;color:var(--mut);text-align:center;">首次使用请点「注册」，再自动登录</p>' +
      '</div>' +
      '<div id="zjc-panel" style="display:none;">' +
      '  <p style="margin:0 0 6px;font-size:.9rem;">已登录：<b id="zjc-who"></b></p>' +
      '  <p style="margin:0 0 12px;font-size:.78rem;color:var(--mut);" id="zjc-status"></p>' +
      '  <div style="display:flex;gap:8px;">' +
      '    <button id="zjc-syncnow" class="btn" type="button" style="flex:1;">立即同步</button>' +
      '    <button id="zjc-logout" class="btn danger" type="button">退出</button>' +
      '  </div>' +
      '</div>' +
      '<button id="zjc-close" type="button" style="margin:12px auto 0;display:block;border:0;background:none;color:var(--mut);font-size:.82rem;cursor:pointer;">关闭</button>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
    document.getElementById('zjc-close').onclick = closeModal;
    document.getElementById('zjc-login').onclick = onLoginClick;
    document.getElementById('zjc-signup').onclick = onSignupClick;
    document.getElementById('zjc-logout').onclick = onLogoutClick;
    document.getElementById('zjc-syncnow').onclick = function () {
      pushNow().then(function () { toast('已同步'); updateStatus(); });
    };
    var pwd = document.getElementById('zjc-pass');
    var eml = document.getElementById('zjc-email');
    [eml, pwd].forEach(function (i) {
      i.addEventListener('keydown', function (e) { if (e.key === 'Enter') onLoginClick(); });
    });
  }

  function configured() {
    return !!ZJ_CLOUD.env && String(ZJ_CLOUD.env).trim() !== '' && String(ZJ_CLOUD.env).indexOf('REPLACE_WITH') !== 0;
  }

  function openModal() {
    if (!configured()) {
      toast('尚未配置云同步：请先在 cloud-sync.js 里填写 ZJ_CLOUD.env（环境 ID）');
      return;
    }
    buildModal();
    var ov = document.getElementById('zjc-modal');
    ov.style.display = 'flex';
    cloudUid().then(function (uid) {
      if (uid) {
        document.getElementById('zjc-form').style.display = 'none';
        document.getElementById('zjc-panel').style.display = 'block';
        cloudEmail().then(function (em) { document.getElementById('zjc-who').textContent = em || '（已登录）'; });
        updateStatus();
      } else {
        document.getElementById('zjc-form').style.display = 'block';
        document.getElementById('zjc-panel').style.display = 'none';
        setTimeout(function () { document.getElementById('zjc-email').focus(); }, 60);
      }
    });
  }

  function closeModal() {
    var ov = document.getElementById('zjc-modal');
    if (ov) ov.style.display = 'none';
  }

  function setErr(s) { var e = document.getElementById('zjc-err'); if (e) e.textContent = s || ''; }

  function onLoginClick() {
    var em = document.getElementById('zjc-email').value.trim();
    var pw = document.getElementById('zjc-pass').value;
    if (!em || !pw) { setErr('请填写邮箱和密码'); return; }
    setErr('登录中…');
    cloudSignIn(em, pw).then(function () {
      setErr('');
      doLogin().then(function () { closeModal(); });
    }).catch(function (e) {
      setErr(friendly(e));
    });
  }

  function onSignupClick() {
    var em = document.getElementById('zjc-email').value.trim();
    var pw = document.getElementById('zjc-pass').value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { setErr('邮箱格式不正确'); return; }
    if (pw.length < 6) { setErr('密码至少 6 位'); return; }
    setErr('注册中…');
    cloudSignUp(em, pw).then(function () {
      // 注册成功后多数 SDK 已自动登录；否则再登录一次
      return cloudUid().then(function (uid) {
        if (uid) return null;
        return cloudSignIn(em, pw);
      });
    }).then(function () {
      setErr('');
      doLogin().then(function () { closeModal(); });
    }).catch(function (e) {
      setErr(friendly(e));
    });
  }

  function onLogoutClick() {
    cloudSignOut().then(function () {
      try { localStorage.removeItem('shuyingyin-cloud-prev'); } catch (_) {}
      toast('已退出登录（本地数据保留）');
      closeModal();
      updateStatus();
    }).catch(function (e) { setErr(friendly(e)); });
  }

  function friendly(e) {
    var m = (e && (e.message || e.error_description)) || String(e);
    m = String(m);
    if (/password|密码|invalid.*credential|Invalid login/i.test(m)) return '邮箱或密码错误';
    if (/already.*exist|已存在|registered|User already/i.test(m)) return '该邮箱已注册，请直接登录';
    if (/not.*exist|不存在|not found|用户不存在/i.test(m)) return '该邮箱未注册，请先注册';
    if (/confirm|verify|验证|确认|unconfirmed|not confirmed/i.test(m)) return '请先查收验证邮件并完成验证，再回来登录';
    if (/network|网络|timeout|超时/i.test(m)) return '网络异常，请稍后再试';
    return m.length > 60 ? m.slice(0, 60) + '…' : m;
  }

  function updateStatus() {
    var el = document.getElementById('zjc-status');
    if (!el) return;
    if (lastSync) {
      el.textContent = '上次同步：' + new Date(lastSync).toLocaleString();
    } else {
      el.textContent = '尚未同步，保存记录后会自动同步';
    }
  }

  /* ---------- 挂载入口按钮 + 钩子 ---------- */
  function mountButton() {
    var acts = document.querySelector('.hero-acts');
    if (!acts) return;
    if (document.getElementById('zjc-btn')) return;
    var b = document.createElement('button');
    b.id = 'zjc-btn';
    b.className = 'lang';
    b.type = 'button';
    b.textContent = '☁ 同步';
    b.onclick = openModal;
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
    // 页面加载后若已有登录态，自动拉取云端（静默）
    cloudUid().then(function (uid) {
      if (!uid) return;
      doLogin();
    }).catch(function () {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
