/*
 * Small syntax highlighter (no dependencies): one pass of a sticky regex per language that
 * picks out comments, strings, numbers, keywords, types, function names, tags and keys.
 * Returns escaped HTML (<span class="tk-…">), so it is safe for any file content.
 */

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = (s) => new Set(s.split(/\s+/).filter(Boolean));

const KW = {
  js: words('as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield'),
  ts: words('abstract any as asserts async await boolean break case catch class const constructor continue declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface is keyof let module namespace never new number object of override private protected public readonly return satisfies set static string super switch symbol this throw try type typeof undefined unique unknown var void while yield'),
  py: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield self cls'),
  java: words('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try var void volatile while record sealed permits yield'),
  cs: words('abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern finally fixed float for foreach get goto if implicit in init int interface internal is lock long namespace new object operator out override params private protected public readonly record ref return sbyte sealed set short sizeof stackalloc static string struct switch this throw try typeof uint ulong unchecked unsafe ushort using var virtual void volatile when where while yield'),
  go: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'),
  rs: words('as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while'),
  c: words('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while class namespace template typename public private protected virtual override new delete using try catch throw this operator friend constexpr nullptr bool'),
  kt: words('as break class continue do else for fun if in interface is object package return super this throw try typealias val var when while by catch constructor data enum external final finally get import init inline internal lateinit open override private protected public sealed set suspend'),
  swift: words('as associatedtype break case catch class continue default defer deinit do else enum extension fallthrough fileprivate for func guard if import in init inout internal is let open operator private protocol public repeat rethrows return self Self static struct subscript super switch throw throws try typealias var where while async await'),
  php: words('abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile extends final finally fn for foreach function global goto if implements include instanceof insteadof interface isset list match namespace new or print private protected public readonly require return static switch throw trait try unset use var while yield'),
  rb: words('alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require attr_accessor attr_reader'),
  dart: words('abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory final finally for get if implements import in interface is late library mixin new on operator part required rethrow return set show static super switch sync this throw try typedef var void while with yield'),
  sql: words('select from where and or not insert into values update set delete create table view index drop alter add column primary key foreign references join left right inner outer full cross on as group by order having limit offset union all distinct case when then else end is null like in between exists begin commit rollback transaction declare procedure function returns return if while with database schema grant revoke default unique check constraint top asc desc cast convert count sum avg min max'),
  sh: words('if then else elif fi for in do done while until case esac function return local export readonly declare echo exit set unset source shift trap cd test'),
  ps: words('begin break catch class continue data do dynamicparam else elseif end exit filter finally for foreach from function if in param process return switch throw trap try until using var while workflow'),
};
const LIT = words('true false null undefined None True False nil NaN Infinity TRUE FALSE NULL');

const LANG = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', mts: 'ts', cts: 'ts', vue: 'html', svelte: 'html',
  py: 'py', pyw: 'py', ipynb: 'json', java: 'java', cs: 'cs', go: 'go', rs: 'rs', c: 'c', h: 'c', cc: 'c', cpp: 'c', hpp: 'c', cxx: 'c',
  kt: 'kt', kts: 'kt', swift: 'swift', php: 'php', rb: 'rb', dart: 'dart', gradle: 'kt', scala: 'java',
  sql: 'sql', sh: 'sh', bash: 'sh', zsh: 'sh', ps1: 'ps', psm1: 'ps', bat: 'bat', cmd: 'bat',
  json: 'json', jsonl: 'json', jsonc: 'json', yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', properties: 'ini',
  html: 'html', htm: 'html', xml: 'html', svg: 'html', xaml: 'html', csproj: 'html', css: 'css', scss: 'css', less: 'css',
  dockerfile: 'sh', makefile: 'sh', diff: 'diff', patch: 'diff',
  // names used in ``` fences
  javascript: 'js', typescript: 'ts', python: 'py', csharp: 'cs', 'c#': 'cs', golang: 'go', rust: 'rs', 'c++': 'c', kotlin: 'kt', ruby: 'rb',
  shell: 'sh', console: 'sh', powershell: 'ps', pwsh: 'ps', batch: 'bat', tsql: 'sql', mysql: 'sql', postgresql: 'sql', plsql: 'sql', markup: 'html',
};

