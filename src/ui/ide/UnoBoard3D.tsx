// The Arduino Uno connected to the IDE, in 3D (CSS 3D transforms, no WebGL): to-scale board
// with its real component heights (USB-B 11 mm, DC jack 11 mm, female headers 8.5 mm, DIP-28 in
// its socket, electrolytic capacitors, crystal, reset button), the PCB top drawn by the same
// silkscreen as the 2D part with live ON / L / TX / RX LEDs, the USB cable when it is plugged
// in, and a jumper wire in every header hole that has a connection. Drag to orbit, wheel to
// zoom, double-click to reset the view; the RESET button can be clicked.
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { UnoBoard2D } from '../parts/UnoBoard2D';
import { UNO_BX, UNO_PIN_XY, UNO_H } from '../../engine/parts/uno';

/** px per board unit (0.01") */
export const S = 2;
export const W = 290;

interface BoxProps {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  z?: number;
  top: string;
  side: string;
  front?: string;
  topChildren?: ReactNode;
  title?: string;
  onClick?(): void;
  className?: string;
}

/** rectangular solid standing on the board: x/y/w/d footprint, h height, z elevation (board units) */
export function Box({ x, y, w, d, h, z = 0, top, side, front, topChildren, title, onClick, className }: BoxProps) {
  const base: CSSProperties = { position: 'absolute', left: x * S, top: y * S, width: w * S, height: d * S, transformStyle: 'preserve-3d', transform: `translateZ(${z * S}px)` };
  const face = (style: CSSProperties, bg: string): CSSProperties => ({ position: 'absolute', background: bg, backfaceVisibility: 'visible', ...style });
  const fr = front ?? side;
  return (
    <div style={base} title={title} onClick={onClick} className={className}>
      <div style={face({ left: 0, top: 0, width: w * S, height: h * S, transformOrigin: 'top', transform: 'rotateX(90deg)' }, shade(side, 0.82))} />
      <div style={face({ left: 0, top: d * S, width: w * S, height: h * S, transformOrigin: 'top', transform: 'rotateX(90deg)' }, fr)} />
      <div style={face({ left: 0, top: 0, width: h * S, height: d * S, transformOrigin: 'left', transform: 'rotateY(-90deg)' }, shade(side, 0.68))} />
      <div style={face({ left: w * S, top: 0, width: h * S, height: d * S, transformOrigin: 'left', transform: 'rotateY(-90deg)' }, shade(side, 0.95))} />
      <div style={face({ left: 0, top: 0, width: w * S, height: d * S, transform: `translateZ(${h * S}px)` }, top)}>{topChildren}</div>
    </div>
  );
}

/** vertical cylinder as stacked rings (electrolytic capacitor, reset cap) */
export function Cylinder({ cx, cy, r, h, z = 0, body, cap, rings = 10, children, title, onClick }: { cx: number; cy: number; r: number; h: number; z?: number; body: string; cap: string; rings?: number; children?: ReactNode; title?: string; onClick?(): void }) {
  return (
    <div style={{ position: 'absolute', left: (cx - r) * S, top: (cy - r) * S, width: 2 * r * S, height: 2 * r * S, transformStyle: 'preserve-3d', transform: `translateZ(${z * S}px)` }} title={title} onClick={onClick}>
      {Array.from({ length: rings }, (_, i) => (
        <div key={i} style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: shade(body, 0.75 + (0.2 * i) / rings), transform: `translateZ(${(h * S * i) / rings}px)` }} />
      ))}
      <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: cap, transform: `translateZ(${h * S}px)` }}>{children}</div>
    </div>
  );
}

export function shade(color: string, k: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
  return `rgb(${c(16)}, ${c(8)}, ${c(0)})`;
}

function headerTop(n: number) {
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'space-around' }}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} style={{ width: 4.6 * S, height: 4.6 * S, background: '#020202', boxShadow: 'inset 0 0 2px #444' }} />
      ))}
    </div>
  );
}

export interface UnoBoard3DProps {
  v: Record<string, any> | undefined;
  /** USB cable plugged in (board powered from the PC) */
  usb: boolean;
  /** pins with a wire: pin id → wire colour */
  wired: Record<string, string>;
  onReset(): void;
}

const DEFAULT_VIEW = { rx: 48, rz: -14, zoom: 1 };

