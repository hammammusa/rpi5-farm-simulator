// Photo-realistic drawings of the common Arduino-kit parts (top view, real colours and
// proportions). Each drawing keeps the pin positions of its manifest: the legs / header pins
// end exactly on the pins the simulator connects.
import { useId } from 'react';
import type { PartProps } from './PartView';

export const LED_RGB: Record<string, [number, number, number]> = {
  red: [255, 40, 40],
  green: [40, 230, 70],
  yellow: [255, 210, 30],
  blue: [50, 120, 255],
  white: [255, 255, 245],
};
const fmt = (x: any, d = 1) => (typeof x === 'number' && isFinite(x) ? x.toFixed(d) : '—');
const BAND = ['#111', '#7a3e14', '#d62020', '#ee7a10', '#f2d400', '#1c9a3a', '#1f4fd6', '#8a2be2', '#8a8a8a', '#f4f4f4'];
function bands(ohms: number) {
  const s = String(Math.max(1, Math.round(ohms)));
  return [BAND[+s[0]], BAND[+(s[1] ?? 0)], BAND[Math.max(0, s.length - 2)] ?? '#111', '#c9a227'];
}

/** tinned lead */
const Lead = ({ d, w = 1.6 }: { d: string; w?: number }) => (
  <>
    <path d={d} stroke="#8d9399" strokeWidth={w + 0.8} fill="none" strokeLinecap="round" />
    <path d={d} stroke="#d9dee2" strokeWidth={w - 0.4} fill="none" strokeLinecap="round" />
  </>
);

/** male header pin seen from above */
const HeaderPin = ({ x, y }: { x: number; y: number }) => (
  <g>
    <rect x={x - 3.4} y={y - 3.4} width={6.8} height={6.8} fill="#1b1b1b" rx={0.6} />
    <rect x={x - 1.4} y={y - 1.4} width={2.8} height={2.8} fill="#e8c35a" stroke="#9c7a1c" strokeWidth={0.4} />
  </g>
);

function Led5mm({ props, v }: { props: any; v: any }) {
  const id = useId();
  const [r, g, b] = LED_RGB[props.color] ?? LED_RGB.red;
  const br = v?.burned ? 0 : Math.max(0, Math.min(1, v?.brightness ?? 0));
  const body = v?.burned ? '#3a3330' : `rgba(${r},${g},${b},${0.55 + 0.4 * br})`;
  const dark = `rgb(${Math.round(r * 0.55)},${Math.round(g * 0.55)},${Math.round(b * 0.55)})`;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}l`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor={br > 0.05 ? '#fff' : `rgba(255,255,255,.75)`} />
          <stop offset={br > 0.05 ? 0.35 : 0.2} stopColor={body} />
          <stop offset="1" stopColor={v?.burned ? '#1d1a18' : dark} />
        </radialGradient>
      </defs>
      {/* legs: cathode (−) short and straight, anode (+) longer with a kink */}
      <Lead d="M0 23 L0 40" />
      <Lead d="M10 23 L10 30 L10 40" />
      {br > 0 && <circle cx={5} cy={11} r={12 + 16 * br} fill={`rgba(${r},${g},${b},${0.28 * br})`} className="glow" />}
      <path d="M-4 22 L-4 9 A9 9 0 0 1 14 9 L14 22 Z" fill={`url(#${id}l)`} stroke="#0004" strokeWidth={0.6} />
      {/* flange with the flat on the cathode side */}
      <path d="M-4.5 20 L14.8 20 L14.8 23.6 L-3.2 23.6 L-3.2 21.6 Z" fill={body} stroke="#0005" strokeWidth={0.5} />
      {/* internal anvil and post */}
      <path d="M-0.8 22 L-0.8 15 L3.6 13.6 L3.6 22 Z" fill="#7f868b" opacity={0.55} />
      <rect x={7.6} y={14} width={1.6} height={8} fill="#9aa1a6" opacity={0.55} />
      <ellipse cx={1.5} cy={6.5} rx={2.4} ry={4} fill="#fff" opacity={0.45} />
      {v?.burned && (
        <text x={5} y={14} textAnchor="middle" className="pt-tiny" fill="#fff">
          ✕
        </text>
      )}
    </g>
  );
}

