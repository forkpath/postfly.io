import { createFileRoute, redirect } from '@tanstack/react-router'

/* /support 没有自己的页面，进入 FAQ */
export const Route = createFileRoute('/_marketing/support/')({
  beforeLoad: () => {
    throw redirect({ to: '/support/faq' })
  }
})
