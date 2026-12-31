//! The server itself behind the stand-in, with the same rules as createLazyServer and openRequests in src/: the
//! handshake is done again for it, then every line passes as it came. What was asked is answered before this program
//! ends: by the server, or with why it is not.
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    ffi::OsString,
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

const INIT_ID: &str = "__acm_lazy_init";
const TOOLS_ID: &str = "__acm_lazy_tools";
/// For what is still being worked on once nothing more is asked (ANSWER_MS in src/leave.mjs).
const ANSWER: Duration = Duration::from_secs(12);

struct Gate {
    ready: bool,
    waiting: Vec<Vec<u8>>,
    to: ChildStdin,
}

#[derive(Default)]
struct Asked {
    open: Mutex<HashSet<String>>,
    none: Condvar,
}

impl Asked {
    fn begin(&self, id: &Value) {
        self.open.lock().unwrap().insert(id.to_string());
    }
    fn over(&self, id: &Value) {
        let mut open = self.open.lock().unwrap();
        open.remove(&id.to_string());
        if open.is_empty() {
            self.none.notify_all();
        }
    }
    fn wait(&self, limit: Duration) {
        let until = Instant::now() + limit;
        let mut open = self.open.lock().unwrap();
        while !open.is_empty() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return;
            }
            open = self.none.wait_timeout(open, left).unwrap().0;
        }
    }
    fn give_up(&self, why: &str) {
        for id in self.open.lock().unwrap().drain() {
            let id: Value = serde_json::from_str(&id).unwrap_or(Value::Null);
            say(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32000,"message":why}})
                    .to_string()
                    .as_bytes(),
            );
        }
    }
}

/// One whole line to the client. One who has gone is not told.
fn say(line: &[u8]) {
    let mut out = io::stdout().lock();
    let _ = out
        .write_all(line)
        .and_then(|()| out.write_all(b"\n"))
        .and_then(|()| out.flush());
}

fn trimmed(line: &[u8]) -> &[u8] {
    line.trim_ascii()
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        #[link(name = "kernel32")]
        extern "system" {
            fn GetConsoleCP() -> u32;
        }
        // Without a console of our own a window would open. With one the server shares it: a console of its own
        // costs each first call some 10 ms.
        // SAFETY: takes nothing, returns a number, 0 without a console.
        if unsafe { GetConsoleCP() } == 0 {
            cmd.creation_flags(0x08000000);
        }
    }
    cmd
}

/// None: there is no such program, or it cannot be started. Nothing was sent to anyone.
pub fn start(program: &[OsString]) -> Option<Child> {
    let (name, args) = program.split_first()?;
    quiet(&mut Command::new(name))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .ok()
}

/// The server with what it started.
fn stop(pid: u32) {
    let pid = pid.to_string();
    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("taskkill");
        c.args(["/pid", &pid, "/T", "/F"]);
        c
    } else {
        let mut c = Command::new("kill");
        c.args(["-TERM", &pid]);
        c
    };
    let _ = quiet(&mut cmd)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn keep(file: &Path, cache: &Value) {
    let tmp = file.with_extension(format!("json.{}.tmp", std::process::id()));
    if std::fs::write(&tmp, cache.to_string())
        .and_then(|()| std::fs::rename(&tmp, file))
        .is_err()
    {
        let _ = std::fs::remove_file(&tmp); // the next start fills it
    }
}