/** Language id for a file name or a ``` fence label (null: plain text). */
export function langOf(nameOrLabel) {
  const s = String(nameOrLabel ?? '').toLowerCase().trim();
  if (!s) return null;
  const base = s.split(/[\\/]/).pop();
  if (base === 'dockerfile' || base === 'makefile') return 'sh';
  const ext = base.includes('.') ? base.split('.').pop() : base;
  return LANG[ext] ?? (KW[ext] ? ext : null);
}

const C_LIKE = String.raw`(?<comment>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))`;
const STR = (q) => q.map((c) => (c === '`' ? '`(?:\\\\[\\s\\S]|[^`\\\\])*`?' : `${c}(?:\\\\.|[^${c}\\\\\\n])*${c}?`)).join('|');
const NUM = String.raw`(?<number>\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[a-zA-Z]{0,3}\b)`;
const IDENT = String.raw`(?<ident>[A-Za-z_$][\w$]*)`;

const RULES = {
  code: (extra = '', strings = ['"', "'", '`']) => new RegExp(`${C_LIKE}|(?<string>${STR(strings)})|${extra}(?<deco>@[A-Za-z_][\\w.]*)|${NUM}|${IDENT}`, 'y'),
  py: new RegExp(String.raw`(?<comment>#[^\n]*)|(?<string>[rbfuRBFU]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?))|(?<deco>@[A-Za-z_][\w.]*)|${NUM}|${IDENT}`, 'y'),
  rb: new RegExp(String.raw`(?<comment>#[^\n]*)|(?<string>"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|:[A-Za-z_]\w*)|(?<deco>@{1,2}[A-Za-z_]\w*)|${NUM}|${IDENT}`, 'y'),
  sh: new RegExp(String.raw`(?<comment>#[^\n]*)|(?<string>"(?:\\.|[^"\\])*"?|'[^']*'?)|(?<deco>\$\{?[A-Za-z_][\w]*\}?|\$[0-9@#?*!-])|${NUM}|${IDENT}`, 'y'),
  ps: new RegExp(String.raw`(?<comment>#[^\n]*|<#[\s\S]*?(?:#>|$))|(?<string>"(?:\x60.|[^"\x60])*"?|'[^']*'?)|(?<deco>\$[A-Za-z_][\w:]*|-[A-Za-z][\w]*)|${NUM}|(?<ident>[A-Za-z_][\w-]*)`, 'y'),
  bat: new RegExp(String.raw`(?<comment>(?:^|\n)\s*(?:rem\b|::)[^\n]*)|(?<string>"[^"\n]*"?)|(?<deco>%[\w~]+%?|![\w]+!)|${NUM}|${IDENT}`, 'iy'),
  sql: new RegExp(String.raw`(?<comment>--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<string>'(?:''|[^'])*'?|"[^"]*"?|\[[^\]\n]*\])|(?<deco>@{1,2}[A-Za-z_]\w*)|${NUM}|${IDENT}`, 'iy'),
  json: new RegExp(String.raw`(?<key>"(?:\\.|[^"\\])*"(?=\s*:))|(?<string>"(?:\\.|[^"\\])*"?)|${NUM}|(?<comment>\/\/[^\n]*)|(?<ident>[A-Za-z_]\w*)`, 'y'),
  yaml: new RegExp(String.raw`(?<comment>#[^\n]*)|(?<key>(?<=(?:^|\n)[ \t-]*)[^\s#:'"-][^:\n#]*(?=:(?:\s|$)))|(?<string>"(?:\\.|[^"\\])*"?|'[^'\n]*'?)|${NUM}|(?<ident>[A-Za-z_]\w*)`, 'y'),
  ini: new RegExp(String.raw`(?<comment>(?<=^|\n)\s*[#;][^\n]*)|(?<type>(?<=^|\n)\s*\[[^\]\n]*\])|(?<key>(?<=^|\n)\s*[\w.\-"]+(?=\s*[=:]))|(?<string>"(?:\\.|[^"\\])*"?|'[^'\n]*'?)|${NUM}|(?<ident>[A-Za-z_]\w*)`, 'y'),
  css: new RegExp(String.raw`(?<comment>\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|(?<string>"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|(?<deco>@[\w-]+|\$[\w-]+|--[\w-]+)|(?<key>[\w-]+(?=\s*:[^{;]*[;}]))|(?<number>#[\da-fA-F]{3,8}\b|-?\d*\.?\d+(?:px|em|rem|%|vh|vw|s|ms|deg|fr|ch|pt)?\b)|(?<type>[.#][\w-]+)|(?<ident>[\w-]+)`, 'y'),
  html: new RegExp(String.raw`(?<comment><!--[\s\S]*?(?:-->|$))|(?<tag><\/?[A-Za-z][\w:.-]*|\/?>)|(?<string>"[^"]*"?|'[^']*'?)|(?<key>[\w:@.-]+(?==))|(?<ent>&[#\w]+;)`, 'y'),
};
const RE_FOR = {
  js: RULES.code(), ts: RULES.code(), java: RULES.code('', ['"', "'"]), cs: RULES.code('', ['"', "'"]), go: RULES.code(), rs: RULES.code('', ['"']),
  c: RULES.code(String.raw`(?<deco2>#\s*\w+)|`, ['"', "'"]), kt: RULES.code('', ['"', "'"]), swift: RULES.code('', ['"']), php: RULES.code(String.raw`(?<var>\$\w+)|`, ['"', "'"]), dart: RULES.code('', ['"', "'"]),
};

