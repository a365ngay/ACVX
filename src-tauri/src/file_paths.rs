//! Real paths of files the page hands over (drag and drop, the attach button).
//!
//! The chat runs on http://127.0.0.1:4317, so a dropped or picked file reaches it only as a browser
//! `File`, without its path, and would have to be copied into ACVX. Like the Claude / Codex apps,
//! ACVX instead points the agent at the original file. WebView2 lets a page send `File` objects to
//! the host: `chrome.webview.postMessageWithAdditionalObjects("acvx-paths:<id>", files)`. The host
//! reads each `ICoreWebView2File` path and answers with a web message
//! `{"type":"acvx-paths","id":"<id>","paths":[...]}`. Only messages with that prefix are handled;
//! Tauri's own IPC messages pass by untouched.

#[cfg(windows)]
pub fn install(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|webview| unsafe {
        if let Err(e) = attach(&webview.controller()) {
            eprintln!("ACVX: file path bridge unavailable: {e}");
        }
    });
}

#[cfg(not(windows))]
pub fn install(_window: &tauri::WebviewWindow) {}

#[cfg(windows)]
unsafe fn attach(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
) -> windows::core::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2, ICoreWebView2File, ICoreWebView2WebMessageReceivedEventArgs,
        ICoreWebView2WebMessageReceivedEventArgs2,
    };
    use webview2_com::{take_pwstr, WebMessageReceivedEventHandler};
    use windows::core::{Interface, HSTRING, PWSTR};

    const PREFIX: &str = "acvx-paths:";
    let core = controller.CoreWebView2()?;
    let handler = WebMessageReceivedEventHandler::create(Box::new(
        |webview: Option<ICoreWebView2>,
         args: Option<ICoreWebView2WebMessageReceivedEventArgs>| {
            let (Some(webview), Some(args)) = (webview, args) else {
                return Ok(());
            };
            let mut text = PWSTR::null();
            // a JSON (non-string) message fails here: it is not ours
            if args.TryGetWebMessageAsString(&mut text).is_err() {
                return Ok(());
            }
            let text = take_pwstr(text);
            let Some(id) = text.strip_prefix(PREFIX) else {
                return Ok(());
            };
            let id: String = id
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
                .take(64)
                .collect();
            let mut paths = Vec::new();
            if let Ok(args2) = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>() {
                if let Ok(objects) = args2.AdditionalObjects() {
                    let mut count = 0u32;
                    objects.Count(&mut count)?;
                    for i in 0..count.min(1000) {
                        let Ok(item) = objects.GetValueAtIndex(i) else { continue };
                        let Ok(file) = item.cast::<ICoreWebView2File>() else { continue };
                        let mut path = PWSTR::null();
                        if file.Path(&mut path).is_ok() {
                            let path = take_pwstr(path);
                            if !path.is_empty() {
                                paths.push(path);
                            }
                        }
                    }
                }
            }
            let reply = serde_json::json!({ "type": "acvx-paths", "id": id, "paths": paths });
            let reply = HSTRING::from(reply.to_string());
            webview.PostWebMessageAsJson(&reply)?;
            Ok(())
        },
    ));
    let mut token = Default::default();
    core.add_WebMessageReceived(&handler, &mut token)?;
    Ok(())
}
