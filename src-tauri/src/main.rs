#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod exits;
mod file_paths;
mod links;
mod reopen;
mod updates;
use std::{
    process::{ChildStdin, Command, Stdio},
    sync::mpsc::Receiver,
    time::Duration,
};
use tauri::{
    menu::MenuBuilder,
    tray::TrayIconBuilder,
    webview::{NewWindowResponse, PageLoadEvent},
    Manager, WebviewUrl, WebviewWindowBuilder,
};

fn show(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Starts the server of this package. `safe`: nothing goes on by itself there (reopen.rs).
fn launch(app: &tauri::AppHandle, safe: bool) -> Result<Launched, Box<dyn std::error::Error>> {
    // Node's module resolver rejects the verbatim Windows paths returned by Tauri.
    let runtime = dunce::simplified(&app.path().resource_dir()?).join("runtime");
    let mut cmd = Command::new(runtime.join(if cfg!(windows) { "node.exe" } else { "node" }));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let home = app.path().home_dir()?;
    let record = exits::Record::new(&home, env!("CARGO_PKG_VERSION"));
    if record.on() {
        // otherwise it goes where it always went
        cmd.stderr(Stdio::piped());
    }
    if safe {
        cmd.env("ACVX_SAFE", &record.gen);
    } else {
        cmd.env_remove("ACVX_SAFE");
    }
    let mut child = cmd
        .arg(runtime.join("desktop").join("server.mjs"))
        .current_dir(dunce::simplified(&home))
        .env_remove("NODE_OPTIONS")
        .env("ACVX_GEN", &record.gen)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let input = child.stdin.take().ok_or("Missing backend input")?;
    let handle = app.clone();
    let exits::Watch { started, response } =
        exits::follow(child, record, move |end| reopen::ended(&handle, end));
    let said = started.recv_timeout(Duration::from_secs(60)).ok();
    Ok(Launched {
        said,
        input,
        response,
    })
}

pub struct Launched {
    /// None: it neither said that it is ready nor ended.
    said: Option<exits::Said>,
    input: ChildStdin,
    response: Receiver<bool>,
}

fn start_server(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let Launched {
        said,
        input,
        response,
    } = launch(app.handle(), false)?;
    let reused = match said {
        Some(exits::Said::Ready) => false,
        Some(exits::Said::Reused) => true,
        _ => return Err("ACVX backend unavailable. Check port 4317 and app.log.".into()),
    };
    app.manage(updates::Backend::new(reused, input, response));
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .register_uri_scheme_protocol(reopen::SCHEME, |_, request| reopen::page(&request))
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            start_server(app)?;
            let url = reopen::main_url();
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
                    // the page for when there is no server: its buttons, and itself
                    if let Some(stay) = reopen::navigates(&handle, target) {
                        return stay;
                    }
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
            reopen::watch(app.handle().clone());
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
