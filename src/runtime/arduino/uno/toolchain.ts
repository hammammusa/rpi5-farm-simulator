// Build of an Arduino Uno sketch the way arduino-cli does it for the IDE: the .ino tabs are
// merged and get function prototypes, the libraries the sketch includes are discovered and
// compiled with it, and the diagnostics are printed in the format of avr-gcc 7.3 that the
// Arduino IDE shows. The compiler itself is Clang/LLVM (WebAssembly build); the program runs
// on the simulator's Arduino AVR core. Sizes are estimates (no AVR code is generated).
import WSTRING_H from '../core/WString.h?raw';
import PRINT_H from '../core/Print.h?raw';
import LIBC_INC from '../core/libc.inc?raw';
import { maskCode, sketchPrototypes, type RunClang } from '../arduinoHost';
import { libraryForHeader, LIBRARY_BY_NAME, type UnoLibrary } from './libraries';

const RAW = import.meta.glob(['./*.h', './*.cpp', './avr/*.h', './util/*.h', './libraries/**/*.h', './libraries/**/*.cpp'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** core files of the Uno platform (cores/arduino + variants/standard) */
export const UNO_CORE: Record<string, any> = { 'WString.h': WSTRING_H, 'Print.h': PRINT_H, 'libc.inc': LIBC_INC, avr: {}, util: {} };
const LIB_FILES: Record<string, Record<string, string>> = {};
for (const [path, src] of Object.entries(RAW)) {
  const p = path.replace(/^\.\//, '');
  if (p.startsWith('libraries/')) {
    const [, folder, file] = p.split('/');
    (LIB_FILES[folder] ??= {})[file] = src;
  } else if (p.startsWith('avr/') || p.startsWith('util/')) {
    const [dir, file] = p.split('/');
    UNO_CORE[dir][file] = src;
  } else UNO_CORE[p] = src;
}

export const UNO_FLASH_MAX = 32256; // 32 KB minus the 512-byte Optiboot bootloader
export const UNO_RAM_MAX = 2048;

/** where the IDE keeps the sketchbook; used to print paths like the real IDE does on Windows */
export const SKETCHBOOK = 'C:\\Users\\User\\Documents\\Arduino';
const LIB_ROOT = `${SKETCHBOOK}\\libraries`;
const PLATFORM = 'C:\\Users\\User\\AppData\\Local\\Arduino15\\packages\\arduino\\hardware\\avr\\1.8.6';

export interface UnoDiagnostic {
  file: string;
  line: number;
  col: number;
  level: 'error' | 'fatal error' | 'warning' | 'note';
  message: string;
}

export interface UnoBuildResult {
  ok: boolean;
  wasm?: Uint8Array;
  /** text for the IDE's Output panel (what arduino-cli prints) */
  output: string;
  /** first error, for the editor highlight and the notification */
  error?: { file?: string; line?: number; col?: number; message: string };
  sizes?: { flash: number; ram: number };
  libraries: { name: string; version: string; folder: string }[];
  ms: number;
}

// ------------------------------------------------------------------ sketch preprocessing
/** file name the IDE shows for a project file of the sketch folder */
export function sketchPath(name: string) {
  return `${SKETCHBOOK}\\${name.replace(/\//g, '\\')}`;
}

/**
 * The .ino tabs of the sketch merged into one translation unit (main tab first, then the others
 * in alphabetical order), with `#include <Arduino.h>` and the generated prototypes inserted
 * before the first function definition, as arduino-cli does.
 */
export function mergeSketch(files: { name: string; content: string }[], main: string, folder: string): string {
  const tabs = files.filter((f) => f.name.startsWith(folder + '/') && /\.ino$/.test(f.name) && !f.name.slice(folder.length + 1).includes('/'));
  const mainTab = tabs.find((f) => f.name === main);
  const others = tabs.filter((f) => f !== mainTab).sort((a, b) => a.name.localeCompare(b.name));
  const ordered = mainTab ? [mainTab, ...others] : others;
  const protos: string[] = [];
  for (const t of ordered) for (const p of sketchPrototypes(t.content).prototypes) if (!protos.includes(p)) protos.push(p);
  let out = '#include <Arduino.h>\n';
  ordered.forEach((t, i) => {
    const q = JSON.stringify(t.name);
    if (i === 0) {
      const { firstLine } = sketchPrototypes(t.content);
      const lines = t.content.split('\n');
      if (protos.length && firstLine >= 1) {
        out += `#line 1 ${q}\n${lines.slice(0, firstLine - 1).join('\n')}\n${protos.join('\n')}\n#line ${firstLine} ${q}\n${lines.slice(firstLine - 1).join('\n')}\n`;
      } else if (protos.length) {
        out += `${protos.join('\n')}\n#line 1 ${q}\n${t.content}\n`;
      } else out += `#line 1 ${q}\n${t.content}\n`;
    } else out += `#line 1 ${q}\n${t.content}\n`;
  });
  return out;
}

/** headers named by #include directives (with <> or "") */
export function includesOf(src: string): string[] {
  const out: string[] = [];
  const re = /^[ \t]*#[ \t]*include[ \t]*[<"]([^>"]+)[>"]/gm;
  let m;
  while ((m = re.exec(src))) out.push(m[1].trim());
  return out;
}

/**
 * Library discovery: every header the sketch (and, recursively, the found libraries) includes
 * that belongs to an installed library pulls that library in. Headers of libraries that are not
 * installed are left unresolved: the compiler then stops with "No such file or directory".
 */
export function discoverLibraries(sources: string[], installed: Record<string, string>): UnoLibrary[] {
  const found: UnoLibrary[] = [];
  const queue = [...sources];
  const seen = new Set<string>();
  while (queue.length) {
    const src = queue.shift()!;
    for (const h of includesOf(src)) {
      if (seen.has(h)) continue;
      seen.add(h);
      const lib = libraryForHeader(h);
      if (!lib || !installed[lib.name] || found.includes(lib)) continue;
      found.push(lib);
      queue.push(...Object.values(LIB_FILES[lib.folder] ?? {}));
    }
  }
  return found;
}

// ------------------------------------------------------------------ diagnostics (clang → avr-gcc 7.3 wording)
const DIAG = /^(.+?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/;

export function parseClang(log: string): UnoDiagnostic[] {
  const out: UnoDiagnostic[] = [];
  for (const l of log.split('\n')) {
    const m = DIAG.exec(l);
    if (m) out.push({ file: m[1].replace(/^\.?\//, ''), line: Number(m[2]), col: Number(m[3]), level: m[4] as UnoDiagnostic['level'], message: m[5] });
  }
  return out;
}

/** the token that starts at or after (line, col), skipping blanks and comments */
function nextToken(src: string, line: number, col: number): { line: number; col: number; text: string } | null {
  const masked = maskCode(src);
  const lines = src.split('\n');
  let off = 0;
  for (let i = 0; i < line - 1 && i < lines.length; i++) off += lines[i].length + 1;
  off += Math.max(0, col - 1);
  // a comment is blanked in `masked` while strings keep their quotes
  while (off < src.length && /\s/.test(masked[off]) && !(src[off] === '"' || src[off] === "'")) off++;
  if (off >= src.length) return null;
  const before = src.slice(0, off);
  const ln = before.split('\n').length;
  const cl = off - before.lastIndexOf('\n');
  const rest = src.slice(off);
  const m = /^([A-Za-z_]\w*|\d[\w.]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|::|->|\+\+|--|<<|>>|[<>=!]=|&&|\|\||.)/.exec(rest);
  return { line: ln, col: cl, text: m ? m[1] : rest[0] };
}

function tokenDesc(tok: string) {
  if (/^[A-Za-z_]/.test(tok)) return `'${tok}'`;
  if (/^\d/.test(tok)) return 'numeric constant';
  if (tok.startsWith('"')) return 'string constant';
  if (tok.startsWith("'")) return 'character constant';
  return `'${tok}' token`;
}

function tokenLenAt(src: string, line: number, col: number) {
  const l = src.split('\n')[line - 1] ?? '';
  const m = /^([A-Za-z_]\w*|\d[\w.]*|"(?:\\.|[^"\\])*"|<[^>\n]*>)/.exec(l.slice(col - 1));
  return m ? m[1].length : 1;
}

/** functions of a source file with their line span and gcc-style signature */
export function functionSpans(src: string): { sig: string; from: number; to: number }[] {
  const m = maskCode(src);
  const out: { sig: string; from: number; to: number }[] = [];
  let depth = 0;
  let start = 0;
  let cur: { sig: string; from: number } | null = null;
  const lineAt = (i: number) => m.slice(0, i).split('\n').length;
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if (c === '{') {
      if (depth === 0) {
        const head = m.slice(start, i).trim().replace(/\s+/g, ' ');
        const fn = /^((?:[\w:<>,*&\s])+?[\s*&]+)(\w+)\s*\(([^()]*)\)\s*(const\s*)?$/.exec(head);
        if (fn && !['if', 'while', 'for', 'switch'].includes(fn[2]) && !/^(struct|class|union|enum|namespace)\b/.test(head)) {
          const params = fn[3].trim() === '' || fn[3].trim() === 'void' ? '' : fn[3].split(',').map((p) => p.trim().replace(/\s*=.*$/, '').replace(/\s*\b\w+\s*(\[[^\]]*\])?\s*$/, (_x, arr) => (arr ? '*' : '')).replace(/\s+\*/g, '*').trim() || p.trim()).join(', ');
          cur = { sig: `${fn[1].trim().replace(/\s+\*/g, '*')} ${fn[2]}(${params})`, from: lineAt(i) };
        } else cur = null;
      }
      depth++;
    } else if (c === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        if (cur) out.push({ ...cur, to: lineAt(i) });
        cur = null;
        start = i + 1;
      }
    } else if (c === ';' && depth === 0) start = i + 1;
  }
  return out;
}

function gccMessage(d: UnoDiagnostic, src: string | undefined, inFunction: boolean): { message: string; line: number; col: number; len: number; notes: string[] } {
  let { message, line, col } = d;
  const notes: string[] = [];
  let len = src ? tokenLenAt(src, line, col) : 1;
  let m: RegExpExecArray | null;
  if ((m = /^use of undeclared identifier '([^']+)'(?:; did you mean '([^']+)'\?)?$/.exec(message))) {
    message = `'${m[1]}' was not declared in this scope`;
    if (m[2]) notes.push(`suggested alternative: '${m[2]}'`);
  } else if ((m = /^unknown type name '([^']+)'(?:; did you mean '([^']+)'\?)?$/.exec(message))) {
    message = inFunction ? `'${m[1]}' was not declared in this scope` : `'${m[1]}' does not name a type`;
    if (m[2]) notes.push(`suggested alternative: '${m[2]}'`);
  } else if ((m = /^'([^']+)' file not found(?: with <angled> include; use "quotes" instead)?$/.exec(message))) {
    message = `${m[1]}: No such file or directory`;
  } else if ((m = /^expected '([;)\]}])' (?:after expression|after declaration|at end of declaration|after return statement|after do\/while statement|after statement|after break statement|after continue statement|after class|after struct|after top level declarator|in 'for' statement specifier)$/.exec(message)) || /^expected '([;)\]])'$/.test(message)) {
    const want = m ? m[1] : /^expected '(.)'$/.exec(message)![1];
    const top = /after top level declarator/.test(message);
    const t = src ? nextToken(src, line, col) : null;
    if (t) {
      line = t.line;
      col = t.col;
      len = t.text.length;
      message = top ? `expected ',' or ';' before ${tokenDesc(t.text)}` : `expected '${want}' before ${tokenDesc(t.text)}`;
    } else message = `expected '${want}' at end of input`;
  } else if (/^expected '}'$/.test(message)) {
    message = `expected '}' at end of input`;
  } else if (/^extraneous closing brace \('}'\)$/.test(message)) {
    message = `expected declaration before '}' token`;
  } else if (/^expected expression$/.test(message)) {
    const t = src ? nextToken(src, line, col) : null;
    message = `expected primary-expression before ${t ? tokenDesc(t.text) : "';' token"}`;
  } else if ((m = /^no member named '([^']+)' in '([^']+)'$/.exec(message))) {
    message = `'class ${m[2]}' has no member named '${m[1]}'`;
  } else if ((m = /^no matching (?:member )?function for call to '([^']+)'$/.exec(message))) {
    message = `no matching function for call to '${m[1]}'`;
  } else if ((m = /^too (few|many) arguments to function call, expected (?:at least |at most )?(\d+), have (\d+)/.exec(message))) {
    message = `too ${m[1]} arguments to function`;
  } else if ((m = /^redefinition of '([^']+)'/.exec(message))) {
    message = `redefinition of '${m[1]}'`;
  } else if ((m = /^expected unqualified-id$/.exec(message))) {
    const t = src ? nextToken(src, line, col) : null;
    message = `expected unqualified-id before ${t ? tokenDesc(t.text) : "';' token"}`;
  } else if (/^function definition is not allowed here$/.test(message)) {
    message = `a function-definition is not allowed here before '{' token`;
  } else if ((m = /^non-void function does not return a value/.exec(message))) {
    message = 'no return statement in function returning non-void';
  } else if ((m = /^use of undeclared label '([^']+)'/.exec(message))) {
    message = `label '${m[1]}' used but not defined`;
  }
  return { message, line, col, len, notes };
}

