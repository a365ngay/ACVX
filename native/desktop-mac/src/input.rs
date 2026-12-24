//! The mouse and the keyboard. The mouse moves like a hand: a curved path, faster in the middle.
use std::time::{Duration, Instant};

use objc2_core_foundation::{CFRetained, CGPoint};
use objc2_core_graphics::{
    CGEvent, CGEventField, CGEventSource, CGEventSourceStateID, CGEventTapLocation, CGEventType, CGMouseButton, CGScrollEventUnit,
};
use serde_json::{json, Value};

use crate::overlay;
use crate::serve::{user_mouse, Fail, Res};

pub fn nap(ms: u64) {
    std::thread::sleep(Duration::from_millis(ms));
}
/// 0..n, good enough to make a hand's timing uneven.
fn some(n: u64) -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::from(d.subsec_nanos()) / 1000) % n.max(1)
}

/// Its own key and button state: a key you happen to hold does not get into what the agent presses.
pub fn source() -> Option<CFRetained<CGEventSource>> {
    CGEventSource::new(CGEventSourceStateID::Private)
}
/// Into the session, past the point where the hardware's own events come in: that is what tells them apart below.
pub fn post(e: Option<CFRetained<CGEvent>>) -> Result<(), Fail> {
    let e = e.ok_or("macOS không tạo được thao tác chuột/phím")?;
    CGEvent::post(CGEventTapLocation::SessionEventTap, Some(&e));
    Ok(())
}

/* ---------- your hands: events that came from the hardware ---------- */

const MOUSE: [CGEventType; 8] = [
    CGEventType::MouseMoved, CGEventType::LeftMouseDown, CGEventType::RightMouseDown, CGEventType::OtherMouseDown,
    CGEventType::LeftMouseDragged, CGEventType::RightMouseDragged, CGEventType::OtherMouseDragged, CGEventType::ScrollWheel,
];
// not "any event": that one is also set back by what the agent posts (seen on macOS 26.7), these kinds are not
const KEYS: [CGEventType; 3] = [CGEventType::KeyDown, CGEventType::KeyUp, CGEventType::FlagsChanged];

fn since(state: CGEventSourceStateID, kind: CGEventType) -> f64 {
    let s = CGEventSource::seconds_since_last_event_type(state, kind);
    if s.is_finite() && s >= 0.0 { s } else { f64::MAX }
}
fn least(kinds: &[CGEventType]) -> f64 {
    kinds.iter().map(|k| since(CGEventSourceStateID::HIDSystemState, *k)).fold(f64::MAX, f64::min)
}
/// Seconds since a real mouse did something.
pub fn mouse_idle() -> f64 {
    least(&MOUSE)
}
/// Seconds since a real mouse or keyboard did something.
pub fn idle() -> f64 {
    mouse_idle().min(least(&KEYS))
}
pub fn human_state() -> Value {
    let at = cursor();
    json!({ "idle": idle().min(1e9), "mouse": mouse_idle().min(1e9), "keys": least(&KEYS).min(1e9), "x": at.x, "y": at.y })
}

/* ---------- the mouse ---------- */

pub fn cursor() -> CGPoint {
    CGEvent::location(CGEvent::new(None).as_deref())
}

fn mouse(kind: CGEventType, at: CGPoint, button: CGMouseButton, clicks: i64) -> Result<(), Fail> {
    let e = CGEvent::new_mouse_event(source().as_deref(), kind, at, button);
    if clicks > 0 {
        CGEvent::set_integer_value_field(e.as_deref(), CGEventField::MouseEventClickState, clicks);
    }
    post(e)
}

pub fn place(at: CGPoint) {
    let _ = mouse(CGEventType::MouseMoved, at, CGMouseButton::Left, 0);
}

