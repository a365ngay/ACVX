//! When the server is gone: a page of this program itself, and a new server only when you ask for one.
//!
//! What this window knows is said and no more. The server it started ended: "stopped". It joined one that was running,
//! or its own cannot be reached: "unknown", until you look again. A new server is opened safely (src/web/safe.mjs), one
//! at a time. That only one is at work on the data the server sees to (src/reopen.mjs).
//!
//! One that has the port and answers nothing is told of on the page (hung.js). It is ended only when you press that
//! button, and only the one this window started itself.
use crate::{exits, launch, updates, Launched};
use std::{
    io::{Read, Write},
    net::{SocketAddr, TcpStream},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    http::{Request, Response},
    AppHandle, Manager, Url,
};

pub const SCHEME: &str = "acvx-reopen";
const OPEN: &str = "/open";
const LOOK: &str = "/look";
const EVERY: Duration = Duration::from_secs(5);
const MISSES: u8 = 3;
const STOP: &str = "/stop";
const ANSWER: Duration = Duration::from_secs(4);
/// With EVERY and ANSWER: silent for most of a minute. A busy computer answers in between.
const SILENT: u8 = 6;
/// The server has the port and does not answer.
static HUNG: AtomicBool = AtomicBool::new(false);
/// The next end of a server is the one you asked for: stop() sees to it, and a new one may be up before it is told.
static YOURS: AtomicBool = AtomicBool::new(false);

#[derive(Debug, PartialEq, Clone, Copy)]
enum Phase {
    /// There is a server, as far as this window knows.
    Up,
    Stopped(Option<exits::End>),
    Unknown,
    Opening,
    /// A new one did not open; its exit code is in app.log's place only when it is known.
    Failed,
}
static PHASE: Mutex<Phase> = Mutex::new(Phase::Up);

fn phase() -> Phase {
    PHASE.lock().map(|p| *p).unwrap_or(Phase::Unknown)
}

/// From one of `from` to `to`, by one caller only.
fn step(from: impl Fn(Phase) -> bool, to: Phase) -> bool {
    let Ok(mut now) = PHASE.lock() else {
        return false;
    };
    let may = from(*now);
    if may {
        *now = to;
    }
    may
}

/// 4317. Only a debug build takes another one, so that it can be tried beside an ACVX in use.
pub fn port() -> u16 {
    #[cfg(debug_assertions)]
    if let Some(p) = std::env::var("ACVX_DEV_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
    {
        return p;
    }
    4317
}

pub fn main_url() -> Url {
    Url::parse(&format!("http://127.0.0.1:{}/", port())).expect("a fixed address")
}

fn acm_home(app: &AppHandle) -> Option<PathBuf> {
    std::env::var_os("ACM_HOME")
        .filter(|h| !h.is_empty())
        .map(PathBuf::from)
        .or_else(|| app.path().home_dir().ok().map(|h| h.join(".acm")))
}

/// Where the page is: Windows and Android give a scheme of one's own as a host.
fn base() -> String {
    if cfg!(windows) {
        format!("http://{SCHEME}.localhost")
    } else {
        format!("{SCHEME}://localhost")
    }
}

pub fn hung_script() -> String {
    include_str!("hung.js").replace("__ACVX_STOP__", &(base() + STOP))
}

fn button_off(app: &AppHandle) -> bool {
    acm_home(app).is_some_and(|h| h.join("recovery-v1").join("off").exists())
}

/// Says on the page that the server does not answer, or takes that back.
fn tell(app: &AppHandle, on: bool) {
    HUNG.store(on, Ordering::Release);
    if let Some(window) = app.get_webview_window("main") {
        let own = exits::has_own() && !button_off(app);
        let _ = window.eval(format!(
            "window.__acvxHung && window.__acvxHung({})",
            serde_json::json!({ "on": on, "own": own })
        ));
    }
}

/// ACVX could not be closed: is that because its server answers nothing? Then the page says so.
pub fn silent(app: &AppHandle) -> bool {
    let silent = phase() == Phase::Up && updates::backend_listening() && !answers(ANSWER);
    if silent {
        tell(app, true);
        crate::show(app);
    }
    silent
}

fn own_url(app: &AppHandle, now: Phase) -> Url {
    let mut url = Url::parse(&(base() + "/")).expect("a fixed address");
    let dir = acm_home(app).map(|h| h.join("recovery-v1"));
    {
        let mut q = url.query_pairs_mut();
        q.append_pair(
            "s",
            match now {
                Phase::Up | Phase::Unknown => "unknown",
                Phase::Stopped(_) => "stopped",
                Phase::Opening => "opening",
                Phase::Failed => "failed",
            },
        );
        q.append_pair("v", env!("CARGO_PKG_VERSION"));
        if let Phase::Stopped(Some(end)) = now {
            q.append_pair("up", &end.up.as_secs().to_string());
            if let Some(code) = end.code {
                q.append_pair("code", &code.to_string());
            }
        }
        if let Some(dir) = dir {
            if dir.join("off").exists() {
                q.append_pair("off", "1");
            }
            // the language of the ACVX page: this one cannot read what is kept there
            if let Ok(lang) = std::fs::read_to_string(dir.join("lang")) {
                if lang.len() == 2 && lang.bytes().all(|b| b.is_ascii_lowercase()) {
                    q.append_pair("l", &lang);
                }
            }
            if let Some(log) = dir.parent().map(|h| h.join("app.log")) {
                q.append_pair("log", &log.to_string_lossy());
            }
        }
    }
    url
}

fn is_own(target: &Url) -> bool {
    target.scheme() == SCHEME || target.host_str() == Some(&format!("{SCHEME}.localhost"))
}

pub fn page(request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let found = request.uri().path() == "/";
    Response::builder()
        .status(if found { 200 } else { 404 })
        .header("content-type", "text/html; charset=utf-8")
        .header("cache-control", "no-store")
        .header(
            "content-security-policy",
            "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
        )
        .body(if found {
            include_bytes!("reopen.html").to_vec()
        } else {
            Vec::new()
        })
        .expect("a fixed answer")
}

fn show(app: &AppHandle, now: Phase) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.navigate(match now {
            Phase::Up => main_url(),
            other => own_url(app, other),
        });
    }
}

