import { CONTACT_EMAIL } from './site'

export const CONTACT_TOPICS = ['support', 'sales', 'press', 'other'] as const
export type ContactTopic = (typeof CONTACT_TOPICS)[number]

export interface ContactMessage {
  name: string
  email: string
  topic: ContactTopic
  message: string
}

export type ContactField = 'name' | 'email' | 'message'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/* 返回未通过校验的字段，空数组表示可以发送。 */
export function validateContact(input: ContactMessage): ContactField[] {
  const invalid: ContactField[] = []
  if (!input.name.trim()) invalid.push('name')
  if (!EMAIL.test(input.email.trim())) invalid.push('email')
  if (input.message.trim().length < 10) invalid.push('message')
  return invalid
}

/* 目前没有留言接口：把表单内容交给访客自己的邮件应用发出。 */
export function contactMailto(input: ContactMessage, topicLabel: string): string {
  const subject = `[${topicLabel}] ${input.name.trim()}`
  const body = `${input.message.trim()}\n\n${input.name.trim()}\n${input.email.trim()}`
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
