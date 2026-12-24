//! The little of the Accessibility API this needs: an app's windows, and bringing one to the front.
use std::ptr::NonNull;

use objc2_core_foundation::{CFArray, CFBoolean, CFRetained, CFString, CFType, CGPoint, CGRect, CGSize, Type};

#[repr(C)]
struct AXUIElementRef {
    _p: [u8; 0],
}
type Elem = *const AXUIElementRef;

#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXUIElementCreateApplication(pid: i32) -> *const CFType;
    fn AXUIElementCreateSystemWide() -> *const CFType;
    fn AXUIElementCopyAttributeValue(e: Elem, name: &CFString, value: *mut *const CFType) -> i32;
    fn AXUIElementSetAttributeValue(e: Elem, name: &CFString, value: &CFType) -> i32;
    fn AXUIElementPerformAction(e: Elem, action: &CFString) -> i32;
    fn AXUIElementSetMessagingTimeout(e: Elem, seconds: f32) -> i32;
    fn AXUIElementGetPid(e: Elem, pid: *mut i32) -> i32;
    fn AXValueGetValue(v: *const CFType, kind: u32, out: *mut std::ffi::c_void) -> u8;
}

pub struct Element(CFRetained<CFType>);

impl Element {
    unsafe fn owned(p: *const CFType) -> Option<Element> {
        NonNull::new(p.cast_mut()).map(|p| Element(unsafe { CFRetained::from_raw(p) }))
    }
    fn raw(&self) -> Elem {
        (&*self.0 as *const CFType).cast()
    }
    /// An app; one that hangs is given up on after a second.
    pub fn app(pid: i32) -> Option<Element> {
        let e = unsafe { Element::owned(AXUIElementCreateApplication(pid)) }?;
        unsafe { AXUIElementSetMessagingTimeout(e.raw(), 1.0) };
        Some(e)
    }
    fn get(&self, name: &str) -> Option<CFRetained<CFType>> {
        let mut out: *const CFType = std::ptr::null();
        let r = unsafe { AXUIElementCopyAttributeValue(self.raw(), &CFString::from_str(name), &mut out) };
        if r != 0 {
            return None;
        }
        NonNull::new(out.cast_mut()).map(|p| unsafe { CFRetained::from_raw(p) })
    }
    pub fn set(&self, name: &str, on: bool) {
        unsafe { AXUIElementSetAttributeValue(self.raw(), &CFString::from_str(name), CFBoolean::new(on)) };
    }
    pub fn raise(&self) {
        unsafe { AXUIElementPerformAction(self.raw(), &CFString::from_str("AXRaise")) };
    }
    pub fn text(&self, name: &str) -> Option<String> {
        self.get(name)?.downcast_ref::<CFString>().map(|s| s.to_string())
    }
    pub fn flag(&self, name: &str) -> bool {
        self.get(name).and_then(|v| v.downcast_ref::<CFBoolean>().map(|b| b.as_bool())).unwrap_or(false)
    }
    pub fn frame(&self) -> Option<CGRect> {
        let (pos, size) = (self.get("AXPosition")?, self.get("AXSize")?);
        let mut at = CGPoint { x: 0.0, y: 0.0 };
        let mut wide = CGSize { width: 0.0, height: 0.0 };
        // 1: CGPoint, 2: CGSize
        let ok = unsafe { AXValueGetValue(&*pos, 1, (&raw mut at).cast()) != 0 && AXValueGetValue(&*size, 2, (&raw mut wide).cast()) != 0 };
        ok.then_some(CGRect { origin: at, size: wide })
    }
    pub fn windows(&self) -> Vec<Element> {
        let Some(list) = self.get("AXWindows") else { return vec![] };
        let Some(list) = list.downcast_ref::<CFArray>() else { return vec![] };
        let list: &CFArray<CFType> = unsafe { &*(list as *const CFArray).cast() };
        list.iter().map(|e| Element(e.retain())).collect()
    }
}

/// The process the keyboard goes to. Not always the app in front: a panel such as a password manager's takes the
/// keys without becoming it.
pub fn focused_pid() -> Option<i32> {
    let all = unsafe { Element::owned(AXUIElementCreateSystemWide()) }?;
    unsafe { AXUIElementSetMessagingTimeout(all.raw(), 1.0) };
    let app = Element(all.get("AXFocusedApplication")?);
    let mut pid = 0;
    (unsafe { AXUIElementGetPid(app.raw(), &mut pid) } == 0 && pid > 0).then_some(pid)
}
