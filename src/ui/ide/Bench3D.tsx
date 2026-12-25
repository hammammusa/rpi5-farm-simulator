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
import { LED_RGB } from '../parts/RealParts';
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
/** parts that stand on their legs: wires plug in at the foot */
const UPRIGHT: Record<string, number> = { dht22: 1, dht11: 1, am2302: 1, led: 1, rgb_led: 1, hcsr04: 1, capacitor: 1 };
const ARCH = 26;

const DEFAULT_VIEW = { rx: 50, rz: -12, zoom: 1 };

interface Placed {
  c: ComponentInstance;
  x0: number;
  y0: number;
  base: number;
  h: number;
}

// ---------------------------------------------------------------- solid models
// Every part is built from solid boxes and cylinders (no stacked slices) with its realistic
// drawing as the visible face: on the top for parts that lie flat, on the front for parts that
// stand on their legs (DHT, HC-SR04). LEDs are true cylinders with a domed cap.

type Prim =
  | { k: 'box'; x: number; y: number; w: number; d: number; h: number; z?: number; side: string; top?: string; front?: string }
  | { k: 'cyl'; cx: number; cy: number; r: number; h: number; z?: number; body: string; cap: string; dome?: boolean };

interface Solid {
  prims: Prim[];
  /** height of the drawing (flat parts) */
  decal?: number;
  /** stands upright on the line of its pins; prims are in the face's frame (z = towards the viewer) */
  upright?: boolean;
  /** no drawing at all (the prims are the whole model) */
  noDecal?: boolean;
}

const LEG = '#b9bfc4';

