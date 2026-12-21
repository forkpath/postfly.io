import type { ComponentProps } from 'react'

import { Link } from '@tanstack/react-router'

/* 登录 / 注册路由声明了可选的查询参数，营销页的入口一律不带参数。 */
const NO_SEARCH = { redirectTo: undefined, invitationId: undefined, email: undefined }

export function AuthLink({
  to,
  ...props
}: { to: '/auth/login' | '/auth/register' } & Omit<ComponentProps<'a'>, 'href'>) {
  return <Link to={to} search={NO_SEARCH} {...props} />
}
