# ACVX — Many agents. One workspace.

<img src="outputs/brand-acvx/acvx-mark.svg" width="72" alt="ACVX">

**English** · [Tiếng Việt](README.vi.md)

**[ACVX · Latest release](https://github.com/a365ngay/ACVX/releases/latest)** · [Install](#install) · [Desktop guide](desktop/README.md) · [Packaging](.github/workflows/desktop.yml) · [☕ Buy me a coffee](#buy-me-a-coffee)

[![Download Windows x64 (.exe)](docs/downloads/exe.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_x64-setup.exe) [![Download macOS Apple Silicon (.zip)](docs/downloads/zip.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_aarch64.zip) [![Download Debian / Ubuntu x64 (.deb)](docs/downloads/deb.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.deb) [![Download Linux x64 (.AppImage)](docs/downloads/AppImage.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.AppImage)

macOS signed by IOC and notarized by Apple · [SHA-256](https://github.com/a365ngay/ACVX/releases/latest/download/SHA256SUMS-desktop.txt)

### One workspace for your AI coding agents.

**ACVX** is a free, open-source desktop workspace for developers who use multiple AI coding agents, accounts and projects. Bring your existing CLI tools and accounts together, continue work across sessions, coordinate agents and stay in control of changes to your code.

**Current release: [v2.6.0](https://github.com/a365ngay/ACVX/releases/tag/v2.6.0)** · MIT · Local-first · Windows / macOS / Linux

## Why ACVX?

- **One workspace, many agents:** switch tools without juggling terminals and applications.
- **Account routing:** move to eligible accounts when quota or sign-in errors occur, with controlled context handoffs and permissions.
- **Goes on by itself when there is quota again (off by default):** turn it on in **Settings → Routing**. When every account is out of quota, the turn waits and goes on once an account can be used again; messages you send meanwhile go after it. ACVX keeps the computer from going to sleep by itself while it works and waits. It does not go on by itself when the wait is over 24 hours, when a step's result is not known, for team turns or for workflow steps.
- **Project-centered history:** find conversations from multiple CLIs and IDEs and continue with a suitable agent.
- **Control your code:** inspect diffs, approve tools, undo eligible changes and isolate team work with Git worktrees.
- **Learning from feedback:** keep project-specific lessons that you can inspect, edit, disable or forget.
- **No extra ACVX subscription:** use your existing subscriptions or API keys; provider charges and limits still apply.

## Features

### 🤖 Agents and account routing

| Agent | Connection |
| --- | --- |
| Claude Code | Claude CLI sign-in |
| Codex | Codex CLI sign-in |
| Antigravity | Personal Google account; one per OS user |
| Gemini | API key |
| ZCode | ZCode sign-in (Windows) |
| GLM, DeepSeek | API key through Claude Code |
| Custom | Anthropic-compatible API through Claude Code |

- Choose agent, model and effort per chat; manage multiple accounts where supported, with the quota left and reset times when available.
- **Quota history on this computer (off by default, Codex accounts):** turn it on in **Settings → Accounts & models**. The account card then says by how many percentage points quota went down between two readings and how many turns ACVX recorded meanwhile. That may include use outside ACVX. ACVX does not work out what one turn costs, as the provider does not publish how that is counted. Kept for 30 days at most, without your email, and sent nowhere.
- Route by priority, least used or soonest reset; restrict accounts per project.
- The agent menu suggests a better suited account when there is a clear reason, and says it. ACVX never switches on a suggestion.
- Failover prefers the same platform, then another platform if enabled. Handoffs have bounded context, disclose omissions and let you edit retained constraints. Messages with uncertain delivery are not automatically resent.
- Reuse warm Claude and Codex processes when appropriate; install missing CLIs when a supported installer is available.
- Update Claude Code, Codex and Gemini CLI right in Settings (copies installed with npm), only while no turn runs. If the new version does not start, ACVX puts the old one back. Updating by itself is optional and off by default.

### 💬 Chat and change control

- Streaming replies, task lists, subagent steps, background tasks, tool status and Allow/Deny cards; permission behavior depends on the CLI.
- Send messages and files while agents work, edit queued messages before delivery, and stop a turn while preserving completed work.
- **Retry and Edit:** work in the open chat, as in the Claude apps. The conversation goes back to just before that message, and the message is sent again (as it was, or as you changed it) with its attachments; the messages after it leave the chat. The agent's own session goes back with it: Claude (and the services that run through Claude Code) resumes its session at that point, Codex continues in a fork of its thread from before that turn. Gemini CLI, Antigravity, ZCode, and Codex without its app server start a new session with the messages that remain. For files the removed turns changed, ACVX asks whether to keep them or undo them.
- **Branch:** create a separate chat with the history up to that message and its reply, without changing the original. The agent starts a new session with prior context.
- Attach up to 10 items, drag folders (up to 5,000 files each), use `@` for project files and `/` for skills.
- Inspect unified or side-by-side diffs, open files in VS Code and undo eligible files or turns through separate checkpoints. Delete idle chats to recoverable Trash.
- **Verified or not:** each change card says whether the result was checked, from tests or builds that really ran and not from what the agent says: verified, partly passed, not verified or check failed. Set a check command per project.
- **What the agent says, checked:** below a reply, ACVX holds claims such as "all tests pass" or "updated `a.js`" against the steps, exit codes, test counts and files it saw itself. It also names changed files the reply left out, tests that failed without a word, and parts of your list that may be missing. Fixed rules, no AI and no tokens; it reads Vietnamese and English and can miss things. Optionally it asks the agent once to prove what does not hold (off by default, one more turn). Results go into a hash-chained log per chat: `acm claims` tells whether it was changed afterwards (it is not signed).
- Closing the window need not stop a turn. Recover eligible interrupted work and ask for confirmation when recovery is uncertain. Windows notifications for completion, failure or approval.
- **Acceptance:** a list of what the work has to do, taken from your message and edited by you. Each line is shown by the project's check, by a command of its own, or by you. A result counts only for the files it was made with: when they change, the line says so and has to be checked again. An agent that had no part in the work can read the code against the list; what it says is a note and never marks a line as done.
- **Hand the work to another agent:** ACVX stops the running agent, waits until it has ended, and gives the next one a brief you can edit. A step that may have run already is named, and you confirm before anything goes on.
- When a turn is cut off (ACVX closed, quota used up, signed out), a step that may already have run is never run again by itself: ACVX names it and waits for you. The next account is told which steps are done.

### 📂 Projects and shared history

- **Board:** what waits for you in every project, what is running and what was done lately. Allow or deny right there. Two chats that change one file while both run are told at once.
- **Daily brief (off by default):** once a day, on the Board, what waits for you, what failed and how many turns were done in the projects you choose. It is made while ACVX is open, uses no AI and sends nothing.
- **Review packages (off by default):** ACVX runs the project’s check on a clean copy of exactly the files one turn changed. You see the change, the command, its result and whether it still counts, then approve or return it. An out-of-date result cannot be approved. The decision is only recorded: no commit, no push.
- Group ACVX chats and history from Claude, Codex, Gemini, Antigravity, ZCode, VS Code (Copilot Chat) and Cursor by project folder.
- Accent-insensitive full-text search, live indexing, reopen sessions or transfer context to another agent. Native session resumption depends on provider support.
- **Change a project's folder** after you moved or renamed it: chats, name, accounts, undo points, lessons and the Claude, Codex and Gemini history go along.
- **Carry one project to another computer:** put its history into the project folder, copy the folder, add it there and take the history in; paths change by themselves. You can also export and import everything, never logins or API keys.
- **Storage is cleared when you say so:** see what would leave the undo store, then agree, or turn on clearing every day. The three latest changes of each project always stay; chats and the project's own files are never touched.

### 👥 Agent teams

```text
Request → Planner → Parallel workers → Reviewer / Test → Fix → Verdict
```

- Assign roles to different agents or accounts; use Default, Jira BA → Dev → Test, Bug fix, UI, Website, Slides, Video or custom presets.
- Isolate tasks in Git worktrees when configured; inspect retained copies, preserve patches before deletion and resolve conflicts.
- Tasks that name the same file run one after the other. If two agents change one file at the same time anyway, ACVX says so and asks the reviewer to look. A failed or stopped task keeps what it did. When tasks share one folder, files changed by a command are not noticed.
- **Integration gate (off by default):** ACVX runs the project's check on the merged result before each review; without a pass the team's run does not count as passed. Or let the team work in a copy: you see the whole change and its check, then apply or discard it. Files that no longer fit are named and left alone.
- **Goes on where it was cut off:** the plan and each finished task are kept on disk. After a restart the team does not plan again or repeat what is done; it asks when a task was under way.
- **On the Board:** what each team does in a project, who has which task and files, what is blocked and by what, and results that wait for your approval.
- Limit calls, with soft time and token budgets. Distinguish passed, failed and unverified outcomes; missing review is not success.
- Optionally try two approaches on a difficult task and review the evidence. If neither is good enough, retain both copies for inspection.
- Teams and two-approach trials are off by default. Teams suit complex work and can cost more than solo runs on small tasks.

### 🧠 Controlled learning

- Personal Learning extracts lessons from feedback in selected history, daily or on demand; it may use your Claude or Codex quota.
- Team execution experience records which changes helped, hurt, had no effect or were confounded after fix rounds.
- **Memory you write:** what agents should remember, for all projects or just one. Every account and team role gets it, also with learning off. Pause, change, move or delete entries; a reply says which ones were sent.
- Inspect evidence, edit, delete, disable or forget project-specific lessons; apply relevant lessons only when enabled.
- Controlled lesson trials, automatic muting and measuring whether lessons help (chats with them against chats without) are experimental, off by default. Learning does not fine-tune the underlying model or guarantee that mistakes never recur.

### ⚡ Automation, context and costs

- **Workflows:** steps you use again and again, each with its own permission whatever the chat is set to. A workflow waits for you when a step does not succeed or the agent asks something. Type `/flow`.
- Schedule messages daily, on weekdays or at intervals; share skills and MCP servers across compatible accounts.
- **MCP servers that wait cost little:** the desktop app holds each one's place with a small program and starts the server at its first use. On Windows, 35 waiting ones took 21 MB of private memory instead of 785 MB.
- **Attended job queue (experimental, off by default):** turn it on per project on the **Board**. Plan up to 3 jobs for one Codex account and name the files each may write. You start every job; it works on its own copy of the current commit, without network, Git writes or your secrets, and you see the changes and the check before anything is written into the project. ACVX tries these limits before every job; where Codex does not hold them it only keeps the plan and runs nothing (on Windows without Codex's elevated sandbox this is the case; macOS held all of them when tried). Not meant for unattended nights yet.
- Normal, Balanced and Most compact context modes, an 80% budget warning and optional lightweight models for short requests.
- **What it waits for:** when a turn waits for more than 2 seconds, the chat says at which step and for how long (another snapshot, the first state of a project, the browser, the agent starting). Reports has **Where do you usually wait?**, the steps in order of all the time waited in the last 7 days; only names of steps and times are kept, on this computer.
- Reports for runs, time, tokens and API-equivalent costs when available, including failed, stopped and retried runs; missing usage is not treated as zero cost. An estimate shows the tokens ACVX itself adds.

### 🛠️ Browser, desktop and phone

- Browser control via a separate profile, remote debugging or extension.
- Android control: a chat works in the emulator you already have, with your own apps and sign-ins in it, and you watch and touch it in ACVX.
- Desktop control on Windows, macOS and Linux (X11; both experimental, off by default) through MCP with a visible overlay and pausing when the user takes over.
- [ACVX Remote](remote/README.md) (experimental): pair a phone, follow chats, send messages/images, stop turns and approve tools with separate grants; Cloudflare tunnel or dedicated relay, optional push notifications.
- **Telegram bot (off by default):** connect your own bot in **Settings → Advanced → Telegram** and pair your account. It tells you when an agent waits for you, asks something, fails or finishes. Give it work by chat, with a separate switch: `/chats` chooses a chat, `/new` starts one, `/stop` stops the turn, and you are told when it is done. By default the bot names a chat only by its number and says its state; chat names, answers, questions and file names come once you turn on sending the full content there. With that on, when an agent asks you to choose, the question comes with buttons; use Reply on it to answer in your own words. A Reply to any message about a chat goes to that chat. You can send pictures and files up to 20 MB, see the last reply (`/last`), start a chat in another project (`/projects`), see the names of changed files (`/changes`), and send the agent’s proposed next message with one tap. An order never gets more permission than its chat has, the right to give one is looked at again when it is carried out, and steps are still approved on the computer or the phone page. On Linux it needs the desktop's keyring and `secret-tool` (package `libsecret-tools` on Ubuntu and Debian, `libsecret` on Fedora and Arch). ACVX must be running; an order older than 10 minutes is not carried out. Whoever can use your Telegram account can give orders, and messages pass through Telegram's servers without end-to-end encryption.

### 🔐 Local-first, security and experience

- Tauri 2, bundled Node.js, 10 languages, 7 themes, appearance controls and signature-verified updates.
- Local backend on `127.0.0.1`, per-run token and data in `~/.acm`. Content needed for inference is still sent to the selected provider.
- **Data safety:** when the disk fills up or the data folder is locked during a turn, the reply is kept and written later. When a power cut damages a file, accounts, settings, projects and the chat list come back from their last copy and the other chats still open. The messages of a chat get a second copy once you turn on **Copy chats after each turn** in Settings → Data & migration: a chat whose file is damaged or gone is brought back from it as a new chat. The copy is on the same disk, so it does not replace a backup elsewhere, and it is off until you turn it on. A copy counts as compared only once it is written; **Check the copy** compares each part with the chat and says when the copy differs. A copy written by 2.1.0 and not compared since is written again at the next copy.
- **Reopening safely:** when ACVX's server ends by itself, the window says so and offers **Reopen safely**. ACVX never starts it again by itself. Schedules, queues, Telegram and turns waiting for quota stay locked until you leave safe mode, and a list shows what was cut off, which files changed and whether the request may have run. When the server still runs but has not answered for most of a minute, the window says so: wait, or press **Stop and reopen safely**. Only one server works on a data folder, `acm ui` included.
- Optional OS secret storage (DPAPI, Keychain, Linux keyring), off by default; API keys are excluded from transfers.
- Local diagnostics exclude chat content, keys, paths and account names. If ACVX's server ends by itself, **Record how the ACVX server ends** there (off by default) keeps times, exit codes and kinds of error on this computer for 7 days; it does not start ACVX again.
- A turn that may change files does not start until ACVX has saved a state to undo to. The first time in a large project this can take minutes; the chat says what it waits for, and Stop ends it. If it cannot, your request is kept and waits for you. A whole drive or your home folder is never recorded, so a turn there cannot be undone; you are told so.
- What was tried with real accounts: Claude, Codex and Antigravity on Windows. On macOS and Linux only the CLIs' options and protocol are checked, and turns use simulated agents. Not tried: Gemini with an API key, screen readers, sleep/wake. See [Releases](https://github.com/a365ngay/ACVX/releases) for version history.

## Screenshots

<p align="center"><img src="docs/screenshots/en/main-graphite.png" width="900" alt="ACVX: chats grouped by project, Claude and Codex in one history"></p>

<table>
<tr>
<td width="33%"><img src="docs/screenshots/en/new-chat.png" alt="Project picker for a new chat"></td>
<td width="33%"><img src="docs/screenshots/en/settings-accounts.png" alt="Quota per account"></td>
<td width="33%"><img src="docs/screenshots/en/settings-routing.png" alt="Routing and agent teams"></td>
</tr>
<tr>
<td align="center"><b>New chat</b>: a recent project or any folder</td>
<td align="center">Quota per account, paused automatically when used up</td>
<td align="center">Account routing and agent team presets</td>
</tr>
<tr>
<td width="33%"><img src="docs/screenshots/en/main-paper.png" alt="Paper light theme"></td>
<td width="33%"><img src="docs/screenshots/en/settings-appearance.png" alt="Appearance settings"></td>
<td width="33%"></td>
</tr>
<tr>
<td align="center"><b>Paper</b> light theme</td>
<td align="center">Appearance: 7 themes, accent colour, text size</td>
<td></td>
</tr>
</table>

<sub>Captured from version 1.4.8 on a demo machine with made-up data (projects, chats and accounts are samples).</sub>

## Install

### Desktop app (recommended)

See the [desktop build guide](desktop/README.md) and [packaging workflow](.github/workflows/desktop.yml).

| OS | File | Notes |
| --- | --- | --- |
| Windows 10/11 x64 | [.exe](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_x64-setup.exe) | Per-user install, no admin rights needed |
| macOS | [.zip](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_aarch64.zip) | Apple Silicon (ARM64) |
| Linux | [.deb](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.deb) · [.AppImage](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.AppImage) | x64 (AMD64) |

The app is built with **Tauri 2**: its own window on the system WebView, a tray icon and a bundled Node.js runtime, so the target machine doesn't need Node. If ACVX is already running on port 4317, the app reuses that service and leaves running turns alone. Unzip ACVX on macOS and drag it to Applications. The Windows installer is unsigned, so Windows SmartScreen may ask once. Build details: [desktop/README.md](desktop/README.md).

The interface ships in **10 languages**: Tiếng Việt, English, 简体中文, 日本語, 한국어, Français, Deutsch, Español, Português, ไทย. It follows the system language by default. Switch with the globe in the sidebar or **Settings → Appearance**. Chat content, project names and account names are never translated.

### From source (CLI)

```powershell
git clone https://github.com/a365ngay/ACVX.git
cd ACVX
npm link            # makes `acm` / `acvx` available everywhere (or run: node bin/acm.mjs ...)
acm init            # picks up the Claude/Codex accounts already signed in, builds ~/.acm/shared
acm index           # indexes all Claude + Codex + Gemini history (a few minutes the first time)
npm test            # optional: runs the test suite against throw-away folders
```

`acm init` **does not move or copy** your data: `~/.acm/shared/...` are junctions pointing at `~/.claude` and `~/.codex`.

## Phone access

[ACVX Remote (experimental)](remote/README.md) pairs a phone with up to 20 selected chats using a relay and a PWA. Choose **Turn on phone access** to run the built-in relay through a Cloudflare quick tunnel, or run `npm ci --prefix remote` and configure a dedicated HTTPS relay for a fixed address. Open **Settings → Advanced → Phone** (Cài đặt → Điện thoại), scan the QR code and compare both codes before approving on the PC. Access is read-only by default. Optional control allows sending images and follow-ups and stopping the current turn with the chat's existing privileges. Tool approval is a separate grant for one-off decisions. Push notifications are opt-in. Use a trusted relay, as it also serves the phone's JavaScript.

## Connect more agents

Open **Settings → Accounts** (Cài đặt → Tài khoản), select an agent and give each account a unique name.

| Agent | Setup |
| --- | --- |
| Antigravity | Google's successor to Gemini CLI, and the way to use a **personal Google account**. ACVX installs Antigravity CLI (`winget install Google.AntigravityCLI`) on first sign-in and opens Google's login. One Antigravity account per computer user (the sign-in lives in the OS keyring). Weekly quota shows like the other accounts. |
| Gemini | **API key only.** Get a key at [Google AI Studio](https://aistudio.google.com/apikey) and paste it when you add the account; ACVX installs `@google/gemini-cli` if it is missing. Google no longer serves personal Google sign-ins in Gemini CLI: for a personal Google account, add an **Antigravity** account instead. |
| GLM | Install Claude Code and enter a Z.ai API key. |
| DeepSeek | Install Claude Code and enter a DeepSeek API key. |
| Custom | Install Claude Code and enter an Anthropic-compatible API base URL, model name and API key. |

API keys are kept in a file only you can read. To keep them in the operating system's secret store (Windows DPAPI, macOS Keychain, the Linux keyring), turn on **Settings → Accounts & model → Where API keys are kept**. Turn it off and they go back to the file.

GLM, DeepSeek and custom services use Claude Code to run tools. Switching agents can send chat context to another service. Enable only accounts approved for your project data.

ACVX stores each key in the account’s local `acvx-key.json`. Protect that directory and re-enter keys after moving machines. Prefer the UI to keep keys out of shell history. The CLI supports `acm profile add <name> --provider gemini|glm|deepseek|custom` and `acm profile key <name> <key>`. For custom services, include `--base-url` and `--model`.

## Windows browser window launched from the CLI

```powershell
node bin/acm.mjs install-app     # creates an "ACVX" shortcut in the Start Menu + on the Desktop (once)
```

- Click **ACVX**: the server runs hidden on `127.0.0.1:4317` and the UI opens in its own Edge window (no tabs, no
  address bar, its own taskbar icon). About 1–2 minutes after the last window closes, with no chat turn or login
  running, the server exits by itself. Clicking the shortcut again while it runs just opens another window. On first
  run without `acm init`, the app initialises itself.
- **Tray icon**: hover to see how many chat turns / logins are running, left-click to open a window, right-click for
  **Open ACVX** / **Quit ACVX** (asks first if something is running). Windows 11 hides new tray icons under **^** —
  the first run shows a hint; drag the icon onto the taskbar to keep it visible. `acm ui` (server only) has no icon.
- **Turns run on the server**, not in the window: closing or reloading the window doesn't stop a turn; reopening the
  chat re-attaches to it (replays what was streamed, the timer keeps going). Only **Stop** stops a turn. Pulsing
  dots in the lists: orange = running in ACVX, green = the original session is running outside ACVX (Claude/Codex
  app or a terminal, written in the last 2 minutes).
- **Interrupted turns resume**: if ACVX dies mid-turn (hang, reboot, kill), the request is kept. Next start, a turn
  interrupted within the last 24 hours resumes once by itself (the agent is told to check what was done and finish),
  unless a step may or may not have run: then ACVX names it and waits. Those and older ones show a **Resume interrupted turn** button. Disable: `acm config set resumeInterrupted false`.
- **Appearance** (⚙ Settings › Appearance): system / dark / light mode, 7 palettes (Graphite, Midnight, Ink, Amber,
  Paper, Mist, Classic), accent colour, text size, density, reduced motion.
  Saved per machine, applied before first paint (no flash), synced across open windows.

No Electron, nothing to install. Run by hand with `node bin/acm.mjs app` (app) or `node bin/acm.mjs ui` (server only).

### Browser control

- A chat can drive a browser: ACVX's own Chrome profile, your everyday Chrome/Edge via **Remote debugging** (you
  click "Allow" on each connection), or via the **ACVX extension** (no prompt once installed). When a chat picks an
  everyday profile that has the extension, ACVX switches to the extension automatically; the first time it opens a
  marker tab to learn which extension belongs to which profile (the tab closes itself).
- Tabs an agent drives sit in an orange **"ACVX" tab group**; the group is removed when the turn ends (tabs stay).
  Tabs in your own groups are never moved. The extension reloads itself when ACVX ships a newer version.
- While an agent drives a page you see an **orange frame**, a bar **"ACVX is controlling the browser · opening /
  moving / clicking / typing / scrolling… / thinking about the next step"**, and the **agent's pointer** (an arrow
  with a ring and an **ACVX** tag) that glides along a curve before it clicks, with a ripple where it clicks and an
  orange box around the field being typed into. The overlay ignores the mouse, never shows up in the agent's own
  screenshots, isn't blocked by the page's Content-Security-Policy, survives navigation and is removed when the turn
  ends. Turn it off with `ACM_BROWSER_OVERLAY=off` before starting ACVX.

### Code mode (experimental)

- Turn it on or off in **Settings → Context & cost**; it is off by default. When on, the agent gets one more tool: it writes a
  piece of JavaScript that searches and reads many files in one call, and gets back only what that code returns.
- **Read-only.** The code runs in a process of its own that may not open files, start programs or see environment variables, and
  has no function that uses the network. Every read goes through ACVX: only files of the project folder, and none that may hold
  secrets (`.env`, keys, sign-ins). Each piece of code runs for at most 60 seconds.
- As this tool does not ask first, ACVX leaves it out of any turn where the agent's settings have rules that limit reading, and
  of chats opened on your home folder or the root of a drive.
- Works with Claude (GLM and DeepSeek too), Codex and Gemini. Antigravity and ZCode take no tools for a single chat. How many
  tokens it saves has not been measured.

### Android emulators

- A chat can use one of the **Android emulators you already have** (AVDs, made in Android Studio), with the apps and
  sign-ins in it. Choose it with the phone button beside the chat's browser; the button is there only if this computer has an emulator. ACVX installs, creates and wipes nothing.
- The emulator opens by itself when the agent runs, without a window of its own. Its screen is the **Android** tab of
  the side panel: watch the agent there, or tap, swipe and type yourself (accented text works).
- Claude, Codex and Gemini get the same tools: read what is on the screen, tap, type, scroll, drag, press a key, open an
  app, wait for a text. In **Ask first** and **Auto-edit files** mode ACVX asks you before each step (or once for the
  whole chat); **Plan** only looks; **Full access** asks nothing. The card says what will be pressed and in which app; if the screen
  changes while you decide, nothing is done. One chat at a time uses an emulator. The agents of a team cannot use it yet.
- **Your data stays.** ACVX always starts Android fresh (15 to 30 seconds) and closes it by switching Android off, as with
  the button of a real phone. It never loads a saved state (*quick boot*): an old one puts apps and sign-ins back to that time.
- An emulator that is already open is used as it is, and only you close it. One that ACVX opened closes when you quit
  ACVX, or after 30 minutes without use.
- If ACVX does not find the Android SDK: `acm config set android.sdk "C:\path\to\Sdk"`. Real phones and iPhones are not supported yet.

### UI at a glance

Chat list + search across all history (left), the chat with account-switch notices (centre), account cards with
5-hour / weekly quota bars, reset times, Reset / Sign in / Disable buttons and per-chat model / effort (right).
⚙ Settings: model/effort per platform and account, priority order, switching strategy, MCP, browsers, appearance.

### Projects: chats grouped by folder

The **Projects** tab groups every conversation by the **local folder** it worked in: ACVX chats with that working
folder, plus the original sessions of **every** Claude and Codex account run there (history is shared through the
hub, so the index sees them all). Counters: `C` = Claude sessions, `X` = Codex sessions, `acm` = ACVX chats.

Paths are normalised before grouping (`D:\Work\App` and `d:/work/app/` are one folder). A session that was imported
into, or continued by, an ACVX chat appears once, under that chat. Click an original session to open it as an ACVX
chat and continue with any account; "+ New chat in this folder" starts a new one. Temp folders are hidden by default.
Rename a group with ✎, drag groups (or Alt+↑/↓) to order them by hand; chats inside a group stay in real time order.

### Agent teams (multi-agent for one chat)

**When a team runs** (⚙ Settings → Advanced → Agent team, applies to chats that haven't chosen):

- **Always one agent** (default): a normal chat.
- **Decide per message**: a planner looks first. Questions and small jobs answer `{"simple":true}` and one agent
  handles them; bigger work goes to the team. Costs one short extra call per message.
- **Always a team**.

Each chat can override this in **This chat**. A message starting with `/team` always runs as a team, `/solo` always
as one agent. CLI: `acm config set team.mode auto`, `acm config set team.preset web`.

Each team message runs in steps:

1. **Plan** (Claude by default, read-only) reads the project and splits the request into at most N tasks; parallel
   tasks touch different files, dependent tasks declare `after`.
2. **Work** (Codex by default) runs the tasks, up to the "parallel" limit at once, spread over the accounts.
3. **Review & test** (Claude by default) checks the real result in the folder (reads files, runs tests), never edits.
4. Anything to fix goes back to the same agent session that did the task, then gets reviewed again ("fix rounds").

Every role can use auto, Claude, Codex or a specific account, with its own instructions; more worker roles can be
added. An agent that runs out of quota switches account (same platform first, then the other) like a normal chat. A
progress board shows what each agent is doing; the final plan, tasks and review are written to the chat history, so
later single-agent turns know what the team did. **Stop** stops the whole team.

- **Team presets**: *Jira: BA → Dev → Test*, *Bug fix*, *UI*, or the default; **Save preset** stores the current
  team (in `config.json`, key `teamPresets`).
- **Web / Slides / Video presets**: Codex ideates (concept, outline, script) and draws images with Codex's image tool
  (saved to `assets/`, each compressed under 500 KB); Claude codes, builds slides / scenes, assembles and runs the
  build/render; Claude reviews. Images, sections, slide groups and scenes run in parallel; the assembly task runs last.
- **Allowed commands** (per role): programs that role's Claude agent may run without asking, e.g. `npm, ffmpeg`; an
  MCP tool name such as `mcp__playwright__browser_navigate` allows exactly that tool. Naming a whole server
  (`mcp__playwright`) allows all its tools, including arbitrary-code ones like `browser_run_code_unsafe` — only do
  that for servers you trust. Other commands still show an **Allow / Deny** card; the planner is always read-only.
  Codex runs commands under its own sandbox.
- **Start tasks as soon as they are planned**: the planner emits each task as an `@@task {...}` line the moment it
  is settled and that task starts while the plan is still being written. The final JSON adds any missing tasks
  (same id never runs twice). This is a model instruction: if the model doesn't stream tasks early, the team simply
  starts after the plan.
- **One worktree per task** (optional; the folder must be a git repo with at least one commit): each parallel task
  works in its own copy under `~/.acm/shared/worktrees/`, created from the folder as it is now (including uncommitted
  changes and new files; `node_modules`, `.venv`… are linked). When a task finishes its changes are merged back as a
  patch, only if it applies cleanly; on conflict the worktree and a `.patch` file are kept and the team is told. ACVX
  never commits, switches branches or touches the project's index. Review runs on the merged project folder.
- **Execution experience** (Off, *Record only* by default, *Record and apply*): only a review that follows a fix
  round has a before/after contrast, so only that review is asked to add it. Each changed approach is marked helped,
  hurt, no effect or confounded, with at most one transferable lesson, and none when the record shows no clear
  contrast. Lessons with paths, URLs, secrets, commands or permissions are dropped. They are kept per project in
  `~/.acm/shared/experience-v1/` (60 entries at most). With *Record and apply* the planner sees up to three lessons whose
  situation matches the request, marked as data to verify rather than instructions. See the evidence, pause
  or delete them in Settings → Advanced → Learning, next to what ACVX learned from your own instructions.
- **Lesson effectiveness**: every run records which lessons it used, whether it passed first time and how many fix rounds
  it took (200 runs per project). Tests and builds the agents ran decide first, the reviewer's opinion after that, and a
  run you undo counts as failed. Runs are compared only with the same kind of task on the same platform, at least three
  on each side; otherwise it says "not enough evidence". A lesson whose runs do clearly worse is called *suspected* and you are told; it is not
  muted, because harder work may be the reason. For proof, `acm config set learning.holdout true` runs a trial: one
  matching lesson at a time is shown or held back by a coin, and looked at after 40, 80 and 120 runs. Only a lesson that
  fails such a trial can be muted by itself, and only with `learning.autoMute true`. Both are off by default.
- **Before it counts as done** (Advanced options of the team): *agent review only* (default), *run the project's check*, or *work in a copy, check, wait for
  your approval*. The last one needs a git repository with at least one commit; where no copy can be made, nothing runs. If the project
  changed since the team began, ACVX names the files and tells you to check again after applying. CLI: `acm config set team.gate check`.
- **Sparing mode** (bottom of the Board), for a computer with little memory: the tasks of a team run one after another.
- **Limits for a team run** (optional): most agent calls, minutes and new tokens. The last call is kept for the review. The
  number of calls is never exceeded; minutes and tokens are only known after each call, so ACVX says by how much they
  went over. Work that was cut short or not reviewed is reported as not verified.
- **Budget ceiling**: ACVX decides from the quota left, and the planner cannot raise it. With every account at 85% or
  more, tasks run one at a time and nothing is tried twice. With one roomy account left at 70% or more, two at a time.
- **Try two approaches** (off by default): the planner may mark at most one hard task. It runs twice in parallel in its
  own git worktrees, one lane told to follow a careful process and one to lean on domain knowledge, on a second worker
  agent when the team has one. The reviewer compares both diffs read-only, picks one (or neither, when both are
  bad: then nothing is merged and both copies are kept) and may list ideas to borrow; only the picked patch is merged. Without git, or with uncommitted conflicts, the task runs once as usual.
- **Strategy switch**: when review returns the same task a second time, the fix prompt asks the worker to state why
  the previous approach failed and try a different one.
- **Task kinds**: bugfix, ui, backend, docs, media or other. Bug fixes are asked to reproduce with a test first, UI to
  check real screens wide and narrow, backend to keep the API contract, media to reopen the output.

### Attachments, diffs and per-turn undo

- **Attachments**: 📎, paste an image (Ctrl+V) or drop files on the composer (up to 10 items, no size limit; drop a whole folder and its tree is kept, up to 5000 files; 100 MB per file from the phone). Files are
  stored in `~/.acm/shared/attachments/<chat>/`, never in the project. Claude reads them through `--add-dir`, Codex
  gets images through `--image`. In the desktop app, files and folders dropped or picked with 📎 (Files… / Folder…) are
  used **in place** by their real path, nothing is copied (like the Claude / Codex apps), and the agent is told to only
  read the originals. In a plain browser they are uploaded as above.
- **Pictures the agent looked at**: images an agent reads with a tool show as small thumbnails beside its steps; click to zoom.
- **What a turn changed**: before and after each turn ACVX snapshots the folder into a private git store,
  `~/.acm/shared/checkpoints/` (the project's `.git` is untouched; `node_modules`, `dist`, `.venv`… are skipped; no
  snapshots in Plan mode, on a drive root or the home folder). Under the answer a "Changed N files" card shows each
  diff, and **Undo** restores a file to how it was before the turn; files edited again afterwards are kept and
  reported: ACVX looks at the file again right before every attempt to replace it. Between the last look and the replacement there is still a very short
  moment the operating system gives no lock for; a save that lands exactly there can be overwritten. A file over 50 MB is only marked as changed: its content is not copied, so it has no diff and no undo. The same
  goes for the largest files when one turn brings more than 512 MB of new content. Before a turn this has up to 30 minutes and Stop ends it. Disable: `acm config set checkpoints.enabled false`.
- **Storage**: the undo store is what takes most of ACVX's space. Nothing leaves it unless you said so: in
  **Settings → Data & migration** click **Preview clearing** to see what would go and then agree, or turn on **Clear automatically
  every day**. ACVX 2.0 cleared every day unless you turned that off; from 2.1 on it is off until you turn it on. A round runs while
  no turn does and drops the copies of files over 50 MB, and of the largest files when a project's store is over 1 GB. Those files
  can no longer be undone; code and documents still can. Points older than 30 days (7 or 90 if you choose) go when that frees at
  least 50 MB; the three latest changes of each project always stay. A store unused for that long is removed whole only when you
  tick it and confirm, never by the daily round. Chats, attachments and the project's own files are not touched. The history of
  Claude Code and Codex themselves (`~/.claude`, `~/.codex`) is not ACVX's and stays.
- **Composer suggestions**: `@` inserts a project file path, `/` at the start picks a skill.
- **To-dos**: the agent's task list (Codex plans, Gemini write_todos; Claude ticks its steps off with `update_plan`, a tool
  ACVX gives it; Antigravity and ZCode write the `acm-plan` block ACVX asks for) shows as a checklist with its summary line;
  turn off with `ui.planCards: false`; sub-agent steps are indented (↳) and kept out of the answer.
- **Permission mode**: each chat has its own. A new chat starts with the one you last picked in its project; open chats
  and other projects keep theirs.
- **Windows notifications** when a turn finishes, fails, or needs your approval / decision (only when the ACVX window
  isn't in front).

### Accounts per project and selection strategy

The 🤖 button on a project group (or "Change…" in **This chat**) picks accounts for that folder: the chosen accounts
run first, in order; with **Only use these accounts** ACVX never switches to others. Applies to every chat and team
in the folder. Strategy in ⚙ Settings: **By priority**, **Least used**, or **Resets soonest** (`reset-soon`):
accounts with plenty of weekly quota left that reset soon go first, so nothing is wasted.

### Schedules and statistics

- **Schedules** (**This chat** → Schedules): send a message automatically every day, on chosen weekdays, or every N
  minutes (at least 15), up to 5 per chat — e.g. "Mon–Fri 08:30: summarise new Jira tickets assigned to me". They
  run while ACVX is open (an enabled schedule keeps the app from idling out). A run missed while ACVX was closed
  runs once on start; a busy chat runs it right after the current turn. Scheduled turns use the chat's permission mode.
- **Statistics** (gauge button in the top bar): turns, agent time and equivalent cost over 7/30/90 days, by day,
  account and project. Cost is the API price Claude reports (subscriptions aren't charged extra); Codex and
  Gemini report none, so they are left out. Failed, stopped and repeated runs count, and the report says for how many
  runs the numbers are unknown.

### Skill & MCP library: reuse what is already installed

`acm library` scans skills (`~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`, Claude plugin skills) and MCP
servers (`.claude.json`, Codex `config.toml`); `acm library apply` makes them usable from every account on both
platforms: skills are linked (junctions, not copies), MCP servers are added to ACVX's registry and written into each
account. Runs automatically on `acm init`, when adding an account and on app start (`acm library auto off` to
disable). `acm library undo` removes exactly what ACVX added.

Items ACVX can't handle are flagged instead of copied broken: **reinstall needed** (missing program / config file,
broken skill link), **needs you** (web servers that need an OAuth sign-in per platform), **not copied** (internal
servers of desktop apps). Rescan after fixing.

History is live: the app watches every account's transcript folders and indexes a session seconds after it is
written; the UI refreshes on change. Claude sessions show the title the Claude desktop app gave them. The index also
rescans on start and every 5 minutes (only new/changed files, in a worker thread so the UI never freezes); ↻ updates
now.

**Security**: the server listens on `127.0.0.1` only, accepts only `127.0.0.1` / `localhost` as Host, and every API
call needs a token generated on each start (embedded in the page), so other websites cannot drive your agents.

### Connecting accounts (Claude and Codex, many accounts, web sign-in)

In the app: **Accounts → Add account** → choose **Claude** or **Codex**, name it (e.g. `claude-2`, `codex-2`) →
**Add & sign in on the web**.

1. An "acm login <name>" window opens and launches the browser on the sign-in page (Claude: `claude auth login`,
   Codex: `codex login`). Each account lives in its own folder `~/.acm/profiles/<name>`.
2. **Pick the account you want to add.** If the browser is already signed in to another account on claude.ai /
   chatgpt.com, sign out there (or open the sign-in link in a private window) first. If the page shows a code, paste
   it into the "acm login" window.
3. The window reports `✓ <name> signed in: <email>`; press Enter to close. The account card turns **ready** with its
   email and quota. Repeat for each account.

The accounts already used on the machine (`~/.claude`, `~/.codex`) become `claude-main` and `codex-main`. Lost
login → **Sign in again** on the card. Remove: ⚙ Settings → Accounts → Remove (shared history is kept). Rename with ✎
or `acm profile rename <old> <new>` (the login folder stays, chats follow the new name).

From the command line:

```powershell
acm profile add claude-2 --provider claude --model opus --effort high --login
acm profile add codex-2  --provider codex  --effort xhigh --login
acm login codex-2 --device-auth   # Codex: device-code sign-in if the localhost callback is blocked
acm doctor
```

Each new account folder only keeps `.credentials.json` / `auth.json` (on macOS Claude keeps its sign-in in the keychain). History, skills, agents, plugins… are
**junctions to the hub**, so every account sees the same history. If an account already had its own history, ACVX
**merges it into the hub** (on a name clash the more complete copy wins; the other goes to
`~/.acm/shared/_conflicts/`, nothing is deleted).

## Terminal chat

```powershell
acm chat                         # new chat in the current folder
acm chat --resume 01a254c8       # load an old Claude/Codex/Gemini session and continue
acm ask "summarise this repo"    # one turn, no chat UI
```

In chat: `/pool`, `/quota`, `/use <account>`, `/auto`, `/model <name>`, `/effort <level>`, `/search <text>`,
`/resume <id>`, `/chats`, `/open <id>`, `/history`, `/reset`, `/help`. In a single-agent chat, send more text while the agent works. Claude Code, GLM, DeepSeek and custom endpoints receive it in the running process. Codex and Gemini interrupt the current step and resume the same session with your message. This can stop a running command. Messages with files go in too (the agent gets their paths). Team messages stay queued. Ctrl+C stops the terminal turn.

### Background tasks

Claude may leave a command (dev server, build, long test) or a sub-agent running in the background and answer
first. The turn then **stays open**: a **Running in background: N** card lists each task and the status line says
"Waiting for N background tasks". You can keep sending messages; the agent reads them right away. When the last
task ends the card turns into "Background tasks finished", Claude reports the result and the turn closes. **Stop**
also stops the turn's background tasks. Codex (`codex exec`) has no background tasks.

### Reusing chat sessions

ACM keeps up to three idle processes for Claude, GLM and DeepSeek combined and two for Codex.
Each belongs to one conversation and expires after five idle minutes. Configure `max` and
`idleMinutes` in `providers.claude.keepWarm` or `providers.codex.keepWarm` in `acm.json`.
Set `max` to zero to disable reuse. Saved values take precedence.

Codex chat uses `codex app-server` over stdio. Set `providers.codex.appServer` to `false` to use
`codex exec`. Browser turns, extra CLI arguments and team jobs still use `exec`. ACM can fall
back to `exec` if setup fails before submission. Gemini uses `--resume` and streams partial text.
All agents share change detection for MCP settings and transcript counts.

### Failover when a quota runs out

Every turn runs the agent headless, so ACVX can read
its errors. When an account reports **quota exhausted** (or **signed out**):

1. That account is parked until its reset time (from the error / quota API; 60 minutes if unknown).
2. The message is re-sent to **another account on the same platform**, **resuming the same session** (shared history).
3. When a whole platform is out, it switches to **the other platform**, with a summary of the latest turns and the
   path to the full transcript.
4. Back on the first platform, the agent is told **which turns it missed** before it gets the new message.

ACVX also skips accounts whose quota use is ≥ `switchAtPercent` (98% by default, so 2% or less is left) before sending.

```powershell
acm quota                                    # % left of 5-hour / weekly quota, and reset time per account
acm reset claude-2                           # clear "quota exhausted" / "needs sign-in"
acm pool --order claude-main,claude-2,codex-main --strategy least-used --cross on --switch-at 95
```

Quota comes from the same APIs the CLIs use (Claude `api/oauth/usage`, Codex `chatgpt.com/backend-api/wham/usage`)
with the login token already in each account's folder.

### Model and effort

Priority: **chat (`/model`, `/effort`)** > **account** > **platform** > the CLI default.

```powershell
acm config set providers.claude.model sonnet      # default for every Claude account
acm config set providers.codex.effort high
acm profile set claude-2 model=opus effort=max    # this account only
acm profile set claude-2 model=default            # clear the override
```

Effort: `low | medium | high | xhigh | max` (Claude); Codex per model (`low … max | ultra`, read from
`~/.codex/models_cache.json`). Unsupported levels step down to the nearest one (e.g. `ultra` → `max`). In the app the
model field is a list (Codex from its own model catalogue, Claude aliases `opus/sonnet/haiku` plus newer models);
"Enter another model…" accepts any id.

### Permissions when headless

- Claude: `providers.claude.permissionMode` defaults to `acceptEdits` (file edits allowed; shell commands that need
  permission are denied). Full trust: `acm config set providers.claude.permissionMode bypassPermissions`.
- Codex: `providers.codex.sandbox` defaults to `workspace-write`.
- The same permission mode does not hold every agent back equally. Claude asks you; Codex is stopped by a sandbox;
  Gemini, Antigravity and ZCode refuse what they would have asked. Headless, Gemini CLI would approve its own plan and
  go on with full access; ACVX forbids that (`src/gemini-policy.toml`), unless an administrator's policies on the
  machine make Gemini ignore ACVX's.
  **Settings → Accounts** shows this per agent and mode.

## History

```powershell
acm index                         # later runs only read changed files
acm search "dang nhap admin"      # accent-insensitive: also finds "đăng nhập"
acm sessions --cwd .              # recent Claude, Codex and Gemini sessions for this folder
acm show <id> --last 30
```

## Changing a project's folder

When you moved or renamed the folder outside ACVX, click the pencil at the project in the list (or **Change folder** when ACVX no
longer finds the old one) and pick the new place. Chats, name, order, accounts, check command, undo points, lessons and the Claude,
Codex and Gemini history go along. ACVX does not touch the files in the folder. Other projects that went to the same place are offered
too. Old messages stay as they were: an old path in them opens the file in its new place, and each agent is told once. It is refused
while a turn runs in the folder.

## Moving to another machine

**One project:** click the pencil at the project → **Put the history into the folder** → copy the whole project folder to the other
computer (drive, network, cloud) → add that folder to ACVX there. ACVX offers to take the history in and changes the old paths to the
ones on that computer.

- The pack is `.acvx/lich-su.acm.tar.gz` in the project folder, with the chats, attachments and original Claude, Codex and Gemini
  sessions of that project. These are your conversations: a `.gitignore` in `.acvx` keeps the pack out of git. Do not send it to
  anyone who should not read them.
- Work on over there and bring it back the same way: the newer copy of a chat is used, the other one is kept aside.
- Take a pack in only when you know where it comes from. It adds chats and sessions to that one project; permissions, schedules,
  accounts and check commands are not taken in. Undo points do not travel.

**Everything:** in the app, **Settings → Data & migration**. Or:

```powershell
acm export D:\acm-export.acm.tar.gz            # chats, project groups (names/order/accounts), attachments, trash
acm export D:\acm-export.acm.tar.gz --native   # plus the original Claude/Codex/Gemini history (can be several GB)
acm import D:\acm-export.acm.tar.gz --inspect  # what's inside, and the project root folders
acm import D:\acm-export.acm.tar.gz --map "D:\Code=E:\Work;C:\Users\old=C:\Users\new"
```

- **Not exported**: logins, MCP servers (may hold API keys), checkpoints and the search index (rebuilt on the new machine).
- The old machine's main accounts map to the new machine's main accounts; other accounts are recreated with the same
  names and need to sign in again.
- Path mapping (`--map`, or the table in the app) rewrites paths in chats, project groups and native history; Claude
  history moves to the folder Claude uses for the new path. The old home folder maps to the new one automatically.
- Import adds, never overwrites. The whole file is read and checked before anything changes, and an import that was cut off
  goes on at the next start. A chat that is on both sides is judged by what was said in it, not by its date: when one copy goes
  on from the other, the rest is added; when each went its own way, both stay, as two chats. A file that differs otherwise is
  not written over: the imported one goes to `~/.acm/shared/_conflicts/import-<time>/`. Importing the same file twice changes nothing.
- An imported chat brings no permission: its permission mode, always-allow rules and browser or Android access are set on this
  computer, and its schedules come switched off.
- The file is a plain `.tar.gz`. Windows `tar` opens it but skips file names with Vietnamese diacritics (ACVX itself
  imports everything).

## MCP, skills and Chrome

- Skills, agents, plugins, commands… are shared through the hub (see the diagram).
- MCP servers of the main Claude account are copied to the other Claude accounts; other Codex accounts use the main
  account's `config.toml`. Servers added through ACVX apply to **every** account on **both** platforms:

```powershell
acm chrome                        # Chrome with debug port 9222, own profile ~/.acm/chrome-profile
acm mcp preset chrome             # chrome-devtools-mcp attached to that Chrome (Claude + Codex)
acm mcp preset playwright         # or Playwright MCP attached to the same Chrome
acm mcp preset codex-agent        # Claude can call Codex as a tool
acm mcp preset claude-agent       # Codex can call Claude as a tool
acm mcp preset desktop            # the agent sees and drives the desktop of Windows, macOS or Linux X11 (mouse, keyboard, windows)
acm mcp preset desktop-view       # or view only: screenshots + window list
acm mcp add jira --command uvx --args "mcp-atlassian --env-file C:\x\jira.env"
acm mcp list | sync | remove <name>
```

**Desktop control** (Windows, [macOS](#desktop-control-on-a-mac) and [Linux with X11](#desktop-control-on-linux); nothing to install; **off until you turn it on**, once on each machine: in the app
open Settings → Advanced → Skill & MCP and click **+ Desktop control** or **+ Desktop view only**, or run
`acm mcp preset desktop`. Either way you confirm: the app asks again, the command line asks or needs `--yes`. Until then the agent has no such tool and says so): `src/desktop-mcp.mjs` gives the
agent `screenshot`, `list_windows`, `focus_window`, `click`, `move`, `drag`, `scroll`, `type` (Vietnamese works),
`key` (e.g. `ctrl+s`, `win+r`), `wait` and `done` (finished, hand the machine back). Coordinates are pixels of the
latest screenshot, so the agent screenshots before it clicks. Safety notes:

- The agent works on **the screen you are using**, like Claude/Codex computer use: an **orange frame**, a top bar
  **"ACVX is controlling the computer · clicking/typing… / thinking about the next step"**, the agent's pointer with
  a ring and an **ACVX** tag, ripples where it clicks. The mouse **glides along a curve** with human-like easing,
  presses have natural delays, scrolling goes notch by notch. The overlay ignores the mouse, never takes focus, never
  appears in the agent's screenshots and only repaints what changed. It does **not** time out: it goes away when the
  agent calls `done` or its turn ends. Off: `ACM_DESKTOP_OVERLAY=off` in the `desktop` server's `env`.
- **Watching remotely** (Chrome Remote Desktop, UltraViewer, TeamViewer, AnyDesk…): ACVX detects the remote session
  and keeps the overlay visible in the remote stream, hiding it for ~0.1 s while the agent takes a screenshot. Force
  a mode with `ACM_DESKTOP_OVERLAY=exclude` (always hidden from captures) or `remote` (always shown).
- **You grab the mouse/keyboard, or another window jumps in front**: the agent's next action waits until you have
  been idle for 1.5 s (the frame turns yellow, "paused"); even a drag in the middle of an agent move is stopped and
  redone afterwards. ACVX then brings the working window back, returns the pointer and tells the agent so it can tell
  you. If windows moved or closed, the agent must screenshot again first; after 30 s of you using the machine it
  stops and asks.
- Accented text is **pasted through the clipboard** (input methods like UniKey garble simulated keys); the previous
  clipboard is restored at once and the paste stays out of Win+V history. If what you had copied cannot be saved first, nothing is
  pasted and it stays where it is; the agent is told. Text, formatted text, HTML, files and pictures are given back; formats of one
  program only (Excel's own cells, for example) are not, and the agent is told which. If the desktop host is ended by force in the middle of a paste, the old content is lost.
- Claude in `acceptEdits` mode (default) asks for each action through an **Allow / Deny** card in the app; `acm ask`
  in a terminal has nowhere to ask, so actions are denied. **Always allow** on that card is remembered separately for looking and for
  controlling: allowing screenshots does not allow clicks or typing. It holds for this grant only: after you remove the server or turn it on
  another way, you are asked again.
- Codex (`codex exec`) calls MCP tools without asking for each step, so **Desktop control** applies to Claude only; Codex gets
  the view (`desktop-view`). To let Codex control, say so on the command line: `acm mcp preset desktop --targets claude,codex`.
  A machine that turned it on under 2.1.0 keeps its setting, so Codex can still control there: turn it on again to follow the new rule.
- Removed while an agent runs: the server reads the setting again before every action, so the next one is refused and the overlay goes away.
- It never types into or clicks password managers or the Windows sign-in dialog (KeePass, 1Password, Bitwarden…).
  Extend the list with `ACM_DESKTOP_DENY=a,b` in the `desktop` server's `env`. ACVX asks which window has the keyboard before every key
  combination, and before every 50 characters of a long text typed key by key, and once more right before the keys go out; when that cannot be told, nothing
  is typed. A long text stops when another window comes to the front. What comes to the front in the instant after the last look, or within
  those 50 characters, is not covered. The list stops clicks and typing, **not looking**:
  what such a window shows is in a screenshot of the screen.
- Windows blocks control of elevated (Administrator) windows, the lock screen and UAC.
- Remove: `acm mcp remove desktop`. An agent that is still running cannot go on with it, also when you turn it on again: the new permission counts from your next message.

#### Desktop control on a Mac

**Experimental:** tried on GitHub's machines only, not on users' own.

Everything above holds on macOS 14 and later too, with these differences:

- **macOS asks you for two permissions** the first time the agent uses it, and ACVX cannot give them to itself: *Screen & System
  Audio Recording* to look, *Accessibility* to use the mouse and keyboard. Turn them on for ACVX in System Settings → Privacy &
  Security (for your terminal, if you run `acm` from there). Until then the agent is told what is missing.
- Shortcuts use `cmd` (`cmd+s`). Letters are looked up in the keyboard layout you use, so `cmd+a` is right on a French keyboard too.
- **All** text is pasted, not only accented text: a Vietnamese input method rewrites plain letters as well. The clipboard is put
  back; where macOS does not let ACVX read it, nothing is pasted and it stays as it is.
- The overlay is left out of the agent's screenshots by macOS itself, so it stays visible to somebody watching remotely.
- It also keeps away from Passwords, Keychain Access, and macOS's own password and permission dialogs.
- The host is `native/desktop-mac`. The ACVX app carries it; from a source checkout build it once (`native/README.md`).

#### Desktop control on Linux

**Experimental:** tried on GitHub's machines only, not on users' own.

Everything above holds on an **X11** session too, with these differences:

- **Not under Wayland.** Programs there may neither see nor touch one another's windows, so ACVX does not offer it, and Settings says
  why. Choose the Xorg/X11 session on the login screen, then open ACVX again.
- **All** text is pasted, not only accented text: a Vietnamese input method rewrites plain letters as well. It goes in with
  `Shift+Insert`, which terminals take too. The clipboard and the selection of the middle button are put back, and what you had copied
  stays available after the agent is done. When either cannot be saved first (over 32 MB, or its program does not answer), nothing is pasted
  and it stays as it is. Of a picture offered in several formats, at least one is kept.
- The frame and the line of text go away for a moment while the agent takes a picture: X11 cannot leave a window out of one.
  `ACM_DESKTOP_OVERLAY` knows only `off` here.
- Your hand is told from the agent's by the device it comes from, also when you work through VNC.
- It also keeps away from Seahorse, KWallet, the password prompts of polkit, pinentry and ssh, and screen locks. A password prompt that
  the desktop shell draws itself (GNOME Shell, Cinnamon) cannot be told from the desktop. Into a window that names no program, nothing is typed.
- The host is `src/desktop/x11-host.mjs`. It talks to the X server itself: nothing to build or install.

ACVX only adds/removes the servers it manages (`.acm-mcp.json` in each home, a `# >>> acm managed mcp` block in
`config.toml`) and never touches servers you declared yourself.

## When something goes wrong

**Report → Diagnostics → Show the diagnostics report** lists versions, how long turns wait, Stop, account switches,
messages that may not have arrived, keys to enter again and copies left by teams. It holds counts only: no message,
key, path or account name. You see it before you save it, and it is never sent anywhere.

| What you see | What to do |
|---|---|
| "Not sure the agent got this" on a message | Open the chat and look at the agent's last reply, then choose send again or drop. ACVX never sends it twice by itself |
| "The server has stopped" | Press **Reopen safely**, look at **Interrupted work**, continue what you want, then leave safe mode. Nothing is sent again by itself |
| "git took too long" | The project has very many new files, or the disk is slow. Add a folder that needs no undo to `.gitignore`, then press **Resume interrupted turn** |
| "The ACVX server does not answer" | Wait if the computer is busy: the notice goes when the server answers. Otherwise copy what you have typed and press **Stop and reopen safely**; turns that are running are cut off |
| "The computer's key store could not open this key" | Unlock the store (Keychain, or the Linux login keyring) and send again |
| "The saved key cannot be read on this computer" | Enter the API key again: keys are sealed to one computer and user and are never exported |
| A team's result waits for your approval | The project has not changed. Open **Look and apply…** in the chat or on the Board |
| A team says **not verified** | Nobody confirmed the result: the review gave no verdict, or a limit was reached. The changes are kept; read the diff, or ask for a review |
| "Neither version is good enough", or two copies are left | Settings → Advanced → Agent teams: see each copy's changes, take what you need, then delete it. Its changes are then kept as a patch in `~/.acm/shared/worktrees/removed`; run `git apply <file>` in the project to get them back |
| A copy could not be merged | Commit or undo your own change to the same file, then merge the copy by hand |
| Codex can only read, on Windows | Codex needs a `[windows]` section with `sandbox = "unelevated"` in its `config.toml`; without it Codex falls back to read-only |
| Codex does not ask although you chose "ask" | That version cannot ask in this mode. ACVX stops before sending and offers the choices; it never continues with more access |
| All accounts are out of quota | The message names the first one to come back. A project bound to certain accounts does not use others |
| The app closed in the middle of a turn | Open the chat: what was done is kept. Continue or undo the turn |
| "Not sent: the ACVX data folder cannot be written to" | Free some disk space, or close what locks `~/.acm`. Keep ACVX open: what it could not write is in memory and is written as soon as that works |
| A file `acm.json.damaged` in `~/.acm` | The settings were damaged and came back from their last copy. Check your accounts, then delete that file |

Switch a part off without losing anything: next message suggestions, question cards (Settings), `keepWarm` (0: no process
kept between turns), `providers.codex.appServer false`, team "try two approaches", Learning. `acm config set ui.measure false`
stops the time measurements (kept on this computer for 30 days, without content).

**Updating and going back.** Close ACVX, copy `~/.acm` somewhere safe, then install the new version. **Going back to 2.0.0 is not safe.**
The data that was tried stays readable there, but that is not the same as safe: put your copy of `~/.acm` back instead of opening newer data with an older version. If you install the older version over it all the same, fields it does not know are
ignored. So are limits it does not know: a chat this version holds to looking ("plan") runs under 2.0.0 with all its account allows. Of two projects whose folders differ only in letter case (on a disk that tells them apart), one cannot be undone under 2.0.0. Before you go back to 2.0.0, turn **Clear automatically every day** off, and check that `~/.acm/acm.json` says `"storage": { "auto": false }`: 2.0.0 clears daily also when nothing is written there, and then removes the whole undo store of a project nobody used for the days set (30 by default). Let an import, a folder change or a CLI update that was cut off finish here first. `node tools/rollback-check.mjs v2.0.0` (from source) reports data, function, permissions and what it did not try, each on its own; with `--strict` it fails unless all three are a plain yes. End a workflow that waits in the middle of a step first: versions before 1.9 do not know workflows. A key that was moved into the key store has to be entered again in versions that have no key store.

**One data folder, one ACVX.** Best keep one ACVX open on a data folder. Two of this version wait for each other when they write to the history of a chat: what cannot be written yet is kept and goes in later, and Retry or Edit is refused when the history cannot be locked. Up to 2.1.2 a message could be lost when two were open and one of them used Retry or Edit; a version that old open beside this one can still lose one. In 2.1.3 a message that waited beside the history could be lost, come twice or in the wrong order after ACVX was cut off. What this version finds from then and cannot be sure about it keeps in `~/.acm/chat-left/doubt`. If ACVX is ended by force while a message waits, that message is lost.

**Checking the CLIs.** `node tools/cli-matrix.mjs --probe` (from source) checks that the installed Claude, Codex, Gemini and
Antigravity still speak the way ACVX expects. It calls no model and uses no login.

**When you deny a request.** Claude skips it and goes on. Codex usually ends the whole turn, because that is the only
choice it offers; the card tells you so beforehand. Send a new message to go on.

**Checking the page.** `node tools/ui-check.mjs` (from source) uses the chat with the keyboard alone, in Edge or Chrome with
a scripted agent, and measures smoothness and contrast. It needs no account and takes about 45 seconds.

## Notes

- **The Codex CLI on PATH must be recent enough** to read the `config.toml` written by Codex Desktop. If an older
  global `codex` fails to read it, update it (`npm i -g @openai/codex@latest`) or point
  `providers.codex.bin` at the `codex.exe` that ships with Codex Desktop (`acm config set providers.codex.bin <path>`;
  that path changes with every Desktop update).
- Codex marks sessions per account (`account_scoped`) and keeps its session catalogue in a per-home SQLite. If another
  Codex account can't resume a session, ACVX opens a new one with the context attached (no conversation is lost).
- Windows: folders use junctions (no admin rights needed), files use hard links. If a CLI overwrite splits a hard
  link, `acm doctor` reports it and `acm profile link <name>` re-links it.
- `acm run <account>` opens the original claude/codex UI with that account but does **not** fail over on quota;
  failover only exists in `acm chat` / `acm ask` and the app.
- Only use accounts you actually own; rotating accounts to get around limits may break a provider's terms of service.

## Code layout

```
bin/acm.mjs            CLI
src/brand.mjs          ACVX name, tagline and logo geometry (.ico, tray)
src/profiles.mjs       hub + accounts: junctions / hard links / merging old history
src/orchestrator.mjs   account choice, quota failover, cross-platform context hand-off
src/runners.mjs        one Claude (stream-json) / Codex (exec --json) turn, error classification
src/quota.mjs          quota-error detection, reset times, quota APIs
src/chat.mjs           terminal chat UI
src/web/server.mjs     local web server (API + NDJSON chat stream, token, account sign-in)
src/web/api-*.mjs      the API by topic: accounts, browsers, Android, chats, projects, teams
src/web/flows.mjs      workflows in chats (src/workflow.mjs: their states)
src/web/public/        web UI (plain HTML/CSS/JS, no build step; theme.js = appearance)
src/app.mjs            Windows app: Edge app window, idle exit, icon + shortcuts
src/tray.mjs           tray icon (hidden PowerShell NotifyIcon)
src/extension/         browser extension (Chrome/Edge, MV3)
src/code-mcp.mjs       code mode: the agent's tool (src/code/: isolated run, reading rules, on and off)
src/mobile/            Android emulators: find, open, see, touch (src/mobile-mcp.mjs: the agent's tools)
src/chats.mjs          chats + shared history (~/.acm/shared/chats)
src/history/           Claude/Codex/Gemini transcript readers, SQLite FTS5 index (+ background worker)
src/projects.mjs       chats + every account's sessions grouped by project folder
src/models.mjs         Claude/Codex model lists and per-model effort levels
src/mcp.mjs            shared MCP registry, synced into each account
src/chrome.mjs         Chrome with a debug port for MCP
src/desktop-mcp.mjs    desktop-control MCP (+ src/desktop/host.cs, host.ps1: Win32 via PowerShell; native/desktop-mac: macOS; src/desktop/x11-host.mjs: Linux X11)
test/                  npm test (throw-away folders, never touches real data)
```

## Buy me a coffee

ACVX is free and open source. If it saves you time, you can buy me a coffee ☕ — thank you!

<img src="docs/support/tpbank-vietqr.png" width="220" alt="VietQR for TPBank account 0233 5658 901, HOANG VAN HONG">

**TPBank** · **0233 5658 901** · HOANG VAN HONG<br>
<sub>Scan with any Vietnamese banking app (VietQR / NAPAS 247).</sub>

Outside Vietnam? Support via PayPal: **[paypal.me/hoanghong26](https://paypal.me/hoanghong26)**

## Contributing

`main` is protected: changes go through pull requests and need the owner's review. Fork, branch, run `npm test`,
open a PR — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
