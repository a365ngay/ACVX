# Optional Rust helpers

Build from the repository root with Cargo using the default target directories.

```sh
cargo build --release --locked --manifest-path native/lazy-mcp/Cargo.toml
cargo build --release --locked --manifest-path native/history/Cargo.toml
node --test test/lazy-mcp.test.mjs test/native-history.test.mjs
```

The installers carry `acm-lazy` (`desktop/prepare.mjs` builds it into `runtime/bin`). A source checkout uses the local release binaries when present; one that does not run is passed over and Node does its work. Use a trusted build for the current OS. Restart ACM after active chats finish to load updated Node modules.

## Desktop control on a Mac

`native/desktop-mac` is what sees and drives the desktop on macOS (`src/desktop-mcp.mjs` starts it). `npm run desktop:build` puts it in the app. For a source checkout, on the Mac:

```sh
cargo build --release --locked --manifest-path native/desktop-mac/Cargo.toml
node tools/mac-desktop-check.mjs   # moves the mouse for about a minute
```

On another system its types can be checked after `rustup target add aarch64-apple-darwin`, with `cargo check --target aarch64-apple-darwin` in that folder. `.github/workflows/mac-desktop.yml` builds it and runs the check on GitHub's Mac.

Linux has nothing here: `src/desktop/x11-host.mjs` speaks the X11 protocol in plain JavaScript. `tools/x11-desktop-check.mjs` tries it on a screen of its own (`xvfb-run`), as `.github/workflows/linux-desktop.yml` does. Its overlay draws letters from `src/desktop/x11-glyphs.mjs`; after changing the overlay's words, make them anew on Windows with `powershell -File tools/x11-glyphs.ps1`.

## Notes

* The Claude stdio helper answers discovery from cache. The first real request starts the Node bridge. Set `mcp.nativeLazy` to `false` in ACM configuration to keep the Node bridge from startup.
* The history helper filters Claude and Codex JSONL files of at least 16 MiB. Node still parses messages and writes the index. Set `ACM_NATIVE_HISTORY=0` to disable filtering. A failed filter run is retried from the original file in Node.
