//! What shows that the agent is driving: a coloured frame round every screen, a line of text at the top of the main one,
//! the agent's own pointer with its name, a ring where it clicks. It takes no clicks and no focus. No timer hides it: it
//! goes when the agent says it is done ("release") or this process ends.
//! ACM_DESKTOP_OVERLAY=off: none. =exclude: kept out of other programs' captures too, where macOS still honours that.
use std::cell::RefCell;
use std::ptr::NonNull;
use std::time::Instant;

use block2::RcBlock;
use dispatch2::{run_on_main, DispatchQueue};
use objc2::rc::Retained;
use objc2::{MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSBackingStoreType, NSColor, NSFont, NSScreen, NSTextField, NSView, NSWindow, NSWindowCollectionBehavior, NSWindowSharingType, NSWindowStyleMask,
};
use objc2_core_graphics::{CGMutablePath, CGPath};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString, NSTimer};
use objc2_quartz_core::{CALayer, CAShapeLayer, CATransaction};
use serde_json::{json, Value};

const THINKING_AFTER: f64 = 1.5; // between steps the line says the agent is thinking
const RING_FOR: f64 = 0.65;
const RING: f64 = 92.0;
const LEVEL: isize = 1000; // NSScreenSaverWindowLevel: over the menu bar and full screen apps

struct Overlay {
    screens: Vec<NSRect>,
    frames: Vec<Retained<NSWindow>>,
    pill: Retained<NSWindow>,
    label: Retained<NSTextField>,
    pointer: Retained<NSWindow>,
    ring: Retained<NSWindow>,
    ring_shape: Retained<CAShapeLayer>,
    ring_since: Option<Instant>,
    doing: &'static str,
    said: String,
    paused: bool,
    last: Instant,
    on: bool,
    timer: Option<Retained<NSTimer>>,
}

thread_local! {
    static OVERLAY: RefCell<Option<Overlay>> = const { RefCell::new(None) };
}

fn setting() -> String {
    std::env::var("ACM_DESKTOP_OVERLAY").unwrap_or_default().to_lowercase()
}
fn accent(paused: bool) -> Retained<NSColor> {
    let (r, g, b) = if paused { (230.0, 180.0, 40.0) } else { (217.0, 119.0, 87.0) };
    NSColor::colorWithSRGBRed_green_blue_alpha(r / 255.0, g / 255.0, b / 255.0, 1.0)
}

/// An empty see-through window that lets every click through.
fn pane(mtm: MainThreadMarker, at: NSRect) -> Retained<NSWindow> {
    let w = unsafe { NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(mtm), at, NSWindowStyleMask::Borderless, NSBackingStoreType::Buffered, false) };
    unsafe { w.setReleasedWhenClosed(false) };
    w.setOpaque(false);
    w.setBackgroundColor(Some(&NSColor::clearColor()));
    w.setHasShadow(false);
    w.setIgnoresMouseEvents(true);
    w.setLevel(LEVEL);
    w.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::Stationary | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::IgnoresCycle,
    );
    if setting() == "exclude" {
        w.setSharingType(NSWindowSharingType::None);
    }
    if let Some(v) = w.contentView() {
        v.setWantsLayer(true);
    }
    w
}
fn layer(w: &NSWindow) -> Option<Retained<CALayer>> {
    w.contentView()?.layer()
}
fn label(mtm: MainThreadMarker, text: &str, size: f64, into: &NSView) -> Retained<NSTextField> {
    let l = NSTextField::labelWithString(&NSString::from_str(text), mtm);
    l.setFont(Some(&NSFont::boldSystemFontOfSize(size)));
    l.setTextColor(Some(&NSColor::whiteColor()));
    l.sizeToFit();
    into.addSubview(&l);
    l
}
/// Changes at once, without Core Animation's fade.
fn at_once(f: impl FnOnce()) {
    CATransaction::begin();
    CATransaction::setDisableActions(true);
    f();
    CATransaction::commit();
}

/// From points counted from the top left of the main display to AppKit's, counted from its bottom left.
fn flip(y: f64, mtm: MainThreadMarker) -> f64 {
    NSScreen::screens(mtm).iter().next().map_or(0.0, |s| s.frame().size.height) - y
}

impl Overlay {
    fn new(mtm: MainThreadMarker) -> Overlay {
        let small = |w: f64, h: f64| NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(w, h));

