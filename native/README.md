# Optional Rust helpers

Build from the repository root with Cargo using the default target directories.

```sh
cargo build --release --locked --manifest-path native/lazy-mcp/Cargo.toml
cargo build --release --locked --manifest-path native/history/Cargo.toml
node --test test/lazy-mcp.test.mjs test/native-history.test.mjs
```

ACM uses the local release binaries when present. Use a trusted build for the current OS. Restart ACM after active chats finish to load updated Node modules.

* The Claude stdio helper answers discovery from cache. The first real request starts the Node bridge. Set `mcp.nativeLazy` to `false` in ACM configuration to keep the Node bridge from startup.
* The history helper filters Claude and Codex JSONL files of at least 16 MiB. Node still parses messages and writes the index. Set `ACM_NATIVE_HISTORY=0` to disable filtering. A failed filter run is retried from the original file in Node.
