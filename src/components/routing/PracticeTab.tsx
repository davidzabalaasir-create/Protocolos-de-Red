import { useRef, useState } from 'react'
import { useT } from '../../i18n'
import { makeExercise, routeText, type Exercise } from '../../lib/routing'
import { Button } from '../ui/Button'
import { Card } from './ui'

const KINDS: [Exercise['kind'] | 'all', string][] = [
  ['all', 'De todo'],
  ['route', 'Elegir ruta'],
  ['ospf', 'Coste OSPF'],
  ['rip', 'Saltos RIP'],
  ['eigrp', 'Sucesor factible'],
]

/** Random exercises with the solution explained. */
export function PracticeTab() {
  const t = useT()
  const [kind, setKind] = useState<Exercise['kind'] | 'all'>('all')
  const [ex, setEx] = useState(() => makeExercise())
  const [given, setGiven] = useState<number | null>(null)
  const [score, setScore] = useState({ ok: 0, total: 0 })
  const [streak, setStreak] = useState(0)
  const nextRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const ok = given === ex.answer

  const renew = (k: typeof kind) => {
    setEx(makeExercise(Math.random, k === 'all' ? undefined : k))
    setGiven(null)
  }
  const answer = (i: number) => {
    const right = i === ex.answer
    setGiven(i)
    setScore((s) => ({ ok: s.ok + (right ? 1 : 0), total: s.total + 1 }))
    setStreak((s) => (right ? s + 1 : 0))
    setTimeout(() => nextRef.current?.focus(), 0)
  }

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <div role="group" aria-label={t('Tipo de ejercicio')} className="flex flex-wrap gap-1.5">
        {KINDS.map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            aria-pressed={kind === id}
            onClick={() => {
              setKind(id)
              renew(id)
            }}
          >
            {t(label)}
          </Button>
        ))}
      </div>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>{t('Aciertos: {ok} de {total}', score)}</span>
          <span>{t('Racha: {n}', { n: streak })}</span>
        </div>
        <h2 ref={titleRef} tabIndex={-1} className="text-lg font-bold outline-none">
          {t(ex.q.key, ex.q.vars)}
        </h2>
        {ex.routes && <pre className="rounded-md border border-line bg-bg p-3 text-[13px] leading-loose whitespace-pre-wrap">{ex.routes.map(routeText).join('\n')}</pre>}
        <div role="group" aria-label={t('Respuestas')} className="flex flex-wrap gap-2">
          {ex.options.map((o, i) => (
            <Button key={o} disabled={given !== null} aria-pressed={given === i} onClick={() => answer(i)} className="normal-case">
              {t(o)}
            </Button>
          ))}
        </div>
        <div aria-live="polite" className="flex flex-col gap-2">
          {given !== null && (
            <>
              <p className={`font-bold ${ok ? 'text-[var(--k-tcp)]' : 'text-[var(--k-err)]'}`}>{ok ? t('¡Correcto!') : t('No es correcto. La respuesta es {a}.', { a: t(ex.options[ex.answer]) })}</p>
              <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm leading-relaxed">
                {ex.how.map((m) => (
                  <li key={m.key}>{t(m.key, m.vars)}</li>
                ))}
              </ol>
            </>
          )}
        </div>
        {given !== null && (
          <Button
            ref={nextRef}
            variant="primary"
            className="self-start"
            onClick={() => {
              renew(kind)
              setTimeout(() => titleRef.current?.focus(), 0)
            }}
          >
            {t('Siguiente ejercicio')}
          </Button>
        )}
      </Card>
    </div>
  )
}