/// Some(false): it was a button. Some(true): the page itself. None: not of this page.
pub fn navigates(app: &AppHandle, target: &Url) -> Option<bool> {
    if !is_own(target) {
        return None;
    }
    match target.path() {
        OPEN => open(app.clone()),
        LOOK => look(app.clone()),
        STOP => stop(app.clone()),
        "/" => return Some(phase() != Phase::Up),
        _ => {}
    }
    Some(false)
}

/// Is it ACVX that answers there?
fn answers(wait: Duration) -> bool {
    let ask = || -> std::io::Result<bool> {
        let mut to = TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port())), wait)?;
        to.set_read_timeout(Some(wait))?;
        to.set_write_timeout(Some(wait))?;
        to.write_all(b"GET /healthz HTTP/1.0\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")?;
        let mut said = Vec::new();
        to.take(4096).read_to_end(&mut said)?;
        Ok(String::from_utf8_lossy(&said).contains("\"app\":\"acm\""))
    };
    ask().unwrap_or(false)
}

/// The server this window started ended by itself (exits.rs).
pub fn ended(app: &AppHandle, end: exits::End) {
    if YOURS.swap(false, Ordering::AcqRel) {
        return;
    }
    // a newer ACVX may have asked it to, and be there in its place
    thread::sleep(Duration::from_millis(1500));
    let now = if updates::backend_listening() {
        Phase::Unknown
    } else {
        Phase::Stopped(Some(end))
    };
    if step(|p| matches!(p, Phase::Up | Phase::Unknown), now) {
        show(app, now);
    }
}

/// Every few seconds: does anything listen there, and does it answer?
pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        let mut missed = 0;
        let mut silent = 0;
        loop {
            thread::sleep(EVERY);
            // asked to end, or the page says already that there is none
            if phase() != Phase::Up || exits::ASKED.load(Ordering::Acquire) != 0 {
                (missed, silent) = (0, 0);
                continue;
            }
            if updates::backend_listening() {
                missed = 0;
                if answers(ANSWER) {
                    silent = 0;
                    if HUNG.load(Ordering::Acquire) {
                        tell(&app, false);
                    }
                } else if silent < SILENT {
                    silent += 1;
                    if silent == SILENT && phase() == Phase::Up {
                        tell(&app, true);
                    }
                }
                continue;
            }
            silent = 0;
            missed += 1;
            if missed >= MISSES && step(|p| p == Phase::Up, Phase::Unknown) {
                missed = 0;
                show(&app, Phase::Unknown);
            }
        }
    });
}

