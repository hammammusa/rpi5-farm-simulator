// Code editor of the simulated Arduino IDE 2.x: Monaco-like look of the IDE's "Light" theme,
// C++ highlighting plus the Arduino keyword colours (functions orange, constants and types
// teal), red error line after a failed build, Ctrl+/ comments, Ctrl+F find, Ctrl+T format.
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { EditorState, StateEffect, StateField, Compartment, type Extension } from '@codemirror/state';
import { Decoration, EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, MatchDecorator, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment, undo, redo, selectAll, indentMore, indentLess } from '@codemirror/commands';
import { bracketMatching, indentOnInput, syntaxHighlighting, HighlightStyle, foldGutter, indentUnit } from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { autocompletion, closeBrackets, type CompletionContext } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';

/** Arduino language reference: functions (KEYWORD2 / LITERAL in keywords.txt) */
export const ARDUINO_FUNCTIONS = [
  'setup', 'loop', 'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'analogReference', 'analogReadResolution', 'tone', 'noTone', 'pulseIn', 'pulseInLong', 'shiftIn', 'shiftOut',
  'millis', 'micros', 'delay', 'delayMicroseconds', 'min', 'max', 'abs', 'constrain', 'map', 'pow', 'sqrt', 'sq', 'sin', 'cos', 'tan', 'random', 'randomSeed', 'bit', 'bitRead', 'bitWrite', 'bitSet', 'bitClear',
  'highByte', 'lowByte', 'attachInterrupt', 'detachInterrupt', 'digitalPinToInterrupt', 'interrupts', 'noInterrupts', 'isAlpha', 'isAlphaNumeric', 'isDigit', 'isSpace', 'isUpperCase', 'isLowerCase', 'isHexadecimalDigit',
  'begin', 'end', 'available', 'read', 'peek', 'flush', 'print', 'println', 'write', 'parseInt', 'parseFloat', 'readString', 'readStringUntil', 'readBytes', 'readBytesUntil', 'setTimeout', 'find', 'findUntil',
  'beginTransmission', 'endTransmission', 'requestFrom', 'onReceive', 'onRequest', 'setClock', 'transfer', 'beginTransaction', 'endTransaction', 'attach', 'detach', 'attached', 'writeMicroseconds', 'step', 'setSpeed',
  'update', 'put', 'get', 'length', 'init', 'backlight', 'noBacklight', 'clear', 'home', 'setCursor', 'readTemperature', 'readHumidity', 'requestTemperatures', 'getTempCByIndex', 'setPixelColor', 'show', 'Color', 'setBrightness', 'readLightLevel',
  'serialEvent', 'F', 'PROGMEM', 'sizeof', 'listen', 'isListening', 'overflow', 'reserve', 'charAt', 'indexOf', 'substring', 'toInt', 'toFloat', 'trim', 'toUpperCase', 'toLowerCase', 'concat', 'equals', 'startsWith', 'endsWith', 'replace',
];
/** constants and the Arduino types */
export const ARDUINO_CONSTANTS = [
  'HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP', 'LED_BUILTIN', 'true', 'false', 'CHANGE', 'RISING', 'FALLING', 'DEFAULT', 'INTERNAL', 'EXTERNAL', 'DEC', 'HEX', 'OCT', 'BIN', 'LSBFIRST', 'MSBFIRST',
  'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'PI', 'HALF_PI', 'TWO_PI', 'SERIAL_8N1', 'SPI_MODE0', 'SPI_MODE1', 'SPI_MODE2', 'SPI_MODE3', 'DHT11', 'DHT22', 'DHT21', 'NEO_GRB', 'NEO_KHZ800', 'NEO_RGB', 'DEVICE_DISCONNECTED_C',
  'Serial', 'Wire', 'SPI', 'EEPROM', 'Servo', 'Stepper', 'SoftwareSerial', 'String', 'LiquidCrystal_I2C', 'DHT', 'OneWire', 'DallasTemperature', 'Adafruit_NeoPixel', 'BH1750', 'SPISettings',
  'boolean', 'byte', 'word', 'bool', 'char', 'int', 'long', 'float', 'double', 'short', 'unsigned', 'signed', 'void', 'const', 'static', 'volatile', 'uint8_t', 'uint16_t', 'uint32_t', 'int8_t', 'int16_t', 'int32_t', 'size_t', 'struct', 'class', 'enum',
];

