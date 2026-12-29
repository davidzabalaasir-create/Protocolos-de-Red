import { maskOf, toIp, type Msg } from './subnet'

// Route computation behind /enrutamiento/ and the console: how RIP, OSPF and EIGRP pick a path,
// and how a router chooses between several routes (longest prefix → administrative distance → metric).
// Texts are Spanish keys for t(), like in subnet.ts.

// ── metrics ──────────────────────────────────────────────────────────
/** OSPF interface cost: reference bandwidth ÷ bandwidth (both Mb/s), rounded down, never below 1. */
export const ospfCost = (mbps: number, reference = 100) => Math.max(1, Math.floor(reference / mbps))

/** Default interface delay (µs) for each bandwidth offered by the simulator (Mb/s). */
export const DELAY_US: Record<number, number> = { 1.544: 20000, 10: 1000, 100: 100, 1000: 10 }

/** EIGRP classic metric with the default K values (K1 = K3 = 1): 256 × (10⁷ ÷ slowest kb/s + Σ delay in tens of µs). */
export const eigrpMetric = (minMbps: number, delayUs: number) => 256 * (Math.floor(1e7 / Math.round(minMbps * 1000)) + Math.floor(delayUs / 10))

// ── topology ─────────────────────────────────────────────────────────
export type RouterId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5'
export const ROUTERS: RouterId[] = ['R1', 'R2', 'R3', 'R4', 'R5']
export type Igp = 'rip' | 'ospf' | 'eigrp'

export interface Link {
  id: string
  a: RouterId
  b: RouterId
  mbps: number
  up: boolean
}

/** Built so the protocols disagree: R1 → R5 has few hops over a slow link, or more hops over fast ones. */
export const DEFAULT_LINKS: Link[] = [
  { id: 'R1-R2', a: 'R1', b: 'R2', mbps: 100, up: true },
  { id: 'R1-R4', a: 'R1', b: 'R4', mbps: 10, up: true },
  { id: 'R2-R3', a: 'R2', b: 'R3', mbps: 100, up: true },
  { id: 'R2-R4', a: 'R2', b: 'R4', mbps: 1.544, up: true },
  { id: 'R3-R5', a: 'R3', b: 'R5', mbps: 100, up: true },
  { id: 'R4-R5', a: 'R4', b: 'R5', mbps: 100, up: true },
]

/** Every router has a gigabit LAN: R3 → 10.0.3.0/24. */
export const LAN_MBPS = 1000
export const lanOf = (r: RouterId) => `10.0.${r.slice(1)}.0/24`

const neighbours = (links: Link[], r: RouterId) =>
  links.filter((l) => l.up && (l.a === r || l.b === r)).map((l) => ({ id: l.a === r ? l.b : l.a, link: l }))

export interface Entry {
  metric: number
  /** neighbours to forward to; several when the paths tie (ECMP). Empty for the router's own LAN. */
  next: RouterId[]
}
export type Table = Partial<Record<RouterId, Entry>>

// ── OSPF: Dijkstra ───────────────────────────────────────────────────
export interface DijkstraStep {
  /** router confirmed in this step */
  pick: RouterId
  cost: number
  /** routers known but not confirmed yet, with their best cost so far */
  candidates: { id: RouterId; cost: number; via: RouterId }[]
}

/** Shortest-path tree from `src`. Costs are router to router; the destination LAN is added in `tables`. */
export function dijkstra(links: Link[], src: RouterId, reference = 100) {
  const dist: Partial<Record<RouterId, number>> = { [src]: 0 }
  const prev: Partial<Record<RouterId, RouterId>> = {}
  const next: Partial<Record<RouterId, RouterId[]>> = { [src]: [] }
  const done = new Set<RouterId>()
  const steps: DijkstraStep[] = []
  for (;;) {
    const open = ROUTERS.filter((r) => !done.has(r) && dist[r] !== undefined).sort((x, y) => dist[x]! - dist[y]!)
    if (!open.length) break
    const u = open[0]
    done.add(u)
    for (const n of neighbours(links, u)) {
      if (done.has(n.id)) continue
      const cost = dist[u]! + ospfCost(n.link.mbps, reference)
      const hops = u === src ? [n.id] : next[u]!
      if (dist[n.id] === undefined || cost < dist[n.id]!) {
        dist[n.id] = cost
        prev[n.id] = u
        next[n.id] = [...hops]
      } else if (cost === dist[n.id]) next[n.id] = [...new Set([...next[n.id]!, ...hops])]
    }
    steps.push({
      pick: u,
      cost: dist[u]!,
      candidates: ROUTERS.filter((r) => !done.has(r) && dist[r] !== undefined).map((id) => ({ id, cost: dist[id]!, via: prev[id]! })),
    })
  }
  return { dist, next, steps }
}

