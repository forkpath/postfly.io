import { cn } from '@libs/ui-core'

const STREAMS = [
  'M20 60 C 220 70, 330 200, 470 250',
  'M120 10 C 240 60, 360 180, 470 250',
  'M300 0 C 330 80, 410 190, 470 250',
  'M0 250 C 160 250, 320 250, 470 250',
  'M40 420 C 200 400, 340 300, 470 250'
]
const FALLS = [
  'M500 250 C 620 220, 700 300, 730 520',
  'M500 250 C 600 250, 640 340, 650 520',
  'M500 250 C 580 280, 580 380, 570 520',
  'M500 250 C 660 190, 800 280, 830 520',
  'M500 250 C 700 170, 880 260, 920 500'
]

/* 无 WebGL 或场景加载前显示的静态插画：细流汇入 Logo，再散成飞瀑 */
export function HeroFallback({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 960 540"
      preserveAspectRatio="xMidYMid slice"
      className={cn('text-primary absolute inset-0 size-full', className)}
      data-testid="hero-fallback"
      aria-hidden
    >
      <defs>
        <radialGradient id="hero-fallback-glow">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.35" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="485" cy="250" r="190" fill="url(#hero-fallback-glow)" />
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        {STREAMS.map(d => (
          <path key={d} d={d} strokeWidth="1.5" opacity="0.45" />
        ))}
        {FALLS.map((d, index) => (
          <path key={d} d={d} strokeWidth={6 + index * 2} opacity="0.16" />
        ))}
      </g>
      <g transform="translate(455 205) scale(11)">
        <path
          d="M0 1A1 1 0 0 1 1 0H4A4 4 0 0 1 4 8H3A1 1 0 0 0 2 9V11A1 1 0 0 1 0 11Z M0 4A3 3 0 1 0 6 4A3 3 0 1 0 0 4Z"
          fill="currentColor"
          fillRule="evenodd"
          opacity="0.9"
        />
        <circle cx="1" cy="4" r="1" fill="currentColor" opacity="0.9" />
      </g>
    </svg>
  )
}
