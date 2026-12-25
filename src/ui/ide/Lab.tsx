// The Arduino workbench: one clean canvas (or its 3D view) with the Uno, breadboard and parts,
// a parts panel on the right, and the "Code" panel — the simulated Arduino IDE — that takes the
// place of the parts panel when it is open. "Start Simulation" builds the sketch and uploads it
// to the Uno; "Stop Simulation" unplugs it.
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../state/store';
import { useIde } from '../../state/ide';
import { connectNewUno, ideReset, ideRunning, ideUpload, saveNow, stopController, useSimVersion } from '../../state/engine';
import { newProject } from '../../engine/project';
import { getPart, hasPart } from '../../engine/parts';
import { snap } from '../../engine/geometry';
import { useT } from '../../i18n';
import { PartBody } from '../parts/PartView';
import { Workspace, workspaceCenter } from '../Workspace';
import { IdePanel } from './ArduinoIde';
import { Bench3D } from './Bench3D';
import './ide.css';

/** the parts panel: what an Arduino starter kit contains, grouped like a parts drawer */
const DRAWERS: [string, string[]][] = [
  ['Basic', ['breadboard', 'resistor', 'led', 'rgb_led', 'button', 'potentiometer', 'buzzer', 'capacitor', 'diode']],
  ['Sensors', ['dht22', 'ds18b20', 'bh1750', 'hcsr04', 'ldr_module', 'soil_moisture', 'pir_sensor']],
  ['Output', ['servo', 'lcd1602_i2c', 'ws2812_strip', 'relay_module']],
  ['Boards', ['arduino_uno']],
];
const OTHER_CONTROLLERS = new Set(['rpi5', 'esp32_devkitc', 'wb74']);

function Thumb({ type }: { type: string }) {
  const m = getPart(type);
  const pad = type === 'breadboard' ? 4 : 8;
  const comp = useMemo(() => ({ id: `thumb-${type}`, type, x: 0, y: 0, rotation: 0 as const, props: {} }), [type]);
  const props = useMemo(() => Object.fromEntries(m.props.map((p) => [p.key, p.default])), [m]);
  return (
    <svg viewBox={`${-pad} ${-pad} ${m.w + 2 * pad} ${m.h + 2 * pad}`} className="lab-thumb" aria-hidden>
      <PartBody comp={comp} m={m} props={props} v={undefined} dev={null} running={false} />
    </svg>
  );
}

function PartsPanel() {
  const t = useT();
  const [q, setQ] = useState('');
  const add = (type: string) => {
    const m = getPart(type);
    const c = workspaceCenter();
    useApp.getState().addComponent(type, snap(c.x - m.w / 2), snap(c.y - m.h / 2));
  };
  const ql = q.trim().toLowerCase();
  return (
    <aside className="lab-parts" data-testid="lab-parts" aria-label={t('Components')}>
      <div className="lab-parts-head">
        <b>{t('Components')}</b>
        <input className="lab-search" placeholder={t('Search')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="lab-search" />
      </div>
      <div className="lab-parts-list">
        {DRAWERS.map(([drawer, types]) => {
          const shown = types.filter((ty) => hasPart(ty)).filter((ty) => !ql || getPart(ty).name.toLowerCase().includes(ql) || ty.includes(ql));
          if (!shown.length) return null;
          return (
            <section key={drawer}>
              <h4>{t(drawer)}</h4>
              <div className="lab-grid">
                {shown.map((ty) => {
                  const m = getPart(ty);
                  return (
                    <button
                      key={ty}
                      className="lab-tile"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-part', ty);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => add(ty)}
                      title={`${m.name}\n${m.description}`}
                      data-testid={`lab-part-${ty}`}
                    >
                      <Thumb type={ty} />
                      <span>{m.short && m.short.length > 3 ? m.short : m.name.replace(/\s*\(.*\)$/, '')}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <div className="lab-parts-foot">{t('Drag a part onto the canvas, or click it. Click a pin, then another pin, to connect a wire.')}</div>
    </aside>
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
  await saveNow();
}

export default function ArduinoLab() {
  useSimVersion();
  const t = useT();
  const doc = useApp((s) => s.doc);
  const ide = useIde();
  const unos = doc.components.filter((c) => c.type === 'arduino_uno');
  const uno = unos.find((b) => b.id === ide.board) ?? unos[0] ?? null;
  const mixed = doc.components.some((c) => OTHER_CONTROLLERS.has(c.type));
  const [stage, setStage] = useState<'circuit' | '3d'>('circuit');
  const [code, setCode] = useState(() => localStorage.getItem('lab.code') === '1');
  const [codeW, setCodeW] = useState(() => Number(localStorage.getItem('lab.codeW')) || 0.46);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const running = uno ? ideRunning(uno.id) : false;
  const busy = ide.busy;

  useEffect(() => localStorage.setItem('lab.code', code ? '1' : '0'), [code]);
  useEffect(() => {
    if (uno && ide.board !== uno.id) ide.setBoard(uno.id);
  }, [uno?.id]);

  const startStop = () => {
    if (!uno) return void connectNewUno();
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

  const showWelcome = (!uno || mixed) && dismissed !== doc.id;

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
        <button className="lab-link" onClick={() => void newArduinoCircuit(t('Arduino circuit'))} data-testid="lab-new">
          ＋ {t('New Arduino circuit')}
        </button>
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
        <button className={`lab-btn lab-sim ${running ? 'stop' : ''}`} onClick={startStop} disabled={!!busy} data-testid="lab-sim">
          {busy ? (busy === 'upload' ? t('Uploading…') : t('Compiling…')) : running ? `■ ${t('Stop Simulation')}` : `▶ ${t('Start Simulation')}`}
        </button>
      </div>
      <div className="lab-body">
        <div className="lab-stage">
          {stage === 'circuit' ? <Workspace variant="lab" /> : <Bench3D onReset={(id) => void ideReset(id)} />}
          {running && <div className="lab-running">{t('Simulation running')}</div>}
          {showWelcome && (
            <div className="lab-welcome" data-testid="lab-welcome">
              <div className="lab-welcome-card">
                <h3>{t('Arduino workbench')}</h3>
                <p>
                  {mixed
                    ? t('This project also contains other controllers (Raspberry Pi, ESP32, Wiren Board). Start a clean Arduino circuit, or keep working in this project.')
                    : t('Start a clean Arduino circuit: an Arduino Uno and a breadboard on an empty workbench.')}
                </p>
                <div className="lab-welcome-actions">
                  <button className="lab-btn lab-sim" onClick={() => void newArduinoCircuit(t('Arduino circuit'))} data-testid="lab-welcome-new">
                    {t('New Arduino circuit')}
                  </button>
                  <button className="lab-btn" onClick={() => (uno ? undefined : connectNewUno(), setDismissed(doc.id))} data-testid="lab-welcome-keep">
                    {uno ? t('Keep this project') : t('Add an Arduino Uno to this project')}
                  </button>
                </div>
              </div>
            </div>
          )}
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
