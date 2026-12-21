import { Reveal } from '~/components/marketing/ui/reveal'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

const STATS = ['types', 'clients', 'ways', 'interval'] as const

/* Hero 下方的事实条：用产品本身的数字建立第一印象 */
export function Proof() {
  const { t } = useSiteTranslation()
  return (
    <section className="mx-auto w-full max-w-6xl px-5 md:px-8">
      <Reveal className="glass rounded-xl p-6 md:p-8">
        <h2 className="text-muted-foreground text-center text-sm font-semibold">{t('proof.title')}</h2>
        <dl className="mt-6 grid grid-cols-2 gap-6 md:grid-cols-4">
          {STATS.map(stat => (
            <div key={stat} className="flex flex-col-reverse items-center gap-1 text-center">
              <dt className="text-muted-foreground max-w-[13rem] text-sm">{t(`proof.stats.${stat}.label`)}</dt>
              <dd className="text-primary text-4xl font-bold tracking-tight md:text-5xl">
                {t(`proof.stats.${stat}.value`)}
              </dd>
            </div>
          ))}
        </dl>
      </Reveal>
    </section>
  )
}
