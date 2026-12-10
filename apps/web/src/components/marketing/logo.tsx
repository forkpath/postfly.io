import { Link } from '@tanstack/react-router'

/* Postfly 标志「管道环」单色版，颜色跟随 currentColor（母版与几何说明见 docs/brand） */
export const LogoSVG = (props: React.SVGProps<SVGSVGElement>) => {
  return (
    <svg width="16" height="24" viewBox="0 0 8 12" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path
        d="M0 1A1 1 0 0 1 1 0H4A4 4 0 0 1 4 8H3A1 1 0 0 0 2 9V11A1 1 0 0 1 0 11Z M0 4A3 3 0 1 0 6 4A3 3 0 1 0 0 4Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <circle cx="1" cy="4" r="1" fill="currentColor" />
    </svg>
  )
}

/* 定制字标 postfly 的单线路径，笔画 0.8（母版见 docs/brand/svg/wordmark-*.svg） */
const WORDMARK = [
  'M0.4 2.6 V-2.5',
  'M0.4 -2.5 A2.1 2.1 0 1 1 1.295 -0.78',
  'M6.3 -2.5 A2.1 2.1 0 1 1 10.5 -2.5 A2.1 2.1 0 1 1 6.3 -2.5',
  'M15.069 -4.043 A1.55 1.05 0 1 0 13.7 -2.5 A1.55 1.05 0 1 1 12.331 -0.957',
  'M17.9 -6.5 V-1.65 A1.25 1.25 0 0 0 19.15 -0.4 H19.6',
  'M21 0 V-5.65 A1.45 1.45 0 0 1 22.45 -7.1 H22.8',
  'M16.55 -4.6 H22.45',
  'M24.5 -7.5 V-1.65 A1.25 1.25 0 0 0 25.75 -0.4 H26.2',
  'M27.6 -5 V-2.5 A2.1 2.1 0 0 0 31.8 -2.5',
  'M31.8 -5 V0.6 A1.6 1.6 0 0 1 30.2 2.2 H29.7'
]

export const WordmarkSVG = (props: React.SVGProps<SVGSVGElement>) => {
  return (
    <svg width="77" height="24" viewBox="0 -7.5 32.2 10.1" fill="none" xmlns="http://www.w3.org/2000/svg" {...props}>
      {WORDMARK.map(d => (
        <path key={d} d={d} stroke="currentColor" strokeWidth="0.8" />
      ))}
    </svg>
  )
}

/* 带字标的 Logo 链接 */
export const Logo = () => {
  return (
    <Link to="/" aria-label="Postfly" className="flex items-center gap-2.5">
      <LogoSVG />
      <WordmarkSVG className="h-5 w-auto" />
    </Link>
  )
}
