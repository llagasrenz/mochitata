/* Mochitata — client-side social app, Facebook / Instagram style.
   Vanilla JS, no build step, no external dependencies. All data lives in
   this browser's localStorage, namespaced under "mochitata:". No fake seed
   data: the app starts completely empty. */
(function () {
  'use strict';

  var NS = 'mochitata:';
  var KEYS = {
    users: NS + 'users',
    posts: NS + 'posts',
    messages: NS + 'messages',
    session: NS + 'session',
    stories: NS + 'stories',
    follows: NS + 'follows',
    saved: NS + 'saved',
    notifications: NS + 'notifications',
    typing: NS + 'typing'
  };
  var REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡'];
  var REACTION_NAMES = { '👍': 'Like', '❤️': 'Love', '😂': 'Haha', '😮': 'Wow', '😢': 'Sad', '😡': 'Angry' };
  var DAY = 24 * 60 * 60 * 1000;

  var state = {
    currentUser: null,
    view: 'feed',
    chatWithId: null,
    peopleQuery: '',
    exploreQuery: '',
    openComments: {},
    replyTo: {},
    lastSnapshot: '',
    feedFilter: 'all',
    profileUserId: null,
    profileTab: 'posts',
    profileView: 'grid',
    followListKind: null,
    pendingPostImage: null,
    pendingCreateImage: null,
    pickerTarget: null,
    storyIndex: 0,
    storyList: [],
    highlightPostId: null,
    typingAt: 0
  };

  /* ---------- storage helpers ---------- */
  function load(key, fallback) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  function getUsers() { return load(KEYS.users, []); }
  function getPosts() { return load(KEYS.posts, []); }
  function getMessages() { return load(KEYS.messages, []); }
  function getStories() { return load(KEYS.stories, []); }
  function getFollows() { return load(KEYS.follows, []); }
  function getSaved() { return load(KEYS.saved, []); }
  function getNotifications() { return load(KEYS.notifications, []); }
  function setUsers(v) { save(KEYS.users, v); }
  function setPosts(v) { save(KEYS.posts, v); }
  function setMessages(v) { save(KEYS.messages, v); }
  function setStories(v) { save(KEYS.stories, v); }
  function setFollows(v) { save(KEYS.follows, v); }
  function setSaved(v) { save(KEYS.saved, v); }
  function setNotifications(v) { save(KEYS.notifications, v); }

  function uid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10); }
  function randomSalt() {
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function hex(buffer) { return Array.from(new Uint8Array(buffer)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
  async function hashPassword(password, salt) {
    if (window.crypto && window.crypto.subtle) {
      var data = new TextEncoder().encode(salt + ':' + password);
      return hex(await window.crypto.subtle.digest('SHA-256', data));
    }
    var h1 = 0x811c9dc5, h2 = 0x01000193, s = salt + ':' + password;
    for (var i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = Math.imul(h2 ^ s.charCodeAt(i), 2166136261); }
    return 'fallback-' + (h1 >>> 0).toString(16) + '-' + (h2 >>> 0).toString(16);
  }

  /* ---------- small helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    return ((parts[0] ? parts[0][0] : '?') + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function timeAgo(ts) {
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    var m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
    var h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
    var d = Math.floor(h / 24); if (d < 7) return d + 'd ago';
    return new Date(ts).toLocaleDateString();
  }
  function showError(el, msg) { if (!el) return; if (msg) { el.textContent = msg; el.hidden = false; } else { el.hidden = true; el.textContent = ''; } }
  function toast(msg) {
    var el = $('toast'); if (!el) return;
    el.textContent = msg; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.hidden = true; }, 2600);
  }
  function userById(id) { var u = getUsers(); for (var i = 0; i < u.length; i++) if (u[i].id === id) return u[i]; return null; }
  function postById(id) { var p = getPosts(); for (var i = 0; i < p.length; i++) if (p[i].id === id) return p[i]; return null; }
  function postCountFor(userId) { return getPosts().filter(function (p) { return p.authorId === userId; }).length; }
  function avatarHtml(user, cls) {
    var c = cls || 'avatar';
    if (user && user.avatar) return '<span class="' + c + '"><img src="' + user.avatar + '" alt=""></span>';
    return '<span class="' + c + '" aria-hidden="true">' + escapeHtml(initials(user ? user.displayName : '?')) + '</span>';
  }
  function touchActivity() {
    if (!state.currentUser) return;
    var users = getUsers();
    for (var i = 0; i < users.length; i++) if (users[i].id === state.currentUser.id) { users[i].lastSeen = Date.now(); state.currentUser.lastSeen = Date.now(); setUsers(users); break; }
  }
  function presenceText(user) {
    if (!user) return '';
    if (user.lastSeen && Date.now() - user.lastSeen < 5 * 60 * 1000) return 'Online now';
    if (user.lastSeen) return 'Last seen ' + timeAgo(user.lastSeen);
    return 'Last seen a while ago';
  }

  /* Migrate legacy posts: likes array -> reactions map; comments get likes/replies fields. */
  function normalizePosts(posts) {
    var changed = false;
    posts.forEach(function (p) {
      if (!p.reactions) {
        p.reactions = {};
        (p.likes || []).forEach(function (id) { p.reactions[id] = '👍'; });
        changed = true;
      }
      if (!p.comments) { p.comments = []; changed = true; }
      p.comments.forEach(function (c) { if (!c.likes) { c.likes = []; changed = true; } if (!c.parentId) { c.parentId = null; changed = true; } });
      if (p.image === undefined) { p.image = null; changed = true; }
      if (p.repostOf === undefined) { p.repostOf = null; changed = true; }
    });
    if (changed) setPosts(posts);
    return posts;
  }
  function normalizeUsers(users) {
    var changed = false;
    users.forEach(function (u) {
      if (u.avatar === undefined) { u.avatar = null; changed = true; }
      if (u.cover === undefined) { u.cover = null; changed = true; }
      if (u.bio === undefined) { u.bio = ''; changed = true; }
      if (u.lastSeen === undefined) { u.lastSeen = u.createdAt; changed = true; }
    });
    if (changed) setUsers(users);
    return users;
  }

  /* Compress an image file to a data URL, max dimension, JPEG quality 0.82. */
  function compressImage(file, maxDim) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read that image.')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('That file is not a readable image.')); };
        img.onload = function () {
          var w = img.width, h = img.height, scale = Math.min(1, maxDim / Math.max(w, h));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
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

  /* ---------- notifications ---------- */
  function addNotification(recipientId, actorId, type, postId, text) {
    if (!recipientId || recipientId === actorId) return;
    var n = getNotifications();
    n.push({ id: uid(), userId: recipientId, actorId: actorId, type: type, postId: postId || null, text: text || '', createdAt: Date.now(), read: false });
    setNotifications(n);
  }
  function unreadNotifCount() {
    if (!state.currentUser) return 0;
    return getNotifications().filter(function (n) { return n.userId === state.currentUser.id && !n.read; }).length;
  }
  function updateBadges() {
    var nn = state.currentUser ? unreadNotifCount() : 0;
    ['notif-badge-top', 'notif-badge-bottom'].forEach(function (id) { var el = $(id); if (!el) return; el.hidden = nn === 0; el.textContent = nn > 99 ? '99+' : String(nn); });
    updateChatBadge();
  }

  /* ---------- navigation ---------- */
  var VIEWS = ['auth', 'feed', 'explore', 'notifications', 'chat', 'profile'];
  function showView(name) {
    state.view = name;
    VIEWS.forEach(function (v) { var el = $('view-' + v); if (el) el.hidden = (v !== name); });
    document.querySelectorAll('[data-view]').forEach(function (btn) { btn.classList.toggle('active', btn.getAttribute('data-view') === name); });
    var loggedIn = !!state.currentUser;
    $('topnav').hidden = !loggedIn; $('bottomnav').hidden = !loggedIn; $('topbar-user').hidden = !loggedIn;
    if (name === 'feed') { renderStories(); renderFeed(); }
    if (name === 'explore') renderExplore();
    if (name === 'notifications') { markNotificationsRead(); renderNotifications(); }
    if (name === 'chat') renderChat();
    if (name === 'profile') renderProfile();
    updateBadges();
    window.scrollTo({ top: 0 });
  }
  function applyLoggedInUI() {
    var u = state.currentUser;
    if (!u) { showView('auth'); return; }
    $('topbar-name').textContent = u.displayName;
    $('topbar-avatar').innerHTML = u.avatar ? '<img src="' + u.avatar + '" alt="">' : escapeHtml(initials(u.displayName));
    $('composer-avatar').innerHTML = u.avatar ? '<img src="' + u.avatar + '" alt="">' : escapeHtml(initials(u.displayName));
    showView(state.view === 'auth' ? 'feed' : state.view);
  }
  function openCreateSheet() { $('create-sheet').hidden = false; $('create-text').focus(); }
  function closeCreateSheet() { $('create-sheet').hidden = true; showError($('create-error')); }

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
    var name = $('reg-name').value.trim(), username = $('reg-username').value.trim().toLowerCase();
    var email = $('reg-email').value.trim().toLowerCase(), password = $('reg-password').value;
    if (!name || !username || !email || password.length < 8) { showError($('register-error'), 'Please fill in every field — password must be at least 8 characters.'); return; }
    var users = getUsers();
    if (users.some(function (u) { return u.username === username; })) { showError($('register-error'), 'That username is already taken. Try another one.'); return; }
    if (users.some(function (u) { return u.email === email; })) { showError($('register-error'), 'An account with that email already exists. Try logging in instead.'); return; }
    var salt = randomSalt(), hash = await hashPassword(password, salt);
    var user = { id: uid(), displayName: name, username: username, email: email, salt: salt, passwordHash: hash, bio: '', avatar: null, cover: null, createdAt: Date.now(), lastSeen: Date.now() };
    users.push(user); setUsers(users); setSession(user.id); state.currentUser = user;
    $('register-form').reset(); applyLoggedInUI(); toast('Welcome to Mochitata, ' + name + '!');
  }
  async function handleLogin(e) {
    e.preventDefault();
    var id = $('login-id').value.trim().toLowerCase(), password = $('login-password').value;
    var users = getUsers(), user = null;
    for (var i = 0; i < users.length; i++) if (users[i].username === id || users[i].email === id) { user = users[i]; break; }
    if (!user) { showError($('login-error'), 'No account found for that username or email.'); return; }
    if (await hashPassword(password, user.salt) !== user.passwordHash) { showError($('login-error'), 'Incorrect password. Please try again.'); return; }
    setSession(user.id); state.currentUser = user; touchActivity();
    $('login-form').reset(); applyLoggedInUI();
  }
  function handleLogout() {
    setSession(null); state.currentUser = null; state.chatWithId = null; state.profileUserId = null;
    switchAuthTab('login'); showView('auth');
  }

  /* ---------- stories ---------- */
  function liveStories() {
    var cutoff = Date.now() - DAY;
    return getStories().filter(function (s) { return s.createdAt > cutoff; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
  }
  function renderStories() {
    var row = $('stories-row'); if (!row) return;
    var me = state.currentUser, stories = liveStories();
    var byAuthor = {};
    stories.forEach(function (s) { (byAuthor[s.authorId] = byAuthor[s.authorId] || []).push(s); });
    var html = '<button class="story-item" data-add-story type="button"><span class="story-add" aria-hidden="true">+</span><span class="story-name">Your story</span></button>';
    html += Object.keys(byAuthor).map(function (authorId) {
      var author = userById(authorId); if (!author) return '';
      var list = byAuthor[authorId];
      var seen = list.every(function (s) { return (s.views || []).indexOf(me.id) !== -1; });
      return '<button class="story-item" data-open-story="' + authorId + '" type="button">' +
        '<span class="story-ring' + (seen ? ' seen' : '') + '">' + (author.avatar ? '<img src="' + author.avatar + '" alt="">' : '<span class="avatar">' + escapeHtml(initials(author.displayName)) + '</span>') + '</span>' +
        '<span class="story-name">' + escapeHtml(author.displayName.split(' ')[0]) + '</span></button>';
    }).join('');
    row.innerHTML = html;
  }
  function openStory(authorId, index) {
    var list = liveStories().filter(function (s) { return s.authorId === authorId; });
    if (!list.length) return;
    state.storyList = list; state.storyIndex = index || 0;
    renderStoryViewer();
    $('story-viewer').hidden = false;
  }
  function renderStoryViewer() {
    var s = state.storyList[state.storyIndex]; if (!s) { $('story-viewer').hidden = true; return; }
    var author = userById(s.authorId), me = state.currentUser;
    var stories = getStories(), changed = false;
    stories.forEach(function (x) { if (x.id === s.id) { x.views = x.views || []; if (me && x.views.indexOf(me.id) === -1) { x.views.push(me.id); changed = true; } } });
    if (changed) setStories(stories);
    $('story-viewer-body').innerHTML =
      '<div><strong>' + escapeHtml(author ? author.displayName : 'Deleted user') + '</strong> · ' + escapeHtml(timeAgo(s.createdAt)) + '</div>' +
      (s.image ? '<img src="' + s.image + '" alt="Story photo">' : '') +
      (s.text ? '<p class="story-text">' + escapeHtml(s.text) + '</p>' : '') +
      '<p class="muted small" style="color:#f8d7e6">Disappears ' + escapeHtml(timeAgo(s.createdAt + DAY)) + ' · ' + (s.views || []).length + ' view' + ((s.views || []).length === 1 ? '' : 's') + '</p>';
    $('story-viewer-views').textContent = (s.views || []).length + ' viewed';
  }
  async function createStory(text, image) {
    if (!text && !image) { showError($('create-error'), 'Add some text or a photo for your story.'); return false; }
    var stories = getStories();
    stories.push({ id: uid(), authorId: state.currentUser.id, text: text || '', image: image || null, createdAt: Date.now(), views: [] });
    setStories(stories); touchActivity(); return true;
  }

  /* ---------- follows ---------- */
  function isFollowing(followerId, followingId) {
    return getFollows().some(function (f) { return f.followerId === followerId && f.followingId === followingId; });
  }
  function followersOf(userId) { return getFollows().filter(function (f) { return f.followingId === userId; }); }
  function followingOf(userId) { return getFollows().filter(function (f) { return f.followerId === userId; }); }
  function toggleFollow(targetId) {
    var me = state.currentUser; if (!me || targetId === me.id) return;
    var follows = getFollows(), i = -1;
    for (var k = 0; k < follows.length; k++) if (follows[k].followerId === me.id && follows[k].followingId === targetId) { i = k; break; }
    if (i === -1) {
      follows.push({ id: uid(), followerId: me.id, followingId: targetId, createdAt: Date.now() });
      setFollows(follows);
      addNotification(targetId, me.id, 'follow', null, me.displayName + ' started following you.');
      toast('Following ' + (userById(targetId) || {}).displayName);
    } else {
      follows.splice(i, 1); setFollows(follows); toast('Unfollowed');
    }
    touchActivity();
  }
  function isSaved(postId) {
    return getSaved().some(function (s) { return s.userId === state.currentUser.id && s.postId === postId; });
  }
  function toggleSave(postId) {
    var saved = getSaved(), i = -1;
    for (var k = 0; k < saved.length; k++) if (saved[k].userId === state.currentUser.id && saved[k].postId === postId) { i = k; break; }
    if (i === -1) { saved.push({ id: uid(), userId: state.currentUser.id, postId: postId, createdAt: Date.now() }); toast('Saved'); }
    else { saved.splice(i, 1); toast('Removed from saved'); }
    setSaved(saved);
  }

  /* ---------- posts, reactions, comments ---------- */
  function reactionCounts(post) {
    var counts = {};
    Object.keys(post.reactions || {}).forEach(function (uid2) { var r = post.reactions[uid2]; counts[r] = (counts[r] || 0) + 1; });
    return counts;
  }
  function myReaction(post) { return state.currentUser && post.reactions ? (post.reactions[state.currentUser.id] || null) : null; }
  function setReaction(postId, reaction) {
    var posts = normalizePosts(getPosts()), me = state.currentUser;
    for (var i = 0; i < posts.length; i++) if (posts[i].id === postId) {
      if (reaction === null) delete posts[i].reactions[me.id];
      else {
        var had = posts[i].reactions[me.id];
        posts[i].reactions[me.id] = reaction;
        if (!had && posts[i].authorId !== me.id) addNotification(posts[i].authorId, me.id, 'reaction', postId, me.displayName + ' reacted ' + reaction + ' to your post.');
      }
      break;
    }
    setPosts(posts); touchActivity();
  }
  function commentHtml(post, c) {
    var ca = userById(c.authorId), me = state.currentUser;
    var liked = me && (c.likes || []).indexOf(me.id) !== -1;
    return '<div class="comment' + (c.parentId ? ' reply' : '') + '"><strong>' + escapeHtml(ca ? ca.displayName : 'Deleted user') + '</strong> ' +
      '<span class="muted small">' + escapeHtml(timeAgo(c.createdAt)) + '</span>' +
      '<p>' + escapeHtml(c.text) + '</p>' +
      '<div class="comment-meta">' +
      '<button type="button" data-like-comment="' + post.id + ':' + c.id + '">' + (liked ? '♥ ' : '♡ ') + (c.likes || []).length + '</button>' +
      '<button type="button" data-reply-comment="' + post.id + ':' + c.id + '">Reply</button>' +
      (me && c.authorId === me.id ? '<button type="button" data-delete-comment="' + post.id + ':' + c.id + '">Delete</button>' : '') +
      '</div></div>';
  }
  function postCard(post) {
    var author = userById(post.authorId), me = state.currentUser;
    var mine = myReaction(post), counts = reactionCounts(post);
    var totalReactions = Object.keys(counts).map(function (k) { return counts[k]; }).reduce(function (a, b) { return a + b; }, 0);
    var summary = Object.keys(counts).map(function (k) { return k + ' ' + counts[k]; }).join(' · ');
    var commentsOpen = !!state.openComments[post.id];
    var commentsHtml = '';
    if (commentsOpen) {
      var top = post.comments.filter(function (c) { return !c.parentId; });
      var replies = function (parentId) { return post.comments.filter(function (c) { return c.parentId === parentId; }); };
      commentsHtml = '<div class="comments">' +
        (post.comments.length ? top.map(function (c) { return commentHtml(post, c) + replies(c.id).map(function (r) { return commentHtml(post, r); }).join(''); }).join('') : '<p class="muted small">No comments yet — be the first.</p>') +
        '<form class="comment-form" data-comment-form="' + post.id + '">' +
        '<input type="text" maxlength="500" placeholder="' + (state.replyTo[post.id] ? 'Replying… ' : 'Write a comment…') + '" required aria-label="Write a comment">' +
        '<button class="btn btn-sm" type="submit">Comment</button></form></div>';
    }
    var repostHtml = '';
    if (post.repostOf) {
      var orig = postById(post.repostOf);
      if (orig) {
        var oa = userById(orig.authorId);
        repostHtml = '<div class="repost-box"><strong>' + escapeHtml(oa ? oa.displayName : 'Deleted user') + '</strong> <span class="muted small">' + escapeHtml(timeAgo(orig.createdAt)) + '</span>' +
          (orig.text ? '<p>' + escapeHtml(orig.text) + '</p>' : '') +
          (orig.image ? '<div class="post-image"><img src="' + orig.image + '" alt="Shared photo"></div>' : '') + '</div>';
      }
    }
    return '<article class="card post" id="post-' + post.id + '">' +
      '<div class="post-head">' + avatarHtml(author) +
      '<div><button type="button" data-open-profile="' + post.authorId + '"><strong>' + escapeHtml(author ? author.displayName : 'Deleted user') + '</strong></button>' +
      '<div class="post-time">@' + escapeHtml(author ? author.username : 'unknown') + ' · ' + escapeHtml(timeAgo(post.createdAt)) + (post.repostOf ? ' · Repost' : '') + '</div></div></div>' +
      (post.text ? '<p class="post-text">' + escapeHtml(post.text) + '</p>' : '') +
      (post.image ? '<div class="post-image"><img src="' + post.image + '" alt="Post photo"></div>' : '') + repostHtml +
      (totalReactions ? '<div class="reaction-summary">' + escapeHtml(summary) + ' · ' + totalReactions + ' reaction' + (totalReactions === 1 ? '' : 's') + '</div>' : '') +
      '<div class="post-actions">' +
      '<button class="action-btn' + (mine ? ' reacted' : '') + '" data-like="' + post.id + '" type="button">' + (mine || '👍') + ' ' + (mine ? REACTION_NAMES[mine] : 'Like') + '</button>' +
      '<button class="action-btn" data-react-open="' + post.id + '" type="button" aria-label="Choose a reaction">😊 React</button>' +
      '<button class="action-btn" data-toggle-comments="' + post.id + '" type="button">💬 ' + post.comments.length + ' Comment' + (post.comments.length === 1 ? '' : 's') + '</button>' +
      '<button class="action-btn" data-share-post="' + post.id + '" type="button">↗ Share</button>' +
      '<button class="action-btn' + (isSaved(post.id) ? ' saved' : '') + '" data-save-post="' + post.id + '" type="button">' + (isSaved(post.id) ? '🔖 Saved' : '🔖 Save') + '</button>' +
      (me && post.authorId === me.id ? '<button class="action-btn danger" data-delete-post="' + post.id + '" type="button">Delete</button>' : '') +
      '</div>' + commentsHtml + '</article>';
  }
  function renderPostsInto(el, posts) {
    if (!el) return;
    if (!posts.length) {
      el.innerHTML = '<div class="card empty"><span class="empty-mark" aria-hidden="true">🍡</span><strong>No posts yet.</strong><p class="muted">When someone posts, it will show up here.</p></div>';
      return;
    }
    el.innerHTML = posts.map(postCard).join('');
    if (state.highlightPostId) { var target = document.getElementById('post-' + state.highlightPostId); if (target) target.scrollIntoView({ block: 'center' }); state.highlightPostId = null; }
  }
  function visibleFeedPosts() {
    var posts = normalizePosts(getPosts()).slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
    if (state.feedFilter === 'following' && state.currentUser) {
      var ids = followingOf(state.currentUser.id).map(function (f) { return f.followingId; });
      ids.push(state.currentUser.id);
      posts = posts.filter(function (p) { return ids.indexOf(p.authorId) !== -1; });
    }
    return posts;
  }
  function renderFeed() { renderPostsInto($('posts-list'), visibleFeedPosts()); }
  function createPost(text, image) {
    if (!text && !image) { showError($('post-error'), 'Write something or add a photo first.'); return false; }
    var posts = normalizePosts(getPosts());
    posts.push({ id: uid(), authorId: state.currentUser.id, text: text || '', image: image || null, repostOf: null, createdAt: Date.now(), likes: [], reactions: {}, comments: [] });
    setPosts(posts); touchActivity(); return true;
  }
  function repost(postId) {
    var orig = postById(postId); if (!orig) return;
    var posts = normalizePosts(getPosts());
    posts.push({ id: uid(), authorId: state.currentUser.id, text: '', image: null, repostOf: postId, createdAt: Date.now(), likes: [], reactions: {}, comments: [] });
    setPosts(posts);
    if (orig.authorId !== state.currentUser.id) addNotification(orig.authorId, state.currentUser.id, 'repost', postId, state.currentUser.displayName + ' shared your post.');
    touchActivity(); toast('Shared to your feed');
  }

  /* ---------- explore / search ---------- */
  function personCard(u) {
    var me = state.currentUser, n = postCountFor(u.id);
    var following = isFollowing(me.id, u.id);
    return '<div class="card person">' + avatarHtml(u) +
      '<div class="person-info"><strong>' + escapeHtml(u.displayName) + '</strong>' +
      '<div class="muted small">@' + escapeHtml(u.username) + ' · ' + n + ' post' + (n === 1 ? '' : 's') + ' · ' + followersOf(u.id).length + ' followers</div>' +
      (u.bio ? '<p class="person-bio">' + escapeHtml(u.bio) + '</p>' : '') + '</div>' +
      '<div class="person-actions">' +
      '<button class="btn' + (following ? ' btn-ghost' : ' btn-primary') + '" data-follow-user="' + u.id + '" type="button">' + (following ? 'Following' : 'Follow') + '</button>' +
      '<button class="btn" data-open-profile="' + u.id + '" type="button">View</button>' +
      '<button class="btn" data-message-user="' + u.id + '" type="button">Message</button></div></div>';
  }
  function renderExplore() {
    var me = state.currentUser, q = state.exploreQuery.trim().toLowerCase();
    var posts = normalizePosts(getPosts()).slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
    var people = getUsers().filter(function (u) { return u.id !== me.id; });
    if (q) {
      posts = posts.filter(function (p) { return (p.text || '').toLowerCase().indexOf(q) !== -1; });
      people = people.filter(function (u) { return u.displayName.toLowerCase().indexOf(q) !== -1 || u.username.toLowerCase().indexOf(q) !== -1 || (u.bio || '').toLowerCase().indexOf(q) !== -1; });
    }
    var results = $('explore-results');
    if (q) renderPostsInto(results, posts); else results.innerHTML = '';
    var photos = normalizePosts(getPosts()).filter(function (p) { return p.image; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    $('explore-grid').innerHTML = photos.length ? photos.map(function (p) {
      return '<button class="explore-tile" data-open-post="' + p.id + '" type="button" aria-label="Open photo post"><img src="' + p.image + '" alt="Photo post"></button>';
    }).join('') : '<div class="card empty"><span class="empty-mark" aria-hidden="true">📷</span><strong>No photos yet.</strong><p class="muted">Photo posts will appear here in a grid.</p></div>';
    $('explore-people').innerHTML = people.length ? people.map(personCard).join('') : '<div class="card empty"><span class="empty-mark" aria-hidden="true">👥</span><strong>' + (getUsers().length <= 1 ? 'No one else here yet.' : 'No people match that search.') + '</strong><p class="muted">When someone else creates an account in this browser, they will appear here.</p></div>';
  }

  /* ---------- notifications ---------- */
  function markNotificationsRead() {
    if (!state.currentUser) return;
    var n = getNotifications(), changed = false;
    n.forEach(function (x) { if (x.userId === state.currentUser.id && !x.read) { x.read = true; changed = true; } });
    if (changed) setNotifications(n);
    updateBadges();
  }
  function renderNotifications() {
    var list = getNotifications().filter(function (n) { return n.userId === state.currentUser.id; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    var el = $('notifications-list');
    if (!list.length) {
      el.innerHTML = '<div class="card empty"><span class="empty-mark" aria-hidden="true">🔔</span><strong>No notifications yet.</strong><p class="muted">Likes, comments, follows and new messages will show up here.</p></div>';
      return;
    }
    el.innerHTML = list.map(function (n) {
      var actor = userById(n.actorId);
      var label = { like: 'liked your post', reaction: 'reacted to your post', comment: 'commented on your post', follow: 'started following you', message: 'sent you a message', repost: 'shared your post' }[n.type] || n.type;
      return '<button class="notif-item' + (n.read ? '' : ' unread') + '" data-notif-open="' + (n.postId || '') + '" type="button">' + avatarHtml(actor, 'avatar avatar-sm') +
        '<span><p><strong>' + escapeHtml(actor ? actor.displayName : 'Someone') + '</strong> ' + escapeHtml(label) + (n.text ? ' — ' + escapeHtml(n.text) : '') + '</p>' +
        '<span class="muted small">' + escapeHtml(timeAgo(n.createdAt)) + '</span></span></button>';
    }).join('');
  }

  /* ---------- chat ---------- */
  function conversations() {
    var me = state.currentUser, msgs = getMessages(), byOther = {};
    msgs.forEach(function (m) {
      var otherId = m.fromId === me.id ? m.toId : (m.toId === me.id ? m.fromId : null);
      if (!otherId) return;
      (byOther[otherId] = byOther[otherId] || []).push(m);
    });
    return Object.keys(byOther).map(function (otherId) {
      var list = byOther[otherId].sort(function (a, b) { return a.createdAt - b.createdAt; });
      var unread = list.filter(function (m) { return m.toId === me.id && !m.read; }).length;
      return { otherId: otherId, last: list[list.length - 1], unread: unread };
    }).sort(function (a, b) { return b.last.createdAt - a.last.createdAt; });
  }
  function unreadTotal() { return conversations().reduce(function (s, c) { return s + c.unread; }, 0); }
  function updateChatBadge() {
    var n = state.currentUser ? unreadTotal() : 0;
    ['chat-badge-top', 'chat-badge-bottom'].forEach(function (id) { var el = $(id); if (!el) return; el.hidden = n === 0; el.textContent = n > 99 ? '99+' : String(n); });
  }
  function openChat(otherId) {
    state.chatWithId = otherId;
    var me = state.currentUser, msgs = getMessages(), changed = false;
    msgs.forEach(function (m) { if (m.toId === me.id && m.fromId === otherId && !m.read) { m.read = true; changed = true; } });
    if (changed) setMessages(msgs);
    renderChat(); updateBadges();
  }
  function renderChat() {
    var convos = conversations(), listEl = $('conversations-list');
    if (!convos.length) {
      listEl.innerHTML = '<div class="empty"><span class="empty-mark" aria-hidden="true">💬</span><strong>No conversations yet.</strong><p class="muted">Go to Explore and tap “Message” to start one.</p></div>';
    } else {
      listEl.innerHTML = convos.map(function (c) {
        var other = userById(c.otherId); if (!other) return '';
        var preview = c.last.image ? '📷 Photo' : c.last.text;
        if (c.last.fromId === state.currentUser.id) preview = 'You: ' + preview;
        return '<button class="convo' + (state.chatWithId === c.otherId ? ' active' : '') + '" data-open-chat="' + c.otherId + '" type="button">' + avatarHtml(other, 'avatar avatar-sm') +
          '<span class="convo-info"><strong>' + escapeHtml(other.displayName) + '</strong><p class="convo-last">' + escapeHtml(preview) + '</p></span>' +
          (c.unread ? '<span class="badge">' + c.unread + '</span>' : '') + '</button>';
      }).join('');
    }
    var shell = document.querySelector('.chat-shell');
    var other = state.chatWithId ? userById(state.chatWithId) : null;
    if (!other) { $('chat-empty').hidden = false; $('chat-active').hidden = true; if (shell) shell.classList.remove('chat-open'); return; }
    if (shell) shell.classList.add('chat-open');
    $('chat-empty').hidden = true; $('chat-active').hidden = false;
    $('chat-avatar').innerHTML = other.avatar ? '<img src="' + other.avatar + '" alt="">' : escapeHtml(initials(other.displayName));
    $('chat-with-name').textContent = other.displayName;
    $('chat-with-username').textContent = '@' + other.username;
    $('chat-with-status').textContent = presenceText(other);
    var me = state.currentUser;
    var thread = getMessages().filter(function (m) { return (m.fromId === me.id && m.toId === other.id) || (m.fromId === other.id && m.toId === me.id); }).sort(function (a, b) { return a.createdAt - b.createdAt; });
    var box = $('messages-list');
    if (!thread.length) {
      box.innerHTML = '<div class="empty"><span class="empty-mark" aria-hidden="true">👋</span><strong>Say hello to ' + escapeHtml(other.displayName) + '.</strong><p class="muted">This is the start of your conversation.</p></div>';
    } else {
      box.innerHTML = thread.map(function (m) {
        var mine = m.fromId === me.id;
        var reacts = m.reactions ? Object.keys(m.reactions).map(function (k) { return m.reactions[k]; }).join(' ') : '';
        return '<div class="message ' + (mine ? 'mine' : 'theirs') + '">' +
          (m.image ? '<img src="' + m.image + '" alt="Shared photo">' : '') +
          (m.text ? escapeHtml(m.text) : '') +
          (reacts ? '<span class="message-reactions">' + escapeHtml(reacts) + '</span>' : '') +
          '<span class="message-time">' + escapeHtml(timeAgo(m.createdAt)) + '</span>' +
          '<button class="message-react-btn" data-react-message="' + m.id + '" type="button">😊 React</button></div>';
      }).join('');
      box.scrollTop = box.scrollHeight;
    }
    var typing = load(KEYS.typing, {});
    var key = other.id + '-' + me.id;
    var t = typing[key];
    $('typing-indicator').hidden = !(t && Date.now() - t.at < 5000);
    if (t && Date.now() - t.at < 5000) $('typing-indicator').textContent = other.displayName.split(' ')[0] + ' is typing…';
  }
  function handleSendMessage(e) {
    e.preventDefault();
    if (!state.chatWithId) return;
    sendChatMessage($('message-text').value.trim(), null);
    $('message-text').value = '';
  }
  function sendChatMessage(text, image) {
    if (!text && !image) return;
    var msgs = getMessages();
    msgs.push({ id: uid(), fromId: state.currentUser.id, toId: state.chatWithId, text: text || '', image: image || null, reactions: {}, createdAt: Date.now(), read: false });
    setMessages(msgs);
    addNotification(state.chatWithId, state.currentUser.id, 'message', null, image ? 'Sent you a photo.' : text.slice(0, 80));
    touchActivity(); renderChat();
  }

  /* ---------- profile ---------- */
  function profileUser() { return state.profileUserId ? userById(state.profileUserId) : state.currentUser; }
  function renderProfile() {
    var u = profileUser(); if (!u) { state.profileUserId = null; u = state.currentUser; }
    var me = state.currentUser, isMe = u.id === me.id;
    $('profile-cover').style.backgroundImage = u.cover ? 'url(' + u.cover + ')' : '';
    $('profile-cover-hint').textContent = isMe ? 'Tap to add a cover photo' : '';
    $('profile-cover-hint').hidden = !isMe;
    $('profile-avatar').innerHTML = u.avatar ? '<img src="' + u.avatar + '" alt="">' : escapeHtml(initials(u.displayName));
    $('profile-name').textContent = u.displayName;
    $('profile-username').textContent = '@' + u.username + (isMe ? ' · ' + u.email : '');
    $('profile-bio').textContent = u.bio || 'No bio yet.';
    var fCount = followersOf(u.id).length, gCount = followingOf(u.id).length, pCount = postCountFor(u.id);
    $('profile-counts').innerHTML =
      '<button type="button" data-show-followers="' + u.id + '"><strong>' + pCount + '</strong> <span>posts</span></button>' +
      '<button type="button" data-show-followers="' + u.id + '"><strong>' + fCount + '</strong> <span>followers</span></button>' +
      '<button type="button" data-show-following="' + u.id + '"><strong>' + gCount + '</strong> <span>following</span></button>';
    $('profile-meta').textContent = 'Joined ' + new Date(u.createdAt).toLocaleDateString() + ' · ' + presenceText(u);
    $('profile-follow-btn').hidden = isMe;
    $('profile-message-btn').hidden = isMe;
    $('profile-edit-toggle').hidden = !isMe;
    if (!isMe) $('profile-follow-btn').textContent = isFollowing(me.id, u.id) ? 'Following' : 'Follow';
    if (!isMe) $('profile-form').hidden = true;
    if (state.followListKind) renderFollowList(u);
    else $('profile-follow-list').innerHTML = '';
    $('profile-tab-posts').classList.toggle('active', state.profileTab === 'posts');
    $('profile-tab-saved').classList.toggle('active', state.profileTab === 'saved');
    $('profile-view-grid').classList.toggle('active', state.profileView === 'grid');
    $('profile-view-list').classList.toggle('active', state.profileView === 'list');
    var mine = normalizePosts(getPosts()).filter(function (p) { return p.authorId === u.id; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    if (state.profileTab === 'saved' && isMe) {
      $('profile-grid').innerHTML = ''; $('profile-posts').hidden = true; $('profile-saved-list').hidden = false;
      var savedPosts = getSaved().filter(function (s) { return s.userId === me.id; }).map(function (s) { return postById(s.postId); }).filter(Boolean).sort(function (a, b) { return b.createdAt - a.createdAt; });
      renderPostsInto($('profile-saved-list'), savedPosts);
      return;
    }
    $('profile-saved-list').hidden = true; $('profile-posts').hidden = false;
    if (state.profileView === 'grid') {
      $('profile-posts').innerHTML = '';
      var photos = mine.filter(function (p) { return p.image; });
      $('profile-grid').innerHTML = photos.length ? photos.map(function (p) { return '<button class="explore-tile" data-open-post="' + p.id + '" type="button" aria-label="Open photo post"><img src="' + p.image + '" alt="Photo post"></button>'; }).join('') :
        (mine.length ? '<div class="card empty"><span class="empty-mark" aria-hidden="true">📷</span><strong>No photo posts yet.</strong><p class="muted">Switch to List to see text posts.</p></div>' : '<div class="card empty"><span class="empty-mark" aria-hidden="true">🍡</span><strong>No posts yet.</strong><p class="muted">When ' + escapeHtml(u.displayName) + ' posts, it will show up here.</p></div>');
      if (mine.length && !photos.length) renderPostsInto($('profile-posts'), mine);
    } else {
      $('profile-grid').innerHTML = '';
      renderPostsInto($('profile-posts'), mine);
    }
  }
  function renderFollowList(u) {
    var list = state.followListKind === 'followers' ? followersOf(u.id).map(function (f) { return userById(f.followerId); }).filter(Boolean)
      : followingOf(u.id).map(function (f) { return userById(f.followingId); }).filter(Boolean);
    $('profile-follow-list').innerHTML = '<h2 class="section-title">' + (state.followListKind === 'followers' ? 'Followers' : 'Following') + '</h2>' +
      (list.length ? list.map(personCard).join('') : '<div class="card empty"><strong>No one here yet.</strong></div>');
  }
  function handleSaveProfile(e) {
    e.preventDefault();
    var name = $('profile-name-input').value.trim(), bio = $('profile-bio-input').value.trim();
    if (!name) return;
    var users = getUsers();
    for (var i = 0; i < users.length; i++) if (users[i].id === state.currentUser.id) { users[i].displayName = name; users[i].bio = bio; break; }
    setUsers(users); state.currentUser.displayName = name; state.currentUser.bio = bio;
    $('profile-saved').hidden = false;
    setTimeout(function () { $('profile-saved').hidden = true; }, 2500);
    applyLoggedInUI(); renderProfile();
  }

  /* ---------- reaction picker ---------- */
  function openReactionPicker(target, anchor) {
    state.pickerTarget = target;
    var picker = $('reaction-picker');
    picker.hidden = false;
    if (anchor) { var r = anchor.getBoundingClientRect(); picker.style.left = Math.max(8, Math.min(window.innerWidth - 300, r.left)) + 'px'; picker.style.top = Math.max(8, r.top - 64) + 'px'; }
    else { picker.style.left = '50%'; picker.style.top = 'auto'; picker.style.bottom = '110px'; picker.style.transform = 'translateX(-50%)'; }
  }
  function closeReactionPicker() { $('reaction-picker').hidden = true; state.pickerTarget = null; }

  /* ---------- live updates (poll localStorage) ---------- */
  function snapshot() {
    return [KEYS.posts, KEYS.messages, KEYS.users, KEYS.stories, KEYS.follows, KEYS.saved, KEYS.notifications, KEYS.typing].map(function (k) { return localStorage.getItem(k) || ''; }).join('|');
  }
  function poll() {
    if (!state.currentUser) return;
    var snap = snapshot();
    if (snap === state.lastSnapshot) return;
    state.lastSnapshot = snap;
    var fresh = userById(state.currentUser.id); if (fresh) state.currentUser = fresh;
    if (state.view === 'feed') { renderStories(); renderFeed(); }
    else if (state.view === 'explore') renderExplore();
    else if (state.view === 'notifications') renderNotifications();
    else if (state.view === 'chat') renderChat();
    else if (state.view === 'profile') {
      var ae = document.activeElement;
      if (!(ae && $('profile-form') && $('profile-form').contains(ae))) renderProfile();
    }
    updateBadges();
  }

  /* ---------- global click delegation ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t.closest || (!t.closest('#reaction-picker') && !t.closest('[data-react-open]') && !t.closest('[data-react-message]'))) closeReactionPicker();
    var createOpen = t.closest('[data-create-open]');
    if (createOpen) { openCreateSheet(); return; }
    var goto = t.closest('[data-goto]');
    if (goto) { showView(goto.getAttribute('data-goto')); return; }
    var viewBtn = t.closest('[data-view]');
    if (viewBtn) { if (viewBtn.getAttribute('data-view') === 'profile') { state.profileUserId = null; state.followListKind = null; } showView(viewBtn.getAttribute('data-view')); return; }
    var addStory = t.closest('[data-add-story]');
    if (addStory) { openCreateSheet(); toast('Add text or a photo, then tap “Share as story”.'); return; }
    var openStoryBtn = t.closest('[data-open-story]');
    if (openStoryBtn) { openStory(openStoryBtn.getAttribute('data-open-story'), 0); return; }
    var openProfile = t.closest('[data-open-profile]');
    if (openProfile) { state.profileUserId = openProfile.getAttribute('data-open-profile'); state.followListKind = null; showView('profile'); return; }
    var openPost = t.closest('[data-open-post]');
    if (openPost) { state.highlightPostId = openPost.getAttribute('data-open-post'); state.openComments[openPost.getAttribute('data-open-post')] = true; showView('feed'); return; }
    var followBtn = t.closest('[data-follow-user]');
    if (followBtn) { toggleFollow(followBtn.getAttribute('data-follow-user')); if (state.view === 'explore') renderExplore(); else if (state.view === 'profile') renderProfile(); return; }
    var likeBtn = t.closest('[data-like]');
    if (likeBtn) {
      var pid = likeBtn.getAttribute('data-like');
      var cur = myReaction(postById(pid));
      setReaction(pid, cur ? null : '👍');
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile(); else if (state.view === 'explore') renderExplore();
      return;
    }
    var reactOpen = t.closest('[data-react-open]');
    if (reactOpen) { openReactionPicker({ kind: 'post', id: reactOpen.getAttribute('data-react-open') }, reactOpen); return; }
    var reactMsg = t.closest('[data-react-message]');
    if (reactMsg) { openReactionPicker({ kind: 'message', id: reactMsg.getAttribute('data-react-message') }, reactMsg); return; }
    var pick = t.closest('[data-reaction-pick]');
    if (pick && state.pickerTarget) {
      var emoji = pick.getAttribute('data-reaction-pick');
      if (state.pickerTarget.kind === 'post') setReaction(state.pickerTarget.id, emoji);
      else if (state.pickerTarget.kind === 'message') {
        var msgs = getMessages();
        msgs.forEach(function (m) { if (m.id === state.pickerTarget.id) { m.reactions = m.reactions || {}; m.reactions[state.currentUser.id] = emoji; } });
        setMessages(msgs); renderChat();
      }
      closeReactionPicker();
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      return;
    }
    var toggleBtn = t.closest('[data-toggle-comments]');
    if (toggleBtn) { var pid2 = toggleBtn.getAttribute('data-toggle-comments'); state.openComments[pid2] = !state.openComments[pid2]; if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile(); else if (state.view === 'explore') renderExplore(); return; }
    var delBtn = t.closest('[data-delete-post]');
    if (delBtn) { var delId = delBtn.getAttribute('data-delete-post'); if (window.confirm('Delete this post?')) { setPosts(normalizePosts(getPosts()).filter(function (p) { return p.id !== delId; })); if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile(); else if (state.view === 'explore') renderExplore(); } return; }
    var shareBtn = t.closest('[data-share-post]');
    if (shareBtn) { repost(shareBtn.getAttribute('data-share-post')); if (state.view === 'feed') renderFeed(); return; }
    var saveBtn = t.closest('[data-save-post]');
    if (saveBtn) { toggleSave(saveBtn.getAttribute('data-save-post')); if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile(); return; }
    var likeComment = t.closest('[data-like-comment]');
    if (likeComment) {
      var parts = likeComment.getAttribute('data-like-comment').split(':');
      var posts = normalizePosts(getPosts());
      posts.forEach(function (p) { if (p.id === parts[0]) p.comments.forEach(function (c) { if (c.id === parts[1]) { var i = c.likes.indexOf(state.currentUser.id); if (i === -1) c.likes.push(state.currentUser.id); else c.likes.splice(i, 1); } }); });
      setPosts(posts); if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      return;
    }
    var replyBtn = t.closest('[data-reply-comment]');
    if (replyBtn) {
      var rp = replyBtn.getAttribute('data-reply-comment').split(':');
      state.replyTo[rp[0]] = rp[1]; state.openComments[rp[0]] = true;
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      var form = document.querySelector('[data-comment-form="' + rp[0] + '"] input'); if (form) form.focus();
      return;
    }
    var delComment = t.closest('[data-delete-comment]');
    if (delComment) {
      var dc = delComment.getAttribute('data-delete-comment').split(':');
      var posts2 = normalizePosts(getPosts());
      posts2.forEach(function (p) { if (p.id === dc[0]) p.comments = p.comments.filter(function (c) { return c.id !== dc[1] && c.parentId !== dc[1]; }); });
      setPosts(posts2); if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile();
      return;
    }
    var msgBtn = t.closest('[data-message-user]');
    if (msgBtn) { openChat(msgBtn.getAttribute('data-message-user')); showView('chat'); return; }
    var convoBtn = t.closest('[data-open-chat]');
    if (convoBtn) { openChat(convoBtn.getAttribute('data-open-chat')); return; }
    if (t.closest('#chat-back')) { state.chatWithId = null; renderChat(); return; }
    if (t.closest('#logo-link')) { e.preventDefault(); if (state.currentUser) showView('feed'); return; }
    var notifOpen = t.closest('[data-notif-open]');
    if (notifOpen) { var np = notifOpen.getAttribute('data-notif-open'); if (np) { state.highlightPostId = np; state.openComments[np] = true; showView('feed'); } return; }
    var showFollowers = t.closest('[data-show-followers]');
    if (showFollowers) { state.followListKind = 'followers'; renderProfile(); return; }
    var showFollowing = t.closest('[data-show-following]');
    if (showFollowing) { state.followListKind = 'following'; renderProfile(); return; }
    if (t.closest('#profile-avatar')) { $('profile-avatar-input').click(); return; }
    if (t.closest('#profile-cover')) { if (state.profileUserId) return; $('profile-cover-input').click(); return; }
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    var postId = form.getAttribute('data-comment-form');
    if (postId) {
      e.preventDefault();
      var input = form.querySelector('input'), text = input.value.trim();
      if (!text) return;
      var posts = normalizePosts(getPosts());
      for (var i = 0; i < posts.length; i++) if (posts[i].id === postId) {
        var parentId = state.replyTo[postId] || null;
        posts[i].comments.push({ id: uid(), authorId: state.currentUser.id, text: text, createdAt: Date.now(), likes: [], parentId: parentId });
        if (posts[i].authorId !== state.currentUser.id) addNotification(posts[i].authorId, state.currentUser.id, 'comment', postId, state.currentUser.displayName + ' commented: ' + text.slice(0, 80));
        break;
      }
      setPosts(posts); delete state.replyTo[postId]; touchActivity();
      if (state.view === 'feed') renderFeed(); else if (state.view === 'profile') renderProfile(); else if (state.view === 'explore') renderExplore();
    }
  });
  document.addEventListener('contextmenu', function (e) {
    var likeBtn = e.target.closest ? e.target.closest('[data-like]') : null;
    if (likeBtn) { e.preventDefault(); openReactionPicker({ kind: 'post', id: likeBtn.getAttribute('data-like') }, likeBtn); }
  });

  /* ---------- wire up ---------- */
  $('tab-login').addEventListener('click', function () { switchAuthTab('login'); });
  $('tab-register').addEventListener('click', function () { switchAuthTab('register'); });
  $('login-form').addEventListener('submit', handleLogin);
  $('register-form').addEventListener('submit', handleRegister);
  $('logout-btn').addEventListener('click', handleLogout);
  $('post-text').addEventListener('input', function () { $('post-count').textContent = String($('post-text').value.length); });
  $('post-text').addEventListener('keydown', function (e) { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleCreatePost(); });
  function handleCreatePost() {
    var text = $('post-text').value.trim();
    if (createPost(text, state.pendingPostImage)) { $('post-text').value = ''; $('post-count').textContent = '0'; state.pendingPostImage = null; $('post-image-preview').innerHTML = ''; $('post-image-preview').hidden = true; $('post-image-remove').hidden = true; showError($('post-error')); renderFeed(); }
  }
  $('post-btn').addEventListener('click', handleCreatePost);
  $('post-image-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    compressImage(f, 1200).then(function (url) { state.pendingPostImage = url; $('post-image-preview').innerHTML = '<img src="' + url + '" alt="Photo preview">'; $('post-image-preview').hidden = false; $('post-image-remove').hidden = false; }).catch(function (err) { showError($('post-error'), err.message); });
  });
  $('post-image-remove').addEventListener('click', function () { state.pendingPostImage = null; $('post-image-input').value = ''; $('post-image-preview').innerHTML = ''; $('post-image-preview').hidden = true; $('post-image-remove').hidden = true; });
  $('feed-filter-all').addEventListener('click', function () { state.feedFilter = 'all'; $('feed-filter-all').classList.add('active'); $('feed-filter-following').classList.remove('active'); renderFeed(); });
  $('feed-filter-following').addEventListener('click', function () { state.feedFilter = 'following'; $('feed-filter-following').classList.add('active'); $('feed-filter-all').classList.remove('active'); renderFeed(); });
  $('explore-search').addEventListener('input', function () { state.exploreQuery = $('explore-search').value; renderExplore(); });
  $('notif-mark-all').addEventListener('click', function () { markNotificationsRead(); renderNotifications(); toast('All notifications marked as read'); });
  $('message-form').addEventListener('submit', handleSendMessage);
  $('message-text').addEventListener('input', function () {
    if (!state.chatWithId) return;
    var typing = load(KEYS.typing, {});
    typing[state.currentUser.id + '-' + state.chatWithId] = { at: Date.now() };
    save(KEYS.typing, typing);
  });
  $('message-image-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f || !state.chatWithId) return;
    compressImage(f, 1200).then(function (url) { sendChatMessage('', url); }).catch(function (err) { toast(err.message); });
    e.target.value = '';
  });
  $('profile-form').addEventListener('submit', handleSaveProfile);
  $('profile-edit-toggle').addEventListener('click', function () {
    var form = $('profile-form'); form.hidden = !form.hidden;
    if (!form.hidden) { $('profile-name-input').value = state.currentUser.displayName; $('profile-bio-input').value = state.currentUser.bio || ''; }
  });
  $('profile-tab-posts').addEventListener('click', function () { state.profileTab = 'posts'; renderProfile(); });
  $('profile-tab-saved').addEventListener('click', function () { state.profileTab = 'saved'; renderProfile(); });
  $('profile-view-grid').addEventListener('click', function () { state.profileView = 'grid'; renderProfile(); });
  $('profile-view-list').addEventListener('click', function () { state.profileView = 'list'; renderProfile(); });
  $('profile-follow-btn').addEventListener('click', function () { if (state.profileUserId) { toggleFollow(state.profileUserId); renderProfile(); } });
  $('profile-message-btn').addEventListener('click', function () { if (state.profileUserId) { openChat(state.profileUserId); showView('chat'); } });
  $('profile-avatar-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    compressImage(f, 400).then(function (url) {
      var users = getUsers(); users.forEach(function (u) { if (u.id === state.currentUser.id) u.avatar = url; });
      setUsers(users); state.currentUser.avatar = url; applyLoggedInUI(); renderProfile(); toast('Profile photo updated');
    }).catch(function (err) { toast(err.message); });
    e.target.value = '';
  });
  $('profile-cover-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    compressImage(f, 1200).then(function (url) {
      var users = getUsers(); users.forEach(function (u) { if (u.id === state.currentUser.id) u.cover = url; });
      setUsers(users); state.currentUser.cover = url; renderProfile(); toast('Cover photo updated');
    }).catch(function (err) { toast(err.message); });
    e.target.value = '';
  });
  $('create-sheet-close').addEventListener('click', closeCreateSheet);
  $('create-sheet').addEventListener('click', function (e) { if (e.target === $('create-sheet')) closeCreateSheet(); });
  $('create-text').addEventListener('input', function () { $('create-count').textContent = String($('create-text').value.length); });
  $('create-image-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    compressImage(f, 1200).then(function (url) { state.pendingCreateImage = url; $('create-image-preview').innerHTML = '<img src="' + url + '" alt="Photo preview">'; $('create-image-preview').hidden = false; $('create-image-remove').hidden = false; }).catch(function (err) { showError($('create-error'), err.message); });
  });
  $('create-image-remove').addEventListener('click', function () { state.pendingCreateImage = null; $('create-image-input').value = ''; $('create-image-preview').innerHTML = ''; $('create-image-preview').hidden = true; $('create-image-remove').hidden = true; });
  $('create-post-btn').addEventListener('click', function () {
    var text = $('create-text').value.trim();
    if (createPost(text, state.pendingCreateImage)) { $('create-text').value = ''; $('create-count').textContent = '0'; state.pendingCreateImage = null; $('create-image-preview').innerHTML = ''; $('create-image-preview').hidden = true; closeCreateSheet(); showView('feed'); toast('Posted'); }
  });
  $('create-story-btn').addEventListener('click', function () {
    var text = $('create-text').value.trim();
    createStory(text, state.pendingCreateImage).then(function (ok) {
      if (!ok) return;
      $('create-text').value = ''; $('create-count').textContent = '0'; state.pendingCreateImage = null; $('create-image-preview').innerHTML = ''; $('create-image-preview').hidden = true; closeCreateSheet(); showView('feed'); toast('Story shared — it disappears in 24 hours');
    });
  });
  $('story-viewer-close').addEventListener('click', function () { $('story-viewer').hidden = true; renderStories(); });
  $('story-viewer-prev').addEventListener('click', function () { if (state.storyIndex > 0) { state.storyIndex--; renderStoryViewer(); } });
  $('story-viewer-next').addEventListener('click', function () { if (state.storyIndex < state.storyList.length - 1) { state.storyIndex++; renderStoryViewer(); } else { $('story-viewer').hidden = true; renderStories(); } });

  window.addEventListener('storage', function (e) { if (e.key && e.key.indexOf(NS) === 0) poll(); });
  setInterval(poll, 3000);
  setInterval(function () { if (state.currentUser) touchActivity(); }, 60000);

  /* ---------- init ---------- */
  normalizeUsers(getUsers());
  normalizePosts(getPosts());
  state.currentUser = getSessionUser();
  state.lastSnapshot = snapshot();
  if (state.currentUser) { touchActivity(); applyLoggedInUI(); } else showView('auth');
})();
