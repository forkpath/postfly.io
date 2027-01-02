import type { ReactNode } from 'react'

import { Check, FileText, Play, Share2, Sparkles, WifiOff } from 'lucide-react'
import { motion } from 'motion/react'

import { cn } from '@libs/ui-core'

import { LogoSVG } from '~/components/marketing/layout/logo'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

/* 「跟着一条灵感走过五块屏幕」里各设备屏幕上的示意界面。全部是静态示意，不读取真实数据。 */

export function Thumb({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div
      className={cn(
        'from-primary/35 via-primary/15 to-wall-2 relative overflow-hidden rounded-sm bg-gradient-to-br',
        className
      )}
    >
      <div className="bg-primary/40 absolute -bottom-3 left-1/4 size-10 rotate-45 rounded-[3px]" />
      <div className="bg-primary/30 absolute -bottom-5 left-1/2 size-12 rotate-45 rounded-[3px]" />
      {children}
    </div>
  )
}

function Line({ className }: { className?: string }) {
  return <div className={cn('bg-foreground/15 h-1.5 rounded-full', className)} />
}

function Pop({
  active,
  delay = 0.5,
  children,
  className
}: {
  active: boolean
  delay?: number
  children: ReactNode
  className?: string
}) {
  return (
    <motion.div
      className={className}
      initial={false}
      animate={active ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.92, y: 6 }}
      transition={{ duration: 0.35, delay: active ? delay : 0, ease: [0.2, 0, 0, 1] }}
    >
      {children}
    </motion.div>
  )
}

function Progress({ active, className }: { active: boolean; className?: string }) {
  return (
    <div className={cn('bg-foreground/10 h-1.5 overflow-hidden rounded-full', className)}>
      <motion.div
        className="bg-primary h-full rounded-full"
        initial={false}
        animate={{ width: active ? '100%' : '8%' }}
        transition={{ duration: active ? 2.6 : 0.2, delay: active ? 0.5 : 0, ease: 'easeInOut' }}
      />
    </div>
  )
}

/* 浏览器窗口外框 */
export function WindowFrame({ children, url, className }: { children: ReactNode; url?: string; className?: string }) {
  return (
    <div className={cn('glass-strong flex flex-col overflow-hidden rounded-lg', className)}>
      <div className="border-foreground/10 flex items-center gap-1.5 border-b px-3 py-2">
        <span className="bg-foreground/20 size-2 rounded-full" />
        <span className="bg-foreground/20 size-2 rounded-full" />
        <span className="bg-foreground/20 size-2 rounded-full" />
        {url && (
          <span className="bg-foreground/8 text-muted-foreground ml-2 flex-1 truncate rounded-full px-3 py-0.5 text-[10px]">
            {url}
          </span>
        )}
      </div>
      <div className="relative flex-1">{children}</div>
    </div>
  )
}

export function PhoneFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('glass-strong relative overflow-hidden rounded-[30px] p-1.5', className)}>
      <div className="bg-background/70 relative size-full overflow-hidden rounded-[24px]">
        <div className="bg-foreground/80 absolute top-1.5 left-1/2 z-10 h-3.5 w-14 -translate-x-1/2 rounded-full" />
        {children}
      </div>
    </div>
  )
}

export function ExtensionScreen({ active }: { active: boolean }) {
  const { t } = useSiteTranslation()
  return (
    <div className="flex h-full flex-col gap-2.5 p-4">
      <div className="flex items-center gap-2">
        <span className="bg-primary/30 size-7 rounded-full" />
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold">{t('journey.mock.threadAuthor')}</span>
          <Line className="w-12" />
        </div>
      </div>
      <p className="text-[12px] leading-snug font-medium">{t('journey.mock.threadText')}</p>
      <Thumb className="min-h-0 flex-1">
        <span className="glass-on-media absolute bottom-2 left-2 flex size-6 items-center justify-center rounded-full">
          <Play className="size-3" />
        </span>
      </Thumb>
      <Pop
        active={active}
        delay={0.3}
        className="glass-strong absolute top-3 right-3 flex w-40 flex-col gap-2 rounded-md p-2.5"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
          <LogoSVG className="text-primary h-3.5 w-auto" />
          Postfly
        </div>
        <div className="bg-primary text-primary-foreground relative h-7 overflow-hidden rounded-[6px] text-[11px] font-medium">
          <motion.span
            className="absolute inset-0 flex items-center justify-center"
            initial={false}
            animate={{ opacity: active ? [1, 1, 0] : 1 }}
            transition={{ duration: 1.8, times: [0, 0.8, 1] }}
          >
            {t('journey.mock.saveToPostfly')}
          </motion.span>
          <motion.span
            className="absolute inset-0 flex items-center justify-center gap-1"
            initial={false}
            animate={{ opacity: active ? [0, 0, 1] : 0 }}
            transition={{ duration: 1.8, times: [0, 0.8, 1] }}
          >
            <Check className="size-3" />
            {t('journey.mock.saved')}
          </motion.span>
        </div>
      </Pop>
    </div>
  )
}

