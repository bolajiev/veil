import type { SVGProps } from "react";

export function WaxSeal({ className, ...props }: SVGProps<SVGSVGElement>) {
  const bumps = Array.from({ length: 14 }, (_, index) => index * (360 / 14));
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true" {...props}>
      <defs>
        <radialGradient id="wax-fill" cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#EE6A4C" />
          <stop offset="55%" stopColor="#D8452B" />
          <stop offset="100%" stopColor="#A92C18" />
        </radialGradient>
      </defs>
      <g fill="url(#wax-fill)">
        <circle cx="60" cy="60" r="44" />
        {bumps.map((angle) => {
          const rad = (angle * Math.PI) / 180;
          const cx = 60 + Math.cos(rad) * 41;
          const cy = 60 + Math.sin(rad) * 41;
          return <circle key={angle} cx={cx} cy={cy} r="9.5" />;
        })}
      </g>
      <circle cx="60" cy="60" r="34" fill="none" stroke="rgba(255,246,232,0.42)" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="29.5" fill="none" stroke="rgba(80,12,2,0.35)" strokeWidth="1" strokeDasharray="2 3" />
      <text
        x="60"
        y="73"
        textAnchor="middle"
        fontFamily='"Instrument Serif", Georgia, serif'
        fontSize="40"
        fill="#FBF2E2"
      >
        V
      </text>
    </svg>
  );
}

export function SealMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="seal-mark">
      <circle cx="18" cy="18" r="16" fill="var(--accent)" />
      <circle cx="18" cy="18" r="12.5" fill="none" stroke="rgba(255,247,233,0.55)" strokeWidth="1" strokeDasharray="1.5 2.2" />
      <text
        x="18"
        y="24"
        textAnchor="middle"
        fontFamily='"Instrument Serif", Georgia, serif'
        fontSize="19"
        fill="#FBF2E2"
      >
        V
      </text>
    </svg>
  );
}

export function LockIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className="lock-icon">
      <path
        d="M4.4 7V5.2a3.6 3.6 0 0 1 7.2 0V7M3.2 7h9.6v6.6H3.2V7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ArrowIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 8h9.5M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
