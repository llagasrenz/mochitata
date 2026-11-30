# Mochitata

Mochitata is a Facebook- and Instagram-like social app — a soft place to share.

Create an account, log in, share stories and photo posts, react, follow people, explore, save posts, get notifications, and chat 1-to-1. It has a soft strawberry-mochi design and is mobile-first: bottom navigation on phones, top navigation on desktop.

## Features

- **Log in — its own screen** — a dedicated Login view with its own heading (“Welcome back”), username/email + password, a “Log in” button, and a “Don't have an account? Create one” link. Switching to Create Account clears the Login form and its errors, so nothing carries over incorrectly.
- **Create account — its own screen** — a dedicated Create Account view with its own heading (“Create your account”), display name, username, email, password and confirm password, a “Create account” button, and an “Already have an account? Log in” link. Switching back to Login clears the registration form and its errors.
- **Passwords & sessions** — passwords are hashed in the browser with SHA-256 and a per-user salt (via `crypto.subtle`) and are never stored in plain text. Your session persists in the browser until you log out.
- **Stories** — tap “Your story” or Create to share a text and/or photo story. Stories appear in a row at the top of the feed, open in a full-screen viewer (previous/next), expire after 24 hours, and show how many people viewed them.
- **Photo posts** — attach a photo to a post from the feed composer or the Create sheet. Photos are resized/compressed in the browser (max 1200px, JPEG) before they are saved, so they stay small in localStorage.
- **Feed** — write a post, see the newest posts first, and switch between All posts and Following (posts from people you follow, plus your own).
- **Reactions** — tap Like to like, or tap React (or long-press Like) to pick Love, Haha, Wow, Sad or Angry. Your reaction is stored per post, and counts are shown by type.
- **Comments** — comment on a post, reply to a comment, like a comment, and delete your own comments.
- **Follow** — follow/unfollow people from Explore or their profile. Profiles show followers/following counts, with lists you can open.
- **Share / repost and Save** — share a post to your feed as a repost, and save/bookmark posts. Saved posts live in the Saved tab on your profile.
- **Notifications** — in-app notifications for likes, reactions, comments, follows, reposts and new messages, with an unread badge on the bell. Opening Notifications marks them as read; there is also a Mark all read button.
- **Explore / Search** — search posts and people by text, browse a grid of photo posts, and discover people.
- **People** — browse everyone who has registered, see how many posts and followers each person has, search by name or username, follow, view their profile, or start a chat.
- **Chat** — 1-to-1 conversations with a conversation list showing the last message and unread badges. Send text or photo messages, react to a message, see Online / last-seen based on last activity, and a typing indicator when the other person is typing (polled from localStorage). Messages are marked read when you open a conversation.
- **Profile** — avatar and cover photo upload, bio, followers/following lists, post grid (Instagram-style) with a Grid/List toggle, Saved tab, and edit profile. Tap another person's name or avatar to view their profile, follow them, or message them.

## Validation — every form

All forms validate on submit, and on blur / input where helpful. Invalid fields get a red border and a clear inline error message under the field (`role="alert"`); the form is not submitted while invalid, and submit buttons are disabled while invalid after the first touch.

- **Log in:** username/email required; password required, at least 6 characters. A wrong login shows one generic message — “Incorrect username/email or password” — without revealing whether the account or the password was wrong.
- **Create account:** display name 2–50 characters; username 3–20 characters, letters/numbers/underscore/dot only, and unique; email required, valid format, and unique; password at least 8 characters with at least one letter and one number; confirm password must match. Each field shows its own error.
- **Post composer / Create:** text is required unless a photo is attached; max 1000 characters with a live character count; the Post button is disabled while empty. A story needs text or a photo, and story text is max 200 characters.
- **Comment:** required, no whitespace-only comments, max 500 characters, with an inline error under the comment box.
- **Chat message:** required, no empty/whitespace messages, max 1000 characters, with an inline error.
- **Profile edit:** display name 2–50 characters; bio max 150 characters with a live count; avatar/cover photos must be image files under 5 MB.
- **Search:** type at least 2 characters — a hint appears if you type only 1 character, and searching only runs from 2 characters.
- **Photos everywhere:** any uploaded image must be an image file (JPG, PNG, GIF or WebP) under 5 MB, otherwise a clear error is shown and the file is rejected.

## Mobile-first design

- Bottom navigation on phones: Home, Explore, Create (+), Alerts, Chat, Profile — touch-friendly, at least 44px tall, safe-area aware.
- Top navigation on desktop (720px and up), with the bottom bar hidden.
- Responsive feed, stories row, photo grid (3 columns), chat and profile layouts. No horizontal overflow at 390px width.
- Create is a bottom sheet on mobile and a centred sheet on desktop.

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

1. Push this repo to GitHub.
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Choose the `main` branch and the `/ (root)` folder, then save.
5. After a minute or two, your site will be live at `https://<your-username>.github.io/mochitata/`.

Every commit pushed to `main` automatically redeploys Pages — no manual deploy step is needed. The live site for this repo is <https://llagasrenz.github.io/mochitata/>.

## Important: how data is stored in this version

**This static version stores accounts, posts, stories, follows, saved posts, notifications and chats in the browser's `localStorage`, namespaced under `mochitata:` keys, on each individual browser/device.**

That means:

- An account created in Chrome on your laptop will **not** exist in Safari, on your phone, or in another person's browser.
- Posts, stories, follows and chats are only visible in the browser where they were created.
- Photos are stored as data URLs in localStorage, so very large photo libraries can fill browser storage — photos are compressed on upload to keep them small.
- Clearing the browser's site data will erase the accounts, posts, stories and chats stored there.
- The app starts completely empty — there are no fake users or posts.

This is different from the hosted Muse space version of Mochitata, which uses server storage, so accounts and posts are shared. To make accounts shared across devices and browsers here, a backend (server + database) would need to be added — this static site is the front-end only.

## Project structure

```
index.html        — single-page app: Auth, Feed, Explore, Notifications, Chat, Profile,
                    Create sheet, Story viewer, Reaction picker
css/styles.css    — strawberry-mochi design, mobile-first, bottom nav on phones
js/app.js         — all app logic: auth, stories, feed, reactions, comments, follows,
                    reposts, saved, notifications, explore, chat, profile, localStorage
README.md         — this file
```
