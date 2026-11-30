/* Mochitata — client-side social app.
   Vanilla JS, no build step. All data lives in this browser's
   localStorage, namespaced under "mochitata:". No fake seed data:
   the app starts completely empty. */
(function () {
  'use strict';

  var NS = 'mochitata:';
  var KEYS = {
    users: NS + 'users',
    posts: NS + 'posts',
    messages: NS + 'messages',
    session: NS + 'session'
  };

  var state = {
    currentUser: null,
    view: 'feed',
    chatWithId: null,
    peopleQuery: '',
    openComments: {},
    lastSnapshot: ''
  };

  /* ---------- storage helpers ---------- */
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function getUsers() { return load(KEYS.users, []); }
  function getPosts() { return load(KEYS.posts, []); }
  function getMessages() { return load(KEYS.messages, []); }
  function setUsers(v) { save(KEYS.users, v); }
  function setPosts(v) { save(KEYS.posts, v); }
  function setMessages(v) { save(KEYS.messages, v); }

  function uid() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function randomSalt() {
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function hex(buffer) {
    return Array.from(new Uint8Array(buffer)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  /* SHA-256 via crypto.subtle, per-user salt. Never store plaintext passwords. */
  async function hashPassword(password, salt) {
    if (window.crypto && window.crypto.subtle) {
      var data = new TextEncoder().encode(salt + ':' + password);
      var digest = await window.crypto.subtle.digest('SHA-256', data);
      return hex(digest);
    }
    // Fallback only if SubtleCrypto is unavailable (e.g. a non-secure context):
    // a deterministic, non-cryptographic hash — still never stores plaintext.
    var h1 = 0x811c9dc5, h2 = 0x01000193, s = salt + ':' + password;
    for (var i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619);
      h2 = Math.imul(h2 ^ s.charCodeAt(i), 2166136261);
    }
    return 'fallback-' + (h1 >>> 0).toString(16) + '-' + (h2 >>> 0).toString(16);
  }

  /* ---------- small helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    var first = parts[0] ? parts[0][0] : '?';
    var second = parts[1] ? parts[1][0] : '';
    return (first + second).toUpperCase();
  }
  function timeAgo(ts) {
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    var m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
    var d = Math.floor(h / 24); if (d < 7) return d + 'd ago';
    return new Date(ts).toLocaleDateString();
  }
  function showError(el, msg) {
    if (!el) return;
    if (msg) { el.textContent = msg; el.hidden = false; } else { el.hidden = true; el.textContent = ''; }
  }
  function userById(id) {
    var users = getUsers();
    for (var i = 0; i < users.length; i++) if (users[i].id === id) return users[i];
    return null;
  }
  function postCountFor(userId) {
    return getPosts().filter(function (p) { return p.authorId === userId; }).length;
  }

  /* ---------- session ---------- */
  function getSessionUser() {
    var session = load(KEYS.session, null);
    if (!session || !session.userId) return null;
    return userById(session.userId);
  }
  function setSession(userId) {
    if (userId) save(KEYS.session, { userId: userId, startedAt: Date.now() });
    else localStorage.removeItem(KEYS.session);
  }

  /* ---------- navigation ---------- */
  var VIEWS = ['auth', 'feed', 'people', 'chat', 'profile'];
  function showView(name) {
    state.view = name;
    VIEWS.forEach(function (v) { $('view-' + v).hidden = (v !== name); });
    document.querySelectorAll('[data-view]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === name);
    });
    var loggedIn = !!state.currentUser;
    $('topnav').hidden = !loggedIn;
    $('bottomnav').hidden = !loggedIn;
    $('topbar-user').hidden = !loggedIn;
    if (name === 'feed') renderFeed();
    if (name === 'people') renderPeople();
    if (name === 'chat') renderChat();
    if (name === 'profile') renderProfile();
    updateChatBadge();
    window.scrollTo({ top: 0 });
  }
  function applyLoggedInUI() {
    var u = state.currentUser;
    if (!u) { showView('auth'); return; }
    $('topbar-name').textContent = u.displayName;
    $('topbar-avatar').textContent = initials(u.displayName);
    $('composer-avatar').textContent = initials(u.displayName);
    showView(state.view === 'auth' ? 'feed' : state.view);
  }

  /* ---------- auth ---------- */
  function switchAuthTab(which) {
    $('tab-login').classList.toggle('active', which === 'login');
    $('tab-register').classList.toggle('active', which === 'register');
    $('login-form').hidden = which !== 'login';
    $('register-form').hidden = which !== 'register';
    showError($('login-error')); showError($('register-error'));
  }

  async function handleRegister(e) {
    e.preventDefault();
    var name = $('reg-name').value.trim();
    var username = $('reg-username').value.trim().toLowerCase();
    var email = $('reg-email').value.trim().toLowerCase();
    var password = $('reg-password').value;
    if (!name || !username || !email || password.length < 8) {
      showError($('register-error'), 'Please fill in every field — password must be at least 8 characters.');
      return;
    }
    var users = getUsers();
    if (users.some(function (u) { return u.username === username; })) {
      showError($('register-error'), 'That username is already taken. Try another one.');
      return;
    }
    if (users.some(function (u) { return u.email === email; })) {
      showError($('register-error'), 'An account with that email already exists. Try logging in instead.');
      return;
    }
    var salt = randomSalt();
    var hash = await hashPassword(password, salt);
    var user = {
      id: uid(), displayName: name, username: username, email: email,
      salt: salt, passwordHash: hash, bio: '', createdAt: Date.now()
    };
    users.push(user); setUsers(users);
    setSession(user.id);
    state.currentUser = user;
    $('register-form').reset();
    applyLoggedInUI();
  }

  async function handleLogin(e) {
    e.preventDefault();
    var id = $('login-id').value.trim().toLowerCase();
    var password = $('login-password').value;
    var users = getUsers();
    var user = null;
    for (var i = 0; i < users.length; i++) {
      if (users[i].username === id || users[i].email === id) { user = users[i]; break; }
    }
    if (!user) { showError($('login-error'), 'No account found for that username or email.'); return; }
    var hash = await hashPassword(password, user.salt);
    if (hash !== user.passwordHash) { showError($('login-error'), 'Incorrect password. Please try again.'); return; }
    setSession(user.id);
    state.currentUser = user;
    $('login-form').reset();
    applyLoggedInUI();
  }

  function handleLogout() {
    setSession(null);
    state.currentUser = null;
    state.chatWithId = null;
    switchAuthTab('login');
    showView('auth');
  }

  /* ---------- feed ---------- */
  function postCard(post) {
    var author = userById(post.authorId);
    var me = state.currentUser;
    var liked = me && post.likes.indexOf(me.id) !== -1;
    var commentsOpen = !!state.openComments[post.id];
    var commentsHtml = '';
    if (commentsOpen) {
      commentsHtml = '<div class="comments">' +
        (post.comments.length ? post.comments.map(function (c) {
          var ca = userById(c.authorId);
          return '<div class="comment"><strong>' + escapeHtml(ca ? ca.displayName : 'Deleted user') + '</strong> ' +
            '<span class="muted small">' + escapeHtml(timeAgo(c.createdAt)) + '</span>' +
            '<p>' + escapeHtml(c.text) + '</p></div>';
        }).join('') : '<p class="muted small">No comments yet — be the first.</p>') +
        '<form class="comment-form" data-comment-form="' + post.id + '">' +
          '<input type="text" maxlength="500" placeholder="Write a comment…" required aria-label="Write a comment">' +
          '<button class="btn btn-sm" type="submit">Comment</button>' +
        '</form></div>';
    }
    return '<article class="card post">' +
      '<div class="post-head"><span class="avatar">' + escapeHtml(initials(author ? author.displayName : '?')) + '</span>' +
      '<div><strong>' + escapeHtml(author ? author.displayName : 'Deleted user') + '</strong>' +
      '<div class="post-time">@' + escapeHtml(author ? author.username : 'unknown') + ' · ' + escapeHtml(timeAgo(post.createdAt)) + '</div></div></div>' +
      '<p class="post-text">' + escapeHtml(post.text) + '</p>' +
      '<div class="post-actions">' +
        '<button class="action-btn' + (liked ? ' liked' : '') + '" data-like="' + post.id + '" type="button">♥ ' + post.likes.length + ' Like' + (post.likes.length === 1 ? '' : 's') + '</button>' +
        '<button class="action-btn" data-toggle-comments="' + post.id + '" type="button">💬 ' + post.comments.length + ' Comment' + (post.comments.length === 1 ? '' : 's') + '</button>' +
        (me && post.authorId === me.id ? '<button class="action-btn danger" data-delete-post="' + post.id + '" type="button">Delete</button>' : '') +
      '</div>' + commentsHtml + '</article>';
  }

  function renderPostsInto(el, posts) {
    if (!posts.length) {
      el.innerHTML = '<div class="card empty"><span class="empty-mark" aria-hidden="true">🍡</span>' +
        '<strong>No posts yet.</strong><p class="muted">When someone posts, it will show up here.</p></div>';
      return;
    }
    el.innerHTML = posts.map(postCard).join('');
  }

  function renderFeed() {
    var posts = getPosts().slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
    renderPostsInto($('posts-list'), posts);
  }

  function handleCreatePost() {
    var text = $('post-text').value.trim();
    if (!text) { showError($('post-error'), 'Write something first.'); return; }
    var posts = getPosts();
    posts.push({ id: uid(), authorId: state.currentUser.id, text: text, createdAt: Date.now(), likes: [], comments: [] });
    setPosts(posts);
    $('post-text').value = '';
    $('post-count').textContent = '0';
    showError($('post-error'));
    renderFeed();
  }

  /* ---------- people ---------- */
  function renderPeople() {
    var me = state.currentUser;
    var q = state.peopleQuery.trim().toLowerCase();
    var others = getUsers().filter(function (u) { return u.id !== me.id; });
    if (q) {
      others = others.filter(function (u) {
        return u.displayName.toLowerCase().indexOf(q) !== -1 || u.username.toLowerCase().indexOf(q) !== -1;
      });
    }
    var list = $('people-list');
    if (!others.length) {
      list.innerHTML = '<div class="card empty"><span class="empty-mark" aria-hidden="true">👥</span>' +
        '<strong>' + (getUsers().length <= 1 ? 'No one else here yet.' : 'No people match that search.') + '</strong>' +
        '<p class="muted">' + (getUsers().length <= 1 ? 'You are the first person on Mochitata in this browser. When someone else creates an account here, they will appear here.' : 'Try a different name or username.') + '</p></div>';
      return;
    }
    list.innerHTML = others.map(function (u) {
      var n = postCountFor(u.id);
      return '<div class="card person"><span class="avatar">' + escapeHtml(initials(u.displayName)) + '</span>' +
        '<div class="person-info"><strong>' + escapeHtml(u.displayName) + '</strong>' +
        '<div class="muted small">@' + escapeHtml(u.username) + ' · ' + n + ' post' + (n === 1 ? '' : 's') + '</div>' +
        (u.bio ? '<p class="person-bio">' + escapeHtml(u.bio) + '</p>' : '') + '</div>' +
        '<button class="btn" data-message-user="' + u.id + '" type="button">Message</button></div>';
    }).join('');
  }

  /* ---------- chat ---------- */
  function conversations() {
    var me = state.currentUser;
    var msgs = getMessages();
    var byOther = {};
    msgs.forEach(function (m) {
      var otherId = m.fromId === me.id ? m.toId : (m.toId === me.id ? m.fromId : null);
      if (!otherId) return;
      if (!byOther[otherId]) byOther[otherId] = [];
      byOther[otherId].push(m);
    });
    return Object.keys(byOther).map(function (otherId) {
      var list = byOther[otherId].sort(function (a, b) { return a.createdAt - b.createdAt; });
      var unread = list.filter(function (m) { return m.toId === me.id && !m.read; }).length;
      return { otherId: otherId, last: list[list.length - 1], unread: unread };
    }).sort(function (a, b) { return b.last.createdAt - a.last.createdAt; });
  }
  function unreadTotal() {
    return conversations().reduce(function (sum, c) { return sum + c.unread; }, 0);
  }
  function updateChatBadge() {
    var n = state.currentUser ? unreadTotal() : 0;
    ['chat-badge-top', 'chat-badge-bottom'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.hidden = n === 0;
      el.textContent = n > 99 ? '99+' : String(n);
    });
  }

  function openChat(otherId) {
    state.chatWithId = otherId;
    var me = state.currentUser;
    var msgs = getMessages();
    var changed = false;
    msgs.forEach(function (m) {
      if (m.toId === me.id && m.fromId === otherId && !m.read) { m.read = true; changed = true; }
    });
    if (changed) setMessages(msgs);
    renderChat();
    updateChatBadge();
  }

  function renderChat() {
    var convos = conversations();
    var listEl = $('conversations-list');
    if (!convos.length) {
      listEl.innerHTML = '<div class="empty"><span class="empty-mark" aria-hidden="true">💬</span>' +
        '<strong>No conversations yet.</strong><p class="muted">Go to People and tap “Message” to start one.</p></div>';
    } else {
      listEl.innerHTML = convos.map(function (c) {
        var other = userById(c.otherId);
        if (!other) return '';
        var preview = c.last.fromId === state.currentUser.id ? 'You: ' + c.last.text : c.last.text;
        return '<button class="convo' + (state.chatWithId === c.otherId ? ' active' : '') + '" data-open-chat="' + c.otherId + '" type="button">' +
          '<span class="avatar avatar-sm">' + escapeHtml(initials(other.displayName)) + '</span>' +
          '<span class="convo-info"><strong>' + escapeHtml(other.displayName) + '</strong>' +
          '<p class="convo-last">' + escapeHtml(preview) + '</p></span>' +
          (c.unread ? '<span class="badge">' + c.unread + '</span>' : '') + '</button>';
      }).join('');
    }

    var shell = document.querySelector('.chat-shell');
    var other = state.chatWithId ? userById(state.chatWithId) : null;
    if (!other) {
      $('chat-empty').hidden = false;
      $('chat-active').hidden = true;
      if (shell) shell.classList.remove('chat-open');
      return;
    }
    if (shell) shell.classList.add('chat-open');
    $('chat-empty').hidden = true;
    $('chat-active').hidden = false;
    $('chat-avatar').textContent = initials(other.displayName);
    $('chat-with-name').textContent = other.displayName;
    $('chat-with-username').textContent = '@' + other.username;
    var me = state.currentUser;
    var thread = getMessages().filter(function (m) {
      return (m.fromId === me.id && m.toId === other.id) || (m.fromId === other.id && m.toId === me.id);
    }).sort(function (a, b) { return a.createdAt - b.createdAt; });
    var box = $('messages-list');
    if (!thread.length) {
      box.innerHTML = '<div class="empty"><span class="empty-mark" aria-hidden="true">👋</span><strong>Say hello to ' + escapeHtml(other.displayName) + '.</strong><p class="muted">This is the start of your conversation.</p></div>';
    } else {
      box.innerHTML = thread.map(function (m) {
        var mine = m.fromId === me.id;
        return '<div class="message ' + (mine ? 'mine' : 'theirs') + '">' + escapeHtml(m.text) +
          '<span class="message-time">' + escapeHtml(timeAgo(m.createdAt)) + '</span></div>';
      }).join('');
      box.scrollTop = box.scrollHeight;
    }
  }

  function handleSendMessage(e) {
    e.preventDefault();
    if (!state.chatWithId) return;
    var text = $('message-text').value.trim();
    if (!text) return;
    var msgs = getMessages();
    msgs.push({ id: uid(), fromId: state.currentUser.id, toId: state.chatWithId, text: text, createdAt: Date.now(), read: false });
    setMessages(msgs);
    $('message-text').value = '';
    renderChat();
  }

  /* ---------- profile ---------- */
  function renderProfile() {
    var u = state.currentUser;
    $('profile-avatar').textContent = initials(u.displayName);
    $('profile-name').textContent = u.displayName;
    $('profile-username').textContent = '@' + u.username + ' · ' + u.email;
    $('profile-bio').textContent = u.bio || 'No bio yet.';
    $('profile-name-input').value = u.displayName;
    $('profile-bio-input').value = u.bio || '';
    $('profile-meta').textContent = 'Joined ' + new Date(u.createdAt).toLocaleDateString() + ' · ' + postCountFor(u.id) + ' post(s)';
    var mine = getPosts().filter(function (p) { return p.authorId === u.id; })
      .sort(function (a, b) { return b.createdAt - a.createdAt; });
    renderPostsInto($('profile-posts'), mine);
  }

  function handleSaveProfile(e) {
    e.preventDefault();
    var name = $('profile-name-input').value.trim();
    var bio = $('profile-bio-input').value.trim();
    if (!name) return;
    var users = getUsers();
    for (var i = 0; i < users.length; i++) {
      if (users[i].id === state.currentUser.id) {
        users[i].displayName = name; users[i].bio = bio; break;
      }
    }
    setUsers(users);
    state.currentUser.displayName = name;
    state.currentUser.bio = bio;
    $('profile-saved').hidden = false;
    setTimeout(function () { $('profile-saved').hidden = true; }, 2500);
    applyLoggedInUI();
    renderProfile();
  }

  /* ---------- live updates (poll localStorage) ---------- */
  function snapshot() {
    return localStorage.getItem(KEYS.posts) + '|' + localStorage.getItem(KEYS.messages) + '|' + localStorage.getItem(KEYS.users);
  }
  function poll() {
    if (!state.currentUser) return;
    var snap = snapshot();
    if (snap === state.lastSnapshot) return;
    state.lastSnapshot = snap;
    // Refresh the current user's record (e.g. profile edited in another tab).
    var fresh = userById(state.currentUser.id);
    if (fresh) state.currentUser = fresh;
    if (state.view === 'feed') renderFeed();
    else if (state.view === 'people') renderPeople();
    else if (state.view === 'chat') renderChat();
    else if (state.view === 'profile') renderProfile();
    updateChatBadge();
  }

  /* ---------- global click delegation ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    var goto = t.closest('[data-goto]');
    if (goto) { showView(goto.getAttribute('data-goto')); return; }
    var viewBtn = t.closest('[data-view]');
    if (viewBtn) { showView(viewBtn.getAttribute('data-view')); return; }
    var likeBtn = t.closest('[data-like]');
    if (likeBtn) {
      var posts = getPosts();
      for (var i = 0; i < posts.length; i++) {
        if (posts[i].id === likeBtn.getAttribute('data-like')) {
          var idx = posts[i].likes.indexOf(state.currentUser.id);
          if (idx === -1) posts[i].likes.push(state.currentUser.id); else posts[i].likes.splice(idx, 1);
          break;
        }
      }
      setPosts(posts);
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      return;
    }
    var toggleBtn = t.closest('[data-toggle-comments]');
    if (toggleBtn) {
      var pid = toggleBtn.getAttribute('data-toggle-comments');
      state.openComments[pid] = !state.openComments[pid];
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      return;
    }
    var delBtn = t.closest('[data-delete-post]');
    if (delBtn) {
      var delId = delBtn.getAttribute('data-delete-post');
      if (window.confirm('Delete this post?')) {
        setPosts(getPosts().filter(function (p) { return p.id !== delId; }));
        if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      }
      return;
    }
    var msgBtn = t.closest('[data-message-user]');
    if (msgBtn) { openChat(msgBtn.getAttribute('data-message-user')); showView('chat'); return; }
    var convoBtn = t.closest('[data-open-chat]');
    if (convoBtn) { openChat(convoBtn.getAttribute('data-open-chat')); return; }
    if (t.closest('#chat-back')) { state.chatWithId = null; renderChat(); return; }
    if (t.closest('#logo-link')) { e.preventDefault(); if (state.currentUser) showView('feed'); return; }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    var postId = form.getAttribute('data-comment-form');
    if (postId) {
      e.preventDefault();
      var input = form.querySelector('input');
      var text = input.value.trim();
      if (!text) return;
      var posts = getPosts();
      for (var i = 0; i < posts.length; i++) {
        if (posts[i].id === postId) {
          posts[i].comments.push({ id: uid(), authorId: state.currentUser.id, text: text, createdAt: Date.now() });
          break;
        }
      }
      setPosts(posts);
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
    }
  });

  /* ---------- wire up ---------- */
  $('tab-login').addEventListener('click', function () { switchAuthTab('login'); });
  $('tab-register').addEventListener('click', function () { switchAuthTab('register'); });
  $('login-form').addEventListener('submit', handleLogin);
  $('register-form').addEventListener('submit', handleRegister);
  $('logout-btn').addEventListener('click', handleLogout);
  $('post-btn').addEventListener('click', handleCreatePost);
  $('post-text').addEventListener('input', function () { $('post-count').textContent = String($('post-text').value.length); });
  $('post-text').addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleCreatePost();
  });
  $('people-search').addEventListener('input', function () { state.peopleQuery = $('people-search').value; renderPeople(); });
  $('message-form').addEventListener('submit', handleSendMessage);
  $('profile-form').addEventListener('submit', handleSaveProfile);

  window.addEventListener('storage', function (e) {
    if (e.key && e.key.indexOf(NS) === 0) poll();
  });
  setInterval(poll, 3000);

  /* ---------- init ---------- */
  state.currentUser = getSessionUser();
  state.lastSnapshot = snapshot();
  if (state.currentUser) applyLoggedInUI(); else showView('auth');
})();