        let pill = pane(mtm, small(600.0, 30.0));
        let text = label(mtm, "", 13.0, &pill.contentView().expect("content view"));
        if let Some(l) = layer(&pill) {
            l.setBackgroundColor(Some(&NSColor::colorWithSRGBRed_green_blue_alpha(0.12, 0.12, 0.12, 1.0).CGColor()));
            l.setBorderWidth(2.0);
            l.setCornerRadius(15.0);
        }

        // an arrow with its tip in the window's top left corner, and the name under it
        let pointer = pane(mtm, small(72.0, 48.0));
        if let Some(l) = layer(&pointer) {
            let path = CGMutablePath::new();
            for (i, (x, y)) in [(0.0, 0.0), (0.0, 18.0), (4.0, 14.0), (7.0, 21.0), (10.0, 20.0), (7.0, 13.0), (13.0, 13.0)].into_iter().enumerate() {
                let (x, y) = (1.0 + x * 1.6, 47.0 - y * 1.6);
                unsafe {
                    if i == 0 { CGMutablePath::move_to_point(Some(&path), std::ptr::null(), x, y) } else { CGMutablePath::add_line_to_point(Some(&path), std::ptr::null(), x, y) }
                }
            }
            CGMutablePath::close_subpath(Some(&path));
            let arrow = CAShapeLayer::new();
            arrow.setPath(Some(&path));
            arrow.setFillColor(Some(&accent(false).CGColor()));
            arrow.setStrokeColor(Some(&NSColor::whiteColor().CGColor()));
            arrow.setLineWidth(2.0);
            l.addSublayer(&arrow);
            let tag = CALayer::new();
            tag.setFrame(NSRect::new(NSPoint::new(22.0, 2.0), NSSize::new(46.0, 18.0)));
            tag.setBackgroundColor(Some(&accent(false).CGColor()));
            tag.setBorderColor(Some(&NSColor::whiteColor().CGColor()));
            tag.setBorderWidth(1.0);
            l.addSublayer(&tag);
            let name = label(mtm, "ACVX", 11.0, &pointer.contentView().expect("content view"));
            let wide = name.frame().size;
            name.setFrameOrigin(NSPoint::new(22.0 + (46.0 - wide.width) / 2.0, 2.0 + (18.0 - wide.height) / 2.0));
        }

