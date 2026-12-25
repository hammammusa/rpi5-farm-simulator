// Serial Monitor (bottom panel tab) and Serial Plotter (separate window) of the simulated IDE.
import { useEffect, useRef, useState } from 'react';
import { BAUD_RATES, serialListeners, useIde, withLineEnding, type LineEnding } from '../../state/ide';

const ENDINGS: [LineEnding, string][] = [
  ['none', 'No Line Ending'],
  ['nl', 'New Line'],
  ['cr', 'Carriage Return'],
  ['nlcr', 'Both NL & CR'],
];

export function SerialMonitor({ connected, port, onSend }: { connected: boolean; port: string; onSend(text: string): void }) {
  const ide = useIde();
  const [msg, setMsg] = useState('');
  const out = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (ide.autoscroll && out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [ide.monitor, ide.autoscroll]);
  const send = () => {
    if (!connected) return;
    onSend(withLineEnding(msg, ide.lineEnding));
    setMsg('');
  };
  return (
    <div className="ide-monitor" data-testid="serial-monitor">
      <div className="ide-monitor-bar">
        <input
          className="ide-monitor-input"
          data-testid="monitor-input"
          placeholder={connected ? `Message (Enter to send message to 'Arduino Uno' on '${port}')` : 'Not connected. Select a board and a port to connect automatically.'}
          value={msg}
          disabled={!connected}
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <button className={`ide-icon-btn ${ide.autoscroll ? 'on' : ''}`} title="Toggle Autoscroll" onClick={() => ide.set('autoscroll', !ide.autoscroll)}>
          ⇩
        </button>
        <button className={`ide-icon-btn ${ide.timestamps ? 'on' : ''}`} title="Toggle Timestamp" onClick={() => ide.set('timestamps', !ide.timestamps)}>
          🕒
        </button>
        <select value={ide.lineEnding} onChange={(e) => ide.set('lineEnding', e.target.value as LineEnding)} data-testid="monitor-ending" aria-label="line ending">
          {ENDINGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={ide.monitorBaud} onChange={(e) => ide.set('monitorBaud', Number(e.target.value))} data-testid="monitor-baud" aria-label="baud rate">
          {BAUD_RATES.map((b) => (
            <option key={b} value={b}>
              {b} baud
            </option>
          ))}
        </select>
        <button className="ide-icon-btn" title="Clear Output" onClick={() => ide.clearMonitor()} data-testid="monitor-clear">
          ⌫
        </button>
      </div>
      <pre className="ide-monitor-out" ref={out} data-testid="monitor-out">
        {ide.monitor}
      </pre>
    </div>
  );
}

const PLOT_COLORS = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9', '#f0e442', '#000000'];
const POINTS = 50;

/**
 * Serial Plotter (IDE 2.x): each line of numbers is one sample; values are separated by spaces,
 * commas or tabs and may be labelled "name:value". The last 50 samples are drawn.
 */
export function SerialPlotter({ connected, port, onSend, onClose }: { connected: boolean; port: string; onSend(t: string): void; onClose(): void }) {
  const ide = useIde();
  const canvas = useRef<HTMLCanvasElement>(null);
  const data = useRef<{ labels: string[]; series: number[][] }>({ labels: [], series: [] });
  const partial = useRef('');
  const [running, setRunning] = useState(true);
  const [interp, setInterp] = useState(false);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [, force] = useState(0);
  const [msg, setMsg] = useState('');
  const runRef = useRef(running);
  runRef.current = running;

  useEffect(() => {
    const l = (text: string) => {
      if (!runRef.current) return;
      const chunk = partial.current + text;
      const lines = chunk.split(/\r?\n/);
      partial.current = lines.pop() ?? '';
      for (const line of lines) {
        const fields = line.split(/[\s,]+/).filter(Boolean);
        const vals: { label: string; v: number }[] = [];
        fields.forEach((f, i) => {
          const m = /^(?:([^:]+):)?(-?\d+(?:\.\d+)?(?:e[-+]?\d+)?)$/i.exec(f);
          if (m) vals.push({ label: m[1] ?? `value ${i + 1}`, v: Number(m[2]) });
        });
        if (!vals.length) continue;
        const d = data.current;
        vals.forEach(({ label, v }, i) => {
          let k = d.labels.indexOf(label);
          if (k < 0) {
            if (d.labels.length >= 8) return;
            k = d.labels.push(label) - 1;
            d.series.push([]);
          }
          d.series[k].push(v);
          if (d.series[k].length > POINTS) d.series[k].shift();
          void i;
        });
      }
      force((x) => x + 1);
    };
    serialListeners.add(l);
    return () => void serialListeners.delete(l);
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    const W = c.width;
    const H = c.height;
    g.clearRect(0, 0, W, H);
    const d = data.current;
    const vis = d.series.filter((_, i) => !hidden[d.labels[i]]);
    const all = vis.flat();
    let lo = all.length ? Math.min(...all) : 0;
    let hi = all.length ? Math.max(...all) : 1;
    if (hi === lo) (hi += 1), (lo -= 1);
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    const L = 56;
    const y = (v: number) => H - 24 - ((v - lo) / (hi - lo)) * (H - 40);
    const x = (i: number) => L + (i / (POINTS - 1)) * (W - L - 12);
    g.font = '11px "Open Sans", Arial, sans-serif';
    g.fillStyle = '#4e5b61';
    g.strokeStyle = '#e1e6e6';
    g.lineWidth = 1;
    for (let k = 0; k <= 6; k++) {
      const v = lo + ((hi - lo) * k) / 6;
      const yy = y(v);
      g.beginPath();
      g.moveTo(L, yy);
      g.lineTo(W - 12, yy);
      g.stroke();
      g.fillText(Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(Math.abs(hi - lo) < 10 ? 2 : 0), 4, yy + 4);
    }
    for (let k = 0; k < POINTS; k += 10) g.fillText(String(k), x(k) - 4, H - 6);
    d.series.forEach((s, i) => {
      if (hidden[d.labels[i]] || !s.length) return;
      g.strokeStyle = PLOT_COLORS[i % PLOT_COLORS.length];
      g.lineWidth = 2;
      g.beginPath();
      const off = POINTS - s.length;
      s.forEach((v, j) => {
        const px = x(off + j);
        const py = y(v);
        if (j === 0) g.moveTo(px, py);
        else if (interp) {
          const ppx = x(off + j - 1);
          const ppy = y(s[j - 1]);
          g.quadraticCurveTo(ppx, ppy, (ppx + px) / 2, (ppy + py) / 2);
        } else g.lineTo(px, py);
      });
      g.stroke();
    });
  });

  const d = data.current;
  return (
    <div className="ide-plotter" data-testid="serial-plotter" role="dialog" aria-label="Serial Plotter">
      <div className="ide-plotter-title">
        <span>Serial Plotter</span>
        <button className="ide-x" onClick={onClose} title="Close">
          ×
        </button>
      </div>
      <div className="ide-plotter-bar">
        {d.labels.map((l, i) => (
          <label key={l} className="ide-plot-legend">
            <input type="checkbox" checked={!hidden[l]} onChange={() => setHidden({ ...hidden, [l]: !hidden[l] })} />
            <i style={{ background: PLOT_COLORS[i % PLOT_COLORS.length] }} />
            {l}
          </label>
        ))}
        <span className="grow" />
        <button className="ide-btn" onClick={() => setRunning(!running)} data-testid="plotter-stop">
          {running ? 'STOP' : 'START'}
        </button>
        <button className="ide-icon-btn" title="Clear" onClick={() => ((data.current = { labels: [], series: [] }), force((x) => x + 1))}>
          ⌫
        </button>
        <label className="ide-filter">
          <input type="checkbox" checked={interp} onChange={(e) => setInterp(e.target.checked)} /> Interpolate
        </label>
      </div>
      <canvas ref={canvas} width={760} height={330} className="ide-plot-canvas" />
      <div className="ide-monitor-bar">
        <input className="ide-monitor-input" placeholder={connected ? `Type Message (Enter to send message to 'Arduino Uno' on '${port}')` : 'Not connected'} value={msg} disabled={!connected} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (onSend(withLineEnding(msg, ide.lineEnding)), setMsg(''))} />
        <select value={ide.lineEnding} onChange={(e) => ide.set('lineEnding', e.target.value as LineEnding)}>
          {ENDINGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select value={ide.monitorBaud} onChange={(e) => ide.set('monitorBaud', Number(e.target.value))}>
          {BAUD_RATES.map((b) => (
            <option key={b} value={b}>
              {b} baud
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
