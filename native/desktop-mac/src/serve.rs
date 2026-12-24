//! Requests in, replies out.
use std::io::{BufRead, Write};

use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy};
use serde_json::{json, Value};

use crate::{access, input, keys, overlay, paste, reclaim, shot, windows};

/// Why a step was not done. `code` is for desktop-mcp.mjs, `message` for the agent.
#[derive(Debug)]
pub struct Fail {
    pub message: String,
    pub code: Option<&'static str>,
}
impl From<String> for Fail {
    fn from(message: String) -> Self {
        Fail { message, code: None }
    }
}
impl From<&str> for Fail {
    fn from(message: &str) -> Self {
        Fail { message: message.into(), code: None }
    }
}
/// You took the mouse while the agent was moving it. desktop-mcp.mjs knows this word.
pub fn user_mouse() -> Fail {
    Fail { message: "USER_MOUSE".into(), code: None }
}
pub type Res = Result<Value, Fail>;

pub fn num(a: &Value, k: &str) -> f64 {
    a.get(k).and_then(Value::as_f64).unwrap_or(0.0)
}
pub fn int(a: &Value, k: &str) -> i64 {
    num(a, k).round() as i64
}
pub fn text<'a>(a: &'a Value, k: &str) -> &'a str {
    a.get(k).and_then(Value::as_str).unwrap_or("")
}

/// What the overlay says while a step runs.
fn doing(op: &str) -> Option<&'static str> {
    Some(match op {
        "shot" => "đang xem màn hình",
        "shotwin" => "đang xem cửa sổ",
        "focus" => "đang chuyển cửa sổ",
        "move" => "đang di chuột",
        "click" => "đang bấm chuột",
        "drag" => "đang kéo thả",
        "scroll" => "đang cuộn",
        "type" | "paste" => "đang gõ phím",
        "keys" => "đang bấm phím",
        _ => return None,
    })
}

fn answer(op: &str, a: &Value, hand: &mut reclaim::Hand) -> Res {
    match op {
        "ping" => return Ok(json!("pong")),
        "access" => return Ok(access::state()),
        "overlay" => return Ok(overlay::state()),
        "human" => return Ok(input::human_state()),
        "release" => {
            overlay::hide();
            hand.forget();
            return Ok(json!("ok"));
        }
        _ => {}
    }
    access::unlocked()?;
    // looking needs one permission of macOS, touching another
    match op {
        "shot" | "shotwin" => access::screen()?,
        "focus" | "reclaim" | "move" | "click" | "drag" | "scroll" | "type" | "paste" | "keys" => access::control()?,
        _ => {}
    }
    if let Some(what) = doing(op) {
        overlay::activity(what);
    }
    let (x, y) = (num(a, "x"), num(a, "y"));
    let done = match op {
        "shot" => {
            let picture = shot::screens(num(a, "maxWidth"), num(a, "quality"));
            hand.seen();
            return picture;
        }
        "shotwin" => return shot::window(int(a, "hwnd") as u32, num(a, "maxWidth"), num(a, "quality")),
        "windows" => return Ok(windows::list()),
        "window" => return windows::info(int(a, "hwnd") as u32),
        "foreground" => return Ok(windows::foreground()),
        "at" => return Ok(windows::at(x, y)),
        "reclaim" => return hand.reclaim(int(a, "idleMs"), int(a, "maxWaitMs")),
        "focus" => windows::focus(int(a, "hwnd") as u32),
        "move" => input::glide(x, y, false),
        "click" => input::click(x, y, text(a, "button"), int(a, "count").clamp(1, 3)),
        "drag" => input::drag(x, y, num(a, "x2"), num(a, "y2")),
        "scroll" => input::scroll(x, y, int(a, "dx") as i32, int(a, "dy") as i32),
        "type" => windows::still(&a["into"]).and_then(|_| input::type_text(text(a, "text"))),
        "paste" => paste::paste(text(a, "text"), &a["into"]),
        "keys" => windows::still(&a["into"]).and_then(|_| keys::press(a.get("keys").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]))),
        _ => return Err(format!("unknown op {op}").into()),
    };
    // where the agent left things, also after a step that failed half way: the next one compares with it
    if !matches!(&done, Err(e) if e.message == "USER_MOUSE") {
        hand.mark();
    }
    done
}

fn requests() {
    let out = std::io::stdout();
    let say = |v: Value| {
        let mut o = out.lock();
        let _ = writeln!(o, "{v}");
        let _ = o.flush();
    };
    say(json!({ "ready": true }));
    let mut hand = reclaim::Hand::default();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let Ok(req) = serde_json::from_str::<Value>(&line) else { continue };
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let reply = objc2::rc::autoreleasepool(|_| answer(text(&req, "op"), &req, &mut hand));
        say(match reply {
            Ok(result) => json!({ "id": id, "result": result }),
            Err(Fail { message, code }) => json!({ "id": id, "error": message, "code": code }),
        });
    }
    std::process::exit(0);
}

pub fn run() {
    // a thread that dies must not leave a process that never answers: desktop-mcp.mjs starts a new one
    let told = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |p| {
        told(p);
        std::process::exit(101);
    }));
    let mtm = MainThreadMarker::new().expect("main thread");
    let app = NSApplication::sharedApplication(mtm);
    // no icon in the Dock, no menu bar, never the active app
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    std::thread::spawn(requests);
    app.run();
}
