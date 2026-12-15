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

pub const TITLE: &str = concat!("ACVX ", env!("CARGO_PKG_VERSION"), " · Orbit");
static CHECKING: AtomicBool = AtomicBool::new(false);

pub fn intro_script() -> String {
    include_str!("intro.js").replace("__ACVX_TITLE__", TITLE) + include_str!("update-progress.js")
}

// Shows the update's progress in the main window (update-progress.js).
fn progress(app: &AppHandle, state: serde_json::Value) {
    if let Some(window) = app.get_webview_window("main") {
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

// Only the child started by this window accepts an idle shutdown request.
pub struct Backend(Mutex<Option<(ChildStdin, Receiver<bool>)>>);

impl Backend {
    pub fn new(reused: bool, input: ChildStdin, response: Receiver<bool>) -> Self {
        Self(Mutex::new((!reused).then_some((input, response))))
    }

    fn prepare(&self) -> bool {
        let Ok(mut backend) = self.0.lock() else {
            return false;
        };
        let Some((input, response)) = backend.as_mut() else {
            return true;
        };
        writeln!(input, "prepare-update").is_ok()
            && response.recv_timeout(Duration::from_secs(15)) == Ok(true)
    }
}

pub fn schedule(app: AppHandle) {
    thread::spawn(move || loop {
        check(app.clone(), false);
        thread::sleep(Duration::from_secs(6 * 3600));
    });
}

fn message(app: &AppHandle, text: &str) {
    app.dialog().message(text).title(TITLE).blocking_show();
}

pub fn check(app: AppHandle, manual: bool) {
    if CHECKING.swap(true, Ordering::AcqRel) {
        if manual {
            app.dialog()
                .message("Update check already in progress.")
                .show(|_| {});
        }
        return;
    }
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
        CHECKING.store(false, Ordering::Release);
    });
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
    let notes: String = update
        .body
        .as_deref()
        .unwrap_or_default()
        .chars()
        .take(600)
        .collect();
    let prompt = format!(
        "ACVX {}\n\n{}\n\nSave your work before continuing. Download, verify and restart ACVX?\nThe download progress shows in the ACVX window.",
        update.version, notes
    );
    if !app
        .dialog()
        .message(prompt)
        .title(TITLE)
        .buttons(MessageDialogButtons::OkCancel)
        .blocking_show()
    {
        return Ok(());
    }
    update.timeout = Some(Duration::from_secs(900));
    // the progress shows in the main window: bring it up from the tray
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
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
    if !app.state::<Backend>().prepare() {
        failed(
            app,
            "The ACVX service is busy or unavailable. Retry from the tray when idle.",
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
