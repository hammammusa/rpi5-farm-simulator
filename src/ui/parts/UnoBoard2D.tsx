// Arduino Uno R3 seen from above, drawn to scale (1 unit = 0.01" = 0.254 mm): 2.7" × 2.1"
// teal PCB with the characteristic chamfered corner, USB-B and DC jack overhanging the left edge,
// ATmega328P-PU in its DIP-28 socket, ATmega16U2, 16 MHz crystal, reset button, both ICSP
// headers, the female headers with their silkscreen and the ON / L / TX / RX LEDs, lit live.
import { UNO_ANALOG, UNO_DIGITAL, UNO_POWER } from '../../engine/boards/uno';
import { UNO_BX, UNO_PIN_XY } from '../../engine/parts/uno';

const PCB = '#00878f';
const PCB_DARK = '#006a70';
const SILK = '#f2f6f6';

/** board outline (from the Uno Rev3 DXF): the top-right corner is cut at 45° */
const OUTLINE = `M ${UNO_BX + 4} 0 H ${UNO_BX + 254} L ${UNO_BX + 264} 10 V 60 L ${UNO_BX + 270} 66 V 196 L ${UNO_BX + 260} 206 V 210 H ${UNO_BX + 4} Q ${UNO_BX} 210 ${UNO_BX} 206 V 4 Q ${UNO_BX} 0 ${UNO_BX + 4} 0 Z`;

function Led({ x, y, color, on, label, title, below = false }: { x: number; y: number; color: string; on: number; label: string; title: string; below?: boolean }) {
  const lit = Math.max(0, Math.min(1, on));
  return (
    <g>
      <title>{title}</title>
      {lit > 0.05 && <circle cx={x + 3} cy={y + 2} r={9} fill={color} opacity={0.35 * lit} filter="url(#unoGlow)" />}
      <rect x={x} y={y} width={6} height={4} rx={0.6} fill={lit > 0.05 ? color : '#e8e2cf'} opacity={lit > 0.05 ? 0.4 + 0.6 * lit : 1} stroke="#9a937c" strokeWidth={0.4} />
      <text x={x + 3} y={below ? y + 11 : y - 2.5} fontSize={5.2} textAnchor="middle" fill={SILK} fontFamily="Arial, sans-serif" fontWeight={700}>
        {label}
      </text>
    </g>
  );
}

function Header({ x, y, n }: { x: number; y: number; n: number }) {
  return <rect x={x - 5} y={y - 5} width={n * 10} height={10} rx={0.6} fill="#151515" stroke="#000" strokeWidth={0.5} />;
}

