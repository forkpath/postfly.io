import { createFileRoute, redirect } from '@tanstack/react-router'

/* 旧地址 /contact（产品内的「联系我们」仍指向这里）跳到 Support › Contact us */
export const Route = createFileRoute('/_marketing/contact')({
  beforeLoad: () => {
    throw redirect({ to: '/support/contact' })
  }
})