pub fn run(mut child: Child, file: PathBuf, mut cache: Value, init: Value, first: String) -> ! {
    let pid = child.id();
    let from = child.stdout.take().unwrap();
    let mut to = child.stdin.take().unwrap();
    let hello = json!({"jsonrpc":"2.0","id":INIT_ID,"method":"initialize","params":init});
    let _ = writeln!(to, "{hello}");
    let gate = Arc::new(Mutex::new(Gate {
        ready: false,
        waiting: Vec::new(),
        to,
    }));
    let asked = Arc::new(Asked::default());
    let ending = Arc::new(AtomicBool::new(false));
    let gone = Arc::new(AtomicBool::new(false));

    let reader = {
        let (gate, asked) = (gate.clone(), asked.clone());
        thread::spawn(move || {
            let mut from = BufReader::new(from);
            let mut line = Vec::new();
            loop {
                line.clear();
                if !matches!(from.read_until(b'\n', &mut line), Ok(n) if n > 0) {
                    return;
                }
                let Ok(m) = serde_json::from_slice::<Value>(trimmed(&line)) else {
                    continue; // a server printing to stdout
                };
                if m["id"] == INIT_ID {
                    let mut g = gate.lock().unwrap();
                    let mut all = json!({"jsonrpc":"2.0","method":"notifications/initialized"})
                        .to_string()
                        .into_bytes();
                    all.push(b'\n');
                    for w in std::mem::take(&mut g.waiting) {
                        all.extend(w);
                        all.push(b'\n');
                    }
                    all.extend(
                        json!({"jsonrpc":"2.0","id":TOOLS_ID,"method":"tools/list"})
                            .to_string()
                            .into_bytes(),
                    );
                    all.push(b'\n');
                    let _ = g.to.write_all(&all).and_then(|()| g.to.flush());
                    g.ready = true;
                    if m["result"].is_object() && cache["init"] != m["result"] {
                        cache["init"] = m["result"].clone();
                        keep(&file, &cache);
                    }
                } else if m["id"] == TOOLS_ID {
                    let tools = &m["result"]["tools"];
                    let whole = tools.is_array() && m["result"]["nextCursor"].is_null();
                    if whole && *tools != cache["tools"] {
                        cache["tools"] = tools.clone();
                        keep(&file, &cache);
                        say(br#"{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}"#);
                    }
                } else {
                    say(trimmed(&line));
                    // said first: this program may end as soon as nothing is open
                    if m["method"].is_null() {
                        asked.over(&m["id"]);
                    }
                }
            }
        })
    };
    {
        let (asked, ending, gone) = (asked.clone(), ending.clone(), gone.clone());
        thread::spawn(move || {
            let code = child.wait().ok().and_then(|s| s.code()).unwrap_or(0);
            gone.store(true, Ordering::Release);
            if ending.load(Ordering::Acquire) {
                return;
            }
            // its last words may still be on their way; what it left behind may hold the pipe open
            let until = Instant::now() + Duration::from_secs(2);
            while !reader.is_finished() && Instant::now() < until {
                thread::sleep(Duration::from_millis(10));
            }
            asked.give_up(&format!(
                "The MCP server ended (code {code}) before it answered."
            ));
            std::process::exit(code);
        });
    }

    let pass = |line: &[u8]| {
        let line = trimmed(line);
        let Ok(m) = serde_json::from_slice::<Value>(line) else {
            return;
        };
        if m["method"] == "notifications/cancelled" {
            asked.over(&m["params"]["requestId"]); // the server need not answer it
        }
        if m["method"].is_string() && !m["id"].is_null() {
            asked.begin(&m["id"]);
        }
        let mut g = gate.lock().unwrap();
        if g.ready {
            let _ =
                g.to.write_all(line)
                    .and_then(|()| g.to.write_all(b"\n"))
                    .and_then(|()| g.to.flush());
        } else if !m["id"].is_null() {
            g.waiting.push(line.to_vec());
        }
    };
    pass(first.as_bytes());
    let mut input = io::stdin().lock();
    let mut line = Vec::new();
    while matches!(input.read_until(b'\n', &mut line), Ok(n) if n > 0) {
        pass(&line);
        line.clear();
    }
    // nothing more is asked
    asked.wait(ANSWER);
    ending.store(true, Ordering::Release);
    asked.give_up("The server is ending and this was not finished.");
    if !gone.load(Ordering::Acquire) {
        stop(pid);
        thread::sleep(Duration::from_millis(200));
    }
    std::process::exit(0)
}