function displayFile(file: string, folder: string): string {
  if (file.startsWith(folder + '/')) return sketchPath(file);
  if (file.startsWith('lib/')) {
    const [, f, ...rest] = file.split('/');
    return `${LIB_ROOT}\\${f}\\${rest.join('\\')}`;
  }
  if (file.startsWith('core/')) return `${PLATFORM}\\cores\\arduino\\${file.slice(5).replace(/\//g, '\\')}`;
  return file;
}

/** the IDE's Output text for a failed compilation, in avr-gcc's format */
export function formatErrors(diags: UnoDiagnostic[], files: { name: string; content: string }[], folder: string): { text: string; first?: { file?: string; line?: number; col?: number; message: string } } {
  const srcOf = (f: string) => files.find((x) => x.name === f)?.content;
  let text = '';
  let first: { file?: string; line?: number; col?: number; message: string } | undefined;
  let lastFnKey = '';
  for (let i = 0; i < diags.length; i++) {
    const d = diags[i];
    if (d.level === 'note' || d.level === 'warning') continue;
    const src = srcOf(d.file);
    const span = src ? functionSpans(src).find((s) => d.line >= s.from && d.line <= s.to) : undefined;
    const g = gccMessage(d, src, !!span);
    const shown = displayFile(d.file, folder);
    const fnKey = span ? `${d.file}|${span.sig}` : `${d.file}|`;
    if (fnKey !== lastFnKey) {
      if (span) text += `${shown}: In function '${span.sig}':\n`;
      else if (lastFnKey.startsWith(d.file + '|') && lastFnKey !== `${d.file}|`) text += `${shown}: At global scope:\n`;
      lastFnKey = fnKey;
    }
    text += `${shown}:${g.line}:${g.col}: ${d.level}: ${g.message}\n`;
    const srcLine = src?.split('\n')[g.line - 1];
    if (srcLine !== undefined) {
      const pad = srcLine.slice(0, g.col - 1).replace(/[^\t]/g, ' ');
      const caret = ` ${pad}^${'~'.repeat(Math.max(0, g.len - 1))}`;
      text += ` ${srcLine}\n${caret}\n`;
      for (const n of g.notes) text += `${shown}:${g.line}:${g.col}: note: ${n}\n ${srcLine}\n${caret}\n ${pad}${n.replace(/^suggested alternative: '([^']+)'$/, '$1')}\n`;
    } else for (const n of g.notes) text += `${shown}:${g.line}:${g.col}: note: ${n}\n`;
    first ??= { file: d.file.startsWith(folder + '/') ? d.file : undefined, line: d.file.startsWith(folder + '/') ? g.line : undefined, col: g.col, message: g.message };
    if (d.level === 'fatal error') {
      text += 'compilation terminated.\n';
      break;
    }
  }
  if (!first) first = { message: 'exit status 1' };
  return { text, first };
}

