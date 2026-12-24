//! Typing through the clipboard: Vietnamese input methods rewrite typed keys. What was on it is put back right after.
use dispatch2::run_on_main;
use objc2::sel;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_app_kit::{NSPasteboard, NSPasteboardAccessBehavior, NSPasteboardItem, NSPasteboardWriting};
use objc2_foundation::{NSArray, NSData, NSString};
use serde_json::json;

use crate::input::nap;
use crate::keys;
use crate::serve::Res;

/// Each thing on the clipboard, in every form it is there in.
type Kept = Vec<Vec<(String, Vec<u8>)>>;

/// None: macOS does not let this process read it (15.4 and later can ask you, or refuse).
fn keep(board: &NSPasteboard) -> Option<Kept> {
    if board.respondsToSelector(sel!(accessBehavior)) {
        let b = board.accessBehavior();
        if b == NSPasteboardAccessBehavior::Ask || b == NSPasteboardAccessBehavior::AlwaysDeny {
            return None;
        }
    }
    let Some(items) = board.pasteboardItems() else { return Some(vec![]) };
    Some(items.iter().map(|i| i.types().iter().filter_map(|t| Some((t.to_string(), i.dataForType(&t)?.to_vec()))).collect()).collect())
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

pub fn paste(text: &str) -> Res {
    // these marks keep it out of clipboard managers' histories (nspasteboard.org)
    let mine: Kept = vec![[("public.utf8-plain-text", text.as_bytes()), ("org.nspasteboard.ConcealedType", b""), ("org.nspasteboard.TransientType", b"")]
        .into_iter()
        .map(|(k, d)| (k.to_string(), d.to_vec()))
        .collect()];
    let (old, count) = run_on_main(move |_| {
        let board = NSPasteboard::generalPasteboard();
        let old = keep(&board);
        (old, put(&board, &mine))
    });
    nap(40);
    let sent = keys::press(&[json!({ "mod": "cmd" }), json!({ "char": "v" })]);
    nap(400); // the app reads the clipboard after the key
    let known = old.is_some();
    run_on_main(move |_| {
        let board = NSPasteboard::generalPasteboard();
        // something copied meanwhile stays
        if board.changeCount() == count {
            put(&board, &old.unwrap_or_default());
        }
    });
    sent?;
    Ok(json!(if known { "ok" } else { "macOS không cho đọc clipboard nên nội dung cũ không giữ lại được" }))
}