function solidOf(c: ComponentInstance, props: Record<string, any>, v: Record<string, any> | undefined, onBoard: boolean): Solid {
  const m = getPart(c.type);
  const pins = pinsOf(m, props);
  const lift = onBoard ? 3 : 18; // visible length of the legs above the surface
  switch (c.type) {
    case 'breadboard':
      return { prims: [{ k: 'box', x: 0, y: 0, w: m.w, d: m.h, h: HEIGHT.breadboard, side: '#ddd8ca', front: '#d2ccbc', top: 'transparent' }], decal: HEIGHT.breadboard };
    case 'led': {
      const [r, g, b] = LED_RGB[props.color] ?? LED_RGB.red;
      const br = v?.burned ? 0 : Math.max(0, Math.min(1, v?.brightness ?? 0));
      const col = v?.burned ? '#3a3330' : `rgba(${r},${g},${b},${0.62 + 0.35 * br})`;
      const cap = br > 0.05 ? `radial-gradient(circle at 40% 35%, #fff 0%, rgb(${r},${g},${b}) 45%, rgb(${r * 0.7},${g * 0.7},${b * 0.7}) 100%)` : `radial-gradient(circle at 40% 35%, rgba(255,255,255,.8) 0%, ${col} 40%, rgb(${r * 0.5},${g * 0.5},${b * 0.5}) 100%)`;
      return {
        noDecal: true,
        prims: [
          { k: 'box', x: -0.6, y: 39.4, w: 1.2, d: 1.2, h: lift, side: LEG },
          { k: 'box', x: 9.4, y: 39.4, w: 1.2, d: 1.2, h: lift, side: LEG },
          { k: 'cyl', cx: 5, cy: 40, r: 11, h: 3.5, z: lift, body: col, cap: col },
          { k: 'cyl', cx: 5, cy: 40, r: 9.8, h: 24, z: lift + 3.5, body: col, cap, dome: true },
        ],
      };
    }
    case 'rgb_led': {
      const R = v?.R ?? 0, G = v?.G ?? 0, B = v?.B ?? 0;
      const lit = R + G + B > 0.02;
      const col = lit ? `rgb(${Math.round(90 + 165 * R)},${Math.round(90 + 165 * G)},${Math.round(90 + 165 * B)})` : '#e9ecef';
      return {
        noDecal: true,
        prims: [
          ...[0, 10, 20, 30].map((x): Prim => ({ k: 'box', x: x - 0.6, y: 39.4, w: 1.2, d: 1.2, h: lift, side: LEG })),
          { k: 'cyl', cx: 15, cy: 40, r: 12, h: 3.5, z: lift, body: '#e6e9ec', cap: '#e6e9ec' },
          { k: 'cyl', cx: 15, cy: 40, r: 10.8, h: 26, z: lift + 3.5, body: col, cap: `radial-gradient(circle at 40% 35%, #fff, ${col} 60%)`, dome: true },
        ],
      };
    }
    case 'dht22':
    case 'dht11':
    case 'am2302': {
      const white = c.type === 'dht11' ? '#3d7fd0' : '#f1f1ec';
      return { upright: true, prims: [{ k: 'box', x: -6, y: -2, w: 32, d: 41, h: 26, z: -26, side: c.type === 'dht11' ? '#2f68ad' : '#dcdcd4', front: white, top: 'transparent' }] };
    }
    case 'hcsr04': {
      const can = (cx: number): Prim[] => [{ k: 'cyl', cx, cy: 16, r: 14, h: 12, z: 0, body: '#c3c8cc', cap: `radial-gradient(circle, #2a2d30 0 62%, #b8bec3 66% 100%)` }];
      return { upright: true, prims: [{ k: 'box', x: -6, y: -2, w: m.w + 12, d: 36, h: 4, z: -4, side: '#174f94', top: 'transparent' }, ...can(12), ...can(m.w - 12)] };
    }
    case 'resistor':
      return { decal: 8, prims: [{ k: 'box', x: 9, y: -4.5, w: 22, d: 9, h: 8, side: '#d8b98a', top: 'transparent' }] };
    case 'diode':
      return { decal: 7, prims: [{ k: 'box', x: 10, y: -4, w: 20, d: 8, h: 7, side: '#1d1d1d', top: 'transparent' }] };
    case 'button':
      return { decal: 10, prims: [{ k: 'box', x: -1.5, y: 3.5, w: 23, d: 23, h: 10, side: '#202020', top: 'transparent' }, { k: 'cyl', cx: 10, cy: 15, r: 7, h: v?.pressed ? 2 : 6, z: 10, body: '#1a1a1a', cap: 'radial-gradient(circle at 40% 35%, #555, #111)' }] };
    case 'potentiometer':
      return { decal: 12, prims: [{ k: 'box', x: -4, y: -2, w: 28, d: 25, h: 12, side: '#22509a', top: 'transparent' }, { k: 'cyl', cx: 10, cy: 10, r: 8, h: 14, z: 12, body: '#cfd3d6', cap: 'radial-gradient(circle at 40% 35%, #f4f5f6, #9aa1a7)' }] };
    case 'buzzer':
      return { decal: 34, prims: [{ k: 'cyl', cx: 10, cy: 12, r: 13.5, h: 34, body: '#151515', cap: 'transparent' }] };
    case 'capacitor':
      return { noDecal: true, prims: [{ k: 'box', x: 4, y: 29, w: 1.2, d: 1.2, h: lift, side: LEG }, { k: 'box', x: 14, y: 29, w: 1.2, d: 1.2, h: lift, side: LEG }, { k: 'cyl', cx: 10, cy: 30, r: 10, h: 40, z: lift, body: '#2b4fb0', cap: 'radial-gradient(circle, #c9ced2 0 55%, #8b949b 60% 100%)' }] };
    case 'servo':
    case 'sg90':
    case 'mg996r': {
      const col = c.type === 'mg996r' ? '#1d1d1d' : '#2f7be0';
      return { decal: 44, prims: [{ k: 'box', x: 12, y: 12, w: 50, d: 20, h: 44, side: col, top: 'transparent' }, { k: 'box', x: 4, y: 18, w: 66, d: 8, h: 3, z: 30, side: col }] };
    }
    case 'ds18b20':
      return { decal: 10, prims: [{ k: 'box', x: 5, y: -26, w: 10, d: 30, h: 10, side: '#aeb4b9', top: 'transparent' }] };
    case 'lcd1602_i2c':
    case 'lcd2004_i2c':
      return { decal: 8, prims: [{ k: 'box', x: 6, y: -2, w: m.w - 4, d: m.h + 4, h: 8, side: '#11592b', top: 'transparent' }, { k: 'box', x: -6, y: 4, w: 12, d: 42, h: 5, side: '#1d1d1d', top: 'transparent' }] };
  }
  // any other part: a module block as tall as the part, the drawing on top
  const h = HEIGHT[c.type] ?? 10;
  const bottom = pins.length && pins.every((q) => q.y >= m.h - 12) ? Math.min(...pins.map((q) => q.y)) - 4 : m.h;
  return { decal: h, prims: [{ k: 'box', x: 0, y: 0, w: m.w, d: Math.max(8, bottom), h, side: '#3b4349', top: 'transparent' }] };
}