function RgbLed({ v }: { v: any }) {
  const id = useId();
  const R = v?.R ?? 0;
  const G = v?.G ?? 0;
  const B = v?.B ?? 0;
  const lit = R + G + B > 0.02;
  const c = `rgb(${Math.round(70 + 185 * R)},${Math.round(70 + 185 * G)},${Math.round(70 + 185 * B)})`;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}d`} cx="40%" cy="30%" r="80%">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.45" stopColor={lit ? c : '#eef0f2'} />
          <stop offset="1" stopColor={lit ? c : '#b9bfc5'} />
        </radialGradient>
      </defs>
      {[0, 10, 20, 30].map((x, i) => (
        <Lead key={x} d={`M${15 + (x - 15) * 0.35} 23 L${x} 32 L${x} 40`} w={i === 1 ? 1.8 : 1.6} />
      ))}
      {lit && <circle cx={15} cy={10} r={22} fill={c} opacity={0.3} className="glow" />}
      <path d="M4 22 L4 9 A11 11 0 0 1 26 9 L26 22 Z" fill={`url(#${id}d)`} stroke="#0003" />
      <rect x={3} y={20} width={24} height={3.4} rx={0.8} fill="#e6e9ec" stroke="#0003" strokeWidth={0.5} />
      <text x={15} y={49} className="pt-tiny" textAnchor="middle">
        R − G B
      </text>
    </g>
  );
}

function Resistor({ props }: { props: any }) {
  const id = useId();
  const b = bands(Number(props.ohms) || 220);
  return (
    <g>
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3e2bd" />
          <stop offset="0.45" stopColor="#d9bf8c" />
          <stop offset="1" stopColor="#a98d5a" />
        </linearGradient>
      </defs>
      <Lead d="M0 0 L40 0" w={1.5} />
      {/* "dog-bone" body of a ¼ W carbon-film resistor */}
      <path
        d="M8 -3.6 Q8 -5.4 10.6 -5.4 L13 -5.4 Q14.2 -4.2 16 -4.2 L24 -4.2 Q25.8 -4.2 27 -5.4 L29.4 -5.4 Q32 -5.4 32 -3.6 L32 3.6 Q32 5.4 29.4 5.4 L27 5.4 Q25.8 4.2 24 4.2 L16 4.2 Q14.2 4.2 13 5.4 L10.6 5.4 Q8 5.4 8 3.6 Z"
        fill={`url(#${id}r)`}
        stroke="#8a7142"
        strokeWidth={0.5}
      />
      {b.map((c, i) => {
        const x = [11, 16, 20.5, 27][i];
        const h = i === 0 || i === 3 ? 5.4 : 4.2;
        return <rect key={i} x={x} y={-h} width={2.3} height={2 * h} fill={c} opacity={0.95} />;
      })}
      <rect x={9} y={-4} width={22} height={1.6} rx={0.8} fill="#fff" opacity={0.35} />
    </g>
  );
}