// ── RIP: Bellman-Ford, one update round at a time ────────────────────
export const RIP_INFINITY = 16

/** Tables of every router after each exchange of updates; the first item is the start (own LAN only). */
export function bellmanFord(links: Link[]): Record<RouterId, Table>[] {
  let now = Object.fromEntries(ROUTERS.map((r) => [r, { [r]: { metric: 0, next: [] } }])) as unknown as Record<RouterId, Table>
  const rounds = [now]
  for (let i = 0; i < RIP_INFINITY; i++) {
    const after = {} as Record<RouterId, Table>
    for (const r of ROUTERS) {
      const table: Table = { [r]: { metric: 0, next: [] } }
      for (const dest of ROUTERS) {
        if (dest === r) continue
        for (const n of neighbours(links, r)) {
          const heard = now[n.id][dest]
          // split horizon: a neighbour never announces a route back to the router it learned it from
          if (!heard || heard.next.includes(r) || heard.metric + 1 >= RIP_INFINITY) continue
          const metric = heard.metric + 1
          const mine = table[dest]
          if (!mine || metric < mine.metric) table[dest] = { metric, next: [n.id] }
          else if (metric === mine.metric) mine.next.push(n.id)
        }
      }
      after[r] = table
    }
    if (JSON.stringify(after) === JSON.stringify(now)) break
    now = after
    rounds.push(now)
  }
  return rounds
}

// ── EIGRP: DUAL topology table ───────────────────────────────────────
export interface EigrpPath {
  via: RouterId
  /** metric through this neighbour */
  fd: number
  /** the neighbour's own metric (reported / advertised distance) */
  rd: number
  minMbps: number
  delayUs: number
  role: 'successor' | 'feasible' | 'none'
}
interface Vector {
  min: number
  delay: number
  next: RouterId[]
}

/** What each router knows about each destination, best neighbour first. */
export function eigrpTopology(links: Link[]): Record<RouterId, Partial<Record<RouterId, EigrpPath[]>>> {
  type Vectors = Record<RouterId, Partial<Record<RouterId, Vector>>>
  const own: Vector = { min: LAN_MBPS, delay: DELAY_US[LAN_MBPS], next: [] }
  let best = Object.fromEntries(ROUTERS.map((r) => [r, { [r]: own }])) as Vectors
  let topo = {} as Record<RouterId, Partial<Record<RouterId, EigrpPath[]>>>
  for (let i = 0; i < 20; i++) {
    const nextBest = {} as Vectors
    topo = {} as typeof topo
    for (const r of ROUTERS) {
      nextBest[r] = { [r]: own }
      topo[r] = {}
      for (const dest of ROUTERS) {
        if (dest === r) continue
        const paths: EigrpPath[] = []
        for (const n of neighbours(links, r)) {
          const v = best[n.id][dest]
          if (!v || v.next.includes(r)) continue // split horizon
          const min = Math.min(v.min, n.link.mbps)
          const delay = v.delay + DELAY_US[n.link.mbps]
          paths.push({ via: n.id, fd: eigrpMetric(min, delay), rd: eigrpMetric(v.min, v.delay), minMbps: min, delayUs: delay, role: 'none' })
        }
        if (!paths.length) continue
        paths.sort((x, y) => x.fd - y.fd)
        const fd = paths[0].fd
        // feasibility condition: the neighbour is closer to the destination than I am, so it cannot loop back
        for (const p of paths) p.role = p.fd === fd ? 'successor' : p.rd < fd ? 'feasible' : 'none'
        topo[r][dest] = paths
        nextBest[r][dest] = { min: paths[0].minMbps, delay: paths[0].delayUs, next: paths.filter((p) => p.fd === fd).map((p) => p.via) }
      }
    }
    if (JSON.stringify(nextBest) === JSON.stringify(best)) break
    best = nextBest
  }
  return topo
}

// ── the same view for the three protocols ────────────────────────────
/** Routing table of every router. Metrics are what `show ip route` prints (destination LAN included). */
export function tables(links: Link[], igp: Igp, reference = 100): Record<RouterId, Table> {
  if (igp === 'rip') return bellmanFord(links).at(-1)!
  const out = {} as Record<RouterId, Table>
  const topo = igp === 'eigrp' ? eigrpTopology(links) : null
  for (const r of ROUTERS) {
    out[r] = { [r]: { metric: 0, next: [] } }
    if (topo) {
      for (const [dest, paths] of Object.entries(topo[r]) as [RouterId, EigrpPath[]][])
        out[r][dest] = { metric: paths[0].fd, next: paths.filter((p) => p.role === 'successor').map((p) => p.via) }
    } else {
      const { dist, next } = dijkstra(links, r, reference)
      for (const dest of ROUTERS) if (dest !== r && dist[dest] !== undefined) out[r][dest] = { metric: dist[dest]! + ospfCost(LAN_MBPS, reference), next: next[dest]! }
    }
  }
  return out
}