export function PhoneScreen({ mode }: { mode: 'idle' | 'catch' | 'ship' }) {
  const { t } = useSiteTranslation()
  return (
    <div className="relative flex h-full flex-col gap-2 px-3 pt-8 pb-3">
      <span className="text-[11px] font-semibold">{t('journey.mock.library')}</span>
      <div className="grid grid-cols-2 gap-1.5">
        <Thumb className="aspect-square" />
        <Thumb className="aspect-square" />
        <Thumb className="aspect-square" />
        <div className="bg-foreground/8 flex aspect-square items-center justify-center rounded-sm">
          <FileText className="text-muted-foreground size-4" />
        </div>
      </div>

      <Pop
        active={mode === 'catch'}
        delay={0.25}
        className="glass-strong absolute inset-x-1.5 bottom-1.5 flex flex-col gap-2.5 rounded-[20px] p-3"
      >
        <div className="text-muted-foreground flex items-center gap-1.5 text-[10px] font-semibold">
          <Share2 className="size-3" />
          {t('journey.mock.shareSheet')}
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-primary text-primary-foreground shadow-primary-glow flex size-9 items-center justify-center rounded-[10px]">
            <LogoSVG className="h-4 w-auto" />
          </span>
          <span className="bg-foreground/10 size-9 rounded-[10px]" />
          <span className="bg-foreground/10 size-9 rounded-[10px]" />
        </div>
        <span className="text-[10px] font-medium">{t('journey.mock.uploading')}</span>
        <Progress active={mode === 'catch'} />
      </Pop>

      <div className="absolute inset-x-1.5 top-7 flex flex-col gap-1.5">
        <Pop active={mode === 'ship'} delay={0.3} className="glass-strong flex items-center gap-2 rounded-[14px] p-2">
          <span className="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-full">
            <Check className="size-3" />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[10px] font-semibold">{t('journey.mock.posted')}</span>
            <span className="text-muted-foreground text-[9px]">{t('journey.mock.friday')}</span>
          </div>
        </Pop>
        <Pop active={mode === 'ship'} delay={0.9} className="glass-strong flex flex-col gap-1.5 rounded-[14px] p-2">
          <span className="text-[10px] font-semibold">{t('journey.mock.kitReady')}</span>
          <span className="bg-primary text-primary-foreground w-fit rounded-[5px] px-2.5 py-1 text-[9px] font-medium">
            {t('journey.mock.openApp')}
          </span>
        </Pop>
      </div>
    </div>
  )
}

export function WebScreen({ active }: { active: boolean }) {
  const { t } = useSiteTranslation()
  return (
    <div className="flex h-full">
      <div className="border-foreground/10 bg-background/60 flex w-12 flex-col items-center gap-2 border-r py-3">
        {[0, 1, 2, 3, 4].map(index => (
          <span
            key={index}
            className={cn('size-5 rounded-[5px]', index === 1 ? 'bg-foreground/20' : 'bg-foreground/8')}
          />
        ))}
      </div>
      <div className="bg-background/60 flex min-w-0 flex-1 flex-col gap-2 p-3">
        <span className="border-foreground/10 -mx-3 -mt-3 border-b px-3 py-2 text-[11px] font-semibold">
          {t('journey.mock.library')}
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          <div className="relative">
            <Thumb className="aspect-[4/3]" />
            <Pop
              active={active}
              delay={0.3}
              className="bg-primary text-primary-foreground absolute -top-1.5 -right-1 rounded-full px-1.5 py-0.5 text-[8px] font-semibold"
            >
              {t('journey.mock.justAdded')}
            </Pop>
          </div>
          <Thumb className="aspect-[4/3]" />
          <Thumb className="aspect-[4/3]" />
        </div>
        <Pop
          active={active}
          delay={0.8}
          className="border-foreground/10 mt-auto flex flex-col gap-1.5 rounded-md border p-2.5"
        >
          <span className="text-primary flex items-center gap-1 text-[10px] font-semibold">
            <Sparkles className="size-3" />
            {t('journey.mock.aiDraft')}
          </span>
          <p className="text-[11px] leading-snug">{t('journey.mock.draftText')}</p>
          <div className="flex items-center gap-1">
            <span className="bg-primary/60 size-3.5 rounded-full" />
            <span className="bg-wall-3 -ml-1.5 size-3.5 rounded-full" />
            <Line className="ml-1 w-10" />
          </div>
        </Pop>
      </div>
    </div>
  )
}

export function DesktopScreen({ active }: { active: boolean }) {
  const { t } = useSiteTranslation()
  return (
    <div className="flex h-full gap-3 p-3">
      <div className="bg-foreground/85 relative flex aspect-[9/16] h-full shrink-0 items-end justify-center overflow-hidden rounded-sm p-1.5">
        <Thumb className="absolute inset-0 rounded-none opacity-80" />
        <span className="glass-on-media relative rounded-[5px] px-1.5 py-0.5 text-[7px] leading-tight font-medium">
          {t('ai.cards.subtitles.sample')}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="bg-foreground/8 text-muted-foreground flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold">
          <WifiOff className="size-2.5" />
          {t('journey.mock.offline')}
        </span>
        <div className="flex flex-col gap-1">
          {[70, 100, 55].map((width, index) => (
            <div key={width} className="bg-foreground/8 h-3.5 rounded-[4px]">
              <div
                className={cn('h-full rounded-[4px]', index === 1 ? 'bg-primary/50' : 'bg-primary/25')}
                style={{ width: `${width}%` }}
              />
            </div>
          ))}
        </div>
        <div className="mt-auto flex flex-col gap-1.5">
          <span className="text-[10px] font-semibold">{t('journey.mock.exporting')}</span>
          <Progress active={active} />
        </div>
      </div>
    </div>
  )
}