function TactileButton({ v }: { v: any }) {
  const id = useId();
  const down = !!v?.pressed;
  return (
    <g>
      <defs>
        <radialGradient id={`${id}c`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor={down ? '#3a3a3a' : '#5a5a5a'} />
          <stop offset="1" stopColor="#111" />
        </radialGradient>
      </defs>
      {/* four bent legs at the corners */}
      {[
        [0, 0, 2.5, 4],
        [20, 0, 17.5, 4],
        [0, 30, 2.5, 26],
        [20, 30, 17.5, 26],
      ].map(([x, y, x2, y2], i) => (
        <Lead key={i} d={`M${x} ${y} L${x2} ${y2}`} w={2} />
      ))}
      <rect x={-1.5} y={3.5} width={23} height={23} rx={1.5} fill="#2a2a2a" stroke="#000" strokeWidth={0.6} />
      {/* steel top plate */}
      <rect x={0.5} y={5.5} width={19} height={19} rx={1} fill="#b9bec2" stroke="#7b8085" strokeWidth={0.5} />
      {[
        [2.6, 7.6],
        [17.4, 7.6],
        [2.6, 22.4],
        [17.4, 22.4],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={1.1} fill="#2a2a2a" />
      ))}
      <circle cx={10} cy={15} r={down ? 6.4 : 7} fill={`url(#${id}c)`} stroke="#000" strokeWidth={0.6} className="press-target" />
      {!down && <ellipse cx={8} cy={12.6} rx={2.6} ry={1.6} fill="#fff" opacity={0.18} pointerEvents="none" />}
    </g>
  );
}

