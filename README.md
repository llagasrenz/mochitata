# Mochitata

Mochitata is a Facebook-like social app — a soft place to share.

Create an account, log in, post to the feed, like and comment on posts, find people, and chat 1-to-1. It has a soft strawberry-mochi design, works phone-first with bottom navigation, and switches to a top navigation on desktop.

## Features

- **Create account & log in** — register with a display name, username, email and password; log in with your username or email + password. Passwords are hashed in the browser with SHA-256 and a per-user salt (via `crypto.subtle`) and are never stored in plain text. Your session persists in the browser until you log out.
- **Feed** — write a post, see the newest posts first, like/unlike, comment, and delete your own posts. Each post shows its author, time, like count and comment count.
- **People** — browse everyone who has registered, see how many posts each person has, search by name or username, and start a chat from a person's card.
- **Chat** — 1-to-1 conversations with a conversation list showing the last message and unread badges. Messages are marked read when you open a conversation, and the app polls for updates so new messages appear.
- **Profile** — edit your display name and bio, and see all of your own posts.

## How to run locally

No build step and no dependencies — just vanilla HTML, CSS and JavaScript.

**Option 1 — open the file directly:**

Open `index.html` in your browser.

**Option 2 — serve it locally (recommended, so `crypto.subtle` is always available):**

```bash
# Python 3
python3 -m http.server 8000

# or Node.js
npx serve .
```

Then visit <http://localhost:8000>.

## How to deploy via GitHub Pages

1. Push this repo to GitHub (see below).
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Choose the `main` branch and the `/ (root)` folder, then save.
5. After a minute or two, your site will be live at `https://<your-username>.github.io/mochitata/`.

## Important: how data is stored in this version

**This static version stores accounts, posts and chats in the browser's `localStorage`, namespaced under `mochitata:` keys, on each individual browser/device.**

That means:

- An account created in Chrome on your laptop will **not** exist in Safari, on your phone, or in another person's browser.
- Posts and chats are only visible in the browser where they were created.
- Clearing the browser's site data will erase the accounts, posts and chats stored there.
- The app starts completely empty — there are no fake users or posts.

This is different from the hosted Muse space version of Mochitata, which uses server storage, so accounts and posts are shared. To make accounts shared across devices and browsers here, a backend (server + database) would need to be added — this static site is the front-end only.

## Project structure

```
index.html        — single-page app: Auth, Feed, People, Chat, Profile
css/styles.css    — strawberry-mochi design, responsive, bottom nav on mobile
js/app.js         — all app logic: auth, feed, people, chat, profile, localStorage
README.md         — this file
```