export function UnoBoard3D({ v, usb, wired, onReset }: UnoBoard3DProps) {
  const [view, setView] = useState(DEFAULT_VIEW);
  const drag = useRef<{ x: number; y: number; rx: number; rz: number } | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.6);
  // scale the board to the pane (the 3D projection needs some margin around it)
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFit(Math.max(0.25, Math.min(1.4, el.clientWidth / (W * S * 1.55), el.clientHeight / (UNO_H * S * 1.75)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      ref={host}
      className="uno3d"
      data-testid="uno-3d"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('[data-reset]')) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, rx: view.rx, rz: view.rz };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        setView((s) => ({ ...s, rz: d.rz + (e.clientX - d.x) * 0.4, rx: Math.max(0, Math.min(85, d.rx - (e.clientY - d.y) * 0.35)) }));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => setView((s) => ({ ...s, zoom: Math.max(0.45, Math.min(2.6, s.zoom * (e.deltaY > 0 ? 0.9 : 1.1))) }))}
      onDoubleClick={() => setView(DEFAULT_VIEW)}
    >
      <div className="uno3d-stage" style={{ transform: `translate(-50%, -50%) scale(${view.zoom * fit}) rotateX(${view.rx}deg) rotateZ(${view.rz}deg)` }}>
        <UnoModel3D v={v} usb={usb} wired={wired} onReset={onReset} data={{ rx: view.rx, rz: view.rz }} />
      </div>
    </div>
  );
}