// ------------------------------------------------------------------ link errors
/** names of C++ functions from their Itanium-mangled form (simple free functions) */
export function demangle(name: string): string {
  const m = /^_Z(\d+)(\w+)$/.exec(name);
  if (!m) return name;
  const n = Number(m[1]);
  const id = m[2].slice(0, n);
  let rest = m[2].slice(n);
  const T: Record<string, string> = { v: '', i: 'int', j: 'unsigned int', l: 'long', m: 'unsigned long', f: 'float', d: 'double', c: 'char', h: 'unsigned char', b: 'bool', s: 'short', t: 'unsigned short', x: 'long long', y: 'unsigned long long' };
  const args: string[] = [];
  while (rest.length) {
    let ptr = '';
    let cst = '';
    while (rest[0] === 'P' || rest[0] === 'K' || rest[0] === 'R') {
      if (rest[0] === 'P') ptr += '*';
      else if (rest[0] === 'R') ptr += '&';
      else cst = 'const ';
      rest = rest.slice(1);
    }
    const t = T[rest[0]];
    if (t === undefined) return `${id}(...)`;
    if (rest[0] !== 'v') args.push(`${cst}${t}${ptr}`);
    rest = rest.slice(1);
  }
  return `${id}(${args.join(', ')})`;
}

export function linkErrorText(missing: string[]): string {
  const names = missing.map((n) => (n === '_Z5setupv' ? 'setup' : n === '_Z4loopv' ? 'loop' : demangle(n)));
  let t = `C:\\Users\\User\\AppData\\Local\\Temp\\ccq9kYwV.ltrans0.ltrans.o: In function \`main':\n`;
  for (const n of names) t += `<artificial>:(.text.startup+0x${(0x80 + names.indexOf(n) * 4).toString(16)}): undefined reference to \`${n}'\n`;
  t += 'collect2.exe: error: ld returned 1 exit status\n';
  return t;
}

