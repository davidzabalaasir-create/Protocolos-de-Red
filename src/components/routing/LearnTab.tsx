import { ArrowRight, SquareTerminal } from 'lucide-react'
import { REF_TABLES } from '../../data/reference'
import { TOPICS } from '../../data/routing'
import { useLang, useT } from '../../i18n'
import { appLinkClick } from '../../lib/nav'
import { lessonUrl } from '../../lib/url'
import { Button } from '../ui/Button'
import { Card, DataTable } from './ui'

const link = 'inline-flex min-h-11 items-center gap-2 self-start rounded-lg border border-line-strong bg-panel px-4 text-sm font-bold shadow-sm hover:border-accent hover:bg-panel-2'

/** Theory, one protocol at a time. */
export function LearnTab({ topic, onTopic }: { topic: string; onTopic: (id: string) => void }) {
  const t = useT()
  const lang = useLang()
  const now = TOPICS.find((x) => x.id === topic) ?? TOPICS[0]
  const compare = REF_TABLES.find((x) => x.id === 'igp')!

  return (
    <div className="flex flex-col gap-3">
      <nav aria-label={t('Temas')} className="flex flex-wrap gap-1.5">
        {TOPICS.map((x) => (
          <Button key={x.id} size="sm" aria-pressed={x.id === now.id} onClick={() => onTopic(x.id)}>
            {x.label[lang]}
          </Button>
        ))}
      </nav>

      <div className="grid items-start gap-3 lg:grid-cols-[1fr_minmax(20rem,28rem)]">
        <div className="flex min-w-0 flex-col gap-3">
          <Card title={now.label[lang]}>
            <p className="leading-relaxed">{now.intro[lang]}</p>
            {now.lesson && (
              <a href={lessonUrl(now.lesson)} onClick={appLinkClick} className={link}>
                {t('Ver la lección de {p} paquete a paquete', { p: now.label[lang] })}
                <ArrowRight aria-hidden className="size-4" />
              </a>
            )}
          </Card>
          {now.blocks.map((b) => (
            <Card key={b.title.es} title={b.title[lang]}>
              <ul className="flex flex-col gap-2 text-sm leading-relaxed">
                {b.items.map((i) => (
                  <li key={i.es} className="border-l-2 border-accent pl-3">
                    {i[lang]}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {now.facts && (
            <Card title={t('Ficha')}>
              <dl className="flex flex-col gap-2 text-sm">
                {now.facts.map(([k, v]) => (
                  <div key={k.es} className="border-b border-line pb-2 last:border-0 last:pb-0">
                    <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">{k[lang]}</dt>
                    <dd>{v[lang]}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          {now.config && (
            <Card title={t('Configuración en Cisco IOS')}>
              <pre className="rounded-md border border-line bg-bg p-3 text-[13px] leading-relaxed whitespace-pre-wrap">{now.config}</pre>
              {['conceptos', 'rip', 'ospf', 'eigrp'].includes(now.id) && (
                <a href="/consola/" onClick={appLinkClick} className={link}>
                  <SquareTerminal aria-hidden className="size-4" />
                  {t('Practicarlo en la consola')}
                </a>
              )}
            </Card>
          )}
        </div>
      </div>

      {now.id === 'conceptos' && (
        <Card title={t('Los protocolos, frente a frente')}>
          <DataTable label={t('Los protocolos, frente a frente')} cols={compare.cols.map((c) => t(c))} rows={compare.rows.map((r) => r.c.map((c) => t(c)))} />
        </Card>
      )}
    </div>
  )
}
