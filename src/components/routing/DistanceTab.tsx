import { Check, X } from 'lucide-react'
import { useState } from 'react'
import { REF_TABLES } from '../../data/reference'
import { useT } from '../../i18n'
import { DEFAULT_AD, ipNum, selectRoute, SOURCE_NAME, type Route, type Source, type Verdict } from '../../lib/routing'
import { maskOf, toIp } from '../../lib/subnet'
import { Button } from '../ui/Button'
import { Card, control, DataTable } from './ui'

const DEST = '10.1.1.10'
const PREFIXES = [16, 24, 26]
interface Row {
  src: Source
  on: boolean
  len: number
  ad: number
  metric: number
  via: string
}
const row = (src: Source, via: string, metric: number, on: boolean, patch: Partial<Row> = {}): Row => ({ src, via, metric, on, len: 24, ad: DEFAULT_AD[src], ...patch })

/** the scenarios worth trying; `on` lists the active sources and `patch` what changes in them */
const lab = (on: Source[], patch: Partial<Record<Source, Partial<Row>>> = {}): Row[] =>
  (
    [
      ['S', '10.0.0.1', 0],
      ['B', '10.0.0.2', 0],
      ['D', '10.0.0.3', 3072],
      ['O', '10.0.0.4', 20],
      ['R', '10.0.0.5', 2],
      ['iB', '10.0.0.6', 0],
    ] as const
  ).map(([src, via, metric]) => row(src, via, metric, on.includes(src), patch[src]))

const PRESETS: { id: string; label: string; hint: string; rows: () => Row[] }[] = [
  { id: 'igp', label: 'OSPF, EIGRP y RIP', hint: 'Tres protocolos ofrecen la misma red. La métrica de RIP (2) es la más baja, pero no se compara con la de otros: decide la distancia.', rows: () => lab(['O', 'D', 'R']) },
  { id: 'flotante', label: 'Estática flotante', hint: 'La estática tiene distancia 130, peor que OSPF, y espera en la reserva. Desactiva OSPF (como si cayera) y verás cómo entra.', rows: () => lab(['S', 'O'], { S: { ad: 130 } }) },
  { id: 'prefijo', label: 'Prefijo más largo', hint: 'La estática tiene la mejor distancia, pero solo cubre un /16. El /26 de RIP es más específico y gana: el prefijo se mira antes.', rows: () => lab(['S', 'O', 'R'], { S: { len: 16 }, R: { len: 26 } }) },
  { id: 'todos', label: 'Todos los orígenes', hint: 'Gana la estática (1). Ve desactivando la ganadora y saldrá el orden completo de confianza.', rows: () => lab(['S', 'B', 'D', 'O', 'R', 'iB']) },
]

const WHY: Record<Verdict, string> = {
  win: 'Elegida',
  off: 'Distancia 255: nunca se instala',
  nomatch: 'No contiene el destino',
  prefix: 'Hay otra ruta más específica',
  ad: 'Distancia administrativa mayor',
  'default-ad': 'Empate de distancia: decide la distancia por defecto',
  metric: 'Métrica mayor',
}

