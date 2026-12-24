//! Keys and shortcuts. desktop-mcp.mjs sends each combination as [{"mod":"cmd"}, {"char":"s"}] or [{"key":36}].
//! A character is looked up in the keyboard layout in use: on a French keyboard the key that is A on an American one
//! is Q, and Cmd+Q in place of Cmd+A would quit the app.
use std::ffi::c_void;

use dispatch2::run_on_main;
use objc2_core_graphics::{CGEvent, CGEventFlags};
use serde_json::{json, Value};

use crate::input::{nap, post, source};
use crate::serve::{Fail, Res};

#[link(name = "Carbon", kind = "framework")]
extern "C" {
    static kTISPropertyUnicodeKeyLayoutData: *const c_void;
    fn TISCopyCurrentASCIICapableKeyboardLayoutInputSource() -> *mut c_void;
    fn TISGetInputSourceProperty(source: *mut c_void, key: *const c_void) -> *const c_void;
    fn CFDataGetBytePtr(data: *const c_void) -> *const u8;
    fn CFRelease(p: *const c_void);
    fn LMGetKbdType() -> u8;
    #[allow(clippy::too_many_arguments)]
    fn UCKeyTranslate(layout: *const u8, key: u16, action: u16, modifiers: u32, kbd: u32, options: u32, dead: *mut u32, max: usize, len: *mut usize, out: *mut u16) -> i32;
}

/// The key that gives this character, and whether Shift is needed for it.
fn key_of(c: char) -> Option<(u16, bool)> {
    run_on_main(move |_| unsafe {
        let source = TISCopyCurrentASCIICapableKeyboardLayoutInputSource();
        if source.is_null() {
            return None;
        }
        let data = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData);
        let mut hit = None;
        if !data.is_null() {
            let layout = CFDataGetBytePtr(data);
            // without Shift first; 0..=50 are the character keys, above them the keypad
            'all: for shift in [false, true] {
                for key in 0..=50u16 {
                    let (mut dead, mut len, mut out) = (0u32, 0usize, [0u16; 4]);
                    // action 3: display, options 1: no dead keys; modifiers are Carbon's, shifted right by 8
                    let r = UCKeyTranslate(layout, key, 3, if shift { 2 } else { 0 }, u32::from(LMGetKbdType()), 1, &mut dead, 4, &mut len, out.as_mut_ptr());
                    if r == 0 && len == 1 && char::from_u32(u32::from(out[0])) == Some(c) {
                        hit = Some((key, shift));
                        break 'all;
                    }
                }
            }
        }
        CFRelease(source);
        hit
    })
}

fn modifier(name: &str) -> Option<(u16, CGEventFlags)> {
    Some(match name {
        "cmd" => (55, CGEventFlags::MaskCommand),
        "shift" => (56, CGEventFlags::MaskShift),
        "alt" => (58, CGEventFlags::MaskAlternate),
        "ctrl" => (59, CGEventFlags::MaskControl),
        _ => return None,
    })
}

fn send(key: u16, down: bool, held: CGEventFlags) -> Result<(), Fail> {
    let e = CGEvent::new_keyboard_event(source().as_deref(), key, down);
    // the arrows and function keys carry flags of their own: added to, not replaced
    let own = CGEvent::flags(e.as_deref());
    CGEvent::set_flags(e.as_deref(), own | held);
    post(e)?;
    nap(8);
    Ok(())
}

pub fn press(combo: &[Value]) -> Res {
    let mut mods: Vec<(u16, CGEventFlags)> = vec![];
    let mut rest: Vec<u16> = vec![];
    for k in combo {
        if let Some(m) = k.get("mod").and_then(Value::as_str) {
            mods.push(modifier(m).ok_or_else(|| format!("Không biết phím \"{m}\""))?);
        } else if let Some(c) = k.get("char").and_then(Value::as_str).and_then(|s| s.chars().next()) {
            let (key, shift) = key_of(c).ok_or_else(|| format!("Bàn phím đang dùng không có phím \"{c}\""))?;
            if shift && !mods.iter().any(|m| m.0 == 56) {
                mods.push((56, CGEventFlags::MaskShift));
            }
            rest.push(key);
        } else if let Some(n) = k.get("key").and_then(Value::as_u64) {
            rest.push(n as u16);
        }
    }
    let mut held = CGEventFlags::empty();
    let mut sent = Ok(());
    for (key, flag) in &mods {
        held |= *flag;
        sent = sent.and_then(|()| send(*key, true, held));
    }
    for key in &rest {
        sent = sent.and_then(|()| send(*key, true, held));
    }
    // whatever went wrong, nothing stays pressed
    for key in rest.iter().rev() {
        let _ = send(*key, false, held);
    }
    for (key, flag) in mods.iter().rev() {
        held &= !*flag;
        let _ = send(*key, false, held);
    }
    sent.map(|()| json!("ok"))
}
