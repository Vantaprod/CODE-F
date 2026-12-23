'use client';

export function Watermark({ text = 'XYROX-CORE' }: { text?: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-40 flex select-none items-center justify-center overflow-hidden"
      style={{
        filter: 'blur(4px)',
        opacity: 0.32,
      }}
    >
      <span
        className="cf-wm-anim whitespace-nowrap text-center font-bold uppercase text-accent"
        style={{
          fontFamily: 'var(--font-orbitron), ui-monospace, monospace',
          fontSize: 'clamp(36px, 8.5vw, 220px)',
          lineHeight: 1,
          letterSpacing: '0.25em',
        }}
      >
        {text}
      </span>
    </div>
  );
}