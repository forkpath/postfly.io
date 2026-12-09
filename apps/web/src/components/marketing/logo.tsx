import { Link } from '@tanstack/react-router'

/* Postfly 标志「卷页隧道」，颜色跟随 currentColor（母版见 docs/brand） */
export const LogoSVG = (props: React.SVGProps<SVGSVGElement>) => {
  return (
    <svg width="18" height="24" viewBox="14 6 38 52" fill="none" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path
        d="M22 14H34A10 10 0 0 1 34 34H22Z M24.96 31.04V19.28H31.68A5.88 5.88 0 0 1 31.68 31.04Z"
        fill="currentColor"
        fillOpacity="0.25"
        fillRule="evenodd"
      />
      <path d="M18 58V10H34A14 14 0 0 1 48 24" stroke="currentColor" strokeWidth="8" />
      <path d="M48 23.5A14 14 0 0 1 34 38H30" stroke="currentColor" strokeOpacity="0.5" strokeWidth="8" />
    </svg>
  )
}

/* 带文字的 Logo 链接 */
export const Logo = () => {
  return (
    <Link to="/" className="flex items-center gap-2">
      <LogoSVG />
      <span className="text-2xl font-bold tracking-tight">Postfly</span>
    </Link>
  )
}
