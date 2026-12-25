// The whole Arduino circuit in 3D (CSS 3D transforms, no WebGL): the Uno model, the breadboard
// and every part — each one extruded from its realistic top-view drawing to its real height —
// and the jumper wires, which leave each pin vertically and run at "arch" height between pins,
// with their shadows on the desk. Live: LEDs light, servos turn, displays show text.
// Drag to orbit, wheel to zoom, double-click to reset; the Uno's RESET button can be clicked.
import { Fragment, memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { getPart, hasPart, pinsOf, withDefaults } from '../../engine/parts';
import { snap } from '../../engine/geometry';
import type { ComponentInstance } from '../../engine/types';
import { compBounds, useApp } from '../../state/store';
import { sim, useSimVersion } from '../../state/engine';
import { PartBody } from '../parts/PartView';
import { DEVICE_TYPES, wirePaths } from '../Workspace';
import { Box, S, UnoModel3D } from './UnoBoard3D';

/** real heights (board units of 0.254 mm) */
const HEIGHT: Record<string, number> = {
  breadboard: 36,
  led: 34,
  rgb_led: 34,
  resistor: 9,
  button: 20,
  potentiometer: 30,
  buzzer: 36,
  servo: 60,
  sg90: 60,
  mg996r: 70,
  dht22: 30,
  dht11: 30,
  am2302: 30,
  ds18b20: 18,
  bh1750: 10,
  hcsr04: 48,
  lcd1602_i2c: 40,
  lcd2004_i2c: 40,
  oled_ssd1306: 12,
  ws2812_strip: 10,
  capacitor: 26,
  diode: 9,
  ldr_module: 12,
  soil_moisture: 8,
  relay_module: 60,
  power_supply: 40,
};
const UNO_HEADER_TOP = 33;
/** parts whose drawing is a front view: they stand upright on their legs (value: body thickness) */
const UPRIGHT: Record<string, number> = { dht22: 30, dht11: 26, am2302: 30, led: 16, rgb_led: 16, hcsr04: 14 };
const ARCH = 26;

const DEFAULT_VIEW = { rx: 50, rz: -12, zoom: 1 };

interface Placed {
  c: ComponentInstance;
  x0: number;
  y0: number;
  base: number;
  h: number;
}

/** one part: its drawing stacked in layers from `base` up to `base + h` (darker towards the desk) */
const Part3D = memo(function Part3D({ p, ox, oy, ver }: { p: Placed; ox: number; oy: number; ver: number }) {
  const { c, base, h } = p;
  const m = getPart(c.type);
  const props = withDefaults(m, c.props);
  const pv = { x: snap(m.w / 2), y: snap(m.h / 2) };
  const pad = 40;
  const holes = c.type === 'breadboard' ? pinsOf(m, props).filter((q) => q.kind === 'hole') : [];
  const block = c.type === 'breadboard';
  const layers = block ? 1 : Math.max(2, Math.min(9, Math.round(h / 5)));
  const v = sim.vis.get(c.id);
  const dev = DEVICE_TYPES.has(c.type) ? sim.device(c.id) : null;
  const svg = (k: number) => (
    <svg
      key={k}
      width={(m.w + 2 * pad) * S}
      height={(m.h + 2 * pad) * S}
      viewBox={`${-pad} ${-pad} ${m.w + 2 * pad} ${m.h + 2 * pad}`}
      style={{
        position: 'absolute',
        left: -pad * S,
        top: -pad * S,
        overflow: 'visible',
        transform: `translateZ(${(base + (layers === 1 ? h : (h * k) / (layers - 1))) * S}px)`,
        filter: k === layers - 1 ? undefined : `brightness(${0.42 + (0.35 * k) / layers})`,
        pointerEvents: 'none',
      }}
    >
      <PartBody comp={c} m={m} props={props} v={v} dev={dev} running={false} ver={ver} />
      {k === layers - 1 && holes.map((q) => <rect key={q.id} x={q.x - 2.2} y={q.y - 2.2} width={4.4} height={4.4} rx={0.6} fill="#2b2b2b" />)}
    </svg>
  );
  const thick = UPRIGHT[c.type];
  if (thick) {
    // the card stands on the line of its pins; the face looks at the front edge of the desk
    const pinY = Math.max(...pinsOf(m, props).map((q) => q.y));
    const n = 6;
    return (
      <div
        className="bench-part upright"
        data-part={c.id}
        style={{
          position: 'absolute',
          left: (c.x - ox) * S,
          top: (c.y - oy) * S,
          width: m.w * S,
          height: m.h * S,
          transformStyle: 'preserve-3d',
          transformOrigin: `${pv.x * S}px ${pv.y * S}px`,
          transform: `rotateZ(${c.rotation}deg)`,
        }}
      >
        <div style={{ position: 'absolute', left: -2, top: (pinY - thick) * S, width: m.w * S + 4, height: thick * S, background: 'rgba(0,0,0,.3)', filter: 'blur(6px)', transform: `translateZ(${base * S + 0.5}px)` }} />
        <div style={{ position: 'absolute', left: 0, top: 0, width: m.w * S, height: m.h * S, transformStyle: 'preserve-3d', transformOrigin: `50% ${pinY * S}px`, transform: `translateZ(${base * S}px) rotateX(-90deg)` }}>
          {Array.from({ length: n }, (_, k) => (
            <svg
              key={k}
              width={(m.w + 2 * pad) * S}
              height={(m.h + 2 * pad) * S}
              viewBox={`${-pad} ${-pad} ${m.w + 2 * pad} ${m.h + 2 * pad}`}
              style={{ position: 'absolute', left: -pad * S, top: -pad * S, overflow: 'visible', transform: `translateZ(${(-thick * S * (n - 1 - k)) / (n - 1)}px)`, filter: k === n - 1 ? undefined : `brightness(${0.5 + (0.3 * k) / n})`, pointerEvents: 'none' }}
            >
              <PartBody comp={c} m={m} props={props} v={v} dev={dev} running={false} ver={ver} />
            </svg>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div
      className="bench-part"
      data-part={c.id}
      style={{
        position: 'absolute',
        left: (c.x - ox) * S,
        top: (c.y - oy) * S,
        width: m.w * S,
        height: m.h * S,
        transformStyle: 'preserve-3d',
        transformOrigin: `${pv.x * S}px ${pv.y * S}px`,
        transform: `rotateZ(${c.rotation}deg)`,
      }}
    >
      <div style={{ position: 'absolute', inset: -4, background: 'rgba(0,0,0,.32)', filter: 'blur(8px)', transform: `translateZ(${base * S + 0.5}px)`, borderRadius: 6 }} />
      {block && <Box x={0} y={0} w={m.w} d={m.h} h={h} z={base} top="transparent" side="#ddd8ca" front="#d2ccbc" />}
      {Array.from({ length: layers }, (_, k) => svg(k))}
    </div>
  );
});

export function Bench3D({ onReset }: { onReset(id: string): void }) {
  const ver = useSimVersion();
  const doc = useApp((s) => s.doc);
  const [view, setView] = useState(DEFAULT_VIEW);
  const drag = useRef<{ x: number; y: number; rx: number; rz: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const comps = doc.components.filter((c) => hasPart(c.type));
  const bounds = useMemo(() => {
    if (!comps.length) return { x0: 0, y0: 0, x1: 400, y1: 300 };
    const bs = comps.map(compBounds);
    return { x0: Math.min(...bs.map((b) => b.x0)) - 60, y0: Math.min(...bs.map((b) => b.y0)) - 60, x1: Math.max(...bs.map((b) => b.x1)) + 60, y1: Math.max(...bs.map((b) => b.y1)) + 60 };
  }, [doc.components]);
  const W = bounds.x1 - bounds.x0;
  const H = bounds.y1 - bounds.y0;
  const fit = Math.max(0.12, Math.min(1.6, size.w / (W * S * 1.25), size.h / (H * S * 1.45)));

  // parts that sit on a breadboard stand on its top surface
  const placed: Placed[] = useMemo(() => {
    const boards = comps.filter((c) => c.type === 'breadboard').map(compBounds);
    return comps
      .filter((c) => c.type !== 'arduino_uno')
      .map((c) => {
        const b = compBounds(c);
        const onBoard = c.type !== 'breadboard' && boards.some((bb) => b.x0 >= bb.x0 - 4 && b.x1 <= bb.x1 + 4 && b.y0 >= bb.y0 - 4 && b.y1 <= bb.y1 + 4);
        return { c, x0: b.x0, y0: b.y0, base: onBoard ? HEIGHT.breadboard : 0, h: HEIGHT[c.type] ?? 24 };
      })
      .sort((a, b) => (a.c.type === 'breadboard' ? -1 : b.c.type === 'breadboard' ? 1 : 0));
  }, [doc.components]);

  const baseOf = (comp: string) => {
    const c = comps.find((x) => x.id === comp);
    if (!c) return 0;
    if (c.type === 'arduino_uno') return UNO_HEADER_TOP;
    const p = placed.find((q) => q.c.id === comp);
    if (!p) return 0;
    return c.type === 'breadboard' ? HEIGHT.breadboard : UPRIGHT[c.type] ? p.base + 2 : p.base + p.h * 0.35;
  };

  const paths = useMemo(() => wirePaths(doc), [doc.wires, doc.components]);
  const archZ = Math.max(...[UNO_HEADER_TOP, ...placed.map((p) => p.base + Math.min(p.h, 40))]) + ARCH;
  const ox = bounds.x0;
  const oy = bounds.y0;
  const d = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x - ox} ${p.y - oy}`).join(' ');
  const plane = (z: number, children: React.ReactNode, style?: CSSProperties) => (
    <svg width={W * S} height={H * S} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', transform: `translateZ(${z * S}px)`, pointerEvents: 'none', ...style }}>
      {children}
    </svg>
  );

  return (
    <div
      ref={host}
      className="bench3d uno3d"
      data-testid="bench-3d"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('[data-reset]')) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, rx: view.rx, rz: view.rz };
      }}
      onPointerMove={(e) => {
        const dd = drag.current;
        if (!dd) return;
        setView((s) => ({ ...s, rz: dd.rz + (e.clientX - dd.x) * 0.4, rx: Math.max(0, Math.min(85, dd.rx - (e.clientY - dd.y) * 0.35)) }));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => setView((s) => ({ ...s, zoom: Math.max(0.35, Math.min(4, s.zoom * (e.deltaY > 0 ? 0.9 : 1.1))) }))}
      onDoubleClick={() => setView(DEFAULT_VIEW)}
    >
      <div className="uno3d-stage" style={{ transform: `translate(-50%, -50%) scale(${view.zoom * fit}) rotateX(${view.rx}deg) rotateZ(${view.rz}deg)` }}>
        <div className="bench-world" style={{ width: W * S, height: H * S }} data-rx={view.rx.toFixed(0)} data-rz={view.rz.toFixed(0)}>
          {/* desk mat */}
          <div className="bench-mat" style={{ position: 'absolute', inset: -60 * S, transform: 'translateZ(-1px)' }} />
          {/* wire shadows on the desk */}
          {plane(
            0.4,
            paths.map(({ wire, pts }) => <path key={wire.id} d={d(pts)} stroke="rgba(0,0,0,.28)" strokeWidth={5} fill="none" strokeLinejoin="round" strokeLinecap="round" style={{ filter: 'blur(1.5px)' }} />),
          )}
          {placed.map((p) => (
            <Part3D key={p.c.id} p={p} ox={ox} oy={oy} ver={ver} />
          ))}
          {comps
            .filter((c) => c.type === 'arduino_uno')
            .map((c) => {
              const m = getPart(c.type);
              const pv = { x: snap(m.w / 2), y: snap(m.h / 2) };
              return (
                <div
                  key={c.id}
                  style={{ position: 'absolute', left: (c.x - ox) * S, top: (c.y - oy) * S, transformStyle: 'preserve-3d', transformOrigin: `${pv.x * S}px ${pv.y * S}px`, transform: `rotateZ(${c.rotation}deg)` }}
                >
                  <UnoModel3D v={sim.vis.get(c.id)} usb={(withDefaults(m, c.props).power ?? 'usb') !== 'pins'} wired={{}} onReset={() => onReset(c.id)} />
                </div>
              );
            })}
          {/* jumper wires: up from each pin, across at arch height, down to the other pin */}
          {paths.map(({ wire, pts, a, b }) => {
            const za = baseOf(wire.from.comp);
            const zb = baseOf(wire.to.comp);
            const riser = (p: { x: number; y: number }, z0: number, key: string) => (
              <div
                key={key}
                style={{
                  position: 'absolute',
                  left: (p.x - ox - 1.6) * S,
                  top: (p.y - oy) * S,
                  width: 3.2 * S,
                  height: (archZ - z0) * S,
                  background: `linear-gradient(90deg, ${wire.color}, #ffffff66 45%, ${wire.color})`,
                  transformOrigin: 'top',
                  transform: `translateZ(${z0 * S}px) rotateX(90deg)`,
                  borderRadius: 3,
                }}
              />
            );
            return (
              <Fragment key={wire.id}>
                {riser(a, za, 'a')}
                {riser(b, zb, 'b')}
                {plane(
                  archZ,
                  <>
                    <path d={d(pts)} stroke="#0006" strokeWidth={4.4} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                    <path d={d(pts)} stroke={wire.color} strokeWidth={3.4} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                    <path d={d(pts)} stroke="#fff" strokeOpacity={0.35} strokeWidth={1} fill="none" strokeLinejoin="round" strokeLinecap="round" transform="translate(-0.6 -0.6)" />
                  </>,
                )}
              </Fragment>
            );
          })}
        </div>
      </div>
      <div className="bench-hint">Drag to rotate · wheel to zoom · double-click to reset the view · click the red RESET button on the Uno</div>
    </div>
  );
}


