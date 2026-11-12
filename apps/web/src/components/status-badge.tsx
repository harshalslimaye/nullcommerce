import type { Tone } from '../lib/scans';

const toneClass: Record<Tone, string> = {
  progress: 'bg-olive-bg text-olive',
  olive: 'bg-olive-bg text-olive',
  terra: 'bg-terra-bg text-terra',
  stone: 'bg-stone-bg text-stone',
  brick: 'bg-brick-bg text-brick',
};

// A status dot. "progress" pulses, for work still running.
export const StatusDot = ({ tone, size = 8 }: { tone: Tone; size?: number }) => (
  <span
    aria-hidden="true"
    className={`inline-block shrink-0 rounded-full ${
      tone === 'progress' ? 'animate-pulse-ring bg-progress' : 'bg-current'
    }`}
    style={{ width: size, height: size }}
  />
);

export const StatusBadge = ({
  tone,
  label,
  dotSize = 8,
}: {
  tone: Tone;
  label: string;
  dotSize?: number;
}) => (
  <span
    className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[13px] font-medium ${toneClass[tone]}`}
  >
    <StatusDot tone={tone} size={dotSize} />
    {label}
  </span>
);