const fnSet = new Set(ARDUINO_FUNCTIONS);
const constSet = new Set(ARDUINO_CONSTANTS);
const fnDeco = Decoration.mark({ class: 'ino-fn' });
const constDeco = Decoration.mark({ class: 'ino-const' });
const arduinoWords = new MatchDecorator({
  regexp: /\b[A-Za-z_]\w*\b/g,
  decorate(add, from, to, m, view) {
    const w = m[0];
    // not inside comments / strings: the syntax tree's token class tells us
    const line = view.state.doc.lineAt(from);
    const before = line.text.slice(0, from - line.from);
    if (/\/\//.test(before.replace(/"(?:\\.|[^"\\])*"/g, '""'))) return;
    if ((before.match(/"/g)?.length ?? 0) % 2 === 1) return;
    if (fnSet.has(w) && /^\s*\(/.test(view.state.doc.sliceString(to, Math.min(to + 40, line.to)))) add(from, to, fnDeco);
    else if (constSet.has(w)) add(from, to, constDeco);
  },
});
const arduinoHighlight = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = arduinoWords.createDeco(view);
    }
    update(u: ViewUpdate) {
      this.decorations = arduinoWords.updateDeco(u, this.decorations);
    }
  },
  { decorations: (v) => v.decorations },
);

/** colours of the Arduino IDE 2 "Light" theme */
const arduinoStyle = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: '#95a5a6' },
  { tag: [t.string, t.special(t.string), t.character], color: '#005c5f' },
  { tag: [t.number, t.integer, t.float], color: '#8a7b52' },
  { tag: [t.processingInstruction, t.meta, t.macroName], color: '#5e6d03' },
  { tag: [t.controlKeyword, t.keyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: '#728e00' },
  { tag: [t.typeName, t.standard(t.typeName), t.bool, t.null], color: '#00979d' },
  { tag: [t.operator, t.punctuation, t.bracket], color: '#434f54' },
  { tag: t.invalid, color: '#d73a49' },
]);

const ideTheme = EditorView.theme(
  {
    '&': { backgroundColor: '#ffffff', color: '#434f54', height: '100%' },
    '.cm-content': { fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace', caretColor: '#000' },
    '.cm-gutters': { backgroundColor: '#ffffff', color: '#a0a9ae', border: 'none', fontFamily: 'Menlo, Monaco, Consolas, monospace' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: '#434f54' },
    '.cm-activeLine': { backgroundColor: '#f2f7f7' },
    '.cm-selectionBackground, ::selection': { backgroundColor: '#b5e4e6 !important' },
    '&.cm-focused .cm-selectionBackground': { backgroundColor: '#9fd8db !important' },
    '.cm-cursor': { borderLeftColor: '#000', borderLeftWidth: '2px' },
    '.cm-matchingBracket': { backgroundColor: '#dfeeee', outline: '1px solid #b4c9c9' },
    '.cm-foldGutter .cm-gutterElement': { color: '#8b9aa0' },
    '.cm-tooltip': { border: '1px solid #c9d2d2', backgroundColor: '#f3f3f3' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: '#00979d', color: '#fff' },
    '.cm-panels': { backgroundColor: '#ecf1f1', color: '#434f54' },
    '.cm-searchMatch': { backgroundColor: '#ffe680' },
  },
  { dark: false },
);

const setErrorLine = StateEffect.define<number | null>();
const errorField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    if (tr.docChanged && deco.size) deco = Decoration.none; // the IDE clears the mark when you edit
    for (const e of tr.effects)
      if (e.is(setErrorLine)) {
        if (e.value === null || e.value < 1 || e.value > tr.state.doc.lines) deco = Decoration.none;
        else deco = Decoration.set([Decoration.line({ class: 'ino-error-line' }).range(tr.state.doc.line(e.value).from)]);
      }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function arduinoCompletions(ctx: CompletionContext) {
  const w = ctx.matchBefore(/[A-Za-z_]\w*/);
  if (!w || (w.from === w.to && !ctx.explicit)) return null;
  return {
    from: w.from,
    options: [...ARDUINO_FUNCTIONS.map((f) => ({ label: f, type: 'function' })), ...ARDUINO_CONSTANTS.map((c) => ({ label: c, type: /^[A-Z0-9_]+$/.test(c) ? 'constant' : 'type' }))],
    validFor: /^\w*$/,
  };
}

/**
 * Auto Format (Ctrl+T): re-indents with two spaces by brace depth, like the IDE's clang-format
 * based formatter does for typical sketches (it does not reflow long lines).
 */
export function autoFormat(src: string): string {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  let depth = 0;
  let inBlock = false;
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      out.push('');
      continue;
    }
    // code without strings / comments, for brace counting
    let code = line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
    if (inBlock) {
      const end = code.indexOf('*/');
      if (end < 0) {
        out.push('  '.repeat(depth) + (line.startsWith('*') ? ' ' : '') + line);
        continue;
      }
      code = code.slice(end + 2);
      inBlock = false;
    }
    code = code.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '');
    if (code.includes('/*')) {
      inBlock = true;
      code = code.slice(0, code.indexOf('/*'));
    }
    const opens = (code.match(/[{(]/g) ?? []).length;
    const closes = (code.match(/[})]/g) ?? []).length;
    const lead = /^[})]+/.exec(code)?.[0].length ?? 0;
    const ind = line.startsWith('#') ? 0 : Math.max(0, depth - lead);
    out.push('  '.repeat(ind) + line);
    depth = Math.max(0, depth + opens - closes);
  }
  return out.join('\n');
}

