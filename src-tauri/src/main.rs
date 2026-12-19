#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod file_paths;
mod links;
mod updates;
use std::{
    io::{BufRead, BufReader},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::Duration,
};
use tauri::{
    menu::MenuBuilder, tray::TrayIconBuilder, webview::{NewWindowResponse, PageLoadEvent}, Manager, WebviewUrl,
    WebviewWindowBuilder,
};

fn show(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn start_server(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // Node's module resolver rejects the verbatim Windows paths returned by Tauri.
    let runtime = dunce::simplified(&app.path().resource_dir()?).join("runtime");
    let mut cmd = Command::new(runtime.join(if cfg!(windows) { "node.exe" } else { "node" }));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .arg(runtime.join("desktop").join("server.mjs"))
        .current_dir(dunce::simplified(&app.path().home_dir()?))
        .env_remove("NODE_OPTIONS")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let stdout = child.stdout.take().ok_or("Missing backend pipe")?;
    let input = child.stdin.take().ok_or("Missing backend input")?;
    let (tx, rx) = mpsc::channel();
    let (result, response) = mpsc::channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            match line.as_str() {
                "ACVX_READY" => {
                    let _ = tx.send(false);
                }
                "ACVX_REUSED" => {
                    let _ = tx.send(true);
                }
                "ACVX_BUSY" => {
                    let _ = result.send(false);
                }
                _ => {}
            }
        }
        drop(tx);
        // Acknowledge shutdown only after the backend process exits.
        let _ = result.send(child.wait().is_ok_and(|s| s.success()));
    });
    let reused = rx
        .recv_timeout(Duration::from_secs(60))
        .map_err(|_| "ACVX backend unavailable. Check port 4317 and app.log.")?;
    app.manage(updates::Backend::new(reused, input, response));
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            start_server(app)?;
            let url = "http://127.0.0.1:4317/".parse::<tauri::Url>()?;
            let origin = url.origin();
            let handle = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title(updates::TITLE)
                .initialization_script(updates::intro_script())
                .inner_size(1360.0, 880.0)
                .min_inner_size(780.0, 540.0)
                // Tauri replaces WebView2's drop handler on Windows; without this, files dragged
                // onto the chat never reach the page's HTML5 drop listeners.
                .disable_drag_drop_handler()
                // Other sites open in the system browser; the window stays on ACVX.
                .on_navigation(move |target| {
                    // the in-window "update now" button: start the update, stay on the page
                    if target.origin() == origin && target.path() == updates::NOW_PATH {
                        updates::check(handle.clone(), true);
                        return false;
                    }
                    let inside = target.origin() == origin;
                    if !inside {
                        links::open_external(target);
                    }
                    inside
                })
                // target=_blank links and window.open: there are no tabs to put them in.
                .on_new_window(|target, _| {
                    links::open_external(&target);
                    NewWindowResponse::Deny
                })
                .on_page_load(|window, payload| {
                    if matches!(payload.event(), PageLoadEvent::Finished) {
                        updates::restore(&window);
                    }
                })
                .build()?;
            file_paths::install(&window);
            let menu = MenuBuilder::new(app)
                .text("open", updates::TITLE)
                .text("notes", "What's new")
                .text("update", "Check for updates…")
                .text("restart", "Restart ACVX")
                .text("quit", "Quit ACVX")
                .build()?;
            let tray = TrayIconBuilder::new()
                .icon(
                    app.default_window_icon()
                        .ok_or("Missing ACVX icon")?
                        .clone(),
                )
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show(app),
                    "notes" => {
                        show(app);
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.eval("window.dispatchEvent(new Event('acvx:notes'))");
                        }
                    }
                    "update" => updates::check(app.clone(), true),
                    "restart" => updates::shutdown(app.clone(), true),
                    "quit" => updates::shutdown(app.clone(), false),
                    _ => {}
                })
                .build(app);
            updates::schedule(app.handle().clone());
            if tray.is_ok() && !cfg!(target_os = "linux") {
                let hide = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        if hide.hide().is_ok() {
                            api.prevent_close();
                        }
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Cannot launch ACVX");
}
