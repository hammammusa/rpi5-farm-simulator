// The Arduino workbench: a self-contained Arduino environment. It keeps its own Arduino
// projects (it opens the last one on entry and gives the previous project back to the other
// tabs when you leave), shows one clean canvas (or the 3D view) with the Uno, breadboard and
// parts, every component of the simulator in a parts panel, a properties card for the selected
// part (sensor values such as temperature and humidity are set there, also while running), and
// the "Code" panel — the simulated Arduino IDE. "Start Simulation" builds the sketch and uploads
// it to the Uno; "Stop Simulation" unplugs it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../state/store';
import { useIde } from '../../state/ide';
import { ideReset, ideRunning, ideUpload, saveNow, sim, stopController, useSimVersion } from '../../state/engine';
import { deleteProject, isArduinoDoc, listProjects, loadProject, type ProjectMeta } from '../../state/persist';
import { newProject } from '../../engine/project';
import { PARTS, getPart, hasPart, withDefaults, type LibraryGroup, type PartManifest } from '../../engine/parts';
import type { PropDef } from '../../engine/types';
import { snap } from '../../engine/geometry';
import { useT } from '../../i18n';
import { PartBody } from '../parts/PartView';
import { PropInput } from '../Inspector';
import { Workspace, workspaceCenter } from '../Workspace';
import { IdePanel } from './ArduinoIde';
import { Bench3D } from './Bench3D';
import './ide.css';

const OTHER_CONTROLLERS = new Set(['rpi5', 'esp32_devkitc', 'wb74']);
/** order of the drawers in the parts panel; every part of the simulator is listed */
const GROUP_ORDER: LibraryGroup[] = [
  'Boards',
  'Breadboard & wiring',
  'Passive components',
  'LEDs & indicators',
  'Inputs & switches',
  'Semiconductors',
  'Environmental sensors',
  'Agriculture & water sensors',
  'Displays',
  'Motors & drivers',
  'Actuators & relays',
  'Power',
  'ADC & I/O expanders',
  'Logic & memory ICs',
  'Communication',
  'Smart Farming Components',
];
/** the starter-kit parts come first in their drawer */
const KIT = ['arduino_uno', 'breadboard', 'resistor', 'led', 'rgb_led', 'button', 'potentiometer', 'buzzer', 'dht22', 'ds18b20', 'hcsr04', 'bh1750', 'ldr_module', 'servo', 'lcd1602_i2c'];

function labParts(): PartManifest[] {
  return PARTS.filter((m) => !OTHER_CONTROLLERS.has(m.type));
}

function partLabel(m: PartManifest) {
  return m.short && m.short.length > 3 ? m.short : m.name.replace(/\s*\(.*\)$/, '');
}

function Thumb({ type }: { type: string }) {
  const m = getPart(type);
  const pad = type === 'breadboard' ? 4 : 8;
  const comp = useMemo(() => ({ id: `thumb-${type}`, type, x: 0, y: 0, rotation: 0 as const, props: {} }), [type]);
  const props = useMemo(() => withDefaults(m, {}), [m]);
  return (
    <svg viewBox={`${-pad} ${-pad} ${m.w + 2 * pad} ${m.h + 2 * pad}`} className="lab-thumb" aria-hidden>
      <PartBody comp={comp} m={m} props={props} v={undefined} dev={null} running={false} />
    </svg>
  );
}