export interface ArduinoEditorHandle {
  undo(): void;
  redo(): void;
  selectAll(): void;
  toggleComment(): void;
  indent(more: boolean): void;
  find(): void;
  format(): void;
  focus(): void;
  copySelection(): string;
  cut(): void;
  paste(text: string): void;
  insertAtTop(text: string): void;
  gotoLine(line: number, col?: number): void;
}

export interface ArduinoEditorProps {
  value: string;
  fileKey: string;
  onChange(v: string): void;
  onCursor(line: number, col: number): void;
  errorLine: number | null;
  fontSize: number;
  readOnly?: boolean;
  keys: { verify(): void; upload(): void; save(): void; monitor(): void };
}

export const ArduinoEditor = forwardRef<ArduinoEditorHandle, ArduinoEditorProps>(function ArduinoEditor({ value, fileKey, onChange, onCursor, errorLine, fontSize, readOnly, keys }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const sizeC = useRef(new Compartment());
  const roC = useRef(new Compartment());
  const cbs = useRef({ onChange, onCursor, keys });
  cbs.current = { onChange, onCursor, keys };

  const fontExt = (px: number): Extension => EditorView.theme({ '.cm-content, .cm-gutters': { fontSize: `${px}px` } });

  useEffect(() => {
    const st = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        foldGutter({ openText: '⌄', closedText: '›' }),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        autocompletion({ override: [arduinoCompletions] }),
        indentUnit.of('  '),
        EditorState.tabSize.of(2),
        cpp(),
        syntaxHighlighting(arduinoStyle),
        arduinoHighlight,
        ideTheme,
        sizeC.current.of(fontExt(fontSize)),
        roC.current.of(EditorState.readOnly.of(!!readOnly)),
        errorField,
        keymap.of([
          { key: 'Mod-r', preventDefault: true, run: () => (cbs.current.keys.verify(), true) },
          { key: 'Mod-u', preventDefault: true, run: () => (cbs.current.keys.upload(), true) },
          { key: 'Mod-s', preventDefault: true, run: () => (cbs.current.keys.save(), true) },
          { key: 'Mod-Shift-m', preventDefault: true, run: () => (cbs.current.keys.monitor(), true) },
          { key: 'Mod-/', run: toggleComment },
          { key: 'Mod-t', preventDefault: true, run: (v) => (format(v), true) },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
        ]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) cbs.current.onChange(u.state.doc.toString());
          if (u.selectionSet || u.docChanged) {
            const h = u.state.selection.main.head;
            const l = u.state.doc.lineAt(h);
            cbs.current.onCursor(l.number, h - l.from + 1);
          }
        }),
      ],
    });
    const v = new EditorView({ state: st, parent: host.current! });
    view.current = v;
    return () => v.destroy();
    // a new editor state per file, like the IDE's editor tabs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileKey]);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: sizeC.current.reconfigure(fontExt(fontSize)) });
  }, [fontSize]);

  useEffect(() => {
    view.current?.dispatch({ effects: roC.current.reconfigure(EditorState.readOnly.of(!!readOnly)) });
  }, [readOnly]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const effects: StateEffect<any>[] = [setErrorLine.of(errorLine)];
    if (errorLine && errorLine <= v.state.doc.lines) {
      const pos = v.state.doc.line(errorLine).from;
      effects.push(EditorView.scrollIntoView(pos, { y: 'center' }));
    }
    v.dispatch({ effects });
  }, [errorLine, fileKey]);

  function format(v: EditorView) {
    const cur = v.state.doc.toString();
    const next = autoFormat(cur);
    if (next !== cur) v.dispatch({ changes: { from: 0, to: cur.length, insert: next } });
  }

  useImperativeHandle(ref, () => ({
    undo: () => view.current && undo(view.current),
    redo: () => view.current && redo(view.current),
    selectAll: () => view.current && selectAll(view.current),
    toggleComment: () => view.current && toggleComment(view.current),
    indent: (more) => view.current && (more ? indentMore(view.current) : indentLess(view.current)),
    find: () => view.current && openSearchPanel(view.current),
    format: () => view.current && format(view.current),
    focus: () => view.current?.focus(),
    copySelection: () => {
      const v = view.current;
      if (!v) return '';
      const s = v.state.selection.main;
      return v.state.sliceDoc(s.from, s.to);
    },
    cut: () => {
      const v = view.current;
      if (!v) return;
      const s = v.state.selection.main;
      v.dispatch({ changes: { from: s.from, to: s.to, insert: '' } });
    },
    paste: (text) => {
      const v = view.current;
      if (!v) return;
      v.dispatch(v.state.replaceSelection(text));
    },
    insertAtTop: (text) => {
      const v = view.current;
      if (!v) return;
      v.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: text.length } });
      v.focus();
    },
    gotoLine: (line, col = 1) => {
      const v = view.current;
      if (!v || line < 1 || line > v.state.doc.lines) return;
      const l = v.state.doc.line(line);
      const pos = Math.min(l.to, l.from + col - 1);
      v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
      v.focus();
    },
  }));

  return <div className="ino-editor" ref={host} data-testid="ino-editor" />;
});
