//! Pictures of the screens, or of one window, through ScreenCaptureKit (macOS 14 and later). The overlay's own windows
//! are left out of them, so it need not be hidden and still shows to somebody watching over a remote desktop.
use std::ptr::NonNull;
use std::sync::mpsc;
use std::time::Duration;

use base64::Engine;
use block2::RcBlock;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject};
use objc2::{class, msg_send, AnyThread};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImageCompressionFactor};
use objc2_core_foundation::{CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    CGBitmapContextCreate, CGBitmapContextCreateImage, CGColorSpace, CGContext, CGDisplayCopyDisplayMode, CGDisplayMode, CGImage, CGImageAlphaInfo,
};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSNumber};
use serde_json::json;

use crate::serve::{Fail, Res};

#[link(name = "ScreenCaptureKit", kind = "framework")]
extern "C" {}

/// Handed over once from ScreenCaptureKit's queue to the thread that waits for it.
struct Handed<T>(T);
unsafe impl<T> Send for Handed<T> {}

const WAIT: Duration = Duration::from_secs(10);

fn why(e: *mut NSError) -> String {
    unsafe { e.as_ref() }.map_or("không rõ lý do".into(), |e| e.localizedDescription().to_string())
}

fn wait<T>(rx: &mpsc::Receiver<Handed<Result<T, String>>>) -> Result<T, Fail> {
    match rx.recv_timeout(WAIT) {
        Ok(Handed(Ok(v))) => Ok(v),
        Ok(Handed(Err(e))) => Err(format!("macOS không chụp được màn hình: {e}").into()),
        Err(_) => Err("macOS không trả ảnh màn hình sau 10 giây.".into()),
    }
}

/// Displays, windows and apps as ScreenCaptureKit has them.
fn content() -> Result<Retained<AnyObject>, Fail> {
    if AnyClass::get(c"SCScreenshotManager").is_none() {
        return Err("Chụp màn hình cần macOS 14 trở lên.".into());
    }
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |c: *mut AnyObject, e: *mut NSError| {
        let _ = tx.send(Handed(unsafe { Retained::retain(c) }.ok_or_else(|| why(e))));
    });
    let _: () = unsafe { msg_send![class!(SCShareableContent), getShareableContentExcludingDesktopWindows: false, onScreenWindowsOnly: false, completionHandler: &*done] };
    wait(&rx)
}

fn capture(filter: &AnyObject, width: f64, height: f64) -> Result<CFRetained<CGImage>, Fail> {
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |i: *mut CGImage, e: *mut NSError| {
        let _ = tx.send(Handed(NonNull::new(i).map(|i| unsafe { CFRetained::retain(i) }).ok_or_else(|| why(e))));
    });
    unsafe {
        let config: Retained<AnyObject> = msg_send![class!(SCStreamConfiguration), new];
        let _: () = msg_send![&*config, setWidth: width.round().max(1.0) as usize];
        let _: () = msg_send![&*config, setHeight: height.round().max(1.0) as usize];
        let _: () = msg_send![&*config, setShowsCursor: false];
        let _: () = msg_send![&*config, setIgnoreShadowsSingleWindow: true];
        let _: () = msg_send![class!(SCScreenshotManager), captureImageWithFilter: filter, configuration: &*config, completionHandler: &*done];
    }
    wait(&rx)
}

fn frame(o: &AnyObject) -> CGRect {
    unsafe { msg_send![o, frame] }
}

/// How many pixels a point has on this display.
fn density(display: &AnyObject) -> f64 {
    let id: u32 = unsafe { msg_send![display, displayID] };
    let mode = CGDisplayCopyDisplayMode(id);
    let (pixels, points) = (CGDisplayMode::pixel_width(mode.as_deref()) as f64, CGDisplayMode::width(mode.as_deref()) as f64);
    if points > 0.0 { (pixels / points).max(1.0) } else { 1.0 }
}

/// The picture is at most `max` wide, and has no more pixels than the screen itself.
fn scale(width: f64, max: f64, density: f64) -> f64 {
    ((if max > 0.0 { max } else { 1280.0 }) / width).min(density)
}

