import type { FormEvent } from 'react'
import type { ContactField, ContactMessage, ContactTopic } from '~/constants/marketing/contact'
import type { LucideIcon } from 'lucide-react'

import { useState } from 'react'
import { Link } from '@tanstack/react-router'

import { ArrowRight, Clock, LifeBuoy, Mail, Newspaper, Send, Users } from 'lucide-react'

import { Button, cn } from '@libs/ui-web'

import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { CONTACT_TOPICS, contactMailto, validateContact } from '~/constants/marketing/contact'
import { CONTACT_EMAIL, marketingPaths } from '~/constants/marketing/site'

const CHANNELS: readonly { id: 'support' | 'sales' | 'press'; icon: LucideIcon }[] = [
  { id: 'support', icon: LifeBuoy },
  { id: 'sales', icon: Users },
  { id: 'press', icon: Newspaper }
]

const fieldClass =
  'bg-muted placeholder:text-muted-foreground focus-visible:ring-ring/50 aria-invalid:ring-destructive/40 w-full px-4 text-[15px] outline-none focus-visible:ring-[3px] aria-invalid:ring-[3px]'

/* 联系我们页：左侧是联系渠道，右侧是留言表单。目前由访客自己的邮件应用发出留言。 */
export function ContactPage({
  navigate = href => window.location.assign(href)
}: {
  navigate?: (href: string) => void
}) {
  const { t } = useSiteTranslation()
  const [form, setForm] = useState<ContactMessage>({ name: '', email: '', topic: 'support', message: '' })
  const [invalid, setInvalid] = useState<ContactField[]>([])
  const [sent, setSent] = useState(false)

  const update = (patch: Partial<ContactMessage>) => {
    setForm(current => ({ ...current, ...patch }))
    setSent(false)
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const failed = validateContact(form)
    setInvalid(failed)
    if (failed.length > 0) return
    navigate(contactMailto(form, t(`contact.form.topics.${form.topic}`)))
    setSent(true)
  }

  const error = (field: ContactField) =>
    invalid.includes(field) ? (
      <p id={`contact-${field}-error`} className="text-destructive text-sm">
        {t(`contact.form.errors.${field}`)}
      </p>
    ) : null
  const described = (field: ContactField) => (invalid.includes(field) ? `contact-${field}-error` : undefined)

  return (
    <Section className="pt-36 pb-20 md:pt-44">
      <SectionHeading
        as="h1"
        eyebrow={t('contact.eyebrow')}
        title={t('contact.title')}
        subtitle={t('contact.subtitle')}
      />

      <div className="mt-14 grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-4">
          {CHANNELS.map(channel => (
            <button
              key={channel.id}
              type="button"
              onClick={() => update({ topic: channel.id })}
              aria-pressed={form.topic === channel.id}
              className={cn(
                'flex cursor-pointer items-start gap-4 rounded-lg p-5 text-left transition-colors',
                form.topic === channel.id ? 'glass-strong ring-primary ring-2' : 'glass hover:bg-glass-strong'
              )}
            >
              <span className="bg-primary/12 text-primary flex size-11 shrink-0 items-center justify-center rounded-full">
                <channel.icon className="size-5" aria-hidden />
              </span>
              <span className="flex flex-col gap-1">
                <span className="text-[17px] font-semibold tracking-tight">
                  {t(`contact.channels.${channel.id}.title`)}
                </span>
                <span className="text-muted-foreground text-sm">{t(`contact.channels.${channel.id}.body`)}</span>
              </span>
            </button>
          ))}

          <div className="glass-thin flex flex-col gap-3 rounded-lg p-5 text-sm">
            <p className="flex items-center gap-2.5">
              <Clock className="text-primary size-4 shrink-0" aria-hidden />
              {t('contact.responseTime')}
            </p>
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <Mail className="text-primary size-4 shrink-0" aria-hidden />
              {t('contact.emailLabel')}
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="text-primary font-semibold underline-offset-4 hover:underline"
              >
                {CONTACT_EMAIL}
              </a>
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 px-1 text-sm">
            <span className="text-muted-foreground">{t('contact.faqPrompt')}</span>
            <Link
              to={marketingPaths.faq}
              className="text-primary flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
            >
              {t('contact.faqCta')}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>

        <form
          onSubmit={onSubmit}
          noValidate
          className="glass flex flex-col gap-5 rounded-xl p-6 md:p-8"
          aria-label={t('contact.title')}
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <label htmlFor="contact-name" className="text-sm font-semibold">
                {t('contact.form.name')}
              </label>
              <input
                id="contact-name"
                name="name"
                autoComplete="name"
                value={form.name}
                onChange={event => update({ name: event.target.value })}
                placeholder={t('contact.form.namePlaceholder')}
                aria-invalid={invalid.includes('name')}
                aria-describedby={described('name')}
                className={cn(fieldClass, 'h-11 rounded-full')}
              />
              {error('name')}
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="contact-email" className="text-sm font-semibold">
                {t('contact.form.email')}
              </label>
              <input
                id="contact-email"
                name="email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={event => update({ email: event.target.value })}
                placeholder={t('contact.form.emailPlaceholder')}
                aria-invalid={invalid.includes('email')}
                aria-describedby={described('email')}
                className={cn(fieldClass, 'h-11 rounded-full')}
              />
              {error('email')}
            </div>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">{t('contact.form.topic')}</legend>
            <div className="flex flex-wrap gap-2">
              {CONTACT_TOPICS.map((topic: ContactTopic) => (
                <label
                  key={topic}
                  className={cn(
                    'has-focus-visible:ring-ring/50 cursor-pointer rounded-full px-4 py-1.5 text-sm font-semibold transition-colors has-focus-visible:ring-[3px]',
                    form.topic === topic
                      ? 'bg-primary text-primary-foreground'
                      : 'glass-thin text-muted-foreground hover:text-foreground'
                  )}
                >
                  <input
                    type="radio"
                    name="topic"
                    value={topic}
                    checked={form.topic === topic}
                    onChange={() => update({ topic })}
                    className="sr-only"
                  />
                  {t(`contact.form.topics.${topic}`)}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2">
            <label htmlFor="contact-message" className="text-sm font-semibold">
              {t('contact.form.message')}
            </label>
            <textarea
              id="contact-message"
              name="message"
              rows={7}
              value={form.message}
              onChange={event => update({ message: event.target.value })}
              placeholder={t('contact.form.messagePlaceholder')}
              aria-invalid={invalid.includes('message')}
              aria-describedby={described('message')}
              className={cn(fieldClass, 'resize-y rounded-lg py-3')}
            />
            {error('message')}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted-foreground text-xs" role="status">
              {sent ? t('contact.form.sent') : t('contact.form.hint')}
            </p>
            <Button type="submit" size="lg">
              <Send aria-hidden />
              {t('contact.form.submit')}
            </Button>
          </div>
        </form>
      </div>
    </Section>
  )
}