/** the board itself (PCB, connectors, chips, headers, LEDs) in board units × S, origin top-left */
export function UnoModel3D({ v, usb, wired, onReset, data, style }: UnoBoard3DProps & { data?: { rx: number; rz: number }; style?: CSSProperties }) {
  const [pressed, setPressed] = useState(false);
  const on = !!v?.on;
  const top2d = useMemo(
    () => (
      <svg width={W * S} height={UNO_H * S} viewBox={`0 0 ${W} ${UNO_H}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <UnoBoard2D v={v} />
      </svg>
    ),
    [v],
  );

  const headers: [number, number, number][] = [
    [UNO_PIN_XY.SCL.x - 5, 5, 10],
    [UNO_PIN_XY.D7.x - 5, 5, 8],
    [UNO_PIN_XY.IOREF.x - 15, 195, 8],
    [UNO_PIN_XY.A0.x - 5, 195, 6],
  ];

  return (
        <div className="uno3d-board" style={{ width: W * S, height: UNO_H * S, ...style }} data-rx={data?.rx.toFixed(0)} data-rz={data?.rz.toFixed(0)}>
          {/* soft shadow on the desk */}
          <div style={{ position: 'absolute', left: UNO_BX * S, top: 0, width: (W - UNO_BX) * S, height: UNO_H * S, background: 'rgba(0,0,0,0.38)', filter: 'blur(14px)', transform: 'translateZ(-14px)' }} />
          {/* PCB, 1.6 mm thick */}
          <Box x={UNO_BX} y={0} w={W - UNO_BX} d={UNO_H} h={6.3} z={-6.3} top="transparent" side="#005c61" />
          <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'translateZ(0.5px)' }}>{top2d}</div>
          {/* USB-B jack and the cable to the PC */}
          <Box x={0} y={38} w={64} d={48} h={43} top="linear-gradient(90deg,#c9ced3,#eef0f2 40%,#aeb5bb)" side="#a9b0b6" front="#8d959c" title="USB-B" />
          {usb && (
            <>
              <Box x={-46} y={44} w={48} d={36} h={33} z={5} top="#3a3d40" side="#2b2e31" title="USB cable to the PC (COM3)" />
              <Box x={-150} y={52} w={106} d={20} h={18} z={12} top="#4a4e52" side="#33373a" />
            </>
          )}
          {/* DC barrel jack */}
          <Box x={6} y={136} w={56} d={36} h={43} top="#1d1d1d" side="#151515" front="#0c0c0c" title="DC jack 7–12 V" />
          {/* voltage regulator and capacitors */}
          <Box x={UNO_BX + 50} y={108} w={18} d={14} h={17} top="#1c1c1c" side="#111" />
          <Box x={UNO_BX + 50} y={104} w={18} d={4} h={22} top="#c9cdd1" side="#9aa0a5" />
          <Cylinder cx={UNO_BX + 78} cy={128} r={7} h={26} body="#cfd3d7" cap="radial-gradient(circle,#e8ebee 40%,#9aa1a7)" title="47 µF capacitor" />
          <Cylinder cx={UNO_BX + 94} cy={128} r={7} h={26} body="#cfd3d7" cap="radial-gradient(circle,#e8ebee 40%,#9aa1a7)" title="47 µF capacitor" />
          {/* 16 MHz crystal */}
          <Box x={UNO_BX + 126} y={92} w={30} d={12} h={14} top="linear-gradient(90deg,#d9dde0,#f7f7f7 50%,#b8bec3)" side="#aab0b5" title="16 MHz crystal" />
          {/* ATmega328P-PU in its DIP-28 socket */}
          <Box x={UNO_BX + 112} y={124} w={146} d={44} h={10} top="#202020" side="#151515" title="DIP-28 socket" />
          <Box
            x={UNO_BX + 116}
            y={130}
            w={138}
            d={32}
            h={14}
            z={10}
            top="linear-gradient(180deg,#2b2b2b,#141414)"
            side="#101010"
            title="ATmega328P-PU"
            topChildren={
              <div className="uno3d-chiptext">
                <span>ATMEGA328P-PU</span>
                <small>1932 AU</small>
              </div>
            }
          />
          {/* reset button (clickable) */}
          <Box x={UNO_BX + 8} y={8} w={18} d={18} h={12} top="#c9ced2" side="#9ca3a8" title="RESET" />
          <div data-reset onPointerDown={() => setPressed(true)} onPointerUp={() => (setPressed(false), onReset())} onPointerLeave={() => setPressed(false)}>
            <Cylinder cx={UNO_BX + 17} cy={17} r={5.5} h={pressed ? 1.5 : 5} z={12} body="#b22a22" cap="radial-gradient(circle,#ef4a3f,#b8261d)" rings={5} title="RESET — restart the sketch" />
          </div>
          {/* ICSP male headers */}
          {[
            [UNO_BX + 72, 20, 3, 2],
            [UNO_BX + 246, 95, 2, 3],
          ].flatMap(([x0, y0, nx, ny]) =>
            Array.from({ length: nx * ny }, (_, i) => {
              const ix = i % nx;
              const iy = Math.floor(i / nx);
              return (
                <Fragment key={`icsp${x0}${i}`}>
                  <Box x={x0 + ix * 10 - 4} y={y0 + iy * 10 - 4} w={8} d={8} h={10} top="#1a1a1a" side="#111" />
                  <Box x={x0 + ix * 10 - 1.2} y={y0 + iy * 10 - 1.2} w={2.4} d={2.4} h={24} top="#e2c15a" side="#b8962d" />
                </Fragment>
              );
            }),
          )}
          {/* female headers */}
          {headers.map(([x, y, n]) => (
            <Box key={`hd${x}${y}`} x={x} y={y} w={n * 10} d={10} h={33} top="#141414" side="#0d0d0d" front="#090909" topChildren={headerTop(n)} />
          ))}
          {/* jumper wires plugged into the headers */}
          {Object.entries(wired).map(([pin, color]) => {
            const p = UNO_PIN_XY[pin];
            if (!p) return null;
            return (
              <Fragment key={'jw' + pin}>
                <Box x={p.x - 2} y={p.y - 2} w={4} d={4} h={22} z={33} top="#cfcfcf" side="#9a9a9a" />
                <Box x={p.x - 3} y={p.y - 3} w={6} d={6} h={58} z={44} top={color} side={shade(color.startsWith('#') ? color : '#888888', 0.8)} title={`wire on ${pin}`} />
              </Fragment>
            );
          })}
          {/* LED light blooming above the board */}
          {on && <div className="uno3d-glow on" style={{ left: (UNO_BX + 243) * S, top: 76 * S, background: '#38e05a' }} />}
          {on && Number(v?.l ?? 0) > 0.05 && <div className="uno3d-glow" style={{ left: (UNO_BX + 95) * S, top: 48 * S, background: '#ffb020', opacity: Math.min(1, Number(v?.l)) }} />}
          {on && v?.tx && <div className="uno3d-glow" style={{ left: (UNO_BX + 95) * S, top: 64 * S, background: '#ffb020' }} />}
          {on && v?.rx && <div className="uno3d-glow" style={{ left: (UNO_BX + 95) * S, top: 76 * S, background: '#ffb020' }} />}
        </div>
  );
}