/** vertical cylinder from dense rings (no visible gaps); `dome` rounds its top */
function Cyl({ cx, cy, r, h, z = 0, body, cap, dome }: { cx: number; cy: number; r: number; h: number; z?: number; body: string; cap: string; dome?: boolean }) {
  const straight = dome ? Math.max(0, h - r) : h;
  const n = Math.max(2, Math.ceil((straight * S) / 1.2));
  const rings: { z: number; r: number }[] = Array.from({ length: n }, (_, i) => ({ z: (straight * i) / (n - 1), r }));
  if (dome) {
    const nd = Math.ceil((r * S) / 1.2);
    for (let i = 1; i <= nd; i++) {
      const a = (i / nd) * (Math.PI / 2);
      rings.push({ z: straight + r * Math.sin(a), r: Math.max(0.6, r * Math.cos(a)) });
    }
  }
  return (
    <div style={{ position: 'absolute', left: cx * S, top: cy * S, transformStyle: 'preserve-3d', transform: `translateZ(${z * S}px)` }}>
      {rings.map((q, i) => {
        const last = i === rings.length - 1;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: -q.r * S,
              top: -q.r * S,
              width: 2 * q.r * S,
              height: 2 * q.r * S,
              borderRadius: '50%',
              background: last ? cap : body,
              filter: last ? undefined : `brightness(${0.72 + (0.22 * i) / rings.length})`,
              transform: `translateZ(${q.z * S}px)`,
            }}
          />
        );
      })}
      {!dome && <div style={{ position: 'absolute', left: -r * S, top: -r * S, width: 2 * r * S, height: 2 * r * S, borderRadius: '50%', background: cap, transform: `translateZ(${h * S + 0.4}px)` }} />}
    </div>
  );
}

function renderPrims(prims: Prim[]) {
  return prims.map((q, i) =>
    q.k === 'box' ? <Box key={i} x={q.x} y={q.y} w={q.w} d={q.d} h={q.h} z={q.z} top={q.top ?? q.side} side={q.side} front={q.front} /> : <Cyl key={i} {...q} />,
  );
}