/// You look again: an ACVX that answers is shown; where nobody listens there is none.
fn look(app: AppHandle) {
    thread::spawn(move || {
        let now = if answers(Duration::from_secs(4)) {
            Phase::Up
        } else if updates::backend_listening() {
            Phase::Unknown // somebody is there who says nothing: busy, or another program
        } else {
            Phase::Stopped(None)
        };
        if step(|p| !matches!(p, Phase::Up | Phase::Opening), now) {
            show(&app, now);
        }
    });
}

/// One new server, opened safely. A second press meanwhile does nothing.
fn open(app: AppHandle) {
    if button_off(&app) {
        return;
    }
    if !step(
        |p| matches!(p, Phase::Stopped(_) | Phase::Failed),
        Phase::Opening,
    ) {
        return;
    }
    thread::spawn(move || {
        show(&app, Phase::Opening);
        opening(app);
    });
}

/// You end the server that does not answer, and a new one is opened safely.
fn stop(app: AppHandle) {
    if button_off(&app)
        || !HUNG.load(Ordering::Acquire)
        || !exits::has_own()
        || !step(|p| p == Phase::Up, Phase::Opening)
    {
        return;
    }
    HUNG.store(false, Ordering::Release);
    thread::spawn(move || {
        show(&app, Phase::Opening);
        YOURS.store(true, Ordering::Release);
        let asked = exits::kill_own();
        if !asked {
            YOURS.store(false, Ordering::Release);
        }
        let gone = asked
            && updates::wait_until(Duration::from_secs(15), || {
                !exits::has_own() && !updates::backend_listening()
            });
        if gone {
            opening(app);
        } else if step(|p| p == Phase::Opening, Phase::Unknown) {
            show(&app, Phase::Unknown);
        }
    });
}

/// Phase::Opening is this caller's.
fn opening(app: AppHandle) {
    // not while an update is put in, or ACVX is being closed
    let until = Instant::now() + Duration::from_secs(20);
    while updates::CHECKING.swap(true, Ordering::AcqRel) {
        if Instant::now() >= until {
            step(|p| p == Phase::Opening, Phase::Failed);
            show(&app, Phase::Failed);
            return;
        }
        thread::sleep(Duration::from_millis(200));
    }
    let now = match launch(&app, true) {
        Ok(Launched {
            said,
            input,
            response,
        }) => match said {
            Some(exits::Said::Gone) => Phase::Failed,
            said => {
                app.state::<updates::Backend>().replace(
                    said == Some(exits::Said::Reused),
                    input,
                    response,
                );
                // no word from it within a minute: it may still open, so no other one is started
                if said.is_some() {
                    Phase::Up
                } else {
                    Phase::Unknown
                }
            }
        },
        Err(_) => Phase::Failed,
    };
    updates::CHECKING.store(false, Ordering::Release);
    if step(|p| p == Phase::Opening, now) {
        show(&app, now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn of_many_presses_one_opens() {
        *PHASE.lock().unwrap() = Phase::Stopped(None);
        let won: usize = (0..16)
            .map(|_| {
                thread::spawn(|| {
                    step(
                        |p| matches!(p, Phase::Stopped(_) | Phase::Failed),
                        Phase::Opening,
                    ) as usize
                })
            })
            .collect::<Vec<_>>()
            .into_iter()
            .map(|t| t.join().unwrap())
            .sum();
        assert_eq!(won, 1);
        // and none from a state where nobody knows, or while there is one
        for p in [Phase::Unknown, Phase::Up, Phase::Opening] {
            *PHASE.lock().unwrap() = p;
            assert!(!step(
                |p| matches!(p, Phase::Stopped(_) | Phase::Failed),
                Phase::Opening
            ));
        }
        *PHASE.lock().unwrap() = Phase::Up;
    }

    #[test]
    fn only_its_own_address_is_its_page() {
        for (url, own) in [
            ("acvx-reopen://localhost/open", true),
            ("http://acvx-reopen.localhost/open", true),
            ("http://127.0.0.1:4317/open", false),
            ("https://acvx-reopen.localhost.example.com/open", false),
        ] {
            assert_eq!(is_own(&Url::parse(url).unwrap()), own, "{url}");
        }
    }
}