/// Glide the cursor to (x, y). You taking the mouse meanwhile stops it.
pub fn glide(x: f64, y: f64, dragging: bool) -> Res {
    let kind = if dragging { CGEventType::LeftMouseDragged } else { CGEventType::MouseMoved };
    let from = cursor();
    let (dx, dy) = (x - from.x, y - from.y);
    let far = dx.hypot(dy);
    let start = Instant::now();
    if far >= 2.0 {
        let ms = (220.0 + far * 0.4).min(800.0);
        let bend = (some(2001) as f64 / 1000.0 - 1.0) * (far * 0.15).min(110.0);
        let (cx, cy) = (from.x + dx * 0.5 - dy / far * bend, from.y + dy * 0.5 + dx / far * bend);
        loop {
            let t = (start.elapsed().as_secs_f64() * 1000.0 / ms).min(1.0);
            let e = if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 };
            let u = 1.0 - e;
            if mouse_idle() < start.elapsed().as_secs_f64() {
                return Err(user_mouse());
            }
            let p = CGPoint { x: u * u * from.x + 2.0 * u * e * cx + e * e * x, y: u * u * from.y + 2.0 * u * e * cy + e * e * y };
            mouse(kind, p, CGMouseButton::Left, 0)?;
            overlay::pointer(p.x, p.y);
            if t >= 1.0 {
                break;
            }
            nap(8);
        }
    }
    mouse(kind, CGPoint { x, y }, CGMouseButton::Left, 0)?;
    overlay::pointer(x, y);
    nap(50 + some(70)); // settle, as a hand does before clicking
    Ok(json!("ok"))
}

pub fn click(x: f64, y: f64, button: &str, count: i64) -> Res {
    let (down, up, which) = match button {
        "right" => (CGEventType::RightMouseDown, CGEventType::RightMouseUp, CGMouseButton::Right),
        "middle" => (CGEventType::OtherMouseDown, CGEventType::OtherMouseUp, CGMouseButton::Center),
        _ => (CGEventType::LeftMouseDown, CGEventType::LeftMouseUp, CGMouseButton::Left),
    };
    glide(x, y, false)?;
    overlay::ring(x, y);
    let at = CGPoint { x, y };
    for n in 1..=count {
        mouse(down, at, which, n)?;
        nap(55 + some(45));
        mouse(up, at, which, n)?;
        nap(80 + some(40));
    }
    Ok(json!("ok"))
}

pub fn drag(x: f64, y: f64, x2: f64, y2: f64) -> Res {
    glide(x, y, false)?;
    mouse(CGEventType::LeftMouseDown, CGPoint { x, y }, CGMouseButton::Left, 1)?;
    nap(120);
    let moved = glide(x2, y2, true);
    nap(80);
    // let go where the mouse is, also when you took it half way: a button left down would hold on to everything
    let at = if moved.is_ok() { CGPoint { x: x2, y: y2 } } else { cursor() };
    mouse(CGEventType::LeftMouseUp, at, CGMouseButton::Left, 1)?;
    moved
}

/// dy > 0 down, dx > 0 right, in notches of a wheel (three lines each).
pub fn scroll(x: f64, y: f64, dx: i32, dy: i32) -> Res {
    glide(x, y, false)?;
    let notch = |up: i32, left: i32| post(CGEvent::new_scroll_wheel_event2(source().as_deref(), CGScrollEventUnit::Line, 2, up * 3, left * 3, 0));
    for _ in 0..dy.abs() {
        notch(-dy.signum(), 0)?;
        nap(35);
    }
    for _ in 0..dx.abs() {
        notch(0, -dx.signum())?;
        nap(35);
    }
    Ok(json!("ok"))
}

/* ---------- typing ---------- */

pub const RETURN: u16 = 36;
pub const TAB: u16 = 48;

pub fn tap(key: u16, text: &[u16]) -> Result<(), Fail> {
    for down in [true, false] {
        let e = CGEvent::new_keyboard_event(source().as_deref(), key, down);
        if !text.is_empty() {
            unsafe { CGEvent::keyboard_set_unicode_string(e.as_deref(), text.len() as _, text.as_ptr()) };
        }
        post(e)?;
    }
    nap(6);
    Ok(())
}

pub fn type_text(text: &str) -> Res {
    for c in text.chars() {
        match c {
            '\r' => {}
            '\n' => tap(RETURN, &[])?,
            '\t' => tap(TAB, &[])?,
            c => tap(0, c.encode_utf16(&mut [0; 2]))?,
        }
    }
    Ok(json!("ok"))
}
