//! The server this window started: what it says, and how it ended.
//!
//! That it ended is seen from the process itself, not from its pipe: a program it left behind can hold the pipe open.
//! While you have it on (a file `on` in <home>/exit-log, as in src/exit-record.mjs, which reads this) one line is
//! written about each end: numbers and words from a list, nothing the server said. Nothing is started again here.
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ExitStatus},
    sync::{
        atomic::{AtomicU64, AtomicU8, Ordering},
        mpsc::{self, Receiver},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const MAX_LINE: usize = 4096;
const MAX_FILE: u64 = 256 * 1024;
/// What was said just before the end may still be on its way through the pipe.
const LAST_WORDS: Duration = Duration::from_secs(2);

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Said {
    Ready,
    Reused,
    Gone,
}

/// Why this window asked the server to end. 0: it did not.
pub static ASKED: AtomicU8 = AtomicU8::new(0);
pub const QUIT: u8 = 1;
pub const RESTART: u8 = 2;
pub const UPDATE: u8 = 3;

/// The server this window started, for as long as it runs: the process itself, never a number somebody wrote down.
static OWN: Mutex<Option<(u64, Own)>> = Mutex::new(None);

#[cfg(windows)]
struct Own(std::os::windows::io::OwnedHandle);
#[cfg(windows)]
impl Own {
    fn of(child: &Child) -> Option<Self> {
        use std::os::windows::io::AsHandle;
        child.as_handle().try_clone_to_owned().ok().map(Self)
    }
    fn kill(&self) -> bool {
        use std::os::windows::io::AsRawHandle;
        #[link(name = "kernel32")]
        extern "system" {
            fn TerminateProcess(process: *mut std::ffi::c_void, code: u32) -> i32;
        }
        // SAFETY: a handle of our own to that very process, open for as long as `self` is.
        unsafe { TerminateProcess(self.0.as_raw_handle(), 1) != 0 }
    }
}
#[cfg(unix)]
struct Own(i32);
#[cfg(unix)]
impl Own {
    fn of(child: &Child) -> Option<Self> {
        i32::try_from(child.id()).ok().map(Self)
    }
    fn kill(&self) -> bool {
        extern "C" {
            fn kill(pid: i32, signal: i32) -> i32;
        }
        // SAFETY: takes two numbers. The child is taken out of OWN as soon as it was waited for, so the number is its own.
        unsafe { kill(self.0, 9) == 0 }
    }
}

pub fn has_own() -> bool {
    OWN.lock().is_ok_and(|own| own.is_some())
}

/// Ends the server this window started, and only that one. You asked for it (reopen.rs).
pub fn kill_own() -> bool {
    OWN.lock()
        .is_ok_and(|own| own.as_ref().is_some_and(|(_, own)| own.kill()))
}

pub struct Watch {
    pub started: Receiver<Said>,
    /// false: it is busy and goes on. true: it has ended as it should.
    pub response: Receiver<bool>,
}

/// Whole lines of at most MAX_LINE bytes; of a longer one nothing is kept, and it is read to its end.
fn each_line(from: impl Read, mut line: impl FnMut(&[u8]), mut bytes: impl FnMut(u64)) {
    let mut from = BufReader::new(from);
    let mut had: Vec<u8> = Vec::new();
    let mut long = false;
    loop {
        let (used, ended) = match from.fill_buf() {
            Ok([]) => break,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
            Ok(part) => {
                let end = part.iter().position(|b| *b == b'\n');
                let words = &part[..end.unwrap_or(part.len())];
                if long || had.len() + words.len() > MAX_LINE {
                    long = true;
                    had.clear();
                } else {
                    had.extend_from_slice(words);
                }
                (end.map_or(part.len(), |n| n + 1), end.is_some())
            }
        };
        from.consume(used);
        bytes(used as u64);
        if ended {
            if !long {
                line(had.strip_suffix(b"\r").unwrap_or(&had));
            }
            had.clear();
            long = false;
        }
    }
}

/// How a server ended that this window did not ask to.
#[derive(Debug, PartialEq, Clone, Copy)]
pub struct End {
    pub code: Option<i32>,
    pub up: Duration,
}

/// Follows a server whose stdout is piped, and its stderr when that is too.
/// `ended`: called once when it was ready and ended by itself, whether or not anything is recorded.
pub fn follow(mut child: Child, record: Record, ended: impl FnOnce(End) + Send + 'static) -> Watch {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let number = COUNT.fetch_add(1, Ordering::Relaxed);
    if let Ok(mut own) = OWN.lock() {
        *own = Own::of(&child).map(|o| (number, o));
    }
    let (say, started) = mpsc::channel();
    let (answer, response) = mpsc::channel();
    let (quiet, silent) = mpsc::channel::<()>();
    let state = Arc::new(AtomicU8::new(0));
    let err_bytes = Arc::new(AtomicU64::new(0));
    if let Some(out) = child.stdout.take() {
        let (say, answer, state) = (say.clone(), answer.clone(), state.clone());
        thread::spawn(move || {
            each_line(
                out,
                |line| match line {
                    b"ACVX_READY" => {
                        state.store(1, Ordering::Release);
                        let _ = say.send(Said::Ready);
                    }
                    b"ACVX_REUSED" => {
                        state.store(2, Ordering::Release);
                        let _ = say.send(Said::Reused);
                    }
                    b"ACVX_BUSY" => {
                        ASKED.store(0, Ordering::Release);
                        let _ = answer.send(false);
                    }
                    _ => {}
                },
                |_| {},
            );
            drop(quiet);
        });
    }
    if let Some(err) = child.stderr.take() {
        let count = err_bytes.clone();
        // read so that a full pipe never stops the server; only how much it was is kept
        thread::spawn(move || {
            each_line(
                err,
                |_| {},
                |n| {
                    count.fetch_add(n, Ordering::Relaxed);
                },
            )
        });
    }
    thread::spawn(move || {
        let status = child.wait();
        if let Ok(mut own) = OWN.lock() {
            if own.as_ref().is_some_and(|(n, _)| *n == number) {
                *own = None;
            }
        }
        let _ = silent.recv_timeout(LAST_WORDS);
        // first, as this program may end as soon as it is answered
        if let Ok(status) = &status {
            record.exit(
                status,
                state.load(Ordering::Acquire),
                err_bytes.load(Ordering::Relaxed),
            );
        }
        let up = record.since.elapsed();
        let code = status.as_ref().ok().and_then(ExitStatus::code);
        let own = state.load(Ordering::Acquire) == 1 && ASKED.load(Ordering::Acquire) == 0;
        let _ = say.send(Said::Gone);
        let _ = answer.send(status.is_ok_and(|s| s.success()));
        if own {
            ended(End { code, up });
        }
    });
    Watch { started, response }
}

pub struct Record {
    dir: PathBuf,
    pub gen: String,
    version: &'static str,
    since: Instant,
}

impl Record {
    /// `home`: the user's folder; ACM_HOME says otherwise, as for the server.
    pub fn new(home: &Path, version: &'static str) -> Self {
        let acm = std::env::var_os("ACM_HOME")
            .filter(|h| !h.is_empty())
            .map_or_else(|| home.join(".acm"), PathBuf::from);
        Self::at(acm.join("exit-log"), version)
    }

    fn at(dir: PathBuf, version: &'static str) -> Self {
        static STARTS: AtomicU64 = AtomicU64::new(0);
        let t = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos() as u64;
        let mixed =
            (t ^ (u64::from(std::process::id()) << 32) ^ STARTS.fetch_add(1, Ordering::Relaxed))
                .wrapping_mul(0x9e37_79b9_7f4a_7c15);
        Self {
            dir,
            gen: format!("{:08x}", (mixed >> 32) as u32),
            version,
            since: Instant::now(),
        }
    }

    pub fn on(&self) -> bool {
        self.dir.join("on").exists()
    }

    fn exit(&self, status: &ExitStatus, state: u8, err_bytes: u64) {
        if !self.on() {
            return;
        }
        let number = |n: Option<i32>| n.map_or("null".to_string(), |n| n.to_string());
        #[cfg(unix)]
        let signal = std::os::unix::process::ExitStatusExt::signal(status);
        #[cfg(not(unix))]
        let signal = None;
        let asked = match ASKED.load(Ordering::Acquire) {
            QUIT => "\"quit\"",
            RESTART => "\"restart\"",
            UPDATE => "\"update\"",
            _ => "null",
        };
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let line = format!(
            "{{\"v\":1,\"who\":\"shell\",\"what\":\"exit\",\"gen\":\"{}\",\"at\":{at},\"up\":{},\"version\":\"{}\",\"asked\":{asked},\"ready\":{},\"reused\":{},\"code\":{},\"signal\":{},\"errBytes\":{err_bytes}}}\n",
            self.gen, self.since.elapsed().as_millis(), self.version, state == 1, state == 2, number(status.code()), number(signal)
        );
        let _ = self.write(&line);
    }

    // the server has ended: nobody else writes here now
    fn write(&self, line: &str) -> std::io::Result<()> {
        let [now, one, two] =
            ["exits.jsonl", "exits.1.jsonl", "exits.2.jsonl"].map(|n| self.dir.join(n));
        if fs::metadata(&now).is_ok_and(|m| m.len() + line.len() as u64 > MAX_FILE) {
            let _ = fs::remove_file(&two);
            let _ = fs::rename(&one, &two);
            let _ = fs::rename(&now, &one);
        }
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&now)?
            .write_all(line.as_bytes())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    fn run(name: &str, script: &str, on: bool) -> (Watch, PathBuf, u32) {
        static N: AtomicU64 = AtomicU64::new(0);
        let dir = std::env::temp_dir().join(format!(
            "acvx-exits-{}-{name}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        if on {
            fs::write(dir.join("on"), "").unwrap();
        }
        let child = Command::new("node")
            .args(["-e", script])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let id = child.id();
        (
            follow(child, Record::at(dir.clone(), "1.2.3"), |_| {}),
            dir,
            id,
        )
    }
    fn told(dir: &Path) -> String {
        let text = fs::read_to_string(dir.join("exits.jsonl")).unwrap_or_default();
        let _ = fs::remove_dir_all(dir);
        text
    }
    const SOON: Duration = Duration::from_secs(20);

    #[test]
    fn ready_reused_and_gone_are_told_apart_and_the_code_is_kept() {
        let (w, dir, _) = run(
            "ready",
            "console.log('ACVX_READY'); setTimeout(() => process.exit(7), 100)",
            true,
        );
        assert_eq!(w.started.recv_timeout(SOON), Ok(Said::Ready));
        assert_eq!(w.response.recv_timeout(SOON), Ok(false));
        let text = told(&dir);
        assert!(
            text.contains("\"code\":7") && text.contains("\"ready\":true") && text.ends_with("}\n"),
            "{text}"
        );
        for _ in 0..10 {
            // it says so and is gone at once
            let (w, dir, _) = run("reused", "process.stdout.write('ACVX_REUSED\\n')", true);
            assert_eq!(w.started.recv_timeout(SOON), Ok(Said::Reused));
            assert_eq!(w.response.recv_timeout(SOON), Ok(true));
            assert!(told(&dir).contains("\"reused\":true"));
        }
        let (w, dir, _) = run("gone", "process.exit(3)", false);
        assert_eq!(w.started.recv_timeout(SOON), Ok(Said::Gone));
        assert_eq!(w.response.recv_timeout(SOON), Ok(false));
        assert_eq!(told(&dir), "", "off: nothing is written");
    }

    #[test]
    fn a_busy_server_goes_on_and_a_later_end_is_still_seen() {
        let (w, dir, _) = run(
            "busy",
            "console.log('ACVX_READY\\nACVX_BUSY'); setTimeout(() => {}, 300)",
            true,
        );
        assert_eq!(w.response.recv_timeout(SOON), Ok(false));
        assert_eq!(w.response.recv_timeout(SOON), Ok(true));
        told(&dir);
    }

    #[test]
    fn a_pipe_that_stays_open_does_not_hide_the_end() {
        // a program it started holds stdout and stderr for 15 s more
        let script = "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true }); c.unref(); console.log('ACVX_READY'); setTimeout(() => process.exit(0), 200)";
        let (w, dir, _) = run("pipe", script, true);
        let began = Instant::now();
        assert_eq!(w.response.recv_timeout(SOON), Ok(true));
        assert!(
            began.elapsed() < Duration::from_secs(10),
            "{:?}",
            began.elapsed()
        );
        assert!(told(&dir).contains("\"code\":0"));
    }

    #[test]
    fn much_on_stderr_and_a_line_without_end_neither_stop_it_nor_are_kept() {
        let script = "const s = 'SECRET'.repeat(200000); process.stderr.write(s, () => process.stdout.write(s + '\\nACVX_READY\\n', () => process.exit(1)))";
        let (w, dir, _) = run("much", script, true);
        assert_eq!(w.started.recv_timeout(SOON), Ok(Said::Ready));
        assert_eq!(w.response.recv_timeout(SOON), Ok(false));
        let text = told(&dir);
        assert!(
            text.contains("\"errBytes\":1200000") && !text.contains("SECRET"),
            "{text}"
        );
    }

    #[test]
    fn ended_from_outside_or_nowhere_to_write() {
        let (w, dir, id) = run(
            "kill",
            "console.log('ACVX_READY'); setInterval(() => {}, 1000)",
            true,
        );
        assert_eq!(w.started.recv_timeout(SOON), Ok(Said::Ready));
        #[cfg(windows)]
        Command::new("taskkill")
            .args(["/F", "/PID", &id.to_string()])
            .output()
            .unwrap();
        #[cfg(unix)]
        Command::new("kill")
            .args(["-9", &id.to_string()])
            .output()
            .unwrap();
        assert_eq!(w.response.recv_timeout(SOON), Ok(false));
        let text = told(&dir);
        assert!(
            text.contains(if cfg!(windows) {
                "\"code\":1,\"signal\":null"
            } else {
                "\"code\":null,\"signal\":9"
            }),
            "{text}"
        );
        let (w, dir, _) = run("full", "console.log('ACVX_READY')", true);
        fs::create_dir(dir.join("exits.jsonl")).unwrap(); // cannot be written
        assert_eq!(w.response.recv_timeout(SOON), Ok(true));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn three_files_of_a_limited_size_and_no_more() {
        let dir = std::env::temp_dir().join(format!("acvx-exits-{}-size", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let r = Record::at(dir.clone(), "1.2.3");
        for _ in 0..12 {
            r.write(&format!("{}\n", "x".repeat(100_000))).unwrap();
        }
        let sizes: Vec<u64> = fs::read_dir(&dir)
            .unwrap()
            .map(|f| f.unwrap().metadata().unwrap().len())
            .collect();
        assert_eq!(sizes.len(), 3);
        assert!(sizes.iter().all(|n| *n <= MAX_FILE), "{sizes:?}");
        let _ = fs::remove_dir_all(dir);
    }
}
