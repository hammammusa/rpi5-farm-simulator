// Side panels of the simulated Arduino IDE: Sketchbook, Boards Manager, Library Manager, Search.
import { useMemo, useState, useSyncExternalStore } from 'react';
import { UNO_LIBRARIES, LIBRARY_BY_NAME, type UnoLibrary } from '../../runtime/arduino/uno/libraries';
import { installedLibraries } from '../../runtime/arduino/uno/installed';
import { useIde } from '../../state/ide';
import { sketchbook, type SavedSketch } from './sketchbook';

export function useInstalled() {
  return useSyncExternalStore(installedLibraries.subscribe, installedLibraries.get);
}

const cmpVer = (a: string, b: string) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

/** Library Manager install, with the IDE's Output text and dependency question */
export async function installLibrary(name: string, version: string, withDeps: boolean) {
  const ide = useIde.getState();
  const lib = LIBRARY_BY_NAME.get(name)!;
  const inst = installedLibraries.get();
  const list: [string, string][] = [[name, version]];
  if (withDeps) for (const d of lib.depends ?? []) if (!inst[d]) list.unshift([d, LIBRARY_BY_NAME.get(d)!.versions[0]]);
  ide.setBottom('output', true);
  for (const [n, v] of list) {
    const prog = ide.notify({ kind: 'progress', text: `Installing library ${n}:${v}` });
    ide.appendOutput(`Downloading ${n}@${v}\n`);
    await new Promise((r) => setTimeout(r, 350));
    ide.appendOutput(`${n}@${v}\nInstalling ${n}@${v}\n`);
    await new Promise((r) => setTimeout(r, 200));
    installedLibraries.install(n, v);
    ide.appendOutput(`Installed ${n}@${v}\n`);
    ide.dismiss(prog);
    ide.notify({ kind: 'info', text: `Successfully installed library ${n}:${v}` }, 5000);
  }
}

export function requestInstall(name: string, version: string) {
  const lib = LIBRARY_BY_NAME.get(name)!;
  const missing = (lib.depends ?? []).filter((d) => !installedLibraries.get()[d]);
  if (missing.length) useIde.getState().set('dialog', { kind: 'deps', lib: name, version, missing });
  else void installLibrary(name, version, false);
}

function removeLibrary(name: string) {
  const ide = useIde.getState();
  const v = installedLibraries.get()[name];
  installedLibraries.remove(name);
  ide.setBottom('output', true);
  ide.appendOutput(`Uninstalling ${name}@${v}\nUninstalled ${name}@${v}\n`);
  ide.notify({ kind: 'info', text: `Successfully uninstalled library ${name}:${v}` }, 5000);
}

