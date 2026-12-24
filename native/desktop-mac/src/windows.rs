//! The windows on the screen: which there are, whose they are, which one is in front, which one is under a point.
//! Coordinates are points from the top left corner of the main display, as mouse events have them.
use std::time::Duration;

use dispatch2::run_on_main;
use objc2::runtime::AnyObject;
use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication, NSWorkspace};
use objc2_core_foundation::{CFArray, CGRect};
use objc2_core_graphics::{CGWindowListCopyWindowInfo, CGWindowListOption};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};
use serde_json::{json, Value};

use crate::ax::{self, Element};
use crate::serve::{Fail, Res};

const GONE: &str = "Không thấy cửa sổ này (đã đóng?)";

#[derive(Clone, Debug)]
pub struct Win {
    pub id: u32,
    pub pid: i32,
    pub owner: String,
    pub title: String,
    pub layer: i64,
    pub alpha: f64,
    pub on_screen: bool,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

type Info = NSDictionary<NSString, AnyObject>;
fn number(d: &Info, k: &str) -> f64 {
    d.objectForKey(&NSString::from_str(k)).and_then(|v| v.downcast::<NSNumber>().ok()).map_or(0.0, |n| n.doubleValue())
}
fn string(d: &Info, k: &str) -> String {
    d.objectForKey(&NSString::from_str(k)).and_then(|v| v.downcast::<NSString>().ok()).map_or(String::new(), |s| s.to_string())
}

fn read(option: CGWindowListOption) -> Vec<Win> {
    let Some(all) = CGWindowListCopyWindowInfo(option, 0) else { return vec![] };
    let all: &NSArray<Info> = unsafe { &*(&*all as *const CFArray).cast() };
    all.iter()
        .map(|d| {
            let b = d.objectForKey(&NSString::from_str("kCGWindowBounds"));
            // a dictionary of X, Y, Width, Height
            let side = |k: &str| b.as_ref().map_or(0.0, |b| number(unsafe { &*(&**b as *const AnyObject).cast::<Info>() }, k));
            Win {
                id: number(&d, "kCGWindowNumber") as u32,
                pid: number(&d, "kCGWindowOwnerPID") as i32,
                owner: string(&d, "kCGWindowOwnerName"),
                title: string(&d, "kCGWindowName"),
                layer: number(&d, "kCGWindowLayer") as i64,
                alpha: number(&d, "kCGWindowAlpha"),
                on_screen: number(&d, "kCGWindowIsOnscreen") != 0.0,
                left: side("X"),
                top: side("Y"),
                width: side("Width"),
                height: side("Height"),
            }
        })
        .collect()
}

/// Front to back. Not the overlay's own windows, nor the system's (the cursor is one).
fn shown() -> Vec<Win> {
    let me = std::process::id() as i32;
    read(CGWindowListOption::OptionOnScreenOnly).into_iter().filter(|w| w.pid != me && w.owner != "Window Server" && w.alpha > 0.0).collect()
}

/// An ordinary window of an app, not a menu, a tooltip or the Dock.
fn ordinary(w: &Win) -> bool {
    w.layer == 0 && w.width >= 40.0 && w.height >= 40.0
}

pub fn find(id: u32) -> Option<Win> {
    read(CGWindowListOption::OptionAll).into_iter().find(|w| w.id == id && id != 0)
}

/// Every name a process goes by. The one shown is in your language ("Mật khẩu" for Passwords), so a list of apps to
/// keep away from is compared with the program file and the bundle id too.
pub fn names(pid: i32) -> Vec<String> {
    let Some(app) = NSRunningApplication::runningApplicationWithProcessIdentifier(pid) else { return vec![] };
    let file = app.executableURL().and_then(|u| u.lastPathComponent()).map(|s| s.to_string());
    [file, app.bundleIdentifier().map(|s| s.to_string()), app.localizedName().map(|s| s.to_string())].into_iter().flatten().collect()
}

pub fn front_pid() -> Option<i32> {
    run_on_main(|_| NSWorkspace::sharedWorkspace().frontmostApplication().map(|a| a.processIdentifier()))
}

/// The window in front: the first ordinary one of the app in front.
pub fn front() -> Option<Win> {
    let pid = front_pid()?;
    shown().into_iter().find(|w| w.pid == pid && ordinary(w))
}

fn describe(w: &Win, front: Option<u32>, more: &[i32]) -> Value {
    let mut all = names(w.pid);
    all.push(w.owner.clone());
    for pid in more {
        all.extend(names(*pid));
    }
    all.sort();
    all.dedup();
    json!({
        "hwnd": w.id, "title": if w.title.is_empty() { &w.owner } else { &w.title }, "process": w.owner, "names": all, "pid": w.pid,
        "left": w.left.round(), "top": w.top.round(), "width": w.width.round(), "height": w.height.round(),
        "minimized": !w.on_screen, "foreground": front == Some(w.id),
    })
}

pub fn info(id: u32) -> Res {
    let w = find(id).ok_or(GONE)?;
    Ok(describe(&w, front().map(|f| f.id), &[]))
}

/// The windows on the screen, then those in the Dock (macOS says which only to an app allowed to control others).
pub fn list() -> Value {
    let front = front().map(|w| w.id);
    let seen: Vec<Win> = shown().into_iter().filter(ordinary).collect();
    let mut all: Vec<Value> = seen.iter().map(|w| describe(w, front, &[])).collect();
    if crate::access::trusted() {
        let away: Vec<Win> = read(CGWindowListOption::OptionAll).into_iter().filter(|w| !w.on_screen && ordinary(w)).collect();
        let mut pids: Vec<i32> = away.iter().map(|w| w.pid).collect();
        pids.sort();
        pids.dedup();
        for pid in pids {
            let Some(app) = Element::app(pid) else { continue };
            for e in app.windows().iter().filter(|e| e.flag("AXMinimized")) {
                if let Some(w) = away.iter().find(|w| w.pid == pid && same(w, e)) {
                    all.push(describe(w, front, &[]));
                }
            }
        }
    }
    json!(all)
}

/// What the keyboard goes to now.
pub fn foreground() -> Value {
    let keys = ax::focused_pid();
    if let Some(w) = front() {
        return describe(&w, Some(w.id), keys.as_slice());
    }
    let mut all: Vec<String> = front_pid().map(names).unwrap_or_default();
    all.extend(keys.map(names).unwrap_or_default());
    json!({ "hwnd": 0, "title": "", "process": all.last().cloned().unwrap_or_default(), "names": all, "foreground": true })
}

/// Right before the keys: is it still the window that was looked at (desktop-mcp.mjs, guardForeground), with nobody new
/// at the keyboard?
pub fn still(into: &Value) -> Result<(), crate::serve::Fail> {
    if into.is_null() {
        return Ok(());
    }
    let now = foreground();
    let old = into["names"].as_array().cloned().unwrap_or_default();
    let same = now["hwnd"] == into["hwnd"] && now["names"].as_array().is_none_or(|all| all.iter().all(|n| old.contains(n)));
    if same { Ok(()) } else { Err("Chưa gửi phím: cửa sổ nhận bàn phím vừa đổi. Chụp lại màn hình rồi quyết định tiếp.".into()) }
}

/// What a click at this point meets. Everything drawn over the first ordinary window is named with it: which of them
/// takes the click is up to them, so one of a kept-away app is enough to stay away.
pub fn at(x: f64, y: f64) -> Value {
    let mut over = vec![];
    for w in shown() {
        if x < w.left || y < w.top || x >= w.left + w.width || y >= w.top + w.height {
            continue;
        }
        if w.layer == 0 {
            return describe(&w, None, &over);
        }
        over.push(w.pid);
    }
    let all: Vec<String> = over.iter().flat_map(|p| names(*p)).collect();
    if all.is_empty() { Value::Null } else { json!({ "hwnd": 0, "title": "", "process": all[0], "names": all }) }
}

/// The accessibility element and the window list have no id in common: the place and the title tell.
fn same(w: &Win, e: &Element) -> bool {
    let near = |a: f64, b: f64| (a - b).abs() < 2.0;
    let there = e.frame().is_some_and(|f: CGRect| near(f.origin.x, w.left) && near(f.origin.y, w.top) && near(f.size.width, w.width) && near(f.size.height, w.height));
    there && (w.title.is_empty() || e.text("AXTitle").is_none_or(|t| t == w.title))
}

pub fn focus(id: u32) -> Result<Value, Fail> {
    let w = find(id).ok_or(GONE)?;
    let app = Element::app(w.pid).ok_or(GONE)?;
    let own = app.windows();
    let target = own.iter().find(|e| same(&w, e));
    if let Some(e) = target {
        if e.flag("AXMinimized") {
            e.set("AXMinimized", false);
        }
        e.set("AXMain", true);
        e.raise();
    }
    app.set("AXFrontmost", true);
    if let Some(a) = NSRunningApplication::runningApplicationWithProcessIdentifier(w.pid) {
        a.unhide();
        a.activateWithOptions(NSApplicationActivationOptions::empty());
    }
    for _ in 0..40 {
        if front().is_some_and(|f| f.id == id) {
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    info(id)
}