// ------------------------------------------------------------------ size estimate
const TYPE_SIZE: [RegExp, number][] = [
  [/^(?:const\s+)?(?:unsigned\s+)?(?:char|byte|bool|boolean|uint8_t|int8_t)$/, 1],
  [/^(?:const\s+)?(?:unsigned\s+)?(?:int|short|word|uint16_t|int16_t|unsigned)$/, 2],
  [/^(?:const\s+)?(?:unsigned\s+)?(?:long|float|double|uint32_t|int32_t)$/, 4],
  [/^(?:const\s+)?(?:unsigned\s+)?long\s+long|u?int64_t$/, 8],
  [/^(?:const\s+)?String$/, 6],
];

/**
 * Program storage and RAM the same sketch would take when built by avr-gcc 7.3 -Os for the Uno.
 * Calibrated on the IDE's report for the built-in examples (Blink 924/9, AnalogReadSerial
 * ≈1.9 KB/188 B, Fade ≈1.1 KB/13 B, Sweep ≈2.3 KB/51 B …); it is an estimate, not a link map.
 */
export function estimateSize(merged: string, libs: string[]): { flash: number; ram: number } {
  const m = maskCode(merged);
  const src = merged;
  let flash = 444;
  let ram = 9;
  const uses = (re: RegExp) => re.test(m);
  if (uses(/\bpinMode\s*\(/)) flash += 130;
  if (uses(/\bdigitalWrite\s*\(/)) flash += 200;
  if (uses(/\bdigitalRead\s*\(/)) flash += 110;
  if (uses(/\bdelay\s*\(/)) flash += 100;
  if (uses(/\banalogRead\s*\(/)) flash += 70;
  if (uses(/\banalogWrite\s*\(/)) flash += 320;
  if (uses(/\b(tone|noTone)\s*\(/)) flash += 1100, (ram += 20);
  if (uses(/\bpulseIn\s*\(/)) flash += 300;
  if (uses(/\battachInterrupt\s*\(/)) flash += 330, (ram += 4);
  if (uses(/\bmillis\s*\(/)) flash += 40;
  if (uses(/\brandom\s*\(/)) flash += 480, (ram += 4);
  if (uses(/\bSerial\s*\./)) flash += 1000, (ram += 175);
  if (uses(/\bSerial\s*\.\s*print(ln)?\s*\(/)) flash += 450;
  if (uses(/\bSerial\s*\.\s*(parseInt|parseFloat|readString|readStringUntil)\s*\(/)) flash += 600;
  if (uses(/\b(float|double)\b/)) flash += 1300;
  if (uses(/\bString\b/)) flash += 1600;
  if (uses(/\b(sin|cos|tan|sqrt|pow|log|exp|atan2?)\s*\(/)) flash += 700;
  const LIB: Record<string, [number, number]> = {
    Wire: [1900, 210],
    SPI: [180, 1],
    EEPROM: [60, 0],
    SoftwareSerial: [2100, 110],
    Servo: [1300, 48],
    Stepper: [900, 30],
    'LiquidCrystal I2C': [1800, 15],
    'DHT sensor library': [1700, 20],
    'Adafruit Unified Sensor': [0, 0],
    OneWire: [1100, 20],
    DallasTemperature: [2300, 20],
    'Adafruit NeoPixel': [1600, 20],
    BH1750: [700, 10],
  };
  for (const l of libs) {
    const [f, r] = LIB[l] ?? [800, 10];
    flash += f;
    ram += r;
  }
  // user code: statements and functions
  const body = m.replace(/^\s*#.*$/gm, '');
  flash += (body.match(/;/g)?.length ?? 0) * 10 + (body.match(/\)\s*\{/g)?.length ?? 0) * 14;
  // string literals live in RAM unless wrapped in F() / PROGMEM
  const strRe = /"((?:\\.|[^"\\\n])*)"/g;
  let s;
  const seen = new Set<string>();
  while ((s = strRe.exec(src))) {
    const pre = src.slice(Math.max(0, s.index - 3), s.index);
    if (/F\(\s*$/.test(pre) || /^\s*#/.test(src.slice(src.lastIndexOf('\n', s.index) + 1, s.index))) continue;
    const lit = s[1].replace(/\\./g, 'x');
    flash += lit.length + 1;
    if (!seen.has(lit)) ram += lit.length + 1;
    seen.add(lit);
  }
  // global variables: declarations at brace depth 0
  let depth = 0;
  let stmt = '';
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (c === ';') {
        const st = stmt.replace(/\s+/g, ' ').trim();
        stmt = '';
        if (!st || /\(/.test(st.replace(/=.*$/, '')) || /^(#|typedef|using|enum|struct|class|extern|template)/.test(st)) continue;
        const isConst = /\b(const|constexpr)\b/.test(st) && !/\[/.test(st);
        const dm = /^((?:static\s+|volatile\s+|const\s+|unsigned\s+|signed\s+)*[A-Za-z_][\w:<>]*(?:\s+(?:long|int|char))?)\s+(.+)$/.exec(st.replace(/=.*$/, '').trim());
        if (!dm || isConst) continue;
        const base = dm[1].replace(/\b(static|volatile)\s+/g, '').trim();
        let size = TYPE_SIZE.find(([re]) => re.test(base))?.[1] ?? 8;
        for (const v of dm[2].split(',')) {
          let n = size;
          if (/\*/.test(v)) n = 2;
          for (const a of v.matchAll(/\[(\d*)\]/g)) n *= a[1] ? Number(a[1]) : 1;
          ram += n;
          if (/=/.test(st)) flash += Math.min(n, 64);
        }
        void size;
      } else stmt += c;
    }
  }
  return { flash: Math.round(flash), ram: Math.round(ram) };
}

export function sizeReport(sizes: { flash: number; ram: number }): { text: string; error?: string } {
  const pf = Math.floor((sizes.flash * 100) / UNO_FLASH_MAX);
  const pr = Math.floor((sizes.ram * 100) / UNO_RAM_MAX);
  let text = `Sketch uses ${sizes.flash} bytes (${pf}%) of program storage space. Maximum is ${UNO_FLASH_MAX} bytes.\n`;
  text += `Global variables use ${sizes.ram} bytes (${pr}%) of dynamic memory, leaving ${UNO_RAM_MAX - sizes.ram} bytes for local variables. Maximum is ${UNO_RAM_MAX} bytes.\n`;
  if (sizes.flash > UNO_FLASH_MAX) return { text: text + 'Sketch too big; see https://support.arduino.cc/hc/en-us/articles/360013825179 for tips on reducing it.\ntext section exceeds available space in board\n', error: 'text section exceeds available space in board' };
  if (sizes.ram > UNO_RAM_MAX) return { text: text + 'Not enough memory; see https://support.arduino.cc/hc/en-us/articles/360013825179 for tips on reducing your footprint.\ndata section exceeds available space in board\n', error: 'data section exceeds available space in board' };
  if (sizes.ram > UNO_RAM_MAX * 0.75) text += 'Low memory available, stability problems may occur.\n';
  return { text };
}

// ------------------------------------------------------------------ build
export interface UnoBuildOptions {
  /** installed libraries: name → version */
  installed: Record<string, string>;
  /** "Show verbose output during compile" */
  verbose?: boolean;
}

export function unoCompileArgs(sources: string[], libFolders: string[]) {
  return [
    'clang++',
    '--target=wasm32',
    '-Os',
    '-std=gnu++11',
    '-w',
    '-nostdlib',
    '-nostdinc++',
    '-ffreestanding',
    '-fno-exceptions',
    '-fno-rtti',
    '-fno-threadsafe-statics',
    '-fno-color-diagnostics',
    '-ferror-limit=20',
    '-DF_CPU=16000000L',
    '-DARDUINO=10607',
    '-DARDUINO_AVR_UNO',
    '-DARDUINO_ARCH_AVR',
    '-D__AVR_ATmega328P__',
    '-D__AVR__',
    '-Icore',
    ...libFolders.map((f) => `-Ilib/${f}`),
    '-Wl,--no-entry',
    '-Wl,--allow-undefined',
    '-Wl,--export=__wasm_call_ctors',
    '-Wl,-z,stack-size=65536',
    ...sources,
    'core/core.cpp',
    '-o',
    'sketch.wasm',
  ];
}

const MATH = new Set(['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'log10', 'pow', 'fmod', 'floor', 'ceil', 'round', 'sqrt', 'fabs', 'sinh', 'cosh', 'tanh', 'hypot', 'cbrt', 'trunc']);
const isMath = (n: string) => MATH.has(n) || (n.endsWith('f') && MATH.has(n.slice(0, -1)));

export async function compileUno(runClang: RunClang, files: { name: string; content: string }[], main: string, folder: string, opts: UnoBuildOptions): Promise<UnoBuildResult> {
  const t0 = performance.now();
  const own = files.filter((f) => f.name.startsWith(folder + '/') && !f.name.slice(folder.length + 1).includes('/'));
  if (!own.some((f) => f.name === main)) return { ok: false, output: `Error: main file missing from sketch: ${sketchPath(main)}\n`, error: { message: 'main file missing from sketch' }, libraries: [], ms: 0 };
  const merged = mergeSketch(files, main, folder);
  const dir: Record<string, string> = {};
  const sources: string[] = [];
  dir[main.slice(folder.length + 1) + '.cpp'] = merged;
  sources.push(`${main}.cpp`);
  for (const f of own) {
    const rel = f.name.slice(folder.length + 1);
    if (/\.(h|hpp)$/.test(rel)) dir[rel] = f.content;
    else if (/\.(cpp|c|cc)$/.test(rel)) {
      dir[rel] = `#line 1 ${JSON.stringify(f.name)}\n${f.content}`;
      sources.push(f.name);
    }
  }
  const libs = discoverLibraries([merged, ...own.filter((f) => /\.(h|hpp|cpp|c|cc)$/.test(f.name)).map((f) => f.content)], opts.installed);
  const lib: Record<string, any> = {};
  for (const l of libs) {
    lib[l.folder] = { ...LIB_FILES[l.folder] };
    for (const name of Object.keys(LIB_FILES[l.folder] ?? {})) if (/\.cpp$/.test(name)) sources.push(`lib/${l.folder}/${name}`);
  }
  const tree: Record<string, any> = { core: { ...UNO_CORE, 'core.cpp': UNO_CORE['core.cpp'] }, lib, [folder]: dir };
  const args = unoCompileArgs(sources, libs.map((l) => l.folder));
  const used = libs.map((l) => ({ name: l.name, version: opts.installed[l.name], folder: `${LIB_ROOT}\\${l.folder}` }));
  let out = '';
  if (opts.verbose) {
    out += `FQBN: arduino:avr:uno\nUsing board 'uno' from platform in folder: ${PLATFORM}\nUsing core 'arduino' from platform in folder: ${PLATFORM}\n\n`;
    out += 'Detecting libraries used...\n';
    for (const l of libs) out += `Alternatives for ${l.headers[0]}: [${l.name}@${opts.installed[l.name]}]\nResolveLibrary(${l.headers[0]})\n  -> candidates: [${l.name}@${opts.installed[l.name]}]\n`;
    out += 'Generating function prototypes...\nCompiling sketch...\n';
    out += `(simulator) ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}\n`;
    if (libs.length) out += 'Compiling libraries...\n' + libs.map((l) => `Compiling library "${l.name}"\n`).join('');
    out += 'Compiling core...\nLinking everything together...\n';
  }
  let log = '';
  const dec = new TextDecoder();
  const collect = (b: Uint8Array | null) => {
    if (b) log += dec.decode(b);
  };
  let res: Record<string, any> | null = null;
  try {
    res = await runClang(args, tree, { stdout: collect, stderr: collect });
  } catch {
    res = null;
  }
  const wasm = res?.['sketch.wasm'] as Uint8Array | undefined;
  const diags = parseClang(log);
  if (!wasm || diags.some((d) => d.level === 'error' || d.level === 'fatal error')) {
    const f = formatErrors(diags, files, folder);
    const text = (f.text || log) + '\nexit status 1\n\nCompilation error: ' + f.first!.message + '\n';
    return { ok: false, output: out + text, error: f.first, libraries: used, ms: performance.now() - t0 };
  }
  // functions the sketch declares but never defines: the AVR linker fails
  const mod = await WebAssembly.compile(wasm as BufferSource);
  const missing = WebAssembly.Module.imports(mod)
    .filter((i) => i.module === 'env' && i.kind === 'function' && !isMath(i.name))
    .map((i) => i.name);
  if (missing.length) {
    const text = linkErrorText(missing) + '\nexit status 1\n\nCompilation error: exit status 1\n';
    const name = missing[0] === '_Z5setupv' ? 'setup' : missing[0] === '_Z4loopv' ? 'loop' : demangle(missing[0]);
    return { ok: false, output: out + text, error: { message: `undefined reference to \`${name}'` }, libraries: used, ms: performance.now() - t0 };
  }
  const sizes = estimateSize(merged, libs.map((l) => l.name));
  const rep = sizeReport(sizes);
  let text = out;
  if (used.length) {
    if (opts.verbose) text += used.map((u) => `Using library ${u.name} at version ${u.version} in folder: ${u.folder} \n`).join('');
  }
  text += rep.text;
  if (rep.error) return { ok: false, output: text + '\nexit status 1\n\nCompilation error: ' + rep.error + '\n', error: { message: rep.error }, sizes, libraries: used, ms: performance.now() - t0 };
  return { ok: true, wasm, output: text, sizes, libraries: used, ms: performance.now() - t0 };
}

// ------------------------------------------------------------------ upload (simulated avrdude session)
/** text of a verbose upload; the simulator loads the program into the virtual board (no avrdude runs) */
export function uploadLog(port: string, flash: number): string {
  const kb = (n: number) => `${n} bytes`;
  const bar = (label: string, s: string) => `${label} | ################################################## | 100% ${s}s\n`;
  return (
    `"${PLATFORM.replace('hardware\\avr\\1.8.6', 'tools\\avrdude\\6.3.0-arduino17')}\\bin\\avrdude" "-C..." -v -V -patmega328p -carduino "-P${port}" -b115200 -D "-Uflash:w:sketch.ino.hex:i"\n` +
    '(simulated: the program is loaded into the virtual board; these lines follow avrdude 6.3 for an Optiboot Uno)\n\n' +
    'avrdude: Version 6.3-20190619\n' +
    `         Using Port                    : ${port}\n` +
    '         Using Programmer              : arduino\n' +
    '         Overriding Baud Rate          : 115200\n' +
    '         AVR Part                      : ATmega328P\n' +
    '         Programmer Type : Arduino\n' +
    '         Description     : Arduino\n' +
    '         Hardware Version: 3\n' +
    '         Firmware Version: 4.4\n\n' +
    'avrdude: AVR device initialized and ready to accept instructions\n\n' +
    bar('Reading', '0.00') +
    '\navrdude: Device signature = 0x1e950f (probably m328p)\n' +
    'avrdude: reading input file "sketch.ino.hex"\n' +
    `avrdude: writing flash (${kb(flash)}):\n\n` +
    bar('Writing', (flash / 5900).toFixed(2)) +
    `\navrdude: ${kb(flash)} of flash written\n\n` +
    'avrdude done.  Thank you.\n\n'
  );
}

export function uploadSyncError(port: string): string {
  let t = '';
  for (let i = 1; i <= 10; i++) t += `avrdude: stk500_recv(): programmer is not responding\navrdude: stk500_getsync() attempt ${i} of 10: not in sync: resp=0x${i === 1 ? '00' : 'fe'}\n`;
  return t + `Failed uploading: uploading error: exit status 1\n`.replace('Failed', `\nFailed`) + `(something on D0/D1 drives the serial lines: the bootloader cannot hear the IDE on ${port})\n`;
}

export { LIBRARY_BY_NAME };