function LibraryCard({ lib, installed }: { lib: UnoLibrary; installed?: string }) {
  const [ver, setVer] = useState(lib.versions[0]);
  const [more, setMore] = useState(false);
  const updatable = installed && cmpVer(lib.versions[0], installed) > 0;
  return (
    <div className="ide-card" data-testid={`lib-${lib.name}`}>
      <div className="ide-card-head">
        <b>{lib.name}</b>
        <span className="by"> by {lib.author}</span>
      </div>
      {installed && <div className="ide-installed">{installed} installed</div>}
      <div className="ide-card-text">
        {lib.sentence} {more && lib.paragraph}
        {!more && lib.paragraph && (
          <button className="ide-link" onClick={() => setMore(true)}>
            More info
          </button>
        )}
      </div>
      {more && (
        <div className="ide-card-text small">
          <a href={lib.url} target="_blank" rel="noreferrer">
            {lib.url}
          </a>
          <div className="muted">Simulator: {lib.scope}</div>
        </div>
      )}
      <div className="ide-card-actions">
        {lib.kind === 'manager' || updatable || !installed ? (
          <>
            <select value={ver} onChange={(e) => setVer(e.target.value)} aria-label="version">
              {lib.versions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            {installed !== ver && (
              <button className="ide-btn primary" data-testid={`install-${lib.name}`} onClick={() => requestInstall(lib.name, ver)}>
                {installed ? (cmpVer(ver, installed) > 0 ? 'UPDATE' : 'INSTALL') : 'INSTALL'}
              </button>
            )}
            {installed && lib.kind === 'manager' && (
              <button className="ide-btn" data-testid={`remove-${lib.name}`} onClick={() => removeLibrary(lib.name)}>
                REMOVE
              </button>
            )}
          </>
        ) : (
          <span className="muted small">{lib.kind === 'platform' ? 'Bundled with Arduino AVR Boards 1.8.6' : 'Built-in library'}</span>
        )}
      </div>
    </div>
  );
}

export function LibraryManager() {
  const installed = useInstalled();
  const [q, setQ] = useState('');
  const [type, setType] = useState('All');
  const [topic, setTopic] = useState('All');
  const topics = useMemo(() => ['All', ...[...new Set(UNO_LIBRARIES.map((l) => l.category))].sort()], []);
  const list = UNO_LIBRARIES.filter((l) => l.kind !== 'platform')
    .filter((l) => !q || `${l.name} ${l.sentence} ${l.author}`.toLowerCase().includes(q.toLowerCase()))
    .filter((l) => type === 'All' || (type === 'Installed' ? !!installed[l.name] : type === 'Updatable' ? installed[l.name] && cmpVer(l.versions[0], installed[l.name]) > 0 : type === 'Arduino' ? l.author.startsWith('Arduino') : !l.author.startsWith('Arduino')))
    .filter((l) => topic === 'All' || l.category === topic);
  return (
    <div className="ide-panel" data-testid="library-manager">
      <div className="ide-panel-title">LIBRARY MANAGER</div>
      <input className="ide-search" placeholder="Filter your search..." value={q} onChange={(e) => setQ(e.target.value)} data-testid="lib-search" />
      <label className="ide-filter">
        Type:
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {['All', 'Updatable', 'Installed', 'Arduino', 'Contributed'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label className="ide-filter">
        Topic:
        <select value={topic} onChange={(e) => setTopic(e.target.value)}>
          {topics.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <div className="ide-cards">
        {list.map((l) => (
          <LibraryCard key={l.name} lib={l} installed={installed[l.name]} />
        ))}
        {!list.length && <div className="muted small ide-pad">No results.</div>}
        <div className="muted small ide-pad">The simulated index lists the libraries the simulator implements; each works on the virtual board once installed.</div>
      </div>
    </div>
  );
}

export function BoardsManager() {
  const [q, setQ] = useState('');
  const show = !q || 'arduino avr boards uno'.includes(q.toLowerCase());
  return (
    <div className="ide-panel" data-testid="boards-manager">
      <div className="ide-panel-title">BOARDS MANAGER</div>
      <input className="ide-search" placeholder="Filter your search..." value={q} onChange={(e) => setQ(e.target.value)} />
      <label className="ide-filter">
        Type:
        <select defaultValue="All">
          <option>All</option>
        </select>
      </label>
      <div className="ide-cards">
        {show && (
          <div className="ide-card">
            <div className="ide-card-head">
              <b>Arduino AVR Boards</b>
              <span className="by"> by Arduino</span>
            </div>
            <div className="ide-installed">1.8.6 installed</div>
            <div className="ide-card-text">
              Boards included in this package:
              <br />
              Arduino Uno, Arduino Nano, Arduino Mega or Mega 2560, Arduino Leonardo, Arduino Micro, Arduino Mini, …
            </div>
            <div className="ide-card-text small muted">In the simulator the Arduino Uno is the board that runs; the toolchain of this platform is replaced by the simulator’s build (see Help › About).</div>
            <div className="ide-card-actions">
              <select defaultValue="1.8.6" disabled>
                <option>1.8.6</option>
              </select>
              <button className="ide-btn" disabled title="The simulated Uno needs this platform">
                REMOVE
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function SketchbookPanel({ onOpen }: { onOpen(s: SavedSketch): void }) {
  const list = useSyncExternalStore(sketchbook.subscribe, sketchbook.list);
  return (
    <div className="ide-panel" data-testid="sketchbook">
      <div className="ide-panel-title">SKETCHBOOK</div>
      <div className="ide-cards">
        <div className="muted small ide-pad">Sketches saved in this browser (File › Save As…, and the sketch you had before opening an example or a new sketch).</div>
        {list.map((s) => (
          <div key={s.name + s.at} className="ide-sk-row">
            <span className="ide-sk-icon">📄</span>
            <button className="ide-link" onClick={() => onOpen(s)} title={`Open ${s.name}`}>
              {s.name}
            </button>
            <span className="muted small">{new Date(s.at).toLocaleDateString()}</span>
            <button className="ide-x" title="Delete from the sketchbook" onClick={() => sketchbook.remove(s.name)}>
              ×
            </button>
          </div>
        ))}
        {!list.length && <div className="muted small ide-pad">Your sketchbook is empty.</div>}
      </div>
    </div>
  );
}

export function SearchPanel({ files, onGo }: { files: { name: string; content: string }[]; onGo(file: string, line: number, col: number): void }) {
  const [q, setQ] = useState('');
  const [cs, setCs] = useState(false);
  const hits: { file: string; line: number; col: number; text: string }[] = [];
  if (q)
    for (const f of files)
      f.content.split('\n').forEach((l, i) => {
        const at = cs ? l.indexOf(q) : l.toLowerCase().indexOf(q.toLowerCase());
        if (at >= 0 && hits.length < 300) hits.push({ file: f.name, line: i + 1, col: at + 1, text: l.trim() });
      });
  return (
    <div className="ide-panel" data-testid="search-panel">
      <div className="ide-panel-title">SEARCH</div>
      <input className="ide-search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <label className="ide-filter">
        <input type="checkbox" checked={cs} onChange={(e) => setCs(e.target.checked)} /> Match Case
      </label>
      <div className="ide-cards">
        {q && <div className="muted small ide-pad">{hits.length} results</div>}
        {hits.map((h, i) => (
          <button key={i} className="ide-hit" onClick={() => onGo(h.file, h.line, h.col)}>
            <span className="muted">{h.file.split('/').pop()}:{h.line}</span> {h.text}
          </button>
        ))}
      </div>
    </div>
  );
}