/** Every equal-cost path from `src` to `dst`, following each router's own table. */
export function paths(all: Record<RouterId, Table>, src: RouterId, dst: RouterId): RouterId[][] {
  const out: RouterId[][] = []
  const walk = (at: RouterId, trail: RouterId[]) => {
    if (at === dst) return void out.push(trail)
    for (const n of all[at][dst]?.next ?? []) if (!trail.includes(n)) walk(n, [...trail, n])
  }
  walk(src, [src])
  return out
}

export const linkBetween = (links: Link[], x: RouterId, y: RouterId) => links.find((l) => (l.a === x && l.b === y) || (l.a === y && l.b === x))

// ── choosing between routes ──────────────────────────────────────────
export type Source = 'C' | 'S' | 'B' | 'D' | 'O' | 'i' | 'R' | 'EX' | 'iB'

/** Cisco default administrative distances. */
export const DEFAULT_AD: Record<Source, number> = { C: 0, S: 1, B: 20, D: 90, O: 110, i: 115, R: 120, EX: 170, iB: 200 }
export const SOURCE_NAME: Record<Source, string> = {
  C: 'Conectada',
  S: 'Estática',
  B: 'eBGP',
  D: 'EIGRP (interna)',
  O: 'OSPF',
  i: 'IS-IS',
  R: 'RIPv2',
  EX: 'EIGRP (externa)',
  iB: 'iBGP',
}

export interface Route {
  src: Source
  /** network address, as a number */
  net: number
  len: number
  ad: number
  metric: number
  via: string
}

/** Why each route wins or loses. */
export type Verdict = 'win' | 'off' | 'nomatch' | 'prefix' | 'ad' | 'default-ad' | 'metric'

export const ipNum = (ip: string) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0)
export const covers = (r: Pick<Route, 'net' | 'len'>, ip: number) => (ip & maskOf(r.len)) >>> 0 === r.net

/** Longest prefix first, then administrative distance, then metric. Several winners = load balancing. */
export function selectRoute<R extends Route>(routes: R[], dest: number): { winners: R[]; verdicts: Verdict[] } {
  const verdicts: Verdict[] = routes.map((r) => (r.ad >= 255 ? 'off' : covers(r, dest) ? 'win' : 'nomatch'))
  /** keeps the routes with the lowest value among those still alive */
  const cut = (value: (r: R) => number, why: Verdict) => {
    const alive = routes.filter((_, i) => verdicts[i] === 'win')
    const min = Math.min(...alive.map(value))
    routes.forEach((r, i) => {
      if (verdicts[i] === 'win' && value(r) > min) verdicts[i] = why
    })
  }
  cut((r) => -r.len, 'prefix')
  cut((r) => r.ad, 'ad')
  // same configured distance from different protocols: their metrics cannot be compared
  cut((r) => DEFAULT_AD[r.src], 'default-ad')
  cut((r) => r.metric, 'metric')
  return { winners: routes.filter((_, i) => verdicts[i] === 'win'), verdicts }
}

// ── practice ─────────────────────────────────────────────────────────
export interface Exercise {
  kind: 'route' | 'ospf' | 'rip' | 'eigrp'
  q: Msg
  routes?: Route[]
  options: string[]
  answer: number
  how: Msg[]
}

export const routeText = (r: Route) => `${r.src} ${toIp(r.net)}/${r.len} [${r.ad}/${r.metric}] via ${r.via}`