function RotaryPot({ props }: { props: any }) {
  const id = useId();
  const ang = -135 + 2.7 * Number(props.position ?? 50);
  return (
    <g>
      <defs>
        <radialGradient id={`${id}m`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#e4e7ea" />
          <stop offset="1" stopColor="#8c9297" />
        </radialGradient>
        <radialGradient id={`${id}k`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#4a4f55" />
          <stop offset="1" stopColor="#15181b" />
        </radialGradient>
      </defs>
      {[0, 10, 20].map((x) => (
        <Lead key={x} d={`M${x} 22 L${x} 30`} w={2} />
      ))}
      {/* metal case of a 16 mm rotary potentiometer */}
      <rect x={-4} y={-2} width={28} height={25} rx={3} fill="#2a5db0" stroke="#173a72" strokeWidth={0.6} />
      <circle cx={10} cy={10} r={11.5} fill={`url(#${id}m)`} stroke="#6b7177" strokeWidth={0.6} />
      {/* knurled knob */}
      <circle cx={10} cy={10} r={8.2} fill={`url(#${id}k)`} />
      {Array.from({ length: 24 }, (_, i) => {
        const a = (i * 15 * Math.PI) / 180;
        return <line key={i} x1={10 + 7 * Math.cos(a)} y1={10 + 7 * Math.sin(a)} x2={10 + 8.2 * Math.cos(a)} y2={10 + 8.2 * Math.sin(a)} stroke="#000" strokeWidth={0.6} />;
      })}
      <g transform={`rotate(${ang} 10 10)`}>
        <rect x={9} y={2.6} width={2} height={6} rx={1} fill="#f2f2f2" />
      </g>
    </g>
  );
}

function Buzzer({ v }: { v: any }) {
  const id = useId();
  return (
    <g>
      <defs>
        <radialGradient id={`${id}b`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#3b3b3b" />
          <stop offset="1" stopColor="#0b0b0b" />
        </radialGradient>
      </defs>
      <Lead d="M0 24 L0 30" w={2} />
      <Lead d="M20 24 L20 30" w={2} />
      <circle cx={10} cy={12} r={13.5} fill={`url(#${id}b)`} stroke="#000" />
      <circle cx={10} cy={12} r={10.5} fill="none" stroke="#2c2c2c" strokeWidth={0.8} />
      <circle cx={10} cy={12} r={2.6} fill="#000" stroke="#444" strokeWidth={0.5} />
      <text x={-1.5} y={4} fontSize={6} fill="#ddd" fontFamily="Arial" fontWeight={700}>
        +
      </text>
      {v?.on && (
        <g className="pulse">
          <path d="M27 3 Q33 12 27 21" stroke="#fb4" strokeWidth={2} fill="none" />
          <path d="M32 -1 Q41 12 32 25" stroke="#fb4" strokeWidth={2} fill="none" />
        </g>
      )}
    </g>
  );
}

function ServoSg90({ v, model }: { v: any; model: string }) {
  const a = v?.angle ?? 0;
  return (
    <g>
      {/* brown / red / orange lead to the pins */}
      {[
        ['GND', 20, '#6b3b1c'],
        ['VCC', 30, '#d42a24'],
        ['SIG', 40, '#f08a12'],
      ].map(([n, y, c]) => (
        <path key={n as string} d={`M0 ${y} C6 ${y} 6 ${21 + ((y as number) - 30) * 0.12} 12 ${21 + ((y as number) - 30) * 0.12}`} stroke={c as string} strokeWidth={2.6} fill="none" />
      ))}
      {/* translucent blue case with mounting ears */}
      <rect x={10} y={13.5} width={54} height={17} rx={1.5} fill="#2a73d9" opacity={0.85} />
      <rect x={4} y={18} width={66} height={8} rx={1.5} fill="#2a73d9" stroke="#174a95" strokeWidth={0.6} />
      <circle cx={7.5} cy={22} r={1.8} fill="#eef3fa" />
      <circle cx={66.5} cy={22} r={1.8} fill="#eef3fa" />
      <rect x={12} y={12} width={50} height={20} rx={2} fill="#3483e8" stroke="#174a95" strokeWidth={0.8} />
      <rect x={14} y={14} width={22} height={4} rx={1} fill="#fff" opacity={0.25} />
      <text x={24} y={28} fontSize={5.6} fill="#e9f1ff" fontFamily="Arial" fontWeight={700}>
        {model}
      </text>
      {/* gear tower + white horn */}
      <circle cx={50} cy={22} r={8.5} fill="#2a6fd0" stroke="#174a95" strokeWidth={0.6} />
      <g transform={`rotate(${a - 90} 50 22)`}>
        <path d="M50 18.6 L70 20.4 Q72 22 70 23.6 L50 25.4 Z" fill="#f6f6f2" stroke="#b9b9b2" strokeWidth={0.6} />
        {[56, 61, 66].map((x) => (
          <circle key={x} cx={x} cy={22} r={0.8} fill="#b9b9b2" />
        ))}
        <circle cx={50} cy={22} r={4.6} fill="#f6f6f2" stroke="#b9b9b2" strokeWidth={0.6} />
        <circle cx={50} cy={22} r={1.4} fill="#9a9a94" />
      </g>
      <text x={36} y={46} className="pt-tiny" textAnchor="middle">
        {Math.round(a)}°
      </text>
    </g>
  );
}

function Dht22({ v, value }: { v: any; value: boolean }) {
  return (
    <g>
      {[0, 10, 20].map((x) => (
        <Lead key={x} d={`M${x} 38 L${x} 50`} w={1.8} />
      ))}
      {/* white AM2302 / DHT22 case with ventilation slots */}
      <rect x={-6} y={-2} width={32} height={41} rx={2} fill="#f6f6f2" stroke="#b8b8b0" strokeWidth={0.8} />
      <rect x={-6} y={-2} width={32} height={4} rx={2} fill="#fff" opacity={0.8} />
      {Array.from({ length: 5 }, (_, r) =>
        Array.from({ length: 4 }, (_, c) => <rect key={`${r}${c}`} x={-2.5 + c * 6.6} y={3.5 + r * 5.4} width={4.2} height={3.2} rx={0.8} fill="#cfd0c8" stroke="#a9aaa2" strokeWidth={0.3} />),
      )}
      <text x={10} y={35.5} fontSize={4.4} textAnchor="middle" fill="#8b8c84" fontFamily="Arial" fontWeight={700}>
        DHT22
      </text>
      {value && (
        <text x={10} y={-6} className="pt-value" textAnchor="middle">
          {fmt(v?.temperature)}° {fmt(v?.humidity, 0)}%
        </text>
      )}
    </g>
  );
}

function Ds18b20Probe({ v, value }: { v: any; value: boolean }) {
  const id = useId();
  return (
    <g>
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8e959b" />
          <stop offset="0.4" stopColor="#f1f3f5" />
          <stop offset="1" stopColor="#7d848a" />
        </linearGradient>
      </defs>
      {/* stainless steel probe → black cable → red / yellow / black wires */}
      <rect x={5} y={-26} width={10} height={26} rx={5} fill={`url(#${id}s)`} stroke="#6d7379" strokeWidth={0.5} />
      <rect x={4.4} y={-2} width={11.2} height={6} rx={1.5} fill="#1d1d1d" />
      <path d="M10 4 L10 30" stroke="#151515" strokeWidth={5.5} strokeLinecap="round" />
      {[
        [0, '#d42a24'],
        [10, '#e8c21a'],
        [20, '#1b1b1b'],
      ].map(([x, c]) => (
        <path key={x as number} d={`M10 30 Q${x} 36 ${x} 44 L${x} 50`} stroke={c as string} strokeWidth={2.2} fill="none" />
      ))}
      {value && (
        <text x={22} y={-10} className="pt-value">
          {fmt(v?.temperature)}°C
        </text>
      )}
    </g>
  );
}

function Bh1750({ v, value }: { v: any; value: boolean }) {
  const labels = ['VCC', 'GND', 'SCL', 'SDA', 'ADDR'];
  return (
    <g>
      {/* GY-302 breakout */}
      <rect x={-6} y={-4} width={52} height={50} rx={2.5} fill="#1f4fa8" stroke="#123370" strokeWidth={0.8} />
      <circle cx={-0.5} cy={1.5} r={2.6} fill="#e8eef8" stroke="#c9a227" strokeWidth={1} />
      <circle cx={40.5} cy={1.5} r={2.6} fill="#e8eef8" stroke="#c9a227" strokeWidth={1} />
      <rect x={14} y={6} width={12} height={9} rx={0.8} fill="#141414" />
      <rect x={16.5} y={8} width={7} height={5} fill="#4a4030" stroke="#c9a227" strokeWidth={0.3} />
      <rect x={4} y={9} width={5} height={3} fill="#c8a070" />
      <rect x={31} y={9} width={5} height={3} fill="#c8a070" />
      <text x={20} y={24} fontSize={4.6} textAnchor="middle" fill="#e9eef8" fontFamily="Arial" fontWeight={700}>
        GY-302 BH1750
      </text>
      {labels.map((l, i) => (
        <text key={l} x={i * 10} y={33} fontSize={3.4} textAnchor="middle" fill="#e9eef8" fontFamily="Arial">
          {l}
        </text>
      ))}
      {labels.map((l, i) => (
        <HeaderPin key={l} x={i * 10} y={40} />
      ))}
      {value && (
        <text x={20} y={-8} className="pt-value" textAnchor="middle">
          {fmt(v?.lux, 0)} lx
        </text>
      )}
    </g>
  );
}

function HcSr04({ props, v, w }: { props: any; v: any; w: number }) {
  const id = useId();
  const can = (cx: number) => (
    <g>
      <circle cx={cx} cy={16} r={14} fill={`url(#${id}c)`} stroke="#6f767c" strokeWidth={0.6} />
      <circle cx={cx} cy={16} r={10.5} fill="#2a2d30" />
      {Array.from({ length: 7 }, (_, i) =>
        Array.from({ length: 7 }, (_, j) => {
          const x = cx - 7.5 + i * 2.5;
          const y = 8.5 + j * 2.5;
          return Math.hypot(x - cx, y - 16) < 9.6 ? <circle key={`${i}${j}`} cx={x} cy={y} r={0.75} fill={v?.echo ? '#7fd3ff' : '#55595d'} /> : null;
        }),
      )}
    </g>
  );
  return (
    <g>
      <defs>
        <radialGradient id={`${id}c`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#f2f4f6" />
          <stop offset="1" stopColor="#9aa1a7" />
        </radialGradient>
      </defs>
      <rect x={-6} y={-2} width={w + 12} height={36} rx={2} fill="#1d5aa8" stroke="#103a72" strokeWidth={0.8} />
      {can(12)}
      {can(w - 12)}
      <rect x={w / 2 - 5} y={6} width={10} height={4.5} rx={2.2} fill="#d9dde0" stroke="#9aa1a7" strokeWidth={0.4} />
      <text x={w / 2} y={18} fontSize={4} textAnchor="middle" fill="#e9eef8" fontFamily="Arial" fontWeight={700}>
        HC-SR04
      </text>
      {['Vcc', 'Trig', 'Echo', 'Gnd'].map((l, i) => (
        <text key={l} x={10 + i * 10} y={33} fontSize={3.2} textAnchor="middle" fill="#e9eef8" fontFamily="Arial">
          {l}
        </text>
      ))}
      {[10, 20, 30, 40].map((x) => (
        <HeaderPin key={x} x={x} y={40} />
      ))}
      <text x={w / 2} y={-6} className="pt-value" textAnchor="middle">
        {fmt(props.source === 'farm' ? v?.distance : props.distance, 1)} cm
      </text>
    </g>
  );
}

function Lcd1602({ v, dev }: { v: any; dev: any }) {
  const view = dev?.view?.();
  const lines: string[] = v?.powered && view?.on ? view.lines : ['', ''];
  const bl = v?.powered && view?.backlight;
  return (
    <g>
      {/* green PCB, black bezel, STN yellow-green (or blue) glass, I²C backpack on the left */}
      <rect x={6} y={-2} width={156} height={74} rx={3} fill="#1b7a3c" stroke="#0b4a20" strokeWidth={0.8} />
      {[
        [11, 3],
        [157, 3],
        [11, 67],
        [157, 67],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={2.6} fill="#d8dde0" stroke="#c9a227" strokeWidth={0.8} />
      ))}
      <rect x={16} y={8} width={138} height={54} rx={2} fill="#111" />
      <rect x={21} y={13} width={128} height={44} rx={1} fill={bl ? '#9fe25a' : '#5d7a36'} />
      {[0, 1].map((r) =>
        Array.from({ length: 16 }, (_, c) => <rect key={`${r}${c}`} x={23.5 + c * 7.6} y={18 + r * 18} width={6.6} height={13} fill={bl ? '#8fd24c' : '#56702f'} opacity={0.75} />),
      )}
      {lines.map((l, i) => (
        <text key={i} x={23.6} y={29 + i * 18} className="lcd-text lcd-real">
          {l.replace(/ /g, ' ')}
        </text>
      ))}
      {/* backpack header */}
      <rect x={-6} y={4} width={12} height={42} rx={1} fill="#1d1d1d" />
      {[10, 20, 30, 40].map((y, i) => (
        <g key={y}>
          <HeaderPin x={0} y={y} />
          <text x={9} y={y + 1.4} fontSize={3.4} fill="#e9eef8" fontFamily="Arial">
            {['GND', 'VCC', 'SDA', 'SCL'][i]}
          </text>
        </g>
      ))}
    </g>
  );
}

/** realistic drawing for a kit part, or null to use the generic one */
export function realBody(p: PartProps, type: string) {
  const { props, v, dev, m } = p;
  switch (type) {
    case 'led':
      return <Led5mm props={props} v={v} />;
    case 'rgb_led':
      return <RgbLed v={v} />;
    case 'resistor':
      return <Resistor props={props} />;
    case 'button':
      return <TactileButton v={v} />;
    case 'potentiometer':
      return <RotaryPot props={props} />;
    case 'buzzer':
      return <Buzzer v={v} />;
    case 'servo':
      return <ServoSg90 v={v} model={p.comp.type === 'mg996r' ? 'MG996R' : 'SG90'} />;
    case 'dht22':
      return <Dht22 v={v} value />;
    case 'ds18b20':
      return <Ds18b20Probe v={v} value />;
    case 'bh1750':
      return <Bh1750 v={v} value />;
    case 'hcsr04':
      return <HcSr04 props={props} v={v} w={m.w} />;
    case 'lcd1602_i2c':
      return <Lcd1602 v={v} dev={dev} />;
    default:
      return null;
  }
}
