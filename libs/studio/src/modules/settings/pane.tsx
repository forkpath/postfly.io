import type { ReactNode } from 'react'

/** A page of the settings dialog: its heading, one line on what it is for, and its cards. */
export function Pane({
  title,
  description,
  children
}: {
  readonly title: string
  readonly description: string
  readonly children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1 pr-8">
        <h2 className="text-foreground text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="text-muted-foreground text-sm">{description}</p>
      </header>
      <div className="grid gap-6">{children}</div>
    </section>
  )
}
