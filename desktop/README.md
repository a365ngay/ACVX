# ACVX desktop

The Tauri 2 app uses the system WebView and the existing ACVX interface. It starts a bundled Node.js backend on loopback port 4317 or reuses the running ACVX service. A running service supplies its own UI and backend version. Let active turns finish before switching service versions. The CLI and its legacy Windows shortcut remain available.

On Windows and macOS the close button hides the window when the tray is available. Use the tray menu to reopen or quit. The backend retains its existing idle shutdown and active work checks. Linux closes the window normally because a tray may be unavailable.

## Build on the target platform

Use the official Node.js 24 distribution with npm and its LICENSE, Rust stable and the native Tauri 2 build dependencies. On Windows use the MSVC toolchain and WebView2. On macOS use Xcode command line tools. The Linux packages are listed in the desktop workflow.

| Platform | Build |
| --- | --- |
| Windows | `npm run desktop:build -- --bundles nsis` |
| macOS | `npm run desktop:build -- --bundles dmg` |
| Linux | `npm run desktop:build -- --bundles deb,appimage` |

Installers appear under `src-tauri/target/release/bundle/`. The executable alone requires its adjacent runtime directory. The build regenerates `src-tauri/runtime` and installs locked remote dependencies into that staging directory. It does not package user accounts, chat history or agent CLIs. Install and authenticate the desired agent tools on the destination machine.

The manual GitHub Actions workflow builds unsigned artifacts for the runner architecture. Distribution signing and macOS notarization require separate signing credentials.

## Publishing desktop downloads

Prepare the release as a draft with a tag such as `v1.3.0`. Upload all four versioned installers before publishing it as Latest. The [download workflow](../.github/workflows/downloads.yml) expects `ACVX_<version>_` followed by `x64-setup.exe`, `aarch64.dmg`, `amd64.deb` and `amd64.AppImage`.

The workflow checks GitHub's SHA-256 digests, adds copies without the version number and generates `SHA256SUMS-latest.txt` for the README buttons. It leaves versioned files intact and fails on conflicting copies. Until the sync completes, use the versioned files on the [release page](https://github.com/a365ngay/ACVX/releases/latest).

If publishing with `GITHUB_TOKEN`, dispatch **Sync desktop download links** after publication. A scheduled run also checks Latest every six hours. Keep the release editable until the sync finishes.

## Interface language

Use the globe in the sidebar or Settings → Appearance. The choice is stored per WebView or browser profile. System mode uses the first supported preferred language, falling back to English. Chat content and user-defined names are excluded.

Run `node --test test/i18n.test.mjs test/chat-navigation.test.mjs` for the focused checks.