function PartsPanel() {
  const t = useT();
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const all = useMemo(labParts, []);
  const add = (type: string) => {
    const m = getPart(type);
    const c = workspaceCenter();
    useApp.getState().addComponent(type, snap(c.x - m.w / 2), snap(c.y - m.h / 2));
  };
  const ql = q.trim().toLowerCase();
  const match = (m: PartManifest) => !ql || m.name.toLowerCase().includes(ql) || m.type.includes(ql) || (m.short ?? '').toLowerCase().includes(ql) || (m.model ?? '').toLowerCase().includes(ql) || t(m.group ?? '').toLowerCase().includes(ql);
  return (
    <aside className="lab-parts" data-testid="lab-parts" aria-label={t('Components')}>
      <div className="lab-parts-head">
        <b>
          {t('Components')} <span className="lab-count">{all.length}</span>
        </b>
        <input className="lab-search" placeholder={t('Search')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="lab-search" />
      </div>
      <div className="lab-parts-list">
        {GROUP_ORDER.map((g) => {
          const shown = all
            .filter((m) => (m.group ?? 'Boards') === g && match(m))
            .sort((a, b) => {
              const ka = KIT.indexOf(a.type), kb = KIT.indexOf(b.type);
              return (ka < 0 ? 99 : ka) - (kb < 0 ? 99 : kb);
            });
          if (!shown.length) return null;
          const isClosed = !ql && closed[g];
          return (
            <section key={g} data-group={g}>
              <h4 onClick={() => setClosed((s) => ({ ...s, [g]: !s[g] }))} role="button" aria-expanded={!isClosed}>
                <span>{isClosed ? '▸' : '▾'}</span> {t(g)} <span className="lab-count">{shown.length}</span>
              </h4>
              {!isClosed && (
                <div className="lab-grid">
                  {shown.map((m) => (
                    <button
                      key={m.type}
                      className="lab-tile"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-part', m.type);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => add(m.type)}
                      title={`${m.name}\n${m.description}${m.fidelity === 'visual' ? `\n\n${t('Drawing only: not driven by the simulation.')}` : ''}`}
                      data-testid={`lab-part-${m.type}`}
                    >
                      <Thumb type={m.type} />
                      <span>{partLabel(m)}</span>
                      {m.fidelity === 'visual' && <i className="lab-tag">{t('visual')}</i>}
                    </button>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className="lab-parts-foot">{t('Drag a part onto the canvas, or click it. Click a pin, then another pin, to connect a wire.')}</div>
    </aside>
  );
}

/** properties of the selected part: sensor values (live), settings, and the controls a hand would use */
function PartCard({ id, running }: { id: string; running: boolean }) {
  useSimVersion();
  const t = useT();
  const doc = useApp((s) => s.doc);
  const c = doc.components.find((x) => x.id === id);
  if (!c || !hasPart(c.type)) return null;
  const m = getPart(c.type);
  const props = withDefaults(m, c.props);
  const st = useApp.getState();
  const visible = (d: PropDef) => !d.visible || d.visible(props);
  const live = m.props.filter((d) => d.group === 'sensor' && d.key !== 'source' && visible(d));
  const settings = m.props.filter((d) => (!d.group || d.group === 'config') && visible(d));
  const set = (d: PropDef, val: any, history = true) => {
    // a value typed by hand replaces the Smart Farm model as the source of the reading
    if (d.group === 'sensor' && props.source === 'farm') st.setProp(c.id, 'source', 'manual', false);
    st.setProp(c.id, d.key, val, history);
  };
  const v = sim.vis.get(c.id) ?? {};
  return (
    <div className="lab-card" data-testid="lab-card" onPointerDown={(e) => e.stopPropagation()}>
      <div className="lab-card-head">
        <svg viewBox={`-6 -6 ${m.w + 12} ${m.h + 12}`} className="lab-card-img" aria-hidden>
          <PartBody comp={c} m={m} props={props} v={v} dev={null} running={running} />
        </svg>
        <div>
          <b>{m.name}</b>
          <div className="muted small">{c.label || c.id}</div>
        </div>
        <button className="lab-x" onClick={() => st.select([])} aria-label={t('Close')} title={t('Close')}>
          ×
        </button>
      </div>
      {c.type === 'button' && (
        <button
          className="lab-btn lab-press"
          disabled={!running}
          title={running ? '' : t('Start the simulation to press the button.')}
          onPointerDown={() => sim.pressButton(c.id, true)}
          onPointerUp={() => sim.pressButton(c.id, false)}
          onPointerLeave={() => sim.pressButton(c.id, false)}
          data-testid="lab-press"
        >
          {t('Hold to press')}
        </button>
      )}
      {live.length > 0 && (
        <div className="lab-card-sec">
          <h5>{t('Sensor values')}</h5>
          {live.map((d) => (
            <label key={d.key} className="lab-field" data-testid={`lab-prop-${d.key}`}>
              <span>{t(d.label)}</span>
              <PropInput def={d} value={props[d.key]} onChange={(val, h) => set(d, val, h ?? true)} />
            </label>
          ))}
          {props.source === 'farm' && <p className="muted small">{t('Now following the Smart Farm model. Move a slider to set the value by hand.')}</p>}
        </div>
      )}
      {settings.length > 0 && (
        <div className="lab-card-sec">
          <h5>{t('Settings')}</h5>
          {settings.map((d) => (
            <label key={d.key} className="lab-field" data-testid={`lab-prop-${d.key}`}>
              <span>{t(d.label)}</span>
              <PropInput def={d} value={props[d.key]} onChange={(val, h) => set(d, val, h ?? true)} />
            </label>
          ))}
        </div>
      )}
      {!live.length && !settings.length && c.type !== 'button' && <p className="muted small">{t('This part has no settings.')}</p>}
      <div className="lab-card-actions">
        <button className="lab-btn" onClick={() => st.rotateSelected()} data-testid="lab-card-rotate">
          ⟳ {t('Rotate')}
        </button>
        <button className="lab-btn" onClick={() => st.deleteSelected()} data-testid="lab-card-delete">
          🗑 {t('Delete')}
        </button>
      </div>
    </div>
  );
}

async function newArduinoCircuit(name: string) {
  await saveNow();
  const d = newProject(name);
  d.components = [];
  useApp.getState().loadProject(d);
  const st = useApp.getState();
  const uno = st.addComponent('arduino_uno', 0, 0);
  st.addComponent('breadboard', 340, 0);
  useApp.setState({ dirty: true, selection: [] });
  useIde.getState().setBoard(uno);
  localStorage.setItem('lab.current', d.id);
  await saveNow();
}

async function stopUnos() {
  for (const c of useApp.getState().doc.components) if (c.type === 'arduino_uno' && ideRunning(c.id)) await stopController(c.id);
}

async function openArduinoProject(id: string) {
  await stopUnos();
  await saveNow();
  const d = await loadProject(id);
  if (!d) return;
  useApp.getState().loadProject(d);
  localStorage.setItem('lab.current', d.id);
}

function ProjectMenu({ onClose }: { onClose(): void }) {
  const t = useT();
  const doc = useApp((s) => s.doc);
  const [list, setList] = useState<ProjectMeta[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void saveNow().then(() => listProjects()).then((l) => setList(l.filter((p) => p.arduino)));
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, []);
  return (
    <div className="lab-menu" ref={ref} data-testid="lab-projects">
      <button className="lab-menu-item strong" onClick={() => (onClose(), void newArduinoCircuit(t('Arduino circuit')))} data-testid="lab-new">
        ＋ {t('New Arduino circuit')}
      </button>
      <div className="lab-menu-sep">{t('My Arduino projects')}</div>
      {list === null && <div className="lab-menu-item muted">…</div>}
      {list?.map((p) => (
        <button key={p.id} className={`lab-menu-item ${p.id === doc.id ? 'on' : ''}`} onClick={() => (onClose(), void openArduinoProject(p.id))} data-testid={`lab-project-${p.id}`}>
          <span>{p.name}</span>
          <small>{new Date(p.updatedAt).toLocaleDateString()}</small>
        </button>
      ))}
      <div className="lab-menu-sep" />
      <button
        className="lab-menu-item danger"
        disabled={(list?.length ?? 0) < 2}
        title={(list?.length ?? 0) < 2 ? t('Keep at least one Arduino project.') : ''}
        onClick={async () => {
          if (!confirm(t('Delete the project "{name}"?', { name: doc.name }))) return;
          onClose();
          const gone = doc.id;
          const next = list!.find((p) => p.id !== gone)!;
          await openArduinoProject(next.id);
          await deleteProject(gone);
        }}
        data-testid="lab-delete-project"
      >
        {t('Delete this project')}
      </button>
    </div>
  );
}

export default function ArduinoLab() {
  useSimVersion();
  const t = useT();
  const doc = useApp((s) => s.doc);
  const selection = useApp((s) => s.selection);
  const ide = useIde();
  const unos = doc.components.filter((c) => c.type === 'arduino_uno');
  const uno = unos.find((b) => b.id === ide.board) ?? unos[0] ?? null;
  const [ready, setReady] = useState(() => isArduinoDoc(useApp.getState().doc));
  const [stage, setStage] = useState<'circuit' | '3d'>(() => (localStorage.getItem('lab.stage') === '3d' ? '3d' : 'circuit'));
  const [code, setCode] = useState(() => localStorage.getItem('lab.code') === '1');
  const [codeW, setCodeW] = useState(() => Number(localStorage.getItem('lab.codeW')) || 0.46);
  const [menu, setMenu] = useState(false);
  const running = uno ? ideRunning(uno.id) : false;
  const busy = ide.busy;

  // the workbench works on its own Arduino project; the project the other tabs had open is
  // given back to them when the workbench is left
  useEffect(() => {
    let alive = true;
    let previous: string | null = null;
    (async () => {
      const cur = useApp.getState().doc;
      if (isArduinoDoc(cur)) {
        localStorage.setItem('lab.current', cur.id);
      } else {
        previous = cur.id;
        await saveNow();
        const id = localStorage.getItem('lab.current');
        const d = id ? await loadProject(id) : null;
        if (!alive) return;
        if (d && isArduinoDoc(d)) useApp.getState().loadProject(d);
        else await newArduinoCircuit(t('Arduino circuit'));
      }
      if (alive) setReady(true);
    })();
    return () => {
      alive = false;
      const prev = previous;
      if (!prev) return;
      void (async () => {
        await stopUnos();
        await saveNow();
        const d = await loadProject(prev);
        if (d && isArduinoDoc(useApp.getState().doc)) {
          useApp.getState().loadProject(d);
          await saveNow();
        }
      })();
    };
  }, []);

  useEffect(() => {
    if (ready && isArduinoDoc(doc)) localStorage.setItem('lab.current', doc.id);
  }, [doc.id, ready]);
  useEffect(() => localStorage.setItem('lab.code', code ? '1' : '0'), [code]);
  useEffect(() => localStorage.setItem('lab.stage', stage), [stage]);
  useEffect(() => {
    if (uno && ide.board !== uno.id) ide.setBoard(uno.id);
  }, [uno?.id]);

  const startStop = () => {
    if (!uno) return;
    if (running) void stopController(uno.id);
    else void ideUpload(uno.id);
  };

  const dragCode = (e: React.PointerEvent) => {
    e.preventDefault();
    const host = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const f = Math.max(0.3, Math.min(0.75, (host.right - ev.clientX) / host.width));
      setCodeW(f);
      localStorage.setItem('lab.codeW', String(f));
    };
    const up = () => (window.removeEventListener('pointermove', move), window.removeEventListener('pointerup', up));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const selected = selection.length === 1 ? selection[0] : null;

  return (
    <div className="lab-root" dir="ltr" data-testid="arduino-lab">
      <div className="lab-top">
        <span className="lab-logo" aria-hidden>
          <svg viewBox="0 0 24 24" width="22" height="22">
            <circle cx="12" cy="12" r="11" fill="#00979d" />
            <path d="M5.5 12a3 3 0 106 0 3 3 0 10-6 0M12.5 12a3 3 0 106 0 3 3 0 10-6 0" fill="none" stroke="#fff" strokeWidth="1.6" />
            <path d="M7 12h3M14 12h3M15.5 10.5v3" stroke="#fff" strokeWidth="1.4" />
          </svg>
        </span>
        <input className="lab-name" value={doc.name} onChange={(e) => useApp.getState().setDoc({ ...useApp.getState().doc, name: e.target.value }, { history: false })} aria-label={t('Project name')} data-testid="lab-name" />
        <div className="lab-menu-host">
          <button className={`lab-link ${menu ? 'on' : ''}`} onClick={() => setMenu(!menu)} data-testid="lab-projects-btn" aria-expanded={menu}>
            {t('Projects')} ▾
          </button>
          {menu && <ProjectMenu onClose={() => setMenu(false)} />}
        </div>
        <span className="grow" />
        <div className="lab-seg" role="tablist">
          <button className={stage === 'circuit' ? 'on' : ''} onClick={() => setStage('circuit')} data-testid="lab-view-circuit" role="tab" aria-selected={stage === 'circuit'}>
            {t('Circuit')}
          </button>
          <button className={stage === '3d' ? 'on' : ''} onClick={() => setStage('3d')} data-testid="lab-view-3d" role="tab" aria-selected={stage === '3d'}>
            3D
          </button>
        </div>
        <button className={`lab-btn ${code ? 'on' : ''}`} onClick={() => setCode(!code)} data-testid="lab-code" aria-pressed={code}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
            <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {t('Code')}
        </button>
        <button className={`lab-btn lab-sim ${running ? 'stop' : ''}`} onClick={startStop} disabled={!!busy || !uno} data-testid="lab-sim">
          {busy ? (busy === 'upload' ? t('Uploading…') : t('Compiling…')) : running ? `■ ${t('Stop Simulation')}` : `▶ ${t('Start Simulation')}`}
        </button>
      </div>
      <div className="lab-body">
        <div className="lab-stage">
          {!ready ? <div className="loading">{t('Loading…')}</div> : stage === 'circuit' ? <Workspace variant="lab" /> : <Bench3D onReset={(id) => void ideReset(id)} />}
          {running && <div className="lab-running">{t('Simulation running')}</div>}
          {ready && selected && <PartCard key={selected} id={selected} running={running} />}
        </div>
        {code ? (
          <>
            <div className="lab-split" onPointerDown={dragCode} />
            <div className="lab-code" style={{ width: `${codeW * 100}%` }}>
              <IdePanel onShowCircuit={() => setStage('circuit')} />
            </div>
          </>
        ) : (
          <PartsPanel />
        )}
      </div>
    </div>
  );
}
