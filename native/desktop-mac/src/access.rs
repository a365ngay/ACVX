//! What macOS lets this process do. Both permissions are given by you in System Settings, to the app that started
//! ACVX (ACVX itself, or the terminal `acm` runs in): macOS asks once, and ACVX cannot give them to itself.
use std::sync::atomic::{AtomicBool, Ordering};

use objc2_core_foundation::{CFBoolean, CFDictionary, CFString};
use objc2_core_graphics::{
    CGPreflightPostEventAccess, CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess, CGSessionCopyCurrentDictionary,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString};
use objc2::runtime::AnyObject;
use serde_json::{json, Value};

use crate::serve::Fail;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> u8;
    fn AXIsProcessTrustedWithOptions(options: Option<&CFDictionary>) -> u8;
    static kAXTrustedCheckOptionPrompt: &'static CFString;
}

pub fn trusted() -> bool {
    unsafe { AXIsProcessTrusted() != 0 }
}

pub fn state() -> Value {
    json!({ "screen": CGPreflightScreenCaptureAccess(), "control": trusted(), "post": CGPreflightPostEventAccess(), "locked": locked() })
}

pub fn screen() -> Result<(), Fail> {
    if CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() {
        return Ok(());
    }
    // macOS tells a process this once, when it first asks: desktop-mcp.mjs starts a new one for the next try
    Err(Fail { code: Some("RESTART"), message: "macOS chưa cho ACVX xem màn hình. Báo người dùng mở System Settings → Privacy & Security → Screen & System Audio Recording, bật cho ACVX (hoặc cho Terminal nếu chạy acm từ đó), rồi thử lại. Nếu macOS đòi mở lại ứng dụng thì mở lại ACVX.".into() })
}

pub fn control() -> Result<(), Fail> {
    if trusted() {
        return Ok(());
    }
    // the system's own question, once: an agent that tries again does not put it up again
    static ASKED: AtomicBool = AtomicBool::new(false);
    if !ASKED.swap(true, Ordering::Relaxed) {
        let ask = unsafe { CFDictionary::from_slices(&[kAXTrustedCheckOptionPrompt], &[CFBoolean::new(true)]) };
        unsafe { AXIsProcessTrustedWithOptions(Some(ask.as_opaque())) };
    }
    Err("macOS chưa cho ACVX điều khiển chuột, bàn phím. Báo người dùng mở System Settings → Privacy & Security → Accessibility, bật cho ACVX (hoặc cho Terminal nếu chạy acm từ đó), rồi thử lại.".into())
}

fn locked() -> bool {
    let Some(session) = CGSessionCopyCurrentDictionary() else { return false };
    let session: &NSDictionary<NSString, AnyObject> = unsafe { &*(&*session as *const CFDictionary).cast() };
    session
        .objectForKey(&NSString::from_str("CGSSessionScreenIsLocked"))
        .and_then(|v| v.downcast::<NSNumber>().ok())
        .is_some_and(|v| v.boolValue())
}

pub fn unlocked() -> Result<(), Fail> {
    if locked() {
        return Err("Màn hình máy Mac đang khoá: báo người dùng mở khoá rồi thử lại.".into());
    }
    Ok(())
}
