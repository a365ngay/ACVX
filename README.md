# ACVX — Many agents. One workspace.

<img src="outputs/brand-acvx/acvx-mark.svg" width="72" alt="ACVX">

**English** · [Tiếng Việt](README.vi.md)

**[ACVX · Latest release](https://github.com/a365ngay/ACVX/releases/latest)** · [Install](#install) · [Desktop guide](desktop/README.md) · [Packaging](.github/workflows/desktop.yml) · [☕ Buy me a coffee](#buy-me-a-coffee)

[![Download Windows x64 (.exe)](docs/downloads/exe.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_x64-setup.exe) [![Download macOS Apple Silicon (.zip)](docs/downloads/zip.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_aarch64.zip) [![Download Debian / Ubuntu x64 (.deb)](docs/downloads/deb.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.deb) [![Download Linux x64 (.AppImage)](docs/downloads/AppImage.svg)](https://github.com/a365ngay/ACVX/releases/latest/download/ACVX_amd64.AppImage)

macOS signed by IOC and notarized by Apple · [SHA-256](https://github.com/a365ngay/ACVX/releases/latest/download/SHA256SUMS-desktop.txt)

### Your AI coding agents, all accounts, one window. Agents that learn how you work, and a quota limit that no longer stops you.

**ACVX** is a free, open-source command center for AI coding agents. Chat with Claude Code, Codex, Gemini, Antigravity,
ZCode, GLM and DeepSeek in one window, using the accounts you already pay for. When one account hits its limit, ACVX
moves to the next account or platform and re-sends your message with full context, so you just keep working. Every
conversation from every agent and IDE lands in one searchable history, and ACVX learns from the corrections you make
so your agents stop repeating the same mistakes.

## Why ACVX

- **Quota limits stop being your problem.** Add as many accounts as you like. When one runs out or logs out, ACVX
  switches account, then platform, and carries on with full context. No copy-paste, no restart.
- **Agents that learn from you.** ACVX reads the corrections you gave in past chats, turns them into per-project
  lessons you can review, and adds the relevant ones to later turns. Your agents remember how you work and stop
  repeating mistakes you already fixed. Opt-in, runs on your own accounts.
- **Every agent in one window.** Pick agent, model and effort per message. See every account's 5-hour and weekly quota
  at a glance.
- **Never lose a conversation again.** Claude, Codex, Gemini, ZCode, Antigravity, VS Code and Cursor history in one
  place, grouped by project, searchable and resumable with any account.
- **A dev team in one message.** Plan → parallel work → review & test → fix, with Claude and Codex in different roles on
  the same task.
- **Use what you already pay for.** ACVX runs the official CLIs with your own sign-ins. No extra subscription, no ACVX
  fee.
- **Undo anything the AI did.** Per-turn diffs and one-click undo of a file or a whole turn, Git history untouched.
- **Clear costs.** A cap on the context handed to another agent, an 80% budget warning and cost reports by day, account and project.
- **Local-first and open source.** MIT-licensed, data on your machine, a server that only listens on `127.0.0.1`.

## How ACVX compares

Claude Code, Codex, Cursor and Copilot are great agents. ACVX is the layer **above** them that none of them provide on
their own.

| Situation | ❌ Without ACVX | ✅ With ACVX |
| --- | --- | --- |
| **Quota runs out mid-task** | Work stops. Switch account, paste the context again | Switches account, then platform, and **re-sends with full context**, automatically |
| **Several agents and accounts** | A terminal or app per agent, quota tracked in your head | **One window**, switch per message, a live quota card for every account |
| **Finding last week's chat** | Spread across up to 7 apps and IDEs | **One history**, by project, searchable, resume with any account |
| **A big task** | You orchestrate and copy output between tools | **Agent team** plans, works in parallel, reviews and fixes, mixing providers |
| **Paying for AI** | Another tool, often another subscription | **Your existing sign-ins**, ACVX itself is free |
| **The agent repeats a mistake you already corrected** | Explain it again, in every new chat and on every account | **Self-learning** turns your corrections into project lessons and reminds your agents in later turns |
| **Skills and MCP servers** | Set up again for every tool and account | **Set up once**, shared everywhere |
| **Away from your desk** | The work waits for you | **Schedules**, phone access, turns keep running after you close the window |

<sub>Each platform's own subscription or API credits still apply. ACVX itself is free and MIT-licensed.</sub>

<sub>Formerly *acm* (AI Control Multi-agent). The CLI is still `acm` (alias `acvx`), data lives in `~/.acm` and
environment variables keep the `ACM_` prefix. Running from source needs Node.js ≥ 22.16. Written from scratch; the
failover idea was inspired by *happier*, no code is shared.</sub>

```
                 ACVX chat  (the only place you chat)
                     │
        ┌────────────┴─────────────┐  orchestrator: picks an account, catches quota/login errors,
        │       orchestrator       │  switches account → switches platform, re-sends the message
        └──┬──────────┬──────────┬─┘
   claude -p   claude -p    codex exec   ...   (each account = its own home folder,
   claude-main claude-2     codex-main          holding only the login)
        │          │            │
        └──────────┴────────────┴──►  ~/.acm/shared   ← ONE shared path for every agent
                                       claude/projects  (Claude history, all accounts)
                                       claude/skills, agents, commands, plugins, hooks, rules
                                       codex/sessions, archived_sessions, memories, skills, ...
                                       chats/           (ACVX's own cross-platform history)
                                       index.sqlite     (full-text index of all history)
```

**Source version 1.4.25 · Focus** · [Latest published installers](https://github.com/a365ngay/ACVX/releases/latest)

ACVX Desktop checks for updates at startup and every six hours. You can also choose **Check for updates…** from the tray menu. Once you confirm, ACVX downloads the update, verifies its signature and stops active chats before installing. Finish any active login first. Eligible chats resume after restart when automatic recovery is enabled. Updates require signed artifacts and `latest.json` on GitHub Releases. Pushing to `main` alone does not publish an update.

## New in 1.4.25

- Agent teams can try two ways on the hardest task, after Harness²'s probe step. Turn on **Try two approaches** in a team's advanced options: the planner marks at most one hard task, two agents solve it in separate git worktrees (one process-first, one domain-first), and the reviewer keeps the better patch.
- A task sent back a second time gets an explicit instruction to change strategy instead of repeating the same approach.
- Each lesson now tracks whether it helps: how often runs that used it pass review first time, compared with runs that did not. A lesson that does clearly worse after three uses is muted automatically. Mute or unmute any lesson in Settings → Learning.
- The planner labels each task (bug fix, UI, backend, docs, media). Workers get a check that fits the kind, and teams with only bug-fix or backend tasks skip the UI preview note.

## New in 1.4.24

- Agent teams learn from their own fix rounds, after Google Research's Harness². When a review follows a fix, the reviewer compares before and after, marks each change as helped, hurt, no effect or confounded, and keeps at most one lesson backed by that evidence. Nothing extra runs.
- Lessons stay per project and are only recorded by default. Set **Execution experience** to *Record and apply* in a team's advanced options to show the planner up to three matching lessons, as reference data rather than instructions.
- Settings → Learning lists each project's agent-team experience with its evidence. Delete one entry or a whole project there.

## New in 1.4.23

- An account whose workspace is out of credits ("Add credits to continue") now hands the chat to the next account, like any other quota limit.
- Codex turns no longer stay "running" after Codex has finished.
- Reopening ACVX after an update or patch replaces a backend that still runs older code. Running chats are saved and resume. The tray menu adds **Restart ACVX**.

## New in 1.4.22

- ACVX installs a missing CLI when you add an account if a supported installer is available. If installation fails, you can retry without creating a duplicate account.

## New in 1.4.21

- **Own domain for phone access (optional).** In **Settings → Advanced → Phone → Own domain**, enter a hostname on Cloudflare and a tunnel token to get a fixed address, so phones stay paired after a restart. Without it, ACVX keeps using the temporary trycloudflare.com address.
- After turning access on, ACVX checks the public address and warns when this PC cannot reach it. A rejected tunnel token is reported at once.

## New in 1.4.20

- **Settings → Advanced → Phone → Turn on phone access** runs the relay on this PC behind a Cloudflare quick tunnel, with no server of your own. ACVX downloads `cloudflared` when needed and turns access back on after a restart if you left it on. The address changes each time it starts, so pair the phone again then.

## New in 1.4.19

- Learning can use another signed-in Codex or Claude account when the original account is out of quota or needs sign-in. Off by default.

## New in 1.4.18

- Learning runs once daily at 08:00 local time or when ACVX opens afterward. Use **Run now** to process the queue while chatting.
- Progress refreshes automatically and explains waits. AI suggestions require a concrete action grounded in user feedback.

## New in 1.4.17

- Personal learning is off by default. Choose accounts and history, review suggestions and see weekly summaries.
- Opting into AI sends filtered feedback to Codex or Claude through the original account. This uses account quota, with up to 100 calls per day.

## New in 1.4.16

- Chat with ZCode using your existing ZCode sign-in.
- Confirmed updates interrupt running chats. Eligible turns resume automatically after restart.

## New in 1.4.15

- **Gemini runs on an API key only**: Google no longer serves personal Google sign-ins in Gemini CLI, so a Gemini account now takes a [Google AI Studio](https://aistudio.google.com/apikey) key and has no Google sign-in button. A chat on a Gemini account without a key moves straight to the next account. Use **Antigravity** for a personal Google account.
- **Antigravity install fix**: adding an Antigravity account no longer fails with “code 2316632107” when Antigravity CLI is already installed but its winget shortcut is missing.
- **Update button on the home screen**: when a new version is ready, an **Update to x.y.z** button shows at the top of the sidebar, so you see it without opening Settings.

## New in 1.4.14

- **Antigravity accounts**: Google no longer serves personal Google sign-ins in Gemini CLI, so ACVX adds **Antigravity CLI**, Google's successor, as its own agent: use it for a personal Google account, and Gemini only with an API key. Chat, resume, models and the weekly quota work like the other platforms. One Antigravity account per computer user, because its sign-in lives in the OS keyring.
- **CLIs install themselves**: adding an account for a platform that is not installed yet installs its CLI in the sign-in window (npm for Gemini CLI, winget for Antigravity), then opens the login. A command installed while ACVX is running is found without a restart.
- **App updates in Settings**: see the current version, get a badge when a new build is out and update with one button.

## New in 1.4.13

- **Calmer chat layout**, closer to Claude Code and Codex: the message box floats as a rounded card, command logs sit in a framed block, each section of the **This chat** panel is its own card and account cards in Settings are rounder. Every control stays where it was, and your theme colours are unchanged.

## New in 1.4.12

- **History from more IDEs**: chats from **Antigravity** (app and IDE), **VS Code** (Copilot Chat) and **Cursor** join the shared history, with their own filters, accent-insensitive search and live updates. ACVX only reads their data.
- Antigravity stores chats encrypted, so ACVX reads them through Antigravity itself while the app or IDE is open. While it is closed those chats wait and load the next time it runs.

## New in 1.4.11

- **ZCode history**: chats from Z.ai's ZCode app join the shared history, with their own filter and accent-insensitive search. ACVX only reads ZCode's data, updates as you chat in ZCode, and a chat opened from a ZCode session keeps receiving new messages.
- **N files changed** cards in a chat start closed. A card you open stays open as the chat updates.

## New in 1.4.10

- Paired devices and future schedules no longer block updates. ACVX still waits for active turns and sign-ins to finish.
- Switching chats or sidebar tabs moves an untouched new chat to Trash. Drafts and attachments are kept.

## New in 1.4.9

- **View changes** below the composer opens a per-turn review panel with unified and side-by-side diffs. Preview a running turn, open a file in VS Code on Windows or undo a file or a completed turn. ACVX preserves later edits and disables undo when it detects overlapping chats in the same folder.
- **Settings → Context & cost** offers three modes. Normal keeps existing settings. Balanced (default) and Most compact cap history transferred between sessions at 12,000 and 6,000 characters respectively. Override the mode per chat, get a warning at 80% of your token budget or opt into a lightweight model per account for short requests like `Translate: …`. Each CLI manages its own cache and context.
- **The composer status bar** shows the mode, context usage, tokens, cost when available and the latest change counts. Select the token count for details.
- **Mobile pairing** uses two columns on wide screens and preselects running chats when opened. Select up to 10 additional chats, with a total limit of 20 per device.

## Features in ACVX 1.4.25

### 🤖 Many agents, many accounts

- Chat with **Claude Code, Codex, Antigravity, Gemini, ZCode, GLM, DeepSeek** and a custom Anthropic-compatible API in one window; switch agent, model and effort right in the chat.
- **Many accounts** per platform, signed in through the web. Each account has a 5-hour/weekly quota card with reset times and pauses itself when used up.
- **Automatic failover when a quota runs out or a login expires**: another account on the same platform first, then another platform, re-sending the message with its context.
- Route *By priority*, *Least used* or *Resets soonest*, assign accounts per project, and let ACVX install a missing CLI when you add an account.
- Sessions stay warm between turns (Claude, GLM, DeepSeek; Codex through `codex app-server`) for faster replies.

### 💬 Chat and change control

- Keep sending messages and files while the agent works. **Stop** keeps your message and what the agent already did.
- Attach up to 10 items with no size limit (📎, paste, drag and drop; whole folders too, up to 5000 files each). `@` inserts a project file, `/` picks a skill.
- **View changes**: per-file unified or side-by-side diffs, open in VS Code, and **Undo** a file or a whole turn from separate checkpoints. The project's `.git` is untouched, and undo is disabled when overlapping chats edit the same folder.
- To-do checklists, subagent steps, background tasks and **Allow/Deny** cards when the agent needs permission.
- Turns run in the server: closing the window doesn't stop them, and a turn cut off by a crash or restart resumes when ACVX opens again. Windows notifications when a turn finishes, fails or needs you.

### 📂 Projects and one shared history

- **New chat** starts in a recent project or any folder. The **Projects** tab groups ACVX chats and native sessions of every account by folder; rename and reorder groups.
- **One shared history** across accounts and platforms (Claude, Codex, Gemini, ZCode, Antigravity, VS Code and Cursor), updated in real time, with accent-insensitive full-text search. Open an old session and continue with any account.
- Export/import to another machine: remap project paths, merge instead of overwrite.

### 👥 Agent teams

- One message runs as a team: **plan → work in parallel → review & test → fix**, each role on its own agent or account.
- Built-in presets: Default, *Jira: BA → Dev → Test*, *Bug fix*, *UI*, *Website*, *Slides*, *Video*; save your own.
- *Always one agent*, *Decide per message* or *Always use a team*; force it with `/team` or `/solo`. Tasks start as soon as the plan names them, each optionally in its own git worktree.
- Teams keep **execution experience** per project: which changes helped after each fix round, reviewable and deletable in Settings → Learning.
- Optionally **try two approaches** on the hardest task in separate worktrees and keep the better one.

### ⚡ Automation and costs

- **Schedules**: send a message every day, on chosen weekdays, or every N minutes.
- **Skill & MCP library**: finds installed skills and MCP servers and shares them with every account.
- **Context & cost**: Normal, Balanced or Most compact, per-chat override, a warning at 80% of your budget and an optional lightweight model for short requests. The status bar shows context, tokens and cost.

**Measured, 20 December 2026.** The same 20 small tasks (bug fixes, backend, UI, docs) with Claude Haiku 5.5. The first three modes ran 3 times, the team once. New tokens are input not read from the cache plus output; failed runs are paid for too.

| Mode | Passed | New tokens / success | USD equivalent / success | Seconds / task |
|---|---|---|---|---|
| Plain Claude Code | 57/60 | 13,246 | $0.0056 | 23 |
| ACVX | 58/60 | 13,478 | $0.0059 | 25 |
| ACVX, Most compact | 60/60 | 12,521 | $0.0055 | 25 |
| ACVX + agent team | 20/20 | 42,927 | $0.0158 | 69 |

Most compact does not clearly save against Normal (−4%, 95% interval −12% to +7%). On small tasks a team costs about three times as much. Measure it yourself: `node tools/acvx-eval.mjs --out result.json --model claude-haiku-5-5` (uses your quota).

- **Personal learning** (off by default): learns from your feedback, suggests concrete, evidence-based improvements and runs daily or on demand; it can optionally fall back to another signed-in account.
- **Reports**: turns, agent time and API-equivalent cost by day, account and project.

### 🛠️ Browser, desktop and phone

- **Browser control** (own profile, remote debugging or the extension) with an orange frame, the agent's cursor and an "acm" tab group.
- **Windows desktop control** through MCP (screenshots, clicks, Vietnamese typing) with a visible overlay that pauses when you take the mouse back.
- Phone access with [ACVX Remote](remote/README.md) to follow and steer running chats (experimental).

### 🎨 App, privacy and security

- **Tauri 2** desktop app for Windows, macOS and Linux with a bundled Node.js runtime and a tray icon.
- 10 languages, 7 light/dark themes, accent colour, text size, density and reduced motion.
- Signed self-updates with progress in the window; eligible chats resume after the restart.
- Your data stays in `~/.acm`; original Claude/Codex data is linked through junctions, never moved or copied.
- The server listens on `127.0.0.1` only and every API call needs a per-run token, so other web pages cannot drive your agents.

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
  interrupted within the last 24 hours resumes once by itself (the agent is told to check what was done and finish).
  Older ones show a **Resume interrupted turn** button. Disable: `acm config set resumeInterrupted false`.
- **Appearance** (⚙ Settings › Appearance): system / dark / light mode, 7 palettes (Graphite, Midnight, Ink, Amber,
  Paper, Mist, Classic — see `outputs/theme/palettes.json`), accent colour, text size, density, reduced motion.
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
  reported. Disable: `acm config set checkpoints.enabled false`.
- **Composer suggestions**: `@` inserts a project file path, `/` at the start picks a skill.
- **To-dos**: the agent's task list (Codex plans, Gemini write_todos; Claude, Antigravity and ZCode write the
  `acm-plan` block ACVX asks for) shows as a checklist with its summary line; turn off with `ui.planCards: false`; sub-agent steps are
  indented (↳) and kept out of the answer.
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

Each new account folder only keeps `.credentials.json` / `auth.json`. History, skills, agents, plugins… are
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

ACVX also skips accounts whose quota use is ≥ `switchAtPercent` (98% by default) before sending.

```powershell
acm quota                                    # 5-hour / weekly use and reset time per account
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

## Moving to another machine

In the app: **Settings → Data & transfer**. Or:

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
- Import merges, never overwrites: chats keep the newer copy, native history the longer one; the other copy goes to
  `~/.acm/shared/_conflicts/import-<time>/`. Importing the same file twice changes nothing.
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
acm mcp preset desktop            # the agent sees and drives the Windows desktop (mouse, keyboard, windows)
acm mcp preset desktop-view       # or view only: screenshots + window list
acm mcp add jira --command uvx --args "mcp-atlassian --env-file C:\x\jira.env"
acm mcp list | sync | remove <name>
```

**Desktop control** (`acm mcp preset desktop`, Windows only, nothing to install): `src/desktop-mcp.mjs` gives the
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
  clipboard is restored at once and the paste stays out of Win+V history.
- Claude in `acceptEdits` mode (default) asks for each action through an **Allow / Deny** card in the app; `acm ask`
  in a terminal has nowhere to ask, so actions are denied. Codex (`codex exec`) may call MCP tools without asking;
  to prevent that use `desktop-view` or limit the server's `targets` to `claude`.
- It never types into or clicks password managers or the Windows sign-in dialog (KeePass, 1Password, Bitwarden…).
  Extend the list with `ACM_DESKTOP_DENY=a,b` in the `desktop` server's `env`.
- Windows blocks control of elevated (Administrator) windows, the lock screen and UAC.
- Remove: `acm mcp remove desktop`.

ACVX only adds/removes the servers it manages (`.acm-mcp.json` in each home, a `# >>> acm managed mcp` block in
`config.toml`) and never touches servers you declared yourself.

## When something goes wrong

**Report → Diagnostics → Show the diagnostics report** lists versions, how long turns wait, Stop, account switches,
messages that may not have arrived, keys to enter again and copies left by teams. It holds counts only: no message,
key, path or account name. You see it before you save it, and it is never sent anywhere.

| What you see | What to do |
|---|---|
| "Not sure the agent got this" on a message | Open the chat and look at the agent's last reply, then choose send again or drop. ACVX never sends it twice by itself |
| "The computer's key store could not open this key" | Unlock the store (Keychain, or the Linux login keyring) and send again |
| "The saved key cannot be read on this computer" | Enter the API key again: keys are sealed to one computer and user and are never exported |
| A team says **not verified** | Nobody confirmed the result: the review gave no verdict, or a limit was reached. The changes are kept; read the diff, or ask for a review |
| "Neither version is good enough", or two copies are left | Settings → Advanced → Agent teams: see each copy's changes, take what you need, then delete it. Its changes are then kept as a patch in `~/.acm/shared/worktrees/removed`; run `git apply <file>` in the project to get them back |
| A copy could not be merged | Commit or undo your own change to the same file, then merge the copy by hand |
| Codex can only read, on Windows | Codex needs a `[windows]` section with `sandbox = "unelevated"` in its `config.toml`; without it Codex falls back to read-only |
| Codex does not ask although you chose "ask" | That version cannot ask in this mode. ACVX stops before sending and offers the choices; it never continues with more access |
| All accounts are out of quota | The message names the first one to come back. A project bound to certain accounts does not use others |
| The app closed in the middle of a turn | Open the chat: what was done is kept. Continue or undo the turn |

Switch a part off without losing anything: next message suggestions, question cards (Settings), `keepWarm` (0: no process
kept between turns), `providers.codex.appServer false`, team "try two approaches", Learning. `acm config set ui.measure false`
stops the time measurements (kept on this computer for 30 days, without content).

**Updating and going back.** Close ACVX, copy `~/.acm` somewhere safe, then install the new version. To go back, install
the older version over it: chats, projects and accounts stay readable, and fields the older version does not know are
ignored. A key that was moved into the key store has to be entered again in versions that have no key store.

**Checking the CLIs.** `node tools/cli-matrix.mjs --probe` (from source) checks that the installed Claude and Codex still
speak the way ACVX expects. It calls no model and uses no login.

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
src/web/public/        web UI (plain HTML/CSS/JS, no build step; theme.js = appearance)
src/app.mjs            Windows app: Edge app window, idle exit, icon + shortcuts
src/tray.mjs           tray icon (hidden PowerShell NotifyIcon)
src/extension/         browser extension (Chrome/Edge, MV3)
src/chats.mjs          chats + shared history (~/.acm/shared/chats)
src/history/           Claude/Codex/Gemini transcript readers, SQLite FTS5 index (+ background worker)
src/projects.mjs       chats + every account's sessions grouped by project folder
src/models.mjs         Claude/Codex model lists and per-model effort levels
src/mcp.mjs            shared MCP registry, synced into each account
src/chrome.mjs         Chrome with a debug port for MCP
src/desktop-mcp.mjs    Windows desktop-control MCP (+ src/desktop/host.cs, host.ps1: Win32 via PowerShell)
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
