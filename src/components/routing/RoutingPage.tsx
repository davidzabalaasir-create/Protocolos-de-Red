import { BookOpen, Dumbbell, Scale, Waypoints } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { TOPICS } from '../../data/routing'
import { useT } from '../../i18n'
import { DistanceTab } from './DistanceTab'
import { LearnTab } from './LearnTab'
import { PracticeTab } from './PracticeTab'
import { SimulatorTab } from './SimulatorTab'

type Tab = 'aprende' | 'simulador' | 'distancias' | 'practicar'
const TABS: [Tab, string, typeof BookOpen][] = [
  ['aprende', 'Aprende', BookOpen],
  ['simulador', 'Simulador', Waypoints],
  ['distancias', 'Distancias', Scale],
  ['practicar', 'Practicar', Dumbbell],
]

/** #simulador, #distancias, #practicar, or a topic of the first tab: #ospf, #rip… */
function fromHash(): { tab: Tab; topic: string } {
  const h = location.hash.slice(1)
  const tab = TABS.find(([id]) => id === h)?.[0] ?? 'aprende'
  return { tab, topic: TOPICS.some((x) => x.id === h) ? h : TOPICS[0].id }
}

export function RoutingPage() {
  const t = useT()
  const [view, setView] = useState(fromHash)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    const on = () => setView(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const go = (tab: Tab, topic = view.topic) => {
    setView({ tab, topic })
    const hash = tab !== 'aprende' ? `#${tab}` : topic === TOPICS[0].id ? '' : `#${topic}`
    history.replaceState(null, '', `/enrutamiento/${hash}`)
  }
  const move = (dir: number) => {
    const i = TABS.findIndex(([id]) => id === view.tab)
    const next = TABS[(i + dir + TABS.length) % TABS.length][0]
    go(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h1 className="text-2xl font-bold">{t('Enrutamiento')}</h1>
        <p className="text-sm text-muted">{t('Cómo aprenden rutas los routers (RIP, OSPF, EIGRP, BGP) y cómo deciden cuál usar: prefijo, distancia administrativa y métrica.')}</p>
      </div>
      <div role="tablist" aria-label={t('Herramientas de enrutamiento')} className="flex max-w-full flex-wrap gap-0.5 self-start rounded-lg border border-line bg-panel p-1.5">
        {TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[id] = el
            }}
            id={`routing-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={view.tab === id}
            aria-controls="routing-panel"
            tabIndex={view.tab === id ? 0 : -1}
            onClick={() => go(id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') move(1)
              else if (e.key === 'ArrowLeft') move(-1)
            }}
            className="flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs font-bold tracking-wider uppercase hover:bg-panel-2 aria-selected:bg-accent aria-selected:text-accent-fg sm:px-3"
          >
            <Icon aria-hidden className="size-4" />
            {t(label)}
          </button>
        ))}
      </div>
      <div id="routing-panel" role="tabpanel" aria-labelledby={`routing-tab-${view.tab}`}>
        {view.tab === 'aprende' && <LearnTab topic={view.topic} onTopic={(id) => go('aprende', id)} />}
        {view.tab === 'simulador' && <SimulatorTab />}
        {view.tab === 'distancias' && <DistanceTab />}
        {view.tab === 'practicar' && <PracticeTab />}
      </div>
    </div>
  )
}
