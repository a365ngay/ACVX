//! acm-lazy <node> <lazy-mcp.mjs> <cache> [--direct <n> <program and arguments, n of them>] <command> [args...]
//!
//! The stand-in of src/lazy-mcp.mjs as a small program. It answers the start-up questions from the cache. The first
//! request that needs the server starts it: directly when ACVX said which program it is (direct.rs), else, and when
//! that one cannot be started, through the Node one. Until then nothing was passed on, so nothing is done twice.
mod direct;

use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::process::{Command, Stdio};
use std::{env, fs, thread};

fn main() -> io::Result<()> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() == 1 && args[0] == "--version" {
        println!("acm-lazy {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    if args.len() < 4 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected node script cache command",
        ));
    }
    let (program, args) = match args.get(3).filter(|a| *a == "--direct") {
        None => (Vec::new(), args),
        Some(_) => {
            let n: usize = args
                .get(4)
                .and_then(|n| n.to_str()?.parse().ok())
                .filter(|n| *n > 0 && args.len() > 5 + n)
                .ok_or(io::ErrorKind::InvalidInput)?;
            let own = [&args[..3], &args[5 + n..]].concat();
            (args[5..5 + n].to_vec(), own)
        }
    };
    let mut node = Command::new(&args[0]);
    node.arg(&args[1]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        node.creation_flags(0x08000000);
    }
    let cache = fs::read(&args[2])
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(|c| c["init"]["capabilities"].is_object() && c["tools"].is_array());
    let Some(cache) = cache else {
        std::process::exit(node.args(&args[2..]).status()?.code().unwrap_or(1));
    };
    let mut init = Value::Null;
    let mut line = String::new();
    loop {
        line.clear();
        if io::stdin().read_line(&mut line)? == 0 {
            return Ok(());
        }
        let Ok(m) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let Some(id) = m.get("id") else { continue };
        let result = match m["method"].as_str() {
            Some("initialize") => {
                init = m["params"].clone();
                let mut result = cache["init"].clone();
                if result["protocolVersion"].is_null() {
                    result["protocolVersion"] = init["protocolVersion"].clone();
                }
                result
            }
            Some("tools/list") => json!({"tools":cache["tools"]}),
            Some("prompts/list" | "resources/list" | "resources/templates/list") => {
                let key = match m["method"].as_str() {
                    Some("prompts/list") => "prompts",
                    Some("resources/list") => "resources",
                    _ => "resourceTemplates",
                };
                json!({(key):cache[key].as_array().map(Vec::as_slice).unwrap_or_default()})
            }
            Some("ping" | "logging/setLevel") => json!({}),
            _ => break,
        };
        let mut out = io::stdout().lock();
        writeln!(out, "{}", json!({"jsonrpc":"2.0","id":id,"result":result}))?;
        out.flush()?;
    }
    if let Some(child) = direct::start(&program) {
        direct::run(child, args[2].clone().into(), cache, init, line);
    }
    // Pass the same cache snapshot even if a parallel session refreshed it.
    let mut child = match node
        .arg("--resume")
        .args(&args[2..])
        .stdin(Stdio::piped())
        .spawn()
    {
        Ok(child) => child,
        Err(e) => {
            // nothing was passed on: the one who asks is told so, instead of waiting
            if let Some(id) = serde_json::from_str::<Value>(&line)
                .ok()
                .and_then(|m| m.get("id").cloned())
            {
                let error =
                    json!({"code":-32000,"message":format!("The MCP server was not started: {e}")});
                let mut out = io::stdout().lock();
                writeln!(out, "{}", json!({"jsonrpc":"2.0","id":id,"error":error}))?;
                out.flush()?;
            }
            return Err(e);
        }
    };
    let mut pipe = child.stdin.take().unwrap();
    thread::spawn(move || -> io::Result<()> {
        writeln!(pipe, "{}", json!({"cache":cache,"init":init}))?;
        pipe.write_all(line.as_bytes())?;
        let mut input = io::stdin().lock();
        loop {
            let bytes = input.fill_buf()?;
            if bytes.is_empty() {
                return Ok(());
            }
            pipe.write_all(bytes)?;
            let n = bytes.len();
            input.consume(n);
        }
    });
    std::process::exit(child.wait()?.code().unwrap_or(1));
}