/** Administrative distance lab: switch sources on and off, edit their distance, and see which route is used. */
export function DistanceTab() {
  const t = useT()
  const [preset, setPreset] = useState(PRESETS[0])
  const [rows, setRows] = useState<Row[]>(PRESETS[0].rows)
  const edit = (src: Source, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.src === src ? { ...r, ...patch } : r)))

  const active = rows.filter((r) => r.on)
  const routes: Route[] = active.map((r) => ({ src: r.src, net: (ipNum(DEST) & maskOf(r.len)) >>> 0, len: r.len, ad: r.ad, metric: r.metric, via: r.via }))
  const { winners, verdicts } = selectRoute(routes, ipNum(DEST))
  const win = winners[0]
  const verdictOf = (src: Source) => verdicts[active.findIndex((r) => r.src === src)]
  const table = REF_TABLES.find((x) => x.id === 'ad')!

  return (
    <div className="grid items-start gap-3 lg:grid-cols-[1fr_minmax(20rem,26rem)]">
      <div className="flex min-w-0 flex-col gap-3">
        <Card title={t('Laboratorio: ¿qué ruta gana?')}>
          <p className="text-sm">{t('Llega un paquete para {ip}. Activa orígenes, cambia su prefijo o su distancia y mira cuál se usa y por qué.', { ip: DEST })}</p>
          <div role="group" aria-label={t('Ejemplos')} className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <Button
                key={p.id}
                size="sm"
                aria-pressed={preset.id === p.id}
                onClick={() => {
                  setPreset(p)
                  setRows(p.rows())
                }}
              >
                {t(p.label)}
              </Button>
            ))}
          </div>
          <p className="rounded-md border border-line bg-panel-2 p-3 text-sm leading-relaxed">{t(preset.hint)}</p>

          <ul className="flex flex-col gap-2">
            {rows.map((r) => {
              const name = t(SOURCE_NAME[r.src])
              const v = r.on ? verdictOf(r.src) : null
              return (
                <li key={r.src} className={`grid grid-cols-2 items-center gap-x-3 gap-y-1 rounded-lg border p-3 sm:grid-cols-[minmax(10rem,1fr)_auto_auto_minmax(11rem,1fr)] ${v === 'win' ? 'border-accent bg-panel-2' : 'border-line'}`}>
                  <label className="col-span-2 flex min-h-11 items-center gap-2 text-sm font-bold sm:col-span-1">
                    <input type="checkbox" checked={r.on} onChange={(e) => edit(r.src, { on: e.target.checked })} className="size-5 shrink-0 accent-[var(--accent)]" />
                    {name}
                  </label>
                  <select aria-label={t('Prefijo de {p}', { p: name })} value={r.len} disabled={!r.on} onChange={(e) => edit(r.src, { len: Number(e.target.value) })} className={`${control} text-sm disabled:opacity-45`}>
                    {PREFIXES.map((p) => (
                      <option key={p} value={p}>
                        /{p}
                      </option>
                    ))}
                  </select>
                  <span className="flex items-center gap-2 text-sm">
                    <span aria-hidden className="text-muted">
                      AD
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={255}
                      aria-label={t('Distancia de {p}', { p: name })}
                      value={r.ad}
                      disabled={!r.on}
                      onChange={(e) => edit(r.src, { ad: Math.min(255, Math.max(1, Math.floor(Number(e.target.value)) || 1)) })}
                      className={`${control} w-20 disabled:opacity-45`}
                    />
                  </span>
                  <span className={`col-span-2 flex items-center gap-1.5 text-sm sm:col-span-1 ${v === 'win' ? 'font-bold' : 'text-muted'}`}>
                    {v === 'win' && <Check aria-hidden className="size-4 shrink-0 text-[var(--k-tcp)]" />}
                    {v && v !== 'win' && <X aria-hidden className="size-4 shrink-0 text-[var(--k-err)]" />}
                    {v ? t(WHY[v]) : t('Desactivada')}
                  </span>
                </li>
              )
            })}
          </ul>

          <div aria-live="polite" className="rounded-md border border-line bg-bg p-3">
            <p className="text-[11px] font-bold tracking-wider text-muted uppercase">{t('El paquete sale por')}</p>
            <p className="font-bold [overflow-wrap:anywhere]">
              {win ? `${win.src === 'iB' ? 'B' : win.src} ${toIp(win.net)}/${win.len} [${win.ad}/${win.metric}] via ${win.via}` : t('Ninguna ruta: el router descarta el paquete.')}
            </p>
          </div>
        </Card>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <Card title={t('Distancias administrativas')}>
          <p className="text-sm leading-relaxed">{t('Es la confianza que da el router a cada origen: de 0 (lo más fiable) a 255 (no se usa). Es un valor local: no se envía a los vecinos.')}</p>
          <DataTable label={t('Distancias administrativas')} cols={table.cols.map((c) => t(c))} rows={table.rows.map((r) => r.c.map((c) => t(c)))} />
          <p className="text-xs text-muted">{t('Valores por defecto de Cisco; otros fabricantes usan los suyos (en Juniper se llama «preference»).')}</p>
        </Card>
        <Card title={t('Cómo se cambia')}>
          <pre className="rounded-md border border-line bg-bg p-3 text-[13px] leading-relaxed whitespace-pre-wrap">{`ip route 10.1.1.0 255.255.255.0 10.0.0.1 130
!
router ospf 1
 distance 95
!
router eigrp 100
 distance eigrp 80 170`}</pre>
          <p className="text-sm leading-relaxed text-muted">{t('Hazlo igual en todos los routers: si cada uno confía en un protocolo distinto, pueden aparecer bucles.')}</p>
        </Card>
      </div>
    </div>
  )
}
