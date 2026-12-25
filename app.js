/* 今日待办 — 账号认证 + 云端数据库 CRUD + 多端同步 */
(function () {
  'use strict';

  const cfg = window.CLOUD_PUBLIC_CONFIG || {};
  const cloudReady = Boolean(cfg.ready && cfg.endpoint && cfg.publishableKey && window.WorkBuddyCloud);
  const cloud = cloudReady
    ? WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey
      })
    : null;

  const TABLE = 'todos';
  const SYNC_INTERVAL_MS = 15000;

  // DOM 引用
  const $ = (id) => document.getElementById(id);
  const splashView = $('splash-view');
  const loginView = $('login-view');
  const appView = $('app-view');
  const toastEl = $('toast');

  // 状态
  let currentUser = null;
  let todos = [];
  let activeFilter = 'all';
  let toastTimer = null;
  let syncTimer = null;
  let isFetching = false;
  let deferredInstallPrompt = null;

  // OTP 待验证凭证（保存在闭包中，不随 DOM 变化丢失）
  let pendingPhoneOtp = null;
  let pendingEmailOtp = null;
  const countdowns = { phone: 0, email: 0 };

  /* ---------------- 工具函数 ---------------- */
  function showToast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  function maskEmail(email) {
    if (!email || !email.includes('@')) return email || '';
    const parts = email.split('@');
    const name = parts[0];
    const head = name.slice(0, Math.min(2, name.length));
    return head + '***@' + parts.slice(1).join('@');
  }

  function maskPhone(phone) {
    const clean = String(phone || '').replace(/\s+/g, '');
    const digits = clean.replace(/^\+86/, '');
    if (digits.length >= 11) return digits.slice(0, 3) + '****' + digits.slice(-4);
    return clean;
  }

  function displayIdentity(user) {
    if (!user) return '';
    if (user.name) return user.name;
    const phone = user.phoneNumber || user.phone;
    if (phone) return maskPhone(phone);
    if (user.email) return maskEmail(user.email);
    return '已登录用户';
  }

  function setSyncState(state, label) {
    const dot = $('sync-dot');
    dot.classList.remove('syncing', 'offline');
    if (state === 'syncing') dot.classList.add('syncing');
    if (state === 'offline') dot.classList.add('offline');
    $('sync-label').textContent = label;
  }

  function formatToday() {
    const now = new Date();
    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    return (now.getMonth() + 1) + '月' + now.getDate() + '日 · ' + weekdays[now.getDay()];
  }

  /* ---------------- 视图切换 ---------------- */
  function showSplash() {
    splashView.classList.remove('hidden');
    loginView.classList.add('hidden');
    appView.classList.add('hidden');
  }

  function showLogin(message) {
    currentUser = null;
    todos = [];
    stopAutoSync();
    splashView.classList.add('hidden');
    appView.classList.add('hidden');
    loginView.classList.remove('hidden');
    const loginErr = $('login-error');
    loginErr.textContent = message || (!cloudReady ? '云端服务正在准备中，请稍后刷新重试。' : '');
  }

  function enterApp(user) {
    currentUser = user;
    pendingPhoneOtp = null;
    pendingEmailOtp = null;
    $('phone-code').value = '';
    $('email-code').value = '';
    $('login-error').textContent = '';

    const label = displayIdentity(user);
    $('user-identity').textContent = label;
    $('user-menu-btn').textContent = label.slice(0, 1).toUpperCase() || '我';
    $('today-date').textContent = formatToday();

    splashView.classList.add('hidden');
    loginView.classList.add('hidden');
    appView.classList.remove('hidden');

    loadTodos();
    startAutoSync();
  }

  /* ---------------- 倒计时（仅作用于发送按钮） ---------------- */
  function startCountdown(kind, seconds) {
    countdowns[kind] = seconds;
    updateSendBtn(kind);
    const timer = setInterval(() => {
      countdowns[kind] -= 1;
      if (countdowns[kind] <= 0) {
        clearInterval(timer);
        countdowns[kind] = 0;
      }
      updateSendBtn(kind);
    }, 1000);
  }

  function updateSendBtn(kind) {
    const btn = $(kind + '-send-btn');
    if (!btn) return;
    if (countdowns[kind] > 0) {
      btn.disabled = true;
      btn.textContent = countdowns[kind] + 's 后重发';
    } else {
      btn.disabled = false;
      btn.textContent = '获取验证码';
    }
  }

  /* ---------------- 认证逻辑 ---------------- */
  async function sendPhoneCode() {
    $('login-error').textContent = '';
    const phone = $('phone-input').value.trim();
    if (!/^1\d{10}$/.test(phone)) {
      $('phone-error').textContent = '请输入正确的 11 位手机号';
      return;
    }
    if (!cloud) {
      showToast('云端服务尚未就绪，请稍后重试');
      return;
    }
    const btn = $('phone-send-btn');
    btn.disabled = true;
    btn.textContent = '发送中…';
    const sent = await cloud.auth.sendOtp({ phone });
    btn.textContent = '获取验证码';
    btn.disabled = false;

    if (sent.error) {
      $('phone-error').textContent = sent.error.message || '验证码发送失败，请稍后再试';
      return;
    }
    $('phone-error').textContent = '';
    pendingPhoneOtp = {
      phone: phone,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser
    };
    startCountdown('phone', 60);
    showToast('验证码已发送');
  }

  async function submitPhoneLogin(e) {
    e.preventDefault();
    $('login-error').textContent = '';
    const phone = $('phone-input').value.trim();
    const token = $('phone-code').value.trim();
    const pending = pendingPhoneOtp;

    if (!/^1\d{10}$/.test(phone)) {
      $('phone-error').textContent = '请输入正确的 11 位手机号';
      return;
    }
    if (!pending || pending.phone !== phone) {
      $('login-error').textContent = '请先点击「获取验证码」获取当前手机号的验证码';
      return;
    }
    if (!token) {
      $('login-error').textContent = '请输入收到的验证码';
      return;
    }
    if (!cloud) {
      showToast('云端服务尚未就绪，请稍后重试');
      return;
    }

    const submitBtn = $('phone-submit-btn');
    submitBtn.disabled = true;
    submitBtn.textContent = '登录中…';
    const completed = await cloud.auth.verifyOtp({
      phone: pending.phone,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token: token
    });
    submitBtn.disabled = false;
    submitBtn.textContent = '登录 / 注册';

    if (completed.error) {
      // 验证码错误不清空 challenge，可直接修改验证码重试，不重新发码
      $('login-error').textContent = completed.error.message || '验证码不正确，请重新输入';
      return;
    }
    if (completed.data && completed.data.user) {
      enterApp(completed.data.user);
    }
  }

  async function sendEmailCode() {
    $('login-error').textContent = '';
    $('email-error').textContent = '';
    const email = $('email-input').value.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $('email-error').textContent = '请输入正确的邮箱地址';
      return;
    }
    if (!cloud) {
      showToast('云端服务尚未就绪，请稍后重试');
      return;
    }
    const btn = $('email-send-btn');
    btn.disabled = true;
    btn.textContent = '发送中…';
    const sent = await cloud.auth.sendOtp({ email });
    btn.textContent = '获取验证码';
    btn.disabled = false;

    if (sent.error) {
      $('email-error').textContent = sent.error.message || '验证码发送失败，请稍后再试';
      return;
    }
    pendingEmailOtp = {
      email: email,
      verificationId: sent.data.verificationId,
      isExistingUser: sent.data.isExistingUser
    };
    startCountdown('email', 60);
    showToast('验证码已发送至邮箱');
  }

  async function submitEmailLogin(e) {
    e.preventDefault();
    $('login-error').textContent = '';
    const email = $('email-input').value.trim();
    const token = $('email-code').value.trim();
    const pending = pendingEmailOtp;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $('email-error').textContent = '请输入正确的邮箱地址';
      return;
    }
    if (!pending || pending.email !== email) {
      $('login-error').textContent = '请先点击「获取验证码」获取当前邮箱的验证码';
      return;
    }
    if (!token) {
      $('login-error').textContent = '请输入邮箱验证码';
      return;
    }
    if (!cloud) {
      showToast('云端服务尚未就绪，请稍后重试');
      return;
    }

    const submitBtn = $('email-submit-btn');
    submitBtn.disabled = true;
    submitBtn.textContent = '登录中…';
    const completed = await cloud.auth.verifyOtp({
      email: pending.email,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token: token
    });
    submitBtn.disabled = false;
    submitBtn.textContent = '登录 / 注册';

    if (completed.error) {
      $('login-error').textContent = completed.error.message || '验证码不正确，请重新输入';
      return;
    }
    if (completed.data && completed.data.user) {
      enterApp(completed.data.user);
    }
  }

  async function signInWithWechat() {
    $('login-error').textContent = '';
    if (!cloud) {
      showToast('云端服务尚未就绪，请稍后重试');
      return;
    }
    const btn = $('wechat-login-btn');
    btn.disabled = true;
    const back = new URL(location.href);
    back.pathname = '/';
    for (const key of ['code', 'state', 'provider']) back.searchParams.delete(key);
    const { data, error } = await cloud.auth.signInWithOAuth({
      provider: 'wechat',
      redirectTo: back.toString()
    });
    if (error) {
      btn.disabled = false;
      $('login-error').textContent = error.message || '微信登录暂时不可用';
      return;
    }
    location.assign(data.url);
  }

  async function signOut() {
    $('user-menu').classList.add('hidden');
    if (cloud) await cloud.auth.signOut();
    showLogin('');
  }

  /* ---------------- OAuth 回调分发（先于路由守卫执行） ---------------- */
  async function restoreAuth() {
    if (!cloud) {
      showLogin('云端服务尚未连接（等待资源恢复后自动开通），请稍后刷新。');
      return;
    }

    const url = new URL(location.href);
    if (!url.searchParams.has('code') && !url.searchParams.has('error')) {
      const { data: session, error } = await cloud.auth.getSession();
      if (session && session.user && !error) {
        enterApp(session.user);
      } else {
        showLogin('');
      }
      return;
    }

    const provider = url.searchParams.get('provider');
    if (provider !== 'workbuddy' && provider !== 'wechat') {
      // 未指明 provider 时优先按 wechat 处理；若错误参数也直接展示
      if (url.searchParams.has('error') && !url.searchParams.has('code')) {
        for (const key of ['code', 'state', 'provider', 'error']) url.searchParams.delete(key);
        history.replaceState(null, '', url.pathname + url.search + url.hash);
        showLogin('授权登录已取消或失败，请重新登录。');
        return;
      }
      showLogin('授权回调缺少有效的登录方式，请重新登录。');
      return;
    }

    const handleCallback = provider === 'workbuddy'
      ? cloud.auth.handleWorkBuddyCallback
      : cloud.auth.handleWechatWebCallback;

    if (typeof handleCallback !== 'function') {
      showLogin('当前登录组件版本不支持该方式，请联系管理员。');
      return;
    }

    const { data: session, error } = await handleCallback.call(cloud.auth);
    if (!error && session && session.user) {
      for (const key of ['code', 'state', 'provider']) url.searchParams.delete(key);
      history.replaceState(null, '', url.pathname + url.search + url.hash);
      enterApp(session.user);
    } else if (error) {
      showLogin(error.message || '授权登录失败，请重试。');
    } else {
      const { data: existing } = await cloud.auth.getSession();
      if (existing && existing.user) enterApp(existing.user);
      else showLogin('');
    }
  }

  /* ---------------- 待办数据 CRUD ---------------- */
  async function ensureSignedIn() {
    if (!cloud) return null;
    const { data: session, error } = await cloud.auth.getSession();
    if (error || !session) {
      showLogin('登录状态已过期，请重新登录。');
      return null;
    }
    return session;
  }

  async function loadTodos(options) {
    const silent = options && options.silent;
    if (!cloud || !currentUser || isFetching) return;
    if (document.visibilityState === 'hidden') return;

    isFetching = true;
    if (!silent) setSyncState('syncing', '同步中…');

    const session = await ensureSignedIn();
    if (!session) {
      isFetching = false;
      return;
    }

    const { data, error } = await cloud.database
      .from(TABLE)
      .select('id, title, completed, created_at')
      .order('created_at', { ascending: false })
      .limit(500);

    isFetching = false;
    if (error) {
      setSyncState('offline', '同步失败');
      if (!silent) showToast(error.message ? '同步失败：' + error.message : '网络异常，同步失败');
      return;
    }

    todos = Array.isArray(data) ? data : [];
    setSyncState('ok', '已同步');
    renderTodos();
  }

  function startAutoSync() {
    stopAutoSync();
    syncTimer = setInterval(() => loadTodos({ silent: true }), SYNC_INTERVAL_MS);
  }

  function stopAutoSync() {
    if (syncTimer) {
      clearInterval(syncTimer);
      syncTimer = null;
    }
  }

  async function addTodo(e) {
    e.preventDefault();
    const input = $('todo-input');
    const raw = input.value;
    const title = raw.trim();
    $('input-error').textContent = '';

    // 空白任务不添加
    if (!title) {
      input.value = '';
      $('input-error').textContent = '任务内容不能为空';
      return;
    }

    if (!cloud || !currentUser) {
      showToast('请先登录后再添加');
      return;
    }
    const session = await ensureSignedIn();
    if (!session) return;

    const btn = $('add-btn');
    btn.disabled = true;

    const tempId = -Date.now();
    const optimistic = { id: tempId, title: title, completed: false, _pending: true };
    todos.unshift(optimistic);
    input.value = '';
    renderTodos();

    const { data, error } = await cloud.database
      .from(TABLE)
      .insert({ title: title, completed: false })
      .select();

    btn.disabled = false;

    if (error || !Array.isArray(data) || data.length === 0) {
      todos = todos.filter((t) => t.id !== tempId);
      renderTodos();
      input.value = title;
      showToast(error && error.message ? error.message : '添加失败，请检查网络后重试');
      return;
    }

    todos = todos.map((t) => (t.id === tempId ? data[0] : t));
    setSyncState('ok', '已同步');
    renderTodos();
    input.focus();
  }

  async function toggleTodo(id) {
    const target = todos.find((t) => t.id === id);
    if (!target || target._pending) return;
    const prevCompleted = target.completed;
    const nextCompleted = !prevCompleted;

    target.completed = nextCompleted;
    renderTodos();

    const session = await ensureSignedIn();
    if (!session) {
      target.completed = prevCompleted;
      renderTodos();
      return;
    }

    const { data, error } = await cloud.database
      .from(TABLE)
      .update({ completed: nextCompleted, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select();

    if (error || !Array.isArray(data) || data.length === 0) {
      target.completed = prevCompleted;
      renderTodos();
      showToast(error && error.message ? error.message : '操作未生效，已恢复原状态');
      return;
    }
    target._pending = false;
    setSyncState('ok', '已同步');
  }

  async function deleteTodo(id) {
    const index = todos.findIndex((t) => t.id === id);
    if (index === -1 || todos[index]._pending) return;
    const backup = todos[index];
    todos.splice(index, 1);
    renderTodos();

    const session = await ensureSignedIn();
    if (!session) {
      todos.splice(index, 0, backup);
      renderTodos();
      return;
    }

    const { data, error } = await cloud.database
      .from(TABLE)
      .delete()
      .eq('id', id)
      .select();

    const removed = Array.isArray(data) ? data : [];
    if (error || removed.length === 0) {
      todos.splice(Math.min(index, todos.length), 0, backup);
      renderTodos();
      showToast(error && error.message ? error.message : '删除失败，请重试');
      return;
    }
    setSyncState('ok', '已同步');
  }

  /* ---------------- 渲染 ---------------- */
  function renderTodos() {
    const total = todos.length;
    const activeCount = todos.filter((t) => !t.completed).length;
    const completedCount = total - activeCount;

    $('remaining-count').textContent = activeCount;
    $('count-all').textContent = total;
    $('count-active').textContent = activeCount;
    $('count-completed').textContent = completedCount;

    const ratio = total > 0 ? completedCount / total : 0;
    const percent = Math.round(ratio * 100);
    $('progress-percent').textContent = percent + '%';
    $('progress-bar').style.width = percent + '%';
    $('ring-fg').style.strokeDashoffset = String(113.1 * (1 - ratio));

    if (total === 0) {
      $('summary-hint').textContent = '添加一件今天想完成的事吧';
    } else if (activeCount === 0) {
      $('summary-hint').textContent = '太棒了，今日待办全部完成！';
    } else {
      $('summary-hint').textContent = '已完成 ' + completedCount + ' / ' + total + '，继续加油';
    }

    document.title = activeCount > 0 ? '(' + activeCount + ') 今日待办' : '今日待办';

    document.querySelectorAll('.filter-btn').forEach((btn) => {
      const isActive = btn.dataset.filter === activeFilter;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    let visible = todos;
    if (activeFilter === 'active') visible = todos.filter((t) => !t.completed);
    if (activeFilter === 'completed') visible = todos.filter((t) => t.completed);

    const listEl = $('todo-list');
    listEl.innerHTML = '';

    visible.forEach((todo) => {
      const li = document.createElement('li');
      li.className = 'todo-item' + (todo.completed ? ' completed' : '') + (todo._pending ? ' syncing-item' : '');

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'check-btn' + (todo.completed ? ' checked' : '');
      checkBtn.setAttribute('aria-label', todo.completed ? '标记为未完成' : '标记为已完成');
      checkBtn.setAttribute('aria-pressed', String(todo.completed));
      checkBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
      checkBtn.addEventListener('click', () => toggleTodo(todo.id));

      const span = document.createElement('span');
      span.className = 'todo-text';
      span.textContent = todo.title;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-btn';
      delBtn.setAttribute('aria-label', '删除任务');
      delBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>';
      delBtn.addEventListener('click', () => deleteTodo(todo.id));

      li.appendChild(checkBtn);
      li.appendChild(span);
      li.appendChild(delBtn);
      listEl.appendChild(li);
    });

    const emptyEl = $('empty-state');
    if (visible.length === 0) {
      emptyEl.classList.remove('hidden');
      if (total === 0) {
        $('empty-title').textContent = '今天还没有待办事项';
        $('empty-desc').textContent = '在上方输入任务，开启清爽的一天';
      } else if (activeFilter === 'completed') {
        $('empty-title').textContent = '还没有已完成的任务';
        $('empty-desc').textContent = '完成一项任务后点击左侧圆圈勾选吧';
      } else {
        $('empty-title').textContent = '所有任务都完成啦';
        $('empty-desc').textContent = '享受轻松自在的剩余时光';
      }
    } else {
      emptyEl.classList.add('hidden');
    }
  }

  /* ---------------- 事件绑定 ---------------- */
  function bindEvents() {
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.auth-tab').forEach((t) => {
          t.classList.toggle('active', t === tab);
          t.setAttribute('aria-selected', String(t === tab));
        });
        const isPhone = tab.dataset.authTab === 'phone';
        $('phone-form').classList.toggle('hidden', !isPhone);
        $('email-form').classList.toggle('hidden', isPhone);
        $('login-error').textContent = '';
      });
    });

    $('phone-input').addEventListener('input', () => { $('phone-error').textContent = ''; });
    $('phone-code').addEventListener('input', () => { $('login-error').textContent = ''; });
    $('email-input').addEventListener('input', () => { $('email-error').textContent = ''; });

    $('phone-send-btn').addEventListener('click', sendPhoneCode);
    $('email-send-btn').addEventListener('click', sendEmailCode);
    $('phone-form').addEventListener('submit', submitPhoneLogin);
    $('email-form').addEventListener('submit', submitEmailLogin);
    $('wechat-login-btn').addEventListener('click', signInWithWechat);

    $('add-form').addEventListener('submit', addTodo);
    $('todo-input').addEventListener('input', () => { $('input-error').textContent = ''; });
    $('sync-btn').addEventListener('click', () => loadTodos());

    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.filter;
        renderTodos();
      });
    });

    $('user-menu-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = $('user-menu');
      menu.classList.toggle('hidden');
      $('user-menu-btn').setAttribute('aria-expanded', String(!menu.classList.contains('hidden')));
    });
    document.addEventListener('click', () => $('user-menu').classList.add('hidden'));
    $('logout-btn').addEventListener('click', signOut);

    $('install-btn').addEventListener('click', async () => {
      $('user-menu').classList.add('hidden');
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
      } else if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
        showToast('点击 Safari 底部分享按钮 →「添加到主屏幕」即可安装');
      } else {
        showToast('浏览器菜单中选择「安装应用 / 添加到桌面」即可');
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && currentUser) loadTodos({ silent: true });
    });
    window.addEventListener('focus', () => {
      if (currentUser) loadTodos({ silent: true });
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      $('install-btn').classList.remove('hidden');
    });

    cloud && cloud.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') showLogin('');
      else if (event === 'TOKEN_REFRESHED' && session && session.user) currentUser = session.user;
    });

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  bindEvents();
  restoreAuth();
})();
