//! Typing through the clipboard: Vietnamese input methods rewrite typed keys. What was on it is put back right after.
use dispatch2::run_on_main;
use objc2::sel;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_app_kit::{NSPasteboard, NSPasteboardAccessBehavior, NSPasteboardItem, NSPasteboardWriting};
use objc2_foundation::{NSArray, NSData, NSString};
use serde_json::{json, Value};

use crate::input::nap;
use crate::keys;
use crate::serve::Res;
use crate::windows;

/// Each thing on the clipboard, in every form it is there in.
type Kept = Vec<Vec<(String, Vec<u8>)>>;

/// None: something is there that macOS does not let this process read (15.4 and later can ask you, or refuse).
/// Second: the forms that were offered and not given.
fn keep(board: &NSPasteboard) -> Option<(Kept, Vec<String>)> {
    if board.types().is_none_or(|t| t.is_empty()) {
        return Some((vec![], vec![]));
    }
    if board.respondsToSelector(sel!(accessBehavior)) {
        let b = board.accessBehavior();
        if b == NSPasteboardAccessBehavior::Ask || b == NSPasteboardAccessBehavior::AlwaysDeny {
            return None;
        }
    }
    let (mut all, mut gone): (Kept, Vec<String>) = (vec![], vec![]);
    for i in board.pasteboardItems()?.iter() {
        let mut forms = vec![];
        for t in i.types().iter() {
            match i.dataForType(&t) {
                Some(d) => forms.push((t.to_string(), d.to_vec())),
                None => gone.push(t.to_string()),
            }
        }
        all.push(forms);
    }
    if all.iter().any(|forms| !forms.is_empty()) { Some((all, gone)) } else { None }
}

fn put(board: &NSPasteboard, all: &Kept) -> isize {
    board.clearContents();
    let items: Vec<_> = all
        .iter()
        .map(|forms| {
            let item = NSPasteboardItem::new();
            for (kind, data) in forms {
                item.setData_forType(&NSData::with_bytes(data), &NSString::from_str(kind));
            }
            ProtocolObject::<dyn NSPasteboardWriting>::from_retained(item)
        })
        .collect();
    if !items.is_empty() {
        board.writeObjects(&NSArray::from_retained_slice(&items));
    }
    board.changeCount()
}

const UNREADABLE: &str = "Chưa dán: macOS không cho ACVX đọc nội dung đang có trong clipboard của người dùng nên không thay nó. Thử method=\"keys\", hoặc nhờ người dùng cho phép ACVX đọc clipboard trong System Settings → Privacy & Security.";

pub fn paste(text: &str, into: &Value) -> Res {
    // these marks keep it out of clipboard managers' histories (nspasteboard.org)
    let mine: Kept = vec![[("public.utf8-plain-text", text.as_bytes()), ("org.nspasteboard.ConcealedType", b""), ("org.nspasteboard.TransientType", b"")]
        .into_iter()
        .map(|(k, d)| (k.to_string(), d.to_vec()))
        .collect()];
    // what could not be given back is not taken away
    let Some((old, mut gone, count)) = run_on_main(move |_| {
        let board = NSPasteboard::generalPasteboard();
        let (old, gone) = keep(&board)?;
        Some((old, gone, put(&board, &mine)))
    }) else {
        return Err(UNREADABLE.into());
    };
    nap(40);
    let sent = windows::still(into).and_then(|_| {
        let done = keys::press(&[json!({ "mod": "cmd" }), json!({ "char": "v" })]);
        nap(400); // the app reads the clipboard after the key
        done
    });
    run_on_main(move |_| {
        let board = NSPasteboard::generalPasteboard();
        // something copied meanwhile stays
        if board.changeCount() == count {
            put(&board, &old);
        }
    });
    sent?;
    if gone.is_empty() {
        return Ok(json!("ok"));
    }
    gone.truncate(4);
    Ok(json!(format!("clipboard cũ đã được trả lại nhưng thiếu các định dạng không đọc được ({})", gone.join(", "))))
}
