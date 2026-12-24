//! You taking over: notice it, wait for you, take the window and the mouse back. As Reclaim in host.cs.
use std::time::Instant;

use objc2_core_foundation::CGPoint;
use serde_json::{json, Value};

use crate::input::{cursor, idle, mouse_idle, nap, place};
use crate::overlay;
use crate::serve::Res;
use crate::windows::{self, Win};

struct Left {
    when: Instant,
    cursor: CGPoint,
    window: Option<Win>,
    pid: Option<i32>,
}
/// Where the agent left things after its last step.
#[derive(Default)]
pub struct Hand(Option<Left>);

impl Hand {
    pub fn forget(&mut self) {
        self.0 = None;
    }
    pub fn mark(&mut self) {
        nap(30); // let macOS take in what was just sent
        self.0 = Some(Left { when: Instant::now(), cursor: cursor(), window: windows::front(), pid: windows::front_pid() });
    }

    /// The agent has just looked: what it saw in front is what it goes on with. An app it started comes up a moment
    /// after its last step, and is not somebody taking over. Only while your hands were off.
    pub fn seen(&mut self) {
        if let Some(left) = &mut self.0 {
            if idle() >= left.when.elapsed().as_secs_f64() {
                left.window = windows::front();
                left.pid = windows::front_pid();
            }
        }
    }

    /// Before a step: did you use the mouse or keyboard, or switch window, since the last one? Then wait till your
    /// hands are off for idle_ms, put its window back in front and the mouse where it was, and say what happened.
    pub fn reclaim(&mut self, idle_ms: i64, max_wait_ms: i64) -> Res {
        let Some(left) = &self.0 else { return Ok(json!({ "interrupted": false })) };
        let idle_for = if idle_ms > 0 { idle_ms as f64 / 1000.0 } else { 1.5 };
        let patience = if max_wait_ms > 0 { max_wait_ms as f64 / 1000.0 } else { 30.0 };
        let passed = left.when.elapsed().as_secs_f64();
        let input = idle() < passed;
        let now = cursor();
        let mut moved = (now.x - left.cursor.x).abs() > 3.0 || (now.y - left.cursor.y).abs() > 3.0;
        // it moved but no hand touched the mouse (some other program): just put it back
        if moved && mouse_idle() >= passed {
            place(left.cursor);
            moved = false;
        }
        let front = windows::front();
        let switched = windows::front_pid() != left.pid || (left.window.is_some() && front.as_ref().map(|w| w.id) != left.window.as_ref().map(|w| w.id));
        if !input && !moved && !switched {
            return Ok(json!({ "interrupted": false }));
        }
        let title = |w: &Option<Win>| w.as_ref().map_or(String::new(), |w| if w.title.is_empty() { w.owner.clone() } else { w.title.clone() });
        let mut res = json!({ "interrupted": true, "mouseMoved": moved, "input": input });
        if switched {
            res["from"] = json!(title(&left.window));
            res["to"] = json!(title(&front));
        }
        let start = Instant::now();
        overlay::paused(true);
        while idle() < idle_for {
            if start.elapsed().as_secs_f64() > patience {
                overlay::paused(false);
                res["gaveUp"] = json!(true);
                return Ok(res);
            }
            nap(100);
        }
        overlay::paused(false);
        res["waitedMs"] = json!(start.elapsed().as_millis() as u64);
        if let Some(was) = &left.window {
            match windows::find(was.id) {
                None => res["windowClosed"] = Value::Bool(true),
                Some(_) => {
                    if windows::front().map(|w| w.id) != Some(was.id) {
                        windows::focus(was.id)?;
                        res["refocused"] = json!(title(&left.window));
                    }
                    let is = windows::find(was.id);
                    res["windowMoved"] = json!(is.is_none_or(|w| w.left != was.left || w.top != was.top || w.width != was.width || w.height != was.height));
                }
            }
        }
        place(left.cursor);
        self.mark();
        Ok(res)
    }
}
