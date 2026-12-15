//! Links the ACVX window cannot show itself: target=_blank links and pages on other sites.
//! The desktop window has no tabs, so these open in the system browser instead of doing nothing.

use std::process::Command;
use tauri::Url;

/// Only web and mail links leave the app. Anything else (file:, javascript:, custom schemes)
/// is dropped so a page in the chat cannot launch local programs.
pub fn allowed(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

/// Hand the URL to the system's default handler. The URL is one argument: no shell parses it.
pub fn open_external(url: &Url) {
    if !allowed(url) {
        return;
    }
    let target = url.as_str();
    #[cfg(windows)]
    let result = {
        use std::os::windows::process::CommandExt;
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", target])
            .creation_flags(0x08000000)
            .spawn()
    };
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(target).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(target).spawn();
    if let Err(err) = result {
        eprintln!("ACVX cannot open {target}: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_and_mail_links_leave_the_app() {
        for ok in [
            "https://github.com/a365ngay/ACVX",
            "http://127.0.0.1:4317/x",
            "mailto:a@b.c",
        ] {
            assert!(allowed(&ok.parse().unwrap()), "{ok}");
        }
        for bad in [
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "ms-settings:display",
            "vscode://x",
        ] {
            assert!(!allowed(&bad.parse().unwrap()), "{bad}");
        }
    }
}