const Part3D = memo(function Part3D({ p, ox, oy, ver }: { p: Placed; ox: number; oy: number; ver: number }) {
  const { c, base } = p;
  const m = getPart(c.type);
  const props = withDefaults(m, c.props);
  const pv = { x: snap(m.w / 2), y: snap(m.h / 2) };
  const pad = 40;
  const v = sim.vis.get(c.id);
  const dev = DEVICE_TYPES.has(c.type) ? sim.device(c.id) : null;
  const solid = solidOf(c, props, v, base > 0);
  const holes = c.type === 'breadboard' ? pinsOf(m, props).filter((q) => q.kind === 'hole') : [];
  const decal = (z: number) => (
    <svg
      width={(m.w + 2 * pad) * S}
      height={(m.h + 2 * pad) * S}
      viewBox={`${-pad} ${-pad} ${m.w + 2 * pad} ${m.h + 2 * pad}`}
      style={{ position: 'absolute', left: -pad * S, top: -pad * S, overflow: 'visible', transform: `translateZ(${z * S}px)`, pointerEvents: 'none' }}
    >
      <PartBody comp={c} m={m} props={props} v={v} dev={dev} running={false} ver={ver} />
      {holes.map((q) => <rect key={q.id} x={q.x - 2.2} y={q.y - 2.2} width={4.4} height={4.4} rx={0.6} fill="#2b2b2b" />)}
    </svg>
  );
  const frame: CSSProperties = {
    position: 'absolute',
    left: (c.x - ox) * S,
    top: (c.y - oy) * S,
    width: m.w * S,
    height: m.h * S,
    transformStyle: 'preserve-3d',
    transformOrigin: `${pv.x * S}px ${pv.y * S}px`,
    transform: `rotateZ(${c.rotation}deg)`,
  };
  const lit = (c.type === 'led' && (v?.brightness ?? 0) > 0.05 && !v?.burned) || (c.type === 'rgb_led' && (v?.R ?? 0) + (v?.G ?? 0) + (v?.B ?? 0) > 0.05);
  if (solid.upright) {
    const pins = pinsOf(m, props);
    const pinY = Math.max(...pins.map((q) => q.y));
    const lift = base > 0 ? 0 : 0;
    return (
      <div className="bench-part upright" data-part={c.id} style={frame}>
        <div style={{ position: 'absolute', left: -2, top: (pinY - 30) * S, width: m.w * S + 4, height: 30 * S, background: 'rgba(0,0,0,.28)', filter: 'blur(7px)', transform: `translateZ(${base * S + 0.5}px)` }} />
        <div style={{ position: 'absolute', left: 0, top: 0, width: m.w * S, height: m.h * S, transformStyle: 'preserve-3d', transformOrigin: `50% ${pinY * S}px`, transform: `translateZ(${(base + lift) * S}px) rotateX(-90deg)` }}>
          {renderPrims(solid.prims)}
          {decal(0.4)}
        </div>
      </div>
    );
  }
  return (
    <div className={`bench-part ${solid.noDecal ? 'solid' : ''}`} data-part={c.id} style={frame}>
      <div style={{ position: 'absolute', inset: c.type === 'breadboard' ? -4 : 2, background: 'rgba(0,0,0,.3)', filter: 'blur(8px)', transform: `translateZ(${base * S + 0.5}px)`, borderRadius: 6 }} />
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: `translateZ(${base * S}px)` }}>
        {renderPrims(solid.prims)}
        {!solid.noDecal && decal((solid.decal ?? 0) + 0.3)}
        {lit && <div className="uno3d-glow on" style={{ left: (c.type === 'led' ? 5 : 15) * S, top: 40 * S, background: c.type === 'led' ? `rgb(${(LED_RGB[props.color] ?? LED_RGB.red).join(',')})` : '#fff', transform: `translateZ(${40 * S}px)` }} />}
      </div>
    </div>
  );
});

export function Bench3D({ onReset }: { onReset(id: string): void }) {
  const ver = useSimVersion();
  const doc = useApp((s) => s.doc);
  const [view, setView] = useState(DEFAULT_VIEW);
  const drag = useRef<{ x: number; y: number; rx: number; rz: number } | null>(null);
  const pick = useRef('');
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
        pick.current = ((e.target as HTMLElement).closest('[data-part]') as HTMLElement | null)?.dataset.part ?? '';
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, rx: view.rx, rz: view.rz };
      }}
      onPointerMove={(e) => {
        const dd = drag.current;
        if (!dd) return;
        setView((s) => ({ ...s, rz: dd.rz + (e.clientX - dd.x) * 0.4, rx: Math.max(0, Math.min(85, dd.rx - (e.clientY - dd.y) * 0.35)) }));
      }}
      onPointerUp={(e) => {
        const dd = drag.current;
        drag.current = null;
        // a click (no orbit) on a part selects it, so its properties card opens
        if (dd && Math.hypot(e.clientX - dd.x, e.clientY - dd.y) < 4) useApp.getState().select(pick.current ? [pick.current] : []);
      }}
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