fn jpeg(image: &CGImage, quality: f64) -> Result<String, Fail> {
    let q = NSNumber::new_f64(if quality > 0.0 && quality <= 100.0 { quality / 100.0 } else { 0.7 });
    let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), image);
    let how = unsafe { NSDictionary::from_slices(&[NSImageCompressionFactor], &[&*q as &AnyObject]) };
    let data = unsafe { rep.representationUsingType_properties(NSBitmapImageFileType::JPEG, &how) }.ok_or("Không nén được ảnh màn hình")?;
    Ok(base64::engine::general_purpose::STANDARD.encode(data.to_vec()))
}

/// Every screen in one picture, placed as they stand next to each other.
pub fn screens(max: f64, quality: f64) -> Res {
    let all = content()?;
    let displays: Retained<NSArray<AnyObject>> = unsafe { msg_send![&*all, displays] };
    if displays.is_empty() {
        return Err("Không thấy màn hình nào đang bật.".into());
    }
    let windows: Retained<NSArray<AnyObject>> = unsafe { msg_send![&*all, windows] };
    let me = std::process::id() as i32;
    let mine: Vec<Retained<AnyObject>> = windows
        .iter()
        .filter(|w| unsafe {
            let app: Option<Retained<AnyObject>> = msg_send![&**w, owningApplication];
            app.is_some_and(|a| { let pid: i32 = msg_send![&*a, processID]; pid == me })
        })
        .collect();
    let mine = NSArray::from_retained_slice(&mine);

    let frames: Vec<CGRect> = displays.iter().map(|d| frame(&d)).collect();
    let left = frames.iter().map(|f| f.origin.x).fold(f64::MAX, f64::min);
    let top = frames.iter().map(|f| f.origin.y).fold(f64::MAX, f64::min);
    let right = frames.iter().map(|f| f.origin.x + f.size.width).fold(f64::MIN, f64::max);
    let bottom = frames.iter().map(|f| f.origin.y + f.size.height).fold(f64::MIN, f64::max);
    let s = scale(right - left, max, displays.iter().map(|d| density(&d)).fold(1.0, f64::max));
    let (w, h) = (((right - left) * s).round().max(1.0), ((bottom - top) * s).round().max(1.0));

    let space = CGColorSpace::new_device_rgb();
    let sheet = unsafe { CGBitmapContextCreate(std::ptr::null_mut(), w as usize, h as usize, 8, 0, space.as_deref(), CGImageAlphaInfo::NoneSkipLast.0) }
        .ok_or("Không tạo được ảnh màn hình")?;
    for (d, f) in displays.iter().zip(&frames) {
        let filter: Retained<AnyObject> = unsafe {
            let new: Allocated<AnyObject> = msg_send![class!(SCContentFilter), alloc];
            msg_send![new, initWithDisplay: &*d, excludingWindows: &*mine]
        };
        let part = capture(&filter, f.size.width * s, f.size.height * s)?;
        // Core Graphics counts from the bottom
        let at = CGRect {
            origin: CGPoint { x: (f.origin.x - left) * s, y: h - (f.origin.y - top + f.size.height) * s },
            size: CGSize { width: f.size.width * s, height: f.size.height * s },
        };
        CGContext::draw_image(Some(&sheet), at, Some(&part));
    }
    let image = CGBitmapContextCreateImage(Some(&sheet)).ok_or("Không tạo được ảnh màn hình")?;
    Ok(json!({ "data": jpeg(&image, quality)?, "left": left, "top": top, "width": w, "height": h, "scale": s }))
}

/// One window as it draws itself, whatever lies over it.
pub fn window(id: u32, max: f64, quality: f64) -> Res {
    let all = content()?;
    let windows: Retained<NSArray<AnyObject>> = unsafe { msg_send![&*all, windows] };
    let win = windows.iter().find(|w| { let n: u32 = unsafe { msg_send![&**w, windowID] }; n == id }).ok_or("Không thấy cửa sổ này (đã đóng?)")?;
    let f = frame(&win);
    let filter: Retained<AnyObject> = unsafe {
        let new: Allocated<AnyObject> = msg_send![class!(SCContentFilter), alloc];
        msg_send![new, initWithDesktopIndependentWindow: &*win]
    };
    let dense: f32 = unsafe { msg_send![&*filter, pointPixelScale] };
    let s = scale(f.size.width.max(1.0), max, f64::from(dense).max(1.0));
    let image = capture(&filter, f.size.width * s, f.size.height * s)?;
    Ok(json!({ "data": jpeg(&image, quality)?, "left": f.origin.x, "top": f.origin.y, "width": (f.size.width * s).round(), "height": (f.size.height * s).round(), "scale": s }))
}
