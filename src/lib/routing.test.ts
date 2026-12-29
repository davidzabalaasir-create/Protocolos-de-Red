import { describe, expect, it } from 'vitest'
import { translate } from '../i18n'
import { bellmanFord, DEFAULT_AD, DEFAULT_LINKS, dijkstra, eigrpMetric, eigrpTopology, ipNum, makeExercise, ospfCost, paths, ROUTERS, selectRoute, tables, type Link, type Route } from './routing'

const cut = (...ids: string[]): Link[] => DEFAULT_LINKS.map((l) => (ids.includes(l.id) ? { ...l, up: false } : l))
const speed = (id: string, mbps: number): Link[] => DEFAULT_LINKS.map((l) => (l.id === id ? { ...l, mbps } : l))
const best = (links: Link[], igp: 'rip' | 'ospf' | 'eigrp') => paths(tables(links, igp), 'R1', 'R5').map((p) => p.join('-'))

describe('métricas', () => {
  it('coste OSPF', () => {
    expect([1.544, 10, 100, 1000].map((b) => ospfCost(b))).toEqual([64, 10, 1, 1])
    expect(ospfCost(1000, 10000)).toBe(10)
  })
  it('métrica EIGRP (valores conocidos de IOS)', () => {
    expect(eigrpMetric(1000, 10)).toBe(2816) // connected gigabit
    expect(eigrpMetric(100, 100)).toBe(28160) // connected Fast Ethernet
    expect(eigrpMetric(1.544, 20000)).toBe(2169856) // T1 serial
  })
})

describe('caminos', () => {
  it('RIP prefiere menos saltos; OSPF y EIGRP, enlaces rápidos', () => {
    expect(best(DEFAULT_LINKS, 'rip')).toEqual(['R1-R4-R5'])
    expect(best(DEFAULT_LINKS, 'ospf')).toEqual(['R1-R2-R3-R5'])
    expect(best(DEFAULT_LINKS, 'eigrp')).toEqual(['R1-R2-R3-R5'])
    expect(tables(DEFAULT_LINKS, 'rip').R1.R5!.metric).toBe(2)
    expect(tables(DEFAULT_LINKS, 'ospf').R1.R5!.metric).toBe(4)
    expect(tables(DEFAULT_LINKS, 'eigrp').R1.R5!.metric).toBe(256 * (100 + 31))
  })
  it('se recalculan al caer un enlace', () => {
    expect(best(cut('R2-R3'), 'ospf')).toEqual(['R1-R4-R5'])
    expect(best(cut('R4-R5'), 'rip')).toEqual(['R1-R2-R3-R5'])
    for (const igp of ['rip', 'ospf', 'eigrp'] as const) {
      expect(best(cut('R3-R5', 'R4-R5'), igp)).toEqual([])
      expect(tables(cut('R3-R5', 'R4-R5'), igp).R1.R5).toBeUndefined()
    }
  })
  it('reparte entre caminos de igual coste', () => {
    expect(paths(tables(DEFAULT_LINKS, 'rip'), 'R2', 'R5').length).toBe(2)
    expect(tables(DEFAULT_LINKS, 'rip').R2.R5!.next).toEqual(['R3', 'R4'])
  })
  it('Dijkstra confirma los routers por orden de coste', () => {
    const { steps } = dijkstra(DEFAULT_LINKS, 'R1')
    expect(steps.map((s) => s.pick)).toEqual(['R1', 'R2', 'R3', 'R5', 'R4'])
    expect(steps.map((s) => s.cost)).toEqual([0, 1, 2, 3, 4])
  })
  it('RIP aprende un salto más en cada ronda', () => {
    const r = bellmanFord(DEFAULT_LINKS)
    expect(Object.keys(r[0].R1)).toEqual(['R1'])
    expect(r[1].R1.R5).toBeUndefined()
    expect(r[2].R1.R5!.metric).toBe(2)
  })
  it('EIGRP: sucesor y sucesor factible', () => {
    const p = eigrpTopology(DEFAULT_LINKS).R1.R5!
    expect(p.map((x) => [x.via, x.role])).toEqual([['R2', 'successor'], ['R4', 'feasible']])
    expect(p[1].rd).toBeLessThan(p[0].fd)
    // a neighbour that is farther than me is not a safe backup
    const slow = eigrpTopology(speed('R4-R5', 1.544)).R1.R5!
    expect(slow.find((x) => x.via === 'R4')?.role).not.toBe('feasible')
  })
  it('ningún camino tiene bucles, con cualquier combinación de enlaces', () => {
    for (let m = 0; m < 64; m++) {
      const links = DEFAULT_LINKS.map((l, i) => ({ ...l, up: !!(m & (1 << i)) }))
      const reach = dijkstra(links, 'R1').dist
      for (const igp of ['rip', 'ospf', 'eigrp'] as const) {
        const t = tables(links, igp)
        for (const d of ROUTERS) expect(paths(t, 'R1', d).length > 0, `${m} ${igp} ${d}`).toBe(reach[d] !== undefined)
      }
    }
  })
})

