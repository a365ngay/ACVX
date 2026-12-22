# ACVX desktop

The Tauri 2 app uses the system WebView and the existing ACVX interface. It starts a bundled Node.js backend on loopback port 4317 or reuses the running ACVX service. A running service supplies its own UI and backend version. Let active turns finish before switching service versions. The CLI and its legacy Windows shortcut remain available.

On Windows and macOS the close button hides the window when the tray is available. Use the tray menu to reopen or quit. The backend retains its existing idle shutdown and active work checks. Linux closes the window normally because a tray may be unavailable.

## Build on the target platform

Use the official Node.js 24 distribution with npm and its LICENSE, Rust stable and the native Tauri 2 build dependencies. On Windows use the MSVC toolchain and WebView2. On macOS use Xcode command line tools. The Linux packages are listed in the desktop workflow.

| Platform | Build |
| --- | --- |
| Windows | `npm run desktop:build -- --bundles nsis` |
| macOS | `npm run desktop:build -- --bundles app` |
| Linux | `npm run desktop:build -- --bundles deb,appimage` |

Installers appear under `src-tauri/target/release/bundle/`. The executable alone requires its adjacent runtime directory. The build regenerates `src-tauri/runtime` and installs locked remote dependencies into that staging directory. It does not package user accounts, chat history or agent CLIs. Install and authenticate the desired agent tools on the destination machine.

The manual GitHub Actions workflow builds unsigned artifacts for the runner architecture. Distribution signing and macOS notarization require separate signing credentials.

## Publishing desktop downloads

Prepare the release as a draft with a tag such as `v1.3.0`. Upload all four versioned installers before publishing it as Latest. The [download workflow](../.github/workflows/downloads.yml) expects `ACVX_<version>_` followed by `x64-setup.exe`, `aarch64.zip`, `amd64.deb` and `amd64.AppImage`.

The workflow checks GitHub's SHA-256 digests, adds copies without the version number and generates `SHA256SUMS-desktop.txt` for the README buttons. It leaves versioned files intact and fails on conflicting copies. Until the sync completes, use the versioned files on the [release page](https://github.com/a365ngay/ACVX/releases/latest).

If publishing with `GITHUB_TOKEN`, dispatch **Sync desktop download links** after publication. A scheduled run also checks Latest every six hours. Keep the release editable until the sync finishes.

## Interface language

Use the globe in the sidebar or Settings → Appearance. The choice is stored per WebView or browser profile. System mode uses the first supported preferred language, falling back to English. Chat content and user-defined names are excluded.

Run `node --test test/i18n.test.mjs test/chat-navigation.test.mjs` for the focused checks.

## In-app updates (1.4.0 and later)

Install the first updater-enabled build manually. The native tray shows the version and release name. **What's new** reopens the localized introduction that appears on first launch of each version. **Check for updates…** runs the same check as startup and the six-hour timer.

The updater reads `latest.json` from the latest GitHub release. It asks before downloading, then shows a card in the window with the percentage, downloaded size and time left, followed by the verify and install steps. It verifies the Tauri signature and asks the connected backend to stop active chats before installing. Active logins still block installation. Interrupted requests follow the normal recovery settings on restart.

For each release, keep the versions in package.json, Cargo.toml and tauri.conf.json aligned. Update the release name in `src-tauri/src/updates.rs` and the ten sets of introductory notes in `src-tauri/src/intro.js`.

1. Build the trusted version tag with the desktop workflow and extract its three artifacts under one clean directory. Add UTF-8 release notes in `notes.txt`. Check out the same tag locally.
2. On the configured Windows signing machine run `npm run desktop:release -- C:\path\to\artifacts --draft`. Omit `--draft` to prepare files only. Use Python 3.12+, Windows PowerShell 5.1, Git Credential Manager, Node and npm. The updater key defaults to `~/.tauri/acvx/updater.key` and can be overridden with `--key`.
3. The command signs the bundled Node runtime and app, submits the app to Apple, staples the ticket and packages a ZIP and updater archive. It signs all four updater files with Tauri and verifies their signatures before uploading the draft. Inspect the draft, test installation on a Mac and publish it as Latest. GitHub then syncs the stable download links.
4. Outputs stay under `outputs/release-<version>/distribution`. Use a fresh output directory for each run. After a successful run the unpacked Mac app is removed, and of the older `outputs/release-*` folders only the newest is kept. If interrupted, check Apple submission status and draft assets before rerunning. Keep the working directory and private keys off GitHub.

Apple signing uses the current Windows user's DPAPI-protected configuration in `%LOCALAPPDATA%/ACVX-Signing` and the pinned rcodesign 0.29.0 Windows x64 executable. The signing script writes temporary credentials in a user-only directory and removes them on normal exit. The certificate helper is for initial provisioning only. Keep a secure backup of the original signing credentials. Run only trusted release code on this machine.
