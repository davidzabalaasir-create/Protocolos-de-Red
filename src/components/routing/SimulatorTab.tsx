import { RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useLang, useT } from '../../i18n'
import {
  bellmanFord,
  DEFAULT_AD,
  DEFAULT_LINKS,
  DELAY_US,
  dijkstra,
  eigrpTopology,
  LAN_MBPS,
  lanOf,
  linkBetween,
  ospfCost,
  paths,
  ROUTERS,
  tables,
  type Igp,
  type Link,
  type RouterId,
  type Table,
} from '../../lib/routing'
import { Button } from '../ui/Button'
import { Card, control, DataTable, fieldLabel } from './ui'

const POS: Record<RouterId, [number, number]> = { R1: [60, 170], R2: [220, 60], R3: [430, 60], R4: [300, 270], R5: [580, 170] }
const IGPS: [Igp, string, 'R' | 'O' | 'D'][] = [
  ['rip', 'RIP', 'R'],
  ['ospf', 'OSPF', 'O'],
  ['eigrp', 'EIGRP', 'D'],
]
const SPEEDS = Object.keys(DELAY_US).map(Number).sort((a, b) => a - b)

/** Five routers, three protocols: change a speed or cut a link and see who changes path, and why. */
export function SimulatorTab() {
  const t = useT()
  const lang = useLang()
  const [links, setLinks] = useState<Link[]>(DEFAULT_LINKS)
  const [igp, setIgp] = useState<Igp>('ospf')
  const [src, setSrc] = useState<RouterId>('R1')
  const [dst, setDst] = useState<RouterId>('R5')
  const [fastRef, setFastRef] = useState(false)
  const reference = fastRef ? 10000 : 100

  const all = useMemo(() => Object.fromEntries(IGPS.map(([id]) => [id, tables(links, id, reference)])) as Record<Igp, Record<RouterId, Table>>, [links, reference])
  const found = paths(all[igp], src, dst)
  const used = new Set(found.flatMap((p) => p.slice(1).map((r, i) => linkBetween(links, p[i], r)!.id)))
  const onPath = new Set(found.flat())
  const entry = all[igp][src][dst]
  const code = IGPS.find(([id]) => id === igp)![2]

  const speed = (mbps: number) => (mbps >= 1000 ? `${mbps / 1000} Gb/s` : `${mbps.toLocaleString(lang)} Mb/s`)
  const show = (ps: RouterId[][]) => ps.map((p) => p.join(' → ')).join(t(' y ')) || t('Sin camino')
  const change = (id: string, patch: Partial<Link>) => setLinks((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const summary = src === dst ? t('Es la red del propio router: está conectada.') : show(found)

  /** how the metric adds up, for the first path */
  const math = () => {
    if (!entry || src === dst) return null
    if (igp === 'rip') return t('{n} saltos: los routers que hay que cruzar.', { n: entry.metric })
    if (igp === 'ospf') {
      const costs = found[0].slice(1).map((r, i) => ospfCost(linkBetween(links, found[0][i], r)!.mbps, reference))
      return t('Coste {sum} + {lan} (LAN de destino) = {m}', { sum: costs.join(' + '), lan: ospfCost(LAN_MBPS, reference), m: entry.metric })
    }
    const best = eigrpTopology(links)[src][dst]![0]
    return t('256 × (10⁷ ÷ {kbps} kb/s + {delay} µs ÷ 10) = {m}', { kbps: Math.round(best.minMbps * 1000), delay: best.delayUs, m: entry.metric })
  }

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[1fr_minmax(22rem,30rem)]">
      <div className="flex min-w-0 flex-col gap-3">
        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <div role="group" aria-label={t('Protocolo de enrutamiento')} className="flex gap-1.5">
              {IGPS.map(([id, name]) => (
                <Button key={id} aria-pressed={igp === id} onClick={() => setIgp(id)}>
                  {name}
                </Button>
              ))}
            </div>
            {(
              [
                ['sim-src', 'Desde', src, setSrc],
                ['sim-dst', 'Hasta la LAN de', dst, setDst],
              ] as const
            ).map(([id, label, value, set]) => (
              <div key={id} className="flex flex-col gap-1">
                <label htmlFor={id} className={fieldLabel}>
                  {t(label)}
                </label>
                <select id={id} value={value} onChange={(e) => set(e.target.value as RouterId)} className={control}>
                  {ROUTERS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          {igp === 'ospf' && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={fastRef} onChange={(e) => setFastRef(e.target.checked)} className="size-5 accent-[var(--accent)]" />
              {t('Referencia de 10 Gb/s (auto-cost reference-bandwidth 10000)')}
            </label>
          )}

          <svg viewBox="0 0 640 330" role="img" aria-label={t('Red de 5 routers. Camino de {a} a {b}: {p}', { a: src, b: dst, p: summary })} className="w-full rounded-md border border-line bg-bg">
            {links.map((l) => {
              const [x1, y1] = POS[l.a]
              const [x2, y2] = POS[l.b]
              const active = used.has(l.id)
              const mx = (x1 + x2) / 2
              const my = (y1 + y2) / 2
              return (
                <g key={l.id}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={active ? 'var(--accent)' : l.up ? 'var(--line-strong)' : 'var(--k-err)'} strokeWidth={active ? 7 : 2.5} strokeDasharray={l.up ? undefined : '6 8'} />
                  <rect x={mx - 48} y={my - 13} width={96} height={26} rx={5} fill="var(--panel)" stroke="var(--line)" />
                  <text x={mx} y={my + 5} textAnchor="middle" fontSize="14" fill={l.up ? 'var(--fg)' : 'var(--k-err)'}>
                    {l.up ? speed(l.mbps) : t('caído')}
                  </text>
                </g>
              )
            })}
            {ROUTERS.map((r) => {
              const [cx, cy] = POS[r]
              const on = onPath.has(r)
              return (
                <g key={r}>
                  <circle cx={cx} cy={cy} r={27} fill={on ? 'var(--accent)' : 'var(--panel)'} stroke={on ? 'var(--accent)' : 'var(--line-strong)'} strokeWidth={2.5} />
                  <text x={cx} y={cy + 6} textAnchor="middle" fontSize="17" fontWeight="700" fill={on ? 'var(--accent-fg)' : 'var(--fg)'}>
                    {r}
                  </text>
                  <text x={cx} y={cy < 100 ? cy - 36 : cy + 46} textAnchor="middle" fontSize="13" fill="var(--muted)">
                    {lanOf(r)}
                  </text>
                </g>
              )
            })}
          </svg>

          <div aria-live="polite" className="rounded-md border border-line bg-panel-2 p-3">
            <p className="text-lg font-bold">{summary}</p>
            {math() && <p className="text-sm text-muted">{math()}</p>}
          </div>
        </Card>

        <Card title={t('Enlaces')}>
          <p className="text-sm text-muted">{t('Cambia la velocidad o corta un enlace y mira qué protocolo cambia de camino.')}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {links.map((l) => (
              <li key={l.id} className="flex items-center gap-2">
                <span className="w-16 shrink-0 text-sm font-bold">{l.id}</span>
                <select aria-label={t('Velocidad de {l}', { l: l.id })} value={l.mbps} onChange={(e) => change(l.id, { mbps: Number(e.target.value) })} className={`${control} min-w-0 flex-1 text-sm`}>
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {speed(s)}
                    </option>
                  ))}
                </select>
                <Button aria-label={l.up ? t('Cortar {l}', { l: l.id }) : t('Restaurar {l}', { l: l.id })} onClick={() => change(l.id, { up: !l.up })}>
                  {l.up ? t('Cortar') : t('Restaurar')}
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setLinks(DEFAULT_LINKS)}>
            <RotateCcw aria-hidden className="size-4" />
            {t('Red original')}
          </Button>
        </Card>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <Card title={t('Qué elige cada protocolo')}>
          <DataTable
            label={t('Qué elige cada protocolo')}
            cols={[t('Protocolo'), t('Camino'), t('Métrica')]}
            rows={IGPS.map(([id, name]) => [name, src === dst ? '—' : show(paths(all[id], src, dst)), src === dst ? '—' : (all[id][src][dst]?.metric ?? '—')])}
            mark={(i) => IGPS[i][0] === igp}
          />
        </Card>

        <Card title={t('Tabla de rutas de {r}', { r: src })}>
          <DataTable
            label={t('Tabla de rutas de {r}', { r: src })}
            cols={[t('Código'), t('Red'), t('[AD/métrica]'), t('Vía')]}
            rows={ROUTERS.filter((r) => all[igp][src][r]).map((r) => {
              const e = all[igp][src][r]!
              return r === src ? ['C', lanOf(r), '—', t('conectada')] : [code, lanOf(r), `[${DEFAULT_AD[code]}/${e.metric}]`, e.next.join(', ')]
            })}
            mark={(i) => ROUTERS.filter((r) => all[igp][src][r])[i] === dst}
          />
        </Card>

        {igp === 'rip' && <RipRounds links={links} src={src} />}
        {igp === 'ospf' && <OspfSteps links={links} src={src} reference={reference} />}
        {igp === 'eigrp' && <EigrpTable links={links} src={src} dst={dst} />}
      </div>
    </div>
  )
}

function RipRounds({ links, src }: { links: Link[]; src: RouterId }) {
  const t = useT()
  const rounds = bellmanFord(links)
  const title = t('Cómo aprende {r}, ronda a ronda', { r: src })
  return (
    <Card title={title}>
      <p className="text-sm text-muted">{t('Saltos que conoce {r} hacia cada LAN después de cada intercambio de tablas (cada 30 s).', { r: src })}</p>
      <DataTable
        label={title}
        cols={[t('Ronda'), ...ROUTERS]}
        rows={rounds.map((r, i) => [i, ...ROUTERS.map((d) => (r[src][d] ? `${r[src][d]!.metric}${r[src][d]!.next.length ? ` (${r[src][d]!.next.join(', ')})` : ''}` : '—'))])}
      />
    </Card>
  )
}

function OspfSteps({ links, src, reference }: { links: Link[]; src: RouterId; reference: number }) {
  const t = useT()
  const { steps } = dijkstra(links, src, reference)
  const title = t('Dijkstra desde {r}, paso a paso', { r: src })
  return (
    <Card title={title}>
      <p className="text-sm text-muted">{t('En cada paso se confirma el router pendiente con menor coste y se revisan sus vecinos.')}</p>
      <DataTable
        label={title}
        cols={[t('Paso'), t('Confirma'), t('Coste'), t('Pendientes')]}
        rows={steps.map((s, i) => [i + 1, s.pick, s.cost, s.candidates.map((c) => t('{id} = {cost} (por {via})', { id: c.id, cost: c.cost, via: c.via })).join(' · ') || '—'])}
      />
    </Card>
  )
}

const ROLE = { successor: 'Sucesor', feasible: 'Sucesor factible', none: 'No factible' } as const

function EigrpTable({ links, src, dst }: { links: Link[]; src: RouterId; dst: RouterId }) {
  const t = useT()
  const known = eigrpTopology(links)[src][dst]
  if (!known) return null
  const backup = known.some((p) => p.role === 'feasible')
  const title = t('Topología EIGRP de {a} hacia {b}', { a: src, b: dst })
  return (
    <Card title={title}>
      <DataTable label={title} cols={[t('Vecino'), t('Mi métrica'), t('RD (la suya)'), t('Papel')]} rows={known.map((p) => [p.via, p.fd, p.rd, t(ROLE[p.role])])} mark={(i) => known[i].role === 'successor'} />
      <p className="text-sm text-muted">
        {backup
          ? t('Hay sucesor factible (RD < {fd}): si cae la ruta principal, entra al instante.', { fd: known[0].fd })
          : t('No hay sucesor factible: si cae la ruta principal, tocará preguntar a los vecinos (Query).')}
      </p>
    </Card>
  )
}
