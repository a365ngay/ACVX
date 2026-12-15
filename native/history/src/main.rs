use memchr::memmem::Finder;
use std::{
    env,
    fs::File,
    io::{self, BufRead, BufReader, BufWriter, Write},
};

// Only reject lines the JS readers already skip. All message semantics stay in parse.mjs.
fn main() -> io::Result<()> {
    let mut args = env::args_os().skip(1);
    let provider = args.next().unwrap_or_default();
    let path = args.next().unwrap_or_default();
    let mut input = BufReader::with_capacity(256 * 1024, File::open(path)?);
    let mut out = BufWriter::with_capacity(65536, io::stdout().lock());
    let mut line = Vec::new();
    let claude = provider == "claude";
    let patterns = if claude {
        vec![
            r#""type":"user""#,
            r#""type":"assistant""#,
            r#""type":"summary""#,
            r#""type":"custom-title""#,
        ]
    } else if provider == "codex" {
        vec![
            r#""type":"session_meta""#,
            r#""type":"message""#,
            r#""turn_id":"external-import"#,
        ]
    } else {
        return Err(io::ErrorKind::InvalidInput.into());
    };
    let finders: Vec<_> = patterns.iter().map(Finder::new).collect();
    let tool = Finder::new(br#""tool_use_id""#);
    let text = Finder::new(br#""type":"text""#);
    loop {
        line.clear();
        if input.read_until(b'\n', &mut line)? == 0 {
            break;
        }
        // Bare CR also delimits records in Node readline. Preserve those chunks verbatim.
        let body = line.strip_suffix(b"\n").unwrap_or(&line);
        let body = body.strip_suffix(b"\r").unwrap_or(body);
        if memchr::memchr(b'\r', body).is_none() {
            if claude && body.starts_with(br#"{"type":"api-request"#) {
                continue;
            }
            let Some(index) = finders.iter().position(|f| f.find(body).is_some()) else {
                continue;
            };
            if claude && index < 2 && tool.find(body).is_some() && text.find(body).is_none() {
                continue;
            }
        }
        out.write_all(&line)?;
    }
    out.flush()
}