export function UnoBoard2D({ v }: { v: Record<string, any> | undefined }) {
  const on = !!v?.on;
  const gpio: Record<number, { v: number; ma: number }> = v?.gpio ?? {};
  const hole = (pin: string, num?: number, kind?: string) => {
    const p = UNO_PIN_XY[pin];
    const g = num !== undefined ? gpio[num] : undefined;
    const high = on && g && g.v > 3;
    const pw = kind === 'power' || kind === 'ground';
    return (
      <g key={pin}>
        <rect x={p.x - 2.6} y={p.y - 2.6} width={5.2} height={5.2} fill="#050505" stroke="#2c2c2c" strokeWidth={0.5} />
        {high && <rect x={p.x - 1.6} y={p.y - 1.6} width={3.2} height={3.2} fill="#ffcf3a" opacity={0.85} />}
        {pw && !high && <rect x={p.x - 1.2} y={p.y - 1.2} width={2.4} height={2.4} fill="#2b2b2b" />}
      </g>
    );
  };
  const silkTop = (pin: string, label: string, tilde: boolean) => {
    const p = UNO_PIN_XY[pin];
    const text = label.replace(/^D/, '');
    return (
      <text key={'s' + pin} x={p.x} y={22} fontSize={label.length > 3 ? 4.6 : 5.6} textAnchor="end" fill={SILK} fontFamily="Arial, sans-serif" fontWeight={700} transform={`rotate(-90 ${p.x + 1.8} 22)`}>
        {tilde ? '~' : ''}
        {text === '1' ? 'TX→1' : text === '0' ? 'RX←0' : text}
      </text>
    );
  };
  const silkBottom = (pin: string, label: string) => {
    const p = UNO_PIN_XY[pin];
    return (
      <text key={'s' + pin} x={p.x + 1.8} y={188} fontSize={label.length > 3 ? 4.6 : 5.6} textAnchor="start" fill={SILK} fontFamily="Arial, sans-serif" fontWeight={700} transform={`rotate(-90 ${p.x + 1.8} 188)`}>
        {label}
      </text>
    );
  };
  return (
    <g>
      <defs>
        <filter id="unoGlow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation={3} />
        </filter>
        <linearGradient id="unoUsb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9ecef" />
          <stop offset="0.5" stopColor="#b8bec4" />
          <stop offset="1" stopColor="#8d959c" />
        </linearGradient>
        <linearGradient id="unoChip" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a2a2a" />
          <stop offset="1" stopColor="#111" />
        </linearGradient>
        <linearGradient id="unoXtal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4f4f4" />
          <stop offset="1" stopColor="#9da3a8" />
        </linearGradient>
      </defs>
      {/* PCB */}
      <path d={OUTLINE} fill={PCB} stroke={PCB_DARK} strokeWidth={1.2} />
      {/* faint traces */}
      <g stroke="#00a1aa" strokeWidth={1.1} fill="none" opacity={0.55}>
        <path d={`M ${UNO_BX + 110} 15 V 40 L ${UNO_BX + 140} 70 H ${UNO_BX + 200} L ${UNO_BX + 215} 120`} />
        <path d={`M ${UNO_BX + 150} 15 V 32 L ${UNO_BX + 172} 54 H ${UNO_BX + 236}`} />
        <path d={`M ${UNO_BX + 200} 195 V 172 L ${UNO_BX + 186} 158`} />
        <path d={`M ${UNO_BX + 240} 195 V 176 H ${UNO_BX + 252} V 150`} />
        <path d={`M ${UNO_BX + 60} 70 H ${UNO_BX + 92} L ${UNO_BX + 104} 82 V 120`} />
        <path d={`M ${UNO_BX + 130} 195 V 182 L ${UNO_BX + 120} 172 H ${UNO_BX + 90}`} />
      </g>
      {/* mounting holes */}
      {[
        [UNO_BX + 55, 200],
        [UNO_BX + 60, 10],
        [UNO_BX + 260, 180],
        [UNO_BX + 260, 70],
      ].map(([x, y], i) => (
        <g key={'h' + i}>
          <circle cx={x} cy={y} r={6.2} fill="#d7c17a" />
          <circle cx={x} cy={y} r={3.8} fill="#1b1f22" />
        </g>
      ))}
      {/* USB-B jack (overhangs 0.25") */}
      <g>
        <title>USB-B: 5 V power and serial port (ATmega16U2) to the PC</title>
        <rect x={0} y={38} width={64} height={48} rx={1.5} fill="url(#unoUsb)" stroke="#6b7278" />
        <rect x={2} y={44} width={22} height={36} fill="#4a5056" />
        <rect x={6} y={52} width={14} height={20} fill="#f3f3f3" />
        <line x1={30} y1={40} x2={30} y2={84} stroke="#8b9399" strokeWidth={0.7} />
      </g>
      {/* DC barrel jack */}
      <g>
        <title>DC jack 2.1 mm, 7–12 V (centre positive)</title>
        <rect x={6} y={136} width={56} height={36} rx={2} fill="#141414" stroke="#000" />
        <rect x={6} y={142} width={10} height={24} fill="#0b0b0b" />
        <circle cx={11} cy={154} r={4} fill="#2e2e2e" stroke="#555" strokeWidth={0.5} />
      </g>
      {/* voltage regulator + capacitors */}
      <rect x={UNO_BX + 50} y={108} width={18} height={14} fill="#1a1a1a" />
      <rect x={UNO_BX + 50} y={104} width={18} height={4} fill="#c0c5ca" />
      {[
        [UNO_BX + 78, 128],
        [UNO_BX + 94, 128],
      ].map(([x, y], i) => (
        <g key={'c' + i}>
          <circle cx={x} cy={y} r={7} fill="#c8ccd0" stroke="#8a9096" />
          <path d={`M ${x - 7} ${y} A 7 7 0 0 1 ${x} ${y - 7}`} fill="none" stroke="#2c62b5" strokeWidth={2.2} />
        </g>
      ))}
      {/* reset button */}
      <g>
        <title>RESET</title>
        <rect x={UNO_BX + 8} y={8} width={18} height={18} rx={1} fill="#c9ced2" stroke="#7f878d" />
        <circle cx={UNO_BX + 17} cy={17} r={5.5} fill="#d7332b" stroke="#8a1c16" />
        <text x={UNO_BX + 17} y={33} fontSize={5} textAnchor="middle" fill={SILK} fontFamily="Arial" fontWeight={700}>
          RESET
        </text>
      </g>
      {/* ATmega16U2 (USB-serial) and its ICSP */}
      <rect x={UNO_BX + 50} y={50} width={20} height={20} fill="url(#unoChip)" transform={`rotate(45 ${UNO_BX + 60} 60)`} />
      <g fill="#111" stroke="#000" strokeWidth={0.4}>
        {[0, 1, 2].map((i) => [0, 1].map((j) => <rect key={`i${i}${j}`} x={UNO_BX + 72 + i * 10 - 3} y={20 + j * 10 - 3} width={6} height={6} />))}
      </g>
      {/* 16 MHz crystal (oscillator of the 328P) */}
      <g>
        <title>16 MHz crystal</title>
        <rect x={UNO_BX + 126} y={92} width={30} height={12} rx={6} fill="url(#unoXtal)" stroke="#7e858b" />
        <text x={UNO_BX + 141} y={100} fontSize={4.5} textAnchor="middle" fill="#555">
          16.000
        </text>
      </g>
      {/* ATmega328P-PU in a DIP-28 socket */}
      <g>
        <title>ATmega328P-PU — 16 MHz, 32 KB flash, 2 KB SRAM, 1 KB EEPROM</title>
        <rect x={UNO_BX + 112} y={124} width={146} height={44} rx={1.5} fill="#1d1d1d" />
        <rect x={UNO_BX + 116} y={130} width={138} height={32} rx={1} fill="url(#unoChip)" />
        {Array.from({ length: 14 }, (_, i) => (
          <g key={'dip' + i}>
            <rect x={UNO_BX + 120 + i * 10} y={126} width={3.4} height={4} fill="#c2c6ca" />
            <rect x={UNO_BX + 120 + i * 10} y={162} width={3.4} height={4} fill="#c2c6ca" />
          </g>
        ))}
        <circle cx={UNO_BX + 121} cy={146} r={3} fill="#0b0b0b" />
        <text x={UNO_BX + 186} y={143} fontSize={7.5} textAnchor="middle" fill="#b9b9b9" fontFamily="Arial" letterSpacing={0.6}>
          ATMEGA328P-PU
        </text>
        <text x={UNO_BX + 186} y={153} fontSize={5} textAnchor="middle" fill="#8c8c8c" fontFamily="Arial">
          1932 AU
        </text>
      </g>
      {/* ICSP of the 328P */}
      <g fill="#111" stroke="#000" strokeWidth={0.4}>
        <title>ICSP (MISO, SCK, RESET / VCC, MOSI, GND)</title>
        {[0, 1].map((i) => [0, 1, 2].map((j) => <rect key={`p${i}${j}`} x={UNO_BX + 246 + i * 10 - 3} y={95 + j * 10 - 3} width={6} height={6} />))}
      </g>
      <text x={UNO_BX + 251} y={88} fontSize={4.6} textAnchor="middle" fill={SILK} fontFamily="Arial" fontWeight={700}>
        ICSP
      </text>
      {/* silkscreen: name and section titles (no trademarked logo) */}
      <text x={UNO_BX + 196} y={96} fontSize={15} textAnchor="middle" fill={SILK} fontFamily="Arial Black, Arial, sans-serif" fontWeight={900} letterSpacing={1}>
        UNO
      </text>
      <text x={UNO_BX + 222} y={96} fontSize={8} fill={SILK} fontFamily="Arial, sans-serif" fontWeight={700}>
        R3
      </text>
      <text x={UNO_BX + 165} y={47} fontSize={5.4} textAnchor="middle" fill={SILK} fontFamily="Arial" fontWeight={700} letterSpacing={0.5}>
        DIGITAL (PWM ~)
      </text>
      <line x1={UNO_BX + 112} y1={42} x2={UNO_BX + 250} y2={42} stroke={SILK} strokeWidth={0.7} />
      <text x={UNO_BX + 150} y={174} fontSize={5.4} textAnchor="middle" fill={SILK} fontFamily="Arial" fontWeight={700} letterSpacing={0.5}>
        POWER
      </text>
      <text x={UNO_BX + 225} y={174} fontSize={5.4} textAnchor="middle" fill={SILK} fontFamily="Arial" fontWeight={700} letterSpacing={0.5}>
        ANALOG IN
      </text>
      <text x={UNO_BX + 32} y={204} fontSize={4.2} fill={SILK} fontFamily="Arial" opacity={0.85}>
        MADE IN ITALY
      </text>
      {/* LEDs: L (D13 through the op-amp buffer), TX, RX (16U2 serial traffic), ON */}
      <Led x={UNO_BX + 92} y={46} color="#ffb020" on={on ? Number(v?.l ?? 0) : 0} label="L" title="L — follows pin 13" />
      <Led x={UNO_BX + 92} y={62} color="#ffb020" on={on && v?.tx ? 1 : 0} label="TX" title="TX — the board sends on the USB serial port" />
      <Led x={UNO_BX + 92} y={74} color="#ffb020" on={on && v?.rx ? 1 : 0} label="RX" title="RX — the board receives from the USB serial port" below />
      <Led x={UNO_BX + 240} y={74} color="#38e05a" on={on ? 1 : 0} label="ON" title="ON — power LED" />
      {/* female headers */}
      <Header x={UNO_PIN_XY.SCL.x} y={10} n={10} />
      <Header x={UNO_PIN_XY.D7.x} y={10} n={8} />
      <Header x={UNO_PIN_XY.IOREF.x - 10} y={200} n={8} />
      <Header x={UNO_PIN_XY.A0.x} y={200} n={6} />
      {/* NC pin of the power header */}
      <rect x={UNO_PIN_XY.IOREF.x - 12.6} y={197.4} width={5.2} height={5.2} fill="#050505" stroke="#2c2c2c" strokeWidth={0.5} />
      {UNO_DIGITAL.map((p) => hole(p.pin, p.num, p.kind))}
      {[...UNO_POWER, ...UNO_ANALOG].map((p) => hole(p.pin, p.num, p.kind))}
      {UNO_DIGITAL.map((p) => silkTop(p.pin, p.label === 'GND' ? 'GND' : p.label, !!p.caps.pwm))}
      {UNO_POWER.map((p) => silkBottom(p.pin, p.label === '3.3V' ? '3.3V' : p.label === 'Vin' ? 'VIN' : p.label))}
      {UNO_ANALOG.map((p) => silkBottom(p.pin, p.label))}
    </g>
  );
}
