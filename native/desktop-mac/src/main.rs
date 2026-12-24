//! acm desktop host for macOS: what src/desktop/host.cs is on Windows. Started by src/desktop-mcp.mjs.
//! One JSON request per line in, one JSON reply per line out; it ends when its input closes.
//!
//! The main thread belongs to AppKit (the overlay, the clipboard, the keyboard layout). Requests are read and
//! answered one after another on a thread of their own, which asks the main thread for what only it may do.
#[cfg(target_os = "macos")]
mod access;
#[cfg(target_os = "macos")]
mod ax;
#[cfg(target_os = "macos")]
mod input;
#[cfg(target_os = "macos")]
mod keys;
#[cfg(target_os = "macos")]
mod overlay;
#[cfg(target_os = "macos")]
mod paste;
#[cfg(target_os = "macos")]
mod reclaim;
#[cfg(target_os = "macos")]
mod serve;
#[cfg(target_os = "macos")]
mod shot;
#[cfg(target_os = "macos")]
mod windows;

#[cfg(target_os = "macos")]
fn main() {
    serve::run();
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("acm-desktop runs on macOS only");
    std::process::exit(1);
}