        let ring = pane(mtm, small(RING, RING));
        let ring_shape = CAShapeLayer::new();
        ring_shape.setFillColor(None);
        ring_shape.setStrokeColor(Some(&accent(false).CGColor()));
        if let Some(l) = layer(&ring) {
            l.addSublayer(&ring_shape);
        }
        Overlay {
            screens: vec![], frames: vec![], pill, label: text, pointer, ring, ring_shape, ring_since: None,
            doing: "", said: String::new(), paused: false, last: Instant::now(), on: false, timer: None,
        }
    }

    /// Show it, on the screens there are now.
    fn wake(&mut self, mtm: MainThreadMarker) {
        self.last = Instant::now();
        let now: Vec<NSRect> = NSScreen::screens(mtm).iter().map(|s| s.frame()).collect();
        if now != self.screens {
            for w in self.frames.drain(..) {
                w.orderOut(None);
            }
            self.frames = now.iter().map(|f| pane(mtm, *f)).collect();
            self.screens = now;
            self.on = false;
        }
        if !self.on {
            self.on = true;
            self.colour();
            for w in &self.frames {
                w.orderFrontRegardless();
            }
            self.said.clear();
            self.pill.orderFrontRegardless();
        }
        if self.timer.is_none() {
            let tick = RcBlock::new(|_: NonNull<NSTimer>| with(|o, mtm| o.tick(mtm)));
            self.timer = Some(unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(0.25, true, &tick) });
        }
        self.say();
    }

    fn colour(&self) {
        let c = accent(self.paused);
        at_once(|| {
            for w in self.frames.iter() {
                if let Some(l) = layer(w) {
                    l.setBorderWidth(5.0);
                    l.setBorderColor(Some(&c.CGColor()));
                }
            }
            if let Some(l) = layer(&self.pill) {
                l.setBorderColor(Some(&c.CGColor()));
            }
        });
    }

    fn say(&mut self) {
        let text = if self.paused {
            "⏸  Bạn đang dùng máy: acm tạm dừng, làm tiếp khi bạn ngừng tay".to_string()
        } else {
            let what = if self.last.elapsed().as_secs_f64() > THINKING_AFTER || self.doing.is_empty() { "đang nghĩ bước tiếp theo" } else { self.doing };
            format!("●  ACVX đang điều khiển máy tính  ·  {what}  ·  tạm thời đừng dùng chuột, bàn phím")
        };
        if text == self.said {
            return;
        }
        self.label.setStringValue(&NSString::from_str(&text));
        self.label.sizeToFit();
        self.said = text;
        let Some(main) = self.screens.first() else { return };
        let words = self.label.frame().size;
        let (w, h) = (words.width + 36.0, 30.0);
        self.label.setFrameOrigin(NSPoint::new(18.0, (h - words.height) / 2.0));
        // under the menu bar, which on some Macs has the camera in its middle
        let at = NSPoint::new(main.origin.x + (main.size.width - w) / 2.0, main.origin.y + main.size.height - h - 44.0);
        self.pill.setFrame_display(NSRect::new(at, NSSize::new(w, h)), true);
    }

    fn tick(&mut self, _mtm: MainThreadMarker) {
        if self.paused {
            self.last = Instant::now();
        }
        if self.on {
            self.say();
        }
    }

    fn point(&mut self, x: f64, y: f64, mtm: MainThreadMarker) {
        self.last = Instant::now();
        self.pointer.setFrameOrigin(NSPoint::new(x - 1.0, flip(y, mtm) - 47.0));
        if self.on && !self.pointer.isVisible() {
            self.pointer.orderFrontRegardless();
        }
    }

    fn ring(&mut self, x: f64, y: f64, mtm: MainThreadMarker) {
        self.ring.setFrameOrigin(NSPoint::new(x - RING / 2.0, flip(y, mtm) - RING / 2.0));
        let first = self.ring_since.replace(Instant::now()).is_none();
        self.grow();
        self.ring.orderFrontRegardless();
        if first {
            let step = RcBlock::new(|t: NonNull<NSTimer>| {
                with(|o, _| {
                    if !o.grow() {
                        o.ring.orderOut(None);
                        o.ring_since = None;
                        unsafe { t.as_ref() }.invalidate();
                    }
                })
            });
            unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(0.033, true, &step) };
        }
    }

    /// The ring at this moment; false once it is over.
    fn grow(&self) -> bool {
        let t = self.ring_since.map_or(2.0, |s| s.elapsed().as_secs_f64() / RING_FOR);
        if t > 1.0 {
            return false;
        }
        let r = 8.0 + t * 34.0;
        let circle = unsafe { CGPath::with_ellipse_in_rect(NSRect::new(NSPoint::new(RING / 2.0 - r, RING / 2.0 - r), NSSize::new(r * 2.0, r * 2.0)), std::ptr::null()) };
        at_once(|| {
            self.ring_shape.setLineWidth(if t < 0.5 { 4.0 } else { 2.0 });
            self.ring_shape.setPath(Some(&circle));
        });
        true
    }

    fn sleep(&mut self) {
        self.on = false;
        self.paused = false;
        if let Some(t) = self.timer.take() {
            t.invalidate();
        }
        for w in self.frames.iter().chain([&self.pill, &self.pointer, &self.ring]) {
            w.orderOut(None);
        }
    }
}

/// Runs on the main thread, with the overlay made at its first use.
fn with(f: impl FnOnce(&mut Overlay, MainThreadMarker)) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    if setting() == "off" {
        return;
    }
    OVERLAY.with_borrow_mut(|o| f(o.get_or_insert_with(|| Overlay::new(mtm)), mtm));
}
fn later(f: impl FnOnce(&mut Overlay, MainThreadMarker) + Send + 'static) {
    DispatchQueue::main().exec_async(move || with(f));
}

pub fn activity(what: &'static str) {
    later(move |o, mtm| {
        o.doing = what;
        o.wake(mtm);
    });
}
pub fn pointer(x: f64, y: f64) {
    later(move |o, mtm| o.point(x, y, mtm));
}
pub fn ring(x: f64, y: f64) {
    later(move |o, mtm| o.ring(x, y, mtm));
}
pub fn paused(on: bool) {
    later(move |o, mtm| {
        o.paused = on;
        o.wake(mtm);
        o.colour();
        o.say();
    });
}
/// Gone before this returns.
pub fn hide() {
    run_on_main(|_| with(|o, _| o.sleep()));
}
pub fn state() -> Value {
    let (running, windows, says) = run_on_main(|_| {
        OVERLAY.with_borrow(|o| o.as_ref().map_or((false, 0, String::new()), |o| (o.on, o.frames.iter().filter(|w| w.isVisible()).count(), o.said.clone())))
    });
    json!({ "running": running, "screens": windows, "says": says })
}

