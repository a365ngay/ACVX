use crate::exits;
use std::{
    io::Write,
    process::ChildStdin,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::Receiver,
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;

pub const TITLE: &str = concat!("ACVX ", env!("CARGO_PKG_VERSION"), " · Focus");
pub static CHECKING: AtomicBool = AtomicBool::new(false);
// What the running check is doing, so a second tray click can show it instead of a bare notice.
static STAGE: Mutex<Stage> = Mutex::new(Stage::Idle);
// Version found by the last check, offered as the "update now" button in the window.
static AVAILABLE: Mutex<Option<String>> = Mutex::new(None);
// The button navigates here; main.rs cancels that navigation and starts the update instead.
pub const NOW_PATH: &str = "/__acvx/update-now";

#[derive(Clone)]
enum Stage {
    Idle,
    Checking,
    Prompt,
    Progress(serde_json::Value),
}

fn set_stage(stage: Stage) {
    if let Ok(mut current) = STAGE.lock() {
        *current = stage;
    }
}

fn stage() -> Stage {
    STAGE.lock().map(|s| s.clone()).unwrap_or(Stage::Idle)
}

// Brings the main window up from the tray / minimized state.
fn reveal(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

// Dialogs belong to the visible main window so they cannot hide behind it.
fn dialog(
    app: &AppHandle,
    text: impl Into<String>,
) -> tauri_plugin_dialog::MessageDialogBuilder<tauri::Wry> {
    let builder = app.dialog().message(text).title(TITLE);
    match app.get_webview_window("main") {
        Some(window) if window.is_visible().unwrap_or(false) => builder.parent(&window),
        _ => builder,
    }
}

pub fn intro_script() -> String {
    include_str!("intro.js").replace("__ACVX_TITLE__", TITLE)
        + &include_str!("update-progress.js").replace("__ACVX_VERSION__", env!("CARGO_PKG_VERSION"))
        + &crate::reopen::hung_script()
}

// Shows the update's progress in the main window (update-progress.js).
fn progress(app: &AppHandle, state: serde_json::Value) {
    set_stage(Stage::Progress(state.clone()));
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval(format!(
            "window.__acvxUpdate && window.__acvxUpdate({state})"
        ));
    }
}

// Shows or hides the "update now" button (update-progress.js).
fn announce(app: &AppHandle, version: Option<String>) {
    if let Ok(mut current) = AVAILABLE.lock() {
        current.clone_from(&version);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.eval(format!(
            "window.__acvxUpdateReady && window.__acvxUpdateReady({})",
            serde_json::json!(version)
        ));
    }
}

// A reload of the page drops the button and the progress card: draw them again.
pub fn restore(window: &tauri::WebviewWindow) {
    let version = AVAILABLE.lock().ok().and_then(|v| v.clone());
    if version.is_some() {
        let _ = window.eval(format!(
            "window.__acvxUpdateReady && window.__acvxUpdateReady({})",
            serde_json::json!(version)
        ));
    }
    if let Stage::Progress(state) = stage() {
        let _ = window.eval(format!(
            "window.__acvxUpdate && window.__acvxUpdate({state})"
        ));
    }
}

// The error shows on the progress card; a dialog only when there is no window to show it in.
fn failed(app: &AppHandle, text: &str) {
    if app.get_webview_window("main").is_some() {
        progress(
            app,
            serde_json::json!({ "phase": "error", "message": text }),
        );
    } else {
        message(app, text);
    }
}

// Only the child started by this window accepts a shutdown request.
pub struct Backend(Mutex<Option<(ChildStdin, Receiver<bool>)>>);

impl Backend {
    pub fn new(reused: bool, input: ChildStdin, response: Receiver<bool>) -> Self {
        Self(Mutex::new((!reused).then_some((input, response))))
    }

    /// The server started in the place of one that ended (reopen.rs).
    pub fn replace(&self, reused: bool, input: ChildStdin, response: Receiver<bool>) {
        if let Ok(mut backend) = self.0.lock() {
            *backend = (!reused).then_some((input, response));
        }
    }

    // The installer overwrites runtime/node.exe, so every ACVX node process must be gone first.
    // `why`: for the record of how the server ended (exits.rs).
    fn prepare(&self, app: &AppHandle, why: u8) -> bool {
        exits::ASKED.store(why, Ordering::Release);
        let Ok(mut backend) = self.0.lock() else {
            return false;
        };
        let stopped = match backend.as_mut() {
            Some((input, response)) => {
                writeln!(input, "prepare-update").is_ok()
                    && response.recv_timeout(Duration::from_secs(15)) == Ok(true)
            }
            // this window joined an ACVX that was already running: ask it through the page
            None => stop_reused(app),
        };
        if !stopped && backend_listening() {
            exits::ASKED.store(0, Ordering::Release); // it goes on, and is watched over as before
        }
        stopped && runtime_released(app)
    }
}

// The page holds the API token; the backend answers by quitting, which closes its port.
fn stop_reused(app: &AppHandle) -> bool {
    let Some(window) = app.get_webview_window("main") else {
        return false;
    };
    let asked = window.eval(
        "fetch('/api/app/prepare-update',{method:'POST',headers:{'x-acm-token':document.querySelector('meta[name=\"acm-token\"]').content}}).catch(()=>{})",
    );
    asked.is_ok() && wait_until(Duration::from_secs(15), || !backend_listening())
}

pub fn backend_listening() -> bool {
    std::net::TcpStream::connect_timeout(
        &std::net::SocketAddr::from(([127, 0, 0, 1], crate::reopen::port())),
        Duration::from_millis(500),
    )
    .is_ok()
}

// Agent tools started by ACVX (MCP servers) also run runtime/node.exe or bin/acm-lazy.exe and end a moment after it.
fn runtime_released(app: &AppHandle) -> bool {
    if !cfg!(windows) {
        return true;
    }
    let Ok(dir) = app.path().resource_dir() else {
        return false;
    };
    let runtime = dir.join("runtime");
    let files = [
        runtime.join("node.exe"),
        runtime.join("bin").join("acm-lazy.exe"),
    ];
    // Windows refuses write access to an executable while any process runs it.
    wait_until(Duration::from_secs(20), || {
        files
            .iter()
            .all(|f| !f.exists() || std::fs::OpenOptions::new().write(true).open(f).is_ok())
    })
}

pub fn wait_until(limit: Duration, mut done: impl FnMut() -> bool) -> bool {
    let until = Instant::now() + limit;
    loop {
        if done() {
            return true;
        }
        if Instant::now() >= until {
            return false;
        }
        thread::sleep(Duration::from_millis(300));
    }
}

pub fn schedule(app: AppHandle) {
    thread::spawn(move || loop {
        check(app.clone(), false);
        thread::sleep(Duration::from_secs(6 * 3600));
    });
}

fn message(app: &AppHandle, text: &str) {
    dialog(app, text).blocking_show();
}

// Serialize tray actions with installation. The webview must stay responsive
// while an already running backend receives the authenticated shutdown request.
pub fn shutdown(app: AppHandle, restart: bool) {
    if CHECKING.swap(true, Ordering::AcqRel) {
        dialog(&app, "An update or shutdown is in progress. Please wait.").show(|_| {});
        return;
    }
    thread::spawn(move || {
        if !stop_for_tray(
            || {
                app.state::<Backend>()
                    .prepare(&app, if restart { exits::RESTART } else { exits::QUIT })
            },
            backend_listening,
        ) {
            CHECKING.store(false, Ordering::Release);
            if crate::reopen::silent(&app) {
                return; // no sign-in is in the way: the page says what is, and what you can do
            }
            message(
                &app,
                "ACVX could not stop the backend. Finish any active login and retry.",
            );
            return;
        }
        if restart {
            app.restart();
        } else {
            app.exit(0);
        }
    });
}

fn stop_for_tray(prepare: impl FnOnce() -> bool, listening: impl Fn() -> bool) -> bool {
    // A lingering MCP process may lock node.exe after the service has stopped.
    // Only installation needs that lock. Never relaunch into a live listener.
    if !prepare() {
        return !listening();
    }
    wait_until(Duration::from_secs(2), || !listening())
}

pub fn check(app: AppHandle, manual: bool) {
    if CHECKING.swap(true, Ordering::AcqRel) {
        if manual {
            already_running(&app);
        }
        return;
    }
    set_stage(Stage::Checking);
    thread::spawn(move || {
        let result = tauri::async_runtime::block_on(run(&app, manual));
        if let Err(err) = result {
            eprintln!("ACVX updater: {err}");
            if manual {
                message(
                    &app,
                    "No signed update information available. Try again later.",
                );
            }
        }
        set_stage(Stage::Idle);
        CHECKING.store(false, Ordering::Release);
    });
}

// A second tray click shows the running update rather than only saying it is busy.
fn already_running(app: &AppHandle) {
    reveal(app);
    match stage() {
        // the progress card may have been lost with a page reload: draw it again
        Stage::Progress(state) => progress(app, state),
        // the prompt is owned by the main window, which is now in front
        Stage::Prompt => {}
        Stage::Checking | Stage::Idle => {
            dialog(app, "ACVX is checking for updates. Please wait a moment.").show(|_| {});
        }
    }
}

fn valid_url(version: &str, url: &str) -> bool {
    url.starts_with(&format!(
        "https://github.com/a365ngay/ACVX/releases/download/v{version}/"
    ))
}

async fn run(app: &AppHandle, manual: bool) -> tauri_plugin_updater::Result<()> {
    let builder = app.updater_builder().timeout(Duration::from_secs(30));
    #[cfg(target_os = "linux")]
    let builder = builder.target(if app.env().appimage.is_some() {
        "linux-x86_64-appimage"
    } else {
        "linux-x86_64-deb"
    });
    let Some(mut update) = builder.build()?.check().await? else {
        announce(app, None);
        if manual {
            message(app, "ACVX is up to date.");
        }
        return Ok(());
    };
    if !valid_url(&update.version, update.download_url.as_str()) {
        if manual {
            message(app, "Unexpected update source. Installation blocked.");
        }
        return Ok(());
    }
    // declining the prompt below keeps the button, so the update can be started later
    announce(app, Some(update.version.clone()));
    let notes: String = update
        .body
        .as_deref()
        .unwrap_or_default()
        .chars()
        .take(600)
        .collect();
    let prompt = format!(
        "ACVX {}\n\n{}\n\nRunning chats will be interrupted. Eligible chats resume automatically if enabled. Download, verify and restart ACVX?\nThe download progress shows in the ACVX window.",
        update.version, notes
    );
    set_stage(Stage::Prompt);
    let accepted = dialog(app, prompt)
        .buttons(MessageDialogButtons::OkCancel)
        .blocking_show();
    if !accepted {
        return Ok(());
    }
    update.timeout = Some(Duration::from_secs(900));
    // the progress shows in the main window: bring it up from the tray
    reveal(app);
    let version = update.version.clone();
    progress(
        app,
        serde_json::json!({ "phase": "download", "version": version, "done": 0, "total": 0 }),
    );
    let mut done: u64 = 0;
    let mut shown = Instant::now();
    // Tauri validates the payload signature before returning bytes.
    let downloaded = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                // a few updates a second are enough for the bar and the time left
                if shown.elapsed() >= Duration::from_millis(250) || total == Some(done) {
                    shown = Instant::now();
                    progress(app, serde_json::json!({ "phase": "download", "version": version, "done": done, "total": total.unwrap_or(0) }));
                }
            },
            || progress(app, serde_json::json!({ "phase": "verify", "version": version })),
        )
        .await;
    let bytes = match downloaded {
        Ok(bytes) => bytes,
        Err(_) => {
            failed(
                app,
                "Download or signature verification failed. Nothing was installed.",
            );
            return Ok(());
        }
    };
    if !app.state::<Backend>().prepare(app, exits::UPDATE) {
        if !backend_listening() {
            // the service already quit but a file stayed locked: start it again instead of a dead window
            message(
                app,
                "An ACVX file is still in use, so the update was not installed. ACVX will restart; retry the update afterwards.",
            );
            app.restart();
        }
        failed(
            app,
            "ACVX could not stop. Finish any active login and retry from the tray. Nothing was installed.",
        );
        return Ok(());
    }
    progress(
        app,
        serde_json::json!({ "phase": "install", "version": version }),
    );
    if update.install(bytes).is_err() {
        message(
            app,
            "Installation failed. ACVX will restart to restore the local service.",
        );
    }
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tray_shutdown_blocks_on_busy_backend_but_allows_released_port() {
        assert!(!stop_for_tray(|| false, || true));
        assert!(stop_for_tray(|| false, || false));
        assert!(stop_for_tray(|| true, || false));
        assert!(!stop_for_tray(|| true, || true));
    }

    #[test]
    fn only_versioned_acvx_downloads() {
        let url = "https://github.com/a365ngay/ACVX/releases/download/v2.0.0/ACVX.exe";
        assert!(valid_url("2.0.0", url));
        assert!(!valid_url("2.0.1", url));
        assert!(!valid_url(
            "2.0.0",
            &url.replace("github.com", "github.com.invalid")
        ));
        assert!(!valid_url("2.0.0", &url.replace("https:", "http:")));
    }
}