function tokens(code, lang) {
  if (lang === 'diff') {
    return code.split('\n').map((x) => {
      const cls = /^\+(?!\+\+)/.test(x) ? 'add' : /^-(?!--)/.test(x) ? 'del' : /^@@/.test(x) ? 'hunk' : '';
      return cls ? `<span class="d-${cls}">${esc(x)}</span>` : esc(x);
    }).join('\n');
  }
  const re = RE_FOR[lang] ?? RULES[lang];
  if (!re) return esc(code);
  const kw = KW[lang === 'html' || lang === 'css' ? '' : lang] ?? null;
  let out = '';
  let plain = '';
  let i = 0;
  const flush = () => { if (plain) { out += esc(plain); plain = ''; } };
  while (i < code.length) {
    re.lastIndex = i;
    const m = re.exec(code);
    if (!m || m[0] === '') { plain += code[i]; i += 1; continue; }
    const g = m.groups;
    let cls = null;
    if (g.comment !== undefined) cls = 'comment';
    else if (g.string !== undefined) cls = 'string';
    else if (g.key !== undefined) cls = 'key';
    else if (g.tag !== undefined) cls = 'tag';
    else if (g.ent !== undefined) cls = 'number';
    else if (g.type !== undefined) cls = 'type';
    else if (g.deco !== undefined || g.deco2 !== undefined || g.var !== undefined) cls = 'deco';
    else if (g.number !== undefined) cls = 'number';
    else if (g.ident !== undefined) {
      const w = g.ident;
      const lw = lang === 'sql' || lang === 'bat' || lang === 'ps' ? w.toLowerCase() : w;
      if (LIT.has(w)) cls = 'lit';
      else if (kw?.has(lw)) cls = 'kw';
      else if (/^[A-Z][a-z0-9]+[A-Za-z0-9]*$/.test(w) && lang !== 'sql') cls = 'type';
      else if (/^\s*\(/.test(code.slice(i + w.length, i + w.length + 3))) cls = 'fn';
    }
    if (cls) { flush(); out += `<span class="tk-${cls}">${esc(m[0])}</span>`; } else plain += m[0];
    i += m[0].length;
  }
  flush();
  return out;
}

const MAX = 400_000;
/** Highlighted, escaped HTML; very large inputs get the first part highlighted only. */
export function highlight(code, lang) {
  const text = String(code ?? '');
  if (!lang) return esc(text);
  if (text.length <= MAX) return tokens(text, lang);
  const cut = text.lastIndexOf('\n', MAX);
  const at = cut > 0 ? cut : MAX;
  return tokens(text.slice(0, at), lang) + esc(text.slice(at));
}