describe('elección de ruta', () => {
  const r = (src: Route['src'], cidr: string, metric = 0, ad = DEFAULT_AD[src]): Route => {
    const [ip, len] = cidr.split('/')
    return { src, net: ipNum(ip), len: Number(len), ad, metric, via: src }
  }
  const pick = (routes: Route[]) => selectRoute(routes, ipNum('10.1.1.5'))
  it('el prefijo más largo gana aunque su distancia sea peor', () => {
    expect(pick([r('S', '10.1.0.0/16'), r('R', '10.1.1.0/24', 5)]).verdicts).toEqual(['prefix', 'win'])
  })
  it('después la distancia, y la métrica solo dentro del mismo origen', () => {
    expect(pick([r('O', '10.1.1.0/24', 2), r('D', '10.1.1.0/24', 99999), r('R', '10.1.1.0/24', 1)]).verdicts).toEqual(['ad', 'win', 'ad'])
    expect(pick([r('O', '10.1.1.0/24', 20), r('O', '10.1.1.0/24', 10)]).verdicts).toEqual(['metric', 'win'])
    expect(pick([r('O', '10.1.1.0/24', 10), r('O', '10.1.1.0/24', 10)]).winners).toHaveLength(2)
  })
  it('estática flotante, distancia 255, empates y sin ruta', () => {
    expect(pick([r('S', '10.1.1.0/24', 0, 130), r('O', '10.1.1.0/24', 2)]).verdicts).toEqual(['ad', 'win'])
    expect(pick([r('S', '10.1.1.0/24', 0, 130)]).verdicts).toEqual(['win'])
    expect(pick([r('S', '10.1.1.0/24', 0, 255)]).verdicts).toEqual(['off'])
    expect(pick([r('R', '10.1.1.0/24', 1, 110), r('O', '10.1.1.0/24', 50)]).verdicts).toEqual(['default-ad', 'win'])
    expect(pick([r('O', '10.2.0.0/16', 1)])).toEqual({ winners: [], verdicts: ['nomatch'] })
    expect(pick([r('S', '0.0.0.0/0'), r('O', '192.168.0.0/16')]).verdicts).toEqual(['win', 'nomatch'])
  })
})

describe('ejercicios', () => {
  it('tienen opciones distintas, una sola respuesta y textos traducidos', () => {
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    for (let i = 0; i < 600; i++) {
      const e = makeExercise(rand)
      expect(new Set(e.options).size).toBe(e.options.length)
      expect(e.options[e.answer]).toBeDefined()
      if (e.routes) expect(selectRoute(e.routes, ipNum(String(e.q.vars!.ip))).winners.map((w) => w.via)).toEqual([e.options[e.answer]])
      for (const m of [e.q, ...e.how]) {
        expect(translate('es', m.key, m.vars)).not.toMatch(/\{\w+\}/)
        expect(translate('en', m.key), m.key).not.toBe(m.key)
      }
    }
  })
})