export function makeExercise(rand: () => number = Math.random, only?: Exercise['kind']): Exercise {
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1))
  const pick = <T,>(xs: T[]) => xs[int(0, xs.length - 1)]
  const shuffle = <T,>(xs: T[]) => {
    const a = [...xs]
    for (let i = a.length - 1; i > 0; i--) {
      const j = int(0, i)
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  /** four different numbers in order, the right one among them */
  const numbers = (right: number, wrong: number[]) => {
    const set = new Set([right])
    for (const w of [...wrong, right + 1, right + 2, right + 3, right + 4]) if (set.size < 4 && w > 0) set.add(w)
    return [...set].sort((a, b) => a - b)
  }
  const kind = only ?? pick<Exercise['kind']>(['route', 'route', 'ospf', 'rip', 'eigrp'])

  if (kind === 'ospf') {
    const bws = Array.from({ length: int(2, 4) }, () => pick([1.544, 10, 100, 1000]))
    const costs = bws.map((b) => ospfCost(b))
    const total = costs.reduce((a, b) => a + b, 0)
    const options = numbers(total, [bws.length, total + 10, Math.max(...costs)])
    return {
      kind,
      q: { key: 'Con la referencia por defecto (100 Mb/s), ¿qué coste OSPF suma un camino con enlaces de {bws} Mb/s?', vars: { bws: bws.join(' + ') } },
      options: options.map(String),
      answer: options.indexOf(total),
      how: [
        { key: 'Coste de cada enlace = 100 ÷ ancho de banda, sin decimales y como mínimo 1.' },
        { key: 'Suma: {sum} = {total}.', vars: { sum: costs.join(' + '), total } },
      ],
    }
  }
  if (kind === 'rip') {
    const n = int(2, 6)
    const chain = ['R1', ...Array.from({ length: n }, (_, i) => `R${i + 2}`)]
    const options = numbers(n, [n + 1, n - 1, n * 10])
    return {
      kind,
      q: { key: 'RIP en {chain}: ¿qué métrica ve R1 hacia la LAN de {last}?', vars: { chain: chain.join(' — '), last: chain[n] } },
      options: options.map(String),
      answer: options.indexOf(n),
      how: [
        { key: 'RIP cuenta los routers que hay que cruzar; el ancho de banda no le importa.' },
        { key: 'De R1 a {last} hay {n} saltos.', vars: { last: chain[n], n } },
      ],
    }
  }
  if (kind === 'eigrp') {
    // successor plus one neighbour that may or may not meet the feasibility condition
    const fd = int(20, 60) * 1000
    const ok = rand() < 0.5
    const rd = ok ? fd - int(1, 9) * 1000 : fd + int(0, 9) * 1000
    return {
      kind,
      q: { key: 'EIGRP: la mejor ruta tiene FD = {fd}. Otro vecino anuncia RD = {rd}. ¿Es sucesor factible?', vars: { fd, rd } },
      options: ['Sí', 'No'],
      answer: ok ? 0 : 1,
      how: [
        { key: 'Condición de factibilidad: la distancia que anuncia el vecino (RD) debe ser menor que mi FD.' },
        ok
          ? { key: '{rd} < {fd}: la cumple, así que queda de reserva y entra al instante si cae la principal.', vars: { rd, fd } }
          : { key: '{rd} no es menor que {fd}: no la cumple; si cae la principal habrá que preguntar (Query).', vars: { rd, fd } },
      ],
    }
  }

  // route: longest prefix, distance or metric decides
  const a = int(16, 31)
  const b = int(1, 254)
  const dest = ipNum(`172.${a}.${b}.${int(1, 126)}`)
  const base = (len: number) => (dest & maskOf(len)) >>> 0
  const metricOf: Partial<Record<Source, () => number>> = { O: () => int(2, 90), R: () => int(1, 9), D: () => int(20, 90) * 128 }
  const vias = shuffle(['10.0.0.2', '10.0.0.6', '10.0.0.10', '10.0.0.14'])
  const mk = (src: Source, len: number, i: number, metric = metricOf[src]?.() ?? 0): Route => ({ src, net: base(len), len, ad: DEFAULT_AD[src], metric, via: vias[i] })
  const scenario = pick(['prefix', 'ad', 'metric'] as const)
  let routes: Route[]
  if (scenario === 'prefix') routes = [mk('R', 24, 0), mk('O', 20, 1), mk('S', 16, 2)]
  else if (scenario === 'ad') routes = [...shuffle<Source>(['O', 'R', 'D']).map((s, i) => mk(s, 24, i)), mk('S', 16, 3)]
  else {
    const m = int(2, 40)
    routes = [mk('O', 24, 0, m), mk('O', 24, 1, m + int(1, 20)), mk('R', 24, 2)]
  }
  routes = shuffle(routes)
  const win = selectRoute(routes, dest).winners[0]
  const how: Msg[] = [{ key: 'Prefijo más largo: de las rutas que contienen {ip}, la más específica es /{len}.', vars: { ip: toIp(dest), len: win.len } }]
  if (scenario === 'prefix') how.push({ key: 'Solo queda una: la distancia administrativa no llega a mirarse.' })
  else {
    how.push({ key: 'A igual prefijo, gana la menor distancia administrativa: {ad}.', vars: { ad: win.ad } })
    if (scenario === 'metric') how.push({ key: 'Mismo protocolo y misma distancia: decide la menor métrica, {m}.', vars: { m: win.metric } })
  }
  return {
    kind,
    q: { key: '¿A qué siguiente salto envía el router un paquete para {ip}?', vars: { ip: toIp(dest) } },
    routes,
    options: routes.map((r) => r.via),
    answer: routes.indexOf(win),
    how,
  }
}
