import type { Lang } from '../i18n'
import { macOf } from './decode'
import { DEFAULT_AD, ipNum, selectRoute, type Route } from './routing'
import { maskOf, prefixOfMask, toIp } from './subnet'

// A small Cisco-IOS-style command engine over the same network the lessons use
// (client 192.168.1.10, router 192.168.1.1, switch, printer 192.168.1.50, web 203.0.113.10…).
// Behind R1's Gi0/2 (off at first) waits the core router, 10.0.0.2, which speaks OSPF area 0,
// RIPv2 and EIGRP AS 100 and announces two LANs of its own.
// Command OUTPUT is English on purpose, like real network gear; help texts are bilingual.

export type Mode = 'user' | 'exec' | 'config' | 'config-if' | 'config-vlan' | 'config-router'

export interface Iface {
  name: string
  short: string
  ip?: string
  mask?: string
  mac: string
  /** no shutdown? */
  admin: boolean
  /** something plugged in at the other end */
  connected: boolean
  desc?: string
  /** access VLAN (switch ports) */
  vlan?: number
  /** switchport mode trunk: carries every VLAN, so it leaves show vlan brief */
  trunk?: boolean
}

export interface Vlan {
  id: number
  name: string
}

export type Proto = 'ospf' | 'rip' | 'eigrp'

export interface StaticRoute {
  net: number
  len: number
  via: string
  ad: number
}

/** one `router …` block of the configuration */
export interface RouterProc {
  /** OSPF process or EIGRP autonomous system (RIP has none) */
  id: number
  networks: { net: number; wild: number; area?: string }[]
  passive: string[]
  routerId?: string
  distance?: number
  v2?: boolean
  noAuto?: boolean
}

export interface Dev {
  id: 'r1' | 'sw1'
  kind: 'router' | 'switch'
  hostname: string
  mode: Mode
  /** interface being configured (config-if), VLAN (config-vlan) or routing protocol (config-router) */
  sel?: string
  ifaces: Iface[]
  vlans: Vlan[]
  saved: boolean
  statics: StaticRoute[]
  procs: Partial<Record<Proto, RouterProc>>
}

const colon = (id: Parameters<typeof macOf>[0]) => macOf(id).map((b) => b.toString(16).padStart(2, '0')).join(':')
/** 02:42:4c:1b:57:04 → 0242.4c1b.5704 (how IOS prints MACs) */
export const dotted = (mac: string) => {
  const hex = mac.replaceAll(':', '')
  return `${hex.slice(0, 4)}.${hex.slice(4, 8)}.${hex.slice(8)}`
}

const MAC = { r1: colon('router'), sw1: colon('switch'), client: colon('client'), printer: colon('printer'), isp: '02:42:15:9f:a0:01', core: colon('core') }

const ISP = '198.51.100.1'
/** the router behind Gi0/2: its address on that link and the LANs it announces */
const CORE = { ip: '10.0.0.2', as: 100, area: '0', lans: ['10.10.10.0', '10.20.20.0'] }

export function makeRouter(): Dev {
  return {
    id: 'r1',
    kind: 'router',
    hostname: 'R1',
    mode: 'user',
    saved: true,
    vlans: [],
    statics: [{ net: 0, len: 0, via: ISP, ad: 1 }],
    procs: {},
    ifaces: [
      { name: 'GigabitEthernet0/0', short: 'Gi0/0', ip: '192.168.1.1', mask: '255.255.255.0', mac: MAC.r1, admin: true, connected: true, desc: 'LAN (hacia SW1)' },
      { name: 'GigabitEthernet0/1', short: 'Gi0/1', ip: '198.51.100.37', mask: '255.255.255.0', mac: MAC.r1, admin: true, connected: true, desc: 'WAN (hacia el ISP)' },
      { name: 'GigabitEthernet0/2', short: 'Gi0/2', mac: MAC.r1, admin: false, connected: true },
    ],
  }
}

export function makeSwitch(): Dev {
  return {
    id: 'sw1',
    kind: 'switch',
    hostname: 'SW1',
    mode: 'user',
    saved: true,
    statics: [],
    procs: {},
    vlans: [
      { id: 1, name: 'default' },
      { id: 20, name: 'Impresoras' },
    ],
    ifaces: [
      { name: 'Vlan1', short: 'Vl1', ip: '192.168.1.2', mask: '255.255.255.0', mac: MAC.sw1, admin: true, connected: true, desc: 'Gestion' },
      { name: 'GigabitEthernet0/1', short: 'Gi0/1', mac: MAC.sw1, admin: true, connected: true, vlan: 1, desc: 'Hacia R1' },
      { name: 'GigabitEthernet0/2', short: 'Gi0/2', mac: MAC.sw1, admin: true, connected: true, vlan: 1, desc: 'Hacia el Cliente' },
      { name: 'GigabitEthernet0/3', short: 'Gi0/3', mac: MAC.sw1, admin: true, connected: true, vlan: 20, desc: 'Hacia la Impresora' },
      { name: 'GigabitEthernet0/4', short: 'Gi0/4', mac: MAC.sw1, admin: true, connected: false, vlan: 1 },
    ],
  }
}

const up = (i: Iface) => i.admin && i.connected
const pad = (s: string, n: number) => (s.length >= n ? s + ' ' : s.padEnd(n))
const isIp = (s: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((o) => Number(o) <= 255)

// ── routing ──────────────────────────────────────────────────────────
interface Entry extends Route {
  iface: Iface
  /** code printed by show ip route */
  code: string
}

const netOf = (i: Iface) => ({ net: (ipNum(i.ip!) & ipNum(i.mask!)) >>> 0, len: maskBits(i.mask!) })
const onLink = (i: Iface, ip: string) => ((ipNum(ip) & ipNum(i.mask!)) >>> 0) === netOf(i).net
const matches = (n: { net: number; wild: number }, ip: string) => ((ipNum(ip) | n.wild) >>> 0) === ((n.net | n.wild) >>> 0)
const enabledOn = (p: RouterProc, i: Iface) => (i.ip ? p.networks.find((n) => matches(n, i.ip!)) : undefined)
const isPassive = (p: RouterProc, i: Iface) => p.passive.includes(i.name)

/** The interface where the core router is a neighbour (OSPF, EIGRP) or is heard (RIP), or null. */
export function neighbourOn(d: Dev, proto: Proto): Iface | null {
  const p = d.procs[proto]
  const i = d.ifaces.find((x) => x.name === 'GigabitEthernet0/2')
  if (!p || !i || !up(i) || !i.ip || i.ip === CORE.ip || netOf(i).len !== 24 || !onLink(i, CORE.ip)) return null
  const n = enabledOn(p, i)
  if (!n) return null
  if (proto === 'ospf' && n.area !== CORE.area) return null
  if (proto === 'eigrp' && p.id !== CORE.as) return null
  // a passive interface sends nothing: no hellos, no neighbour. RIP still listens.
  if (proto !== 'rip' && isPassive(p, i)) return null
  return i
}

const LEARNED = { ospf: ['O', 2], rip: ['R', 1], eigrp: ['D', 3072] } as const

/** Routes that win a place in the table: for each prefix, the lowest distance (then metric). */
export function routingTable(d: Dev): Entry[] {
  const all: Entry[] = []
  for (const iface of d.ifaces) {
    if (!up(iface) || !iface.ip) continue
    const own = { src: 'C' as const, ad: 0, metric: 0, via: '', iface }
    all.push({ ...own, ...netOf(iface), code: 'C' }, { ...own, net: ipNum(iface.ip), len: 32, code: 'L' })
  }
  const link = all.filter((e) => e.code === 'C')
  for (const s of d.statics) {
    const out = link.find((e) => onLink(e.iface, s.via))
    if (out) all.push({ ...s, src: 'S', metric: 0, iface: out.iface, code: s.len === 0 ? 'S*' : 'S' })
  }
  for (const proto of ['ospf', 'rip', 'eigrp'] as const) {
    const iface = neighbourOn(d, proto)
    if (!iface) continue
    const [src, metric] = LEARNED[proto]
    const ad = d.procs[proto]!.distance ?? DEFAULT_AD[src]
    for (const lan of CORE.lans) all.push({ src, net: ipNum(lan), len: 24, ad, metric, via: CORE.ip, iface, code: src })
  }
  const installed = new Set<Entry>()
  for (const e of all) for (const w of selectRoute(all.filter((x) => x.net === e.net && x.len === e.len), e.net).winners) installed.add(w)
  return [...installed].sort((a, b) => a.net - b.net || a.len - b.len)
}

/** The hops towards an address (the target itself last), or null when nothing answers. */
function hopsTo(d: Dev, target: string): string[] | null {
  if (d.ifaces.some((i) => up(i) && i.ip === target)) return [target]
  if (d.kind === 'switch') {
    const lanUp = d.ifaces.some((i) => up(i) && i.ip?.startsWith('192.168.1.'))
    if (!lanUp) return null
    if (['192.168.1.1', '192.168.1.10', '192.168.1.50'].includes(target)) return [target]
    if (target === '198.51.100.37' || target === ISP) return ['192.168.1.1', target]
    return INTERNET.includes(target) ? ['192.168.1.1', ISP, target] : null
  }
  const e = selectRoute(routingTable(d), ipNum(target)).winners[0]
  if (!e) return null
  // what is really plugged in behind each port
  const direct: Record<string, string[]> = {
    'GigabitEthernet0/0': ['192.168.1.2', '192.168.1.10', '192.168.1.50'],
    'GigabitEthernet0/1': [ISP],
    'GigabitEthernet0/2': [CORE.ip],
  }
  if (!e.via) return direct[e.iface.name]?.includes(target) ? [target] : null
  if (!direct[e.iface.name]?.includes(e.via)) return null
  if (e.via === ISP) return INTERNET.includes(target) ? [ISP, target] : null
  // the core answers for the .1 of each of its LANs
  if (e.via === CORE.ip) return CORE.lans.some((l) => l.replace(/0$/, '1') === target) ? [target] : null
  return null
}
const INTERNET = ['8.8.8.8', '203.0.113.10', '198.41.0.4']

// ── commands ─────────────────────────────────────────────────────────
interface Cmd {
  path: string[]
  /** shown in help after the path, e.g. '<ip>' */
  args?: string
  modes: Mode[]
  kinds?: Dev['kind'][]
  es: string
  en: string
  run: (d: Dev, args: string[]) => { d?: Dev; out: string }
}

const banner = (lines: string[]) => lines.join('\n')

function ipIntBrief(d: Dev) {
  const rows = d.ifaces.map(
    (i) =>
      pad(i.name, 23) +
      pad(i.ip ?? 'unassigned', 16) +
      pad('YES ' + (i.ip ? 'manual' : 'unset'), 11) +
      pad(i.admin ? 'up' : 'administratively down', 22) +
      (up(i) ? 'up' : 'down'),
  )
  return banner(['Interface              IP-Address      OK? Method Status                Protocol', ...rows])
}

function showInterfaces(d: Dev, which?: Iface) {
  const list = which ? [which] : d.ifaces
  return list
    .map((i) =>
      banner([
        `${i.name} is ${i.admin ? (up(i) ? 'up' : 'down') : 'administratively down'}, line protocol is ${up(i) ? 'up' : 'down'}`,
        `  Hardware is Gigabit Ethernet, address is ${dotted(i.mac)} (bia ${dotted(i.mac)})`,
        ...(i.desc ? [`  Description: ${i.desc}`] : []),
        ...(i.ip ? [`  Internet address is ${i.ip}/${maskBits(i.mask!)}`] : []),
        '  MTU 1500 bytes, BW 1000000 Kbit/sec, DLY 10 usec',
      ]),
    )
    .join('\n')
}

const maskBits = (mask: string) => mask.split('.').reduce((n, o) => n + ((Number(o) >>> 0).toString(2).match(/1/g)?.length ?? 0), 0)

function ipRoute(d: Dev) {
  if (d.kind === 'switch') return 'Default gateway is 192.168.1.1\n\nHost               Gateway           Last Use    Total Uses  Interface\nICMP redirect cache is empty'
  const table = routingTable(d)
  const last = table.find((e) => e.len === 0)
  const lines = [
    'Codes: L - local, C - connected, S - static, R - RIP, D - EIGRP, O - OSPF, * - candidate default',
    '',
    last ? `Gateway of last resort is ${last.via} to network 0.0.0.0` : 'Gateway of last resort is not set',
    '',
  ]
  for (const e of table) {
    const head = `${pad(e.code, 9)}${toIp(e.net)}/${e.len}`
    if (e.code === 'C' || e.code === 'L') lines.push(`${head} is directly connected, ${e.iface.name}`)
    else lines.push(`${head.replace(/^S\*\s+/, 'S*    ')} [${e.ad}/${e.metric}] via ${e.via}${e.src === 'S' ? '' : `, 00:00:12, ${e.iface.name}`}`)
  }
  return banner(lines)
}

const procTitle = (proto: Proto, p: RouterProc) => proto + (proto === 'rip' ? '' : ` ${p.id}`)
const PROTOS: Proto[] = ['eigrp', 'ospf', 'rip']

const routerId = (d: Dev, p: RouterProc) =>
  p.routerId ?? d.ifaces.filter((i) => up(i) && i.ip).map((i) => i.ip!).sort((a, b) => ipNum(b) - ipNum(a))[0] ?? '0.0.0.0'

/** `network` line as written in the configuration */
const networkLine = (proto: Proto, n: RouterProc['networks'][number]) =>
  proto === 'ospf' ? `${toIp(n.net)} ${toIp(n.wild)} area ${n.area}` : proto === 'eigrp' && n.wild !== classWild(n.net) ? `${toIp(n.net)} ${toIp(n.wild)}` : toIp(n.net)

function ipProtocols(d: Dev) {
  const blocks = PROTOS.filter((x) => d.procs[x]).map((proto) => {
    const p = d.procs[proto]!
    const nb = neighbourOn(d, proto)
    const ad = p.distance ?? DEFAULT_AD[LEARNED[proto][0]]
    const passive = p.passive.length ? ['  Passive Interface(s):', ...p.passive.map((x) => `    ${x}`)] : []
    return banner([
      `Routing Protocol is "${procTitle(proto, p)}"`,
      ...(proto === 'rip'
        ? ['  Sending updates every 30 seconds', '  Invalid after 180 seconds, hold down 180, flushed after 240', `  Default version control: send version ${p.v2 ? 2 : 1}, receive ${p.v2 ? 'version 2' : 'any version'}`, `  Automatic network summarization is ${p.noAuto ? 'not ' : ''}in effect`]
        : [...(proto === 'eigrp' ? ['  Metric weight K1=1, K2=0, K3=1, K4=0, K5=0'] : []), `  Router ID ${routerId(d, p)}`]),
      '  Maximum path: 4',
      '  Routing for Networks:',
      ...p.networks.map((n) => `    ${networkLine(proto, n)}`),
      ...passive,
      '  Routing Information Sources:',
      '    Gateway         Distance      Last Update',
      ...(nb ? [`    ${pad(CORE.ip, 16)}${pad(String(ad), 14)}00:00:12`] : []),
      `  Distance: ${proto === 'eigrp' && !p.distance ? 'internal 90 external 170' : `(default is ${ad})`}`,
    ])
  })
  return blocks.join('\n\n')
}

const ospfNeighbor = (d: Dev) => {
  const i = neighbourOn(d, 'ospf')
  return i ? banner(['Neighbor ID     Pri   State           Dead Time   Address         Interface', `${pad(CORE.ip, 16)}  1   FULL/DR         00:00:35    ${pad(CORE.ip, 16)}${i.name}`]) : ''
}

function ospfIfaces(d: Dev) {
  const p = d.procs.ospf
  if (!p) return ''
  const nb = neighbourOn(d, 'ospf')
  const rows = d.ifaces.filter((i) => up(i) && enabledOn(p, i))
  return banner([
    'Interface    PID   Area            IP Address/Mask    Cost  State Nbrs F/C',
    ...rows.map((i) => pad(i.short, 13) + pad(String(p.id), 6) + pad(enabledOn(p, i)!.area!, 16) + pad(`${i.ip}/${maskBits(i.mask!)}`, 19) + pad('1', 6) + (i === nb ? 'BDR   1/1' : 'DR    0/0')),
  ])
}

const eigrpNeighbors = (d: Dev) => {
  const p = d.procs.eigrp
  if (!p) return ''
  const i = neighbourOn(d, 'eigrp')
  return banner([
    `EIGRP-IPv4 Neighbors for AS(${p.id})`,
    'H   Address         Interface       Hold Uptime   SRTT   RTO  Q  Seq',
    ...(i ? [`0   ${pad(CORE.ip, 16)}${pad(i.short, 16)}  12 00:01:24    1   100  0  5`] : []),
  ])
}

function showArp(d: Dev) {
  const head = 'Protocol  Address          Age (min)  Hardware Addr   Type   Interface'
  const gi0 = d.ifaces.find((i) => i.ip?.startsWith('192.168.1.'))
  if (!gi0 || !up(gi0)) return head
  const row = (ip: string, age: string, mac: string, iface: string) => `Internet  ${pad(ip, 17)}${pad(age, 11)}${pad(dotted(mac), 16)}ARPA   ${iface}`
  const out = [head, row(gi0.ip!, '-', d.id === 'r1' ? MAC.r1 : MAC.sw1, gi0.name)]
  if (d.id === 'r1') {
    out.push(row('192.168.1.2', '12', MAC.sw1, gi0.name), row('192.168.1.10', '3', MAC.client, gi0.name), row('192.168.1.50', '41', MAC.printer, gi0.name))
    const wan = d.ifaces.find((i) => up(i) && i.ip?.startsWith('198.51.100.'))
    if (wan) out.push(row(ISP, '8', MAC.isp, wan.name), row(wan.ip!, '-', MAC.r1, wan.name))
    const g2 = d.ifaces.find((i) => i.short === 'Gi0/2')!
    if (up(g2) && g2.ip) out.push(row(g2.ip, '-', MAC.r1, g2.name), ...(onLink(g2, CORE.ip) && g2.ip !== CORE.ip ? [row(CORE.ip, '1', MAC.core, g2.name)] : []))
  } else {
    out.push(row('192.168.1.1', '5', MAC.r1, 'Vlan1'))
  }
  return banner(out)
}

const macTable = () =>
  banner([
    '          Mac Address Table',
    '-------------------------------------------',
    '',
    'Vlan    Mac Address       Type        Ports',
    '----    -----------       --------    -----',
    `   1    ${dotted(MAC.r1)}    DYNAMIC     Gi0/1`,
    `   1    ${dotted(MAC.client)}    DYNAMIC     Gi0/2`,
    `  20    ${dotted(MAC.printer)}    DYNAMIC     Gi0/3`,
    'Total Mac Addresses for this criterion: 3',
  ])

function vlanBrief(d: Dev) {
  const ports = (v: number) =>
    d.ifaces
      .filter((i) => i.vlan === v && !i.trunk)
      .map((i) => i.short)
      .join(', ')
  const rows = [...d.vlans]
    .sort((a, b) => a.id - b.id)
    .map((v) => pad(String(v.id).padStart(4), 5) + pad(v.name, 29) + pad('active', 10) + ports(v.id))
  return banner(['VLAN Name                             Status    Ports', '---- -------------------------------- --------- -------------------------------', ...rows])
}

function interfacesTrunk(d: Dev) {
  const trunks = d.ifaces.filter((i) => i.trunk)
  if (!trunks.length) return ''
  const active = [...d.vlans].sort((a, b) => a.id - b.id).map((v) => v.id).join(',')
  return banner([
    'Port        Mode             Encapsulation  Status        Native vlan',
    ...trunks.map((i) => pad(i.short, 12) + pad('on', 17) + pad('802.1q', 15) + pad(up(i) ? 'trunking' : 'not-trunking', 14) + '1'),
    '',
    'Port        Vlans allowed on trunk',
    ...trunks.map((i) => pad(i.short, 12) + '1-4094'),
    '',
    'Port        Vlans allowed and active in management domain',
    ...trunks.map((i) => pad(i.short, 12) + active),
  ])
}

function runningConfig(d: Dev) {
  const lines = ['Building configuration...', '', '!', `hostname ${d.hostname}`, '!']
  for (const v of d.vlans.filter((x) => x.id !== 1)) lines.push(`vlan ${v.id}`, ` name ${v.name}`, '!')
  for (const i of d.ifaces) {
    lines.push(`interface ${i.name}`)
    if (i.desc) lines.push(` description ${i.desc}`)
    if (i.trunk) lines.push(' switchport mode trunk')
    else if (i.vlan && i.vlan !== 1) lines.push(' switchport mode access', ` switchport access vlan ${i.vlan}`)
    if (i.ip) lines.push(` ip address ${i.ip} ${i.mask}`)
    lines.push(i.admin ? ' no shutdown' : ' shutdown', '!')
  }
  for (const proto of PROTOS) {
    const p = d.procs[proto]
    if (!p) continue
    lines.push(`router ${procTitle(proto, p)}`)
    if (p.v2) lines.push(' version 2')
    if (p.routerId) lines.push(` ${proto === 'eigrp' ? 'eigrp ' : ''}router-id ${p.routerId}`)
    for (const x of p.passive) lines.push(` passive-interface ${x}`)
    for (const n of p.networks) lines.push(` network ${networkLine(proto, n)}`)
    if (p.distance) lines.push(` distance ${proto === 'eigrp' ? 'eigrp ' : ''}${p.distance}${proto === 'eigrp' ? ' 170' : ''}`)
    if (p.noAuto) lines.push(' no auto-summary')
    lines.push('!')
  }
  if (d.statics.length) lines.push(...d.statics.map((x) => `ip route ${toIp(x.net)} ${toIp(maskOf(x.len))} ${x.via}${x.ad === 1 ? '' : ` ${x.ad}`}`), '!')
  if (d.kind === 'switch') lines.push('ip default-gateway 192.168.1.1', '!')
  lines.push('end')
  return banner(lines)
}

const showVersion = (d: Dev) =>
  banner([
    'PR-OS Software (educational), Version 15.9(3), RELEASE SOFTWARE',
    'Protocolos de Red virtual lab — not a real device',
    '',
    `${d.hostname} uptime is 3 hours, 14 minutes`,
    'System image file is "flash:pr-os.bin"',
    '',
    d.kind === 'router' ? '3 Gigabit Ethernet interfaces, 512MB RAM' : '4 Gigabit Ethernet interfaces, 1 SVI, 256MB RAM',
    'Configuration register is 0x2102',
  ])

const neighbors = (d: Dev) =>
  banner([
    'Capability Codes: R - Router, S - Switch, H - Host',
    '',
    'Device ID        Local Intrfce     Holdtme    Capability  Platform   Port ID',
    ...(d.id === 'r1'
      ? [
          'SW1              Gig 0/0           154              S     PR-Switch  Gig 0/1',
          ...(d.ifaces.some((i) => i.short === 'Gi0/2' && up(i)) ? ['NUCLEO           Gig 0/2           131              R     PR-Router  Gig 0/0'] : []),
        ]
      : ['R1               Gig 0/1           147              R     PR-Router  Gig 0/0', 'Impresora        Gig 0/3           98               H     PR-Print   eth0']),
  ])

const spanningTree = () =>
  banner([
    'VLAN0001',
    '  Spanning tree enabled protocol rstp',
    '  Root ID    Priority    32769',
    `             Address     ${dotted(MAC.sw1)}`,
    '             This bridge is the root',
    '  Bridge ID  Priority    32769  (priority 32768 sys-id-ext 1)',
    '',
    'Interface           Role Sts Cost      Prio.Nbr Type',
    'Gi0/1               Desg FWD 4         128.1    P2p',
    'Gi0/2               Desg FWD 4         128.2    P2p',
    'Gi0/3               Desg FWD 4         128.3    P2p',
  ])

const dhcpBinding = () =>
  banner([
    'Bindings from all pools not associated with VRF:',
    'IP address      Client-ID/Hardware address   Lease expiration        Type',
    `192.168.1.10    ${dotted(MAC.client)}               Nov 13 2026 10:02 AM    Automatic`,
  ])

function ping(d: Dev, target: string) {
  const ok = hopsTo(d, target) !== null
  return banner([
    'Type escape sequence to abort.',
    `Sending 5, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:`,
    ok ? '!!!!!' : '.....',
    ok ? 'Success rate is 100 percent (5/5), round-trip min/avg/max = 1/2/4 ms' : 'Success rate is 0 percent (0/5)',
  ])
}

function trace(d: Dev, target: string) {
  const out = ['Type escape sequence to abort.', `Tracing the route to ${target}`]
  const hops = hopsTo(d, target)
  if (!hops) return banner([...out, '  1  *  *  *', '  2  *  *  *'])
  return banner([...out, ...hops.map((h, i) => `  ${i + 1}  ${h}  ${i + 1} msec  ${i + 1} msec  ${i + 2} msec`)])
}

/** 'g0/0', 'gi 0/0', 'gigabitEthernet0/0', 'vlan 1' → the matching interface */
export function findIface(d: Dev, args: string[]): Iface | undefined {
  const m = args.join('').toLowerCase().match(/^([a-z]+)([\d/.]+)$/)
  if (!m) return undefined
  return d.ifaces.find((i) => {
    const im = i.name.toLowerCase().match(/^([a-z]+)([\d/.]+)$/)
    return im && im[1].startsWith(m[1]) && im[2] === m[2]
  })
}

const classWild = (net: number) => {
  const first = net >>> 24
  return first < 128 ? 0x00ffffff : first < 192 ? 0x0000ffff : 0x000000ff
}
const PROC = (d: Dev) => d.procs[d.sel as Proto]!
const setProc = (d: Dev, change: Partial<RouterProc>): Dev => ({ ...d, saved: false, procs: { ...d.procs, [d.sel as Proto]: { ...PROC(d), ...change } } })
/** `router ospf 1`, `router eigrp 100`, `router rip`: enter the block, creating it the first time */
const enterProc = (d: Dev, proto: Proto, id: number): { d?: Dev; out: string } => {
  const old = d.procs[proto]
  // one process per protocol is enough for this lab
  if (old && old.id !== id) return { out: `% Only one ${proto.toUpperCase()} process is supported here: ${old.id} is already running` }
  return { d: { ...d, saved: old ? d.saved : false, mode: 'config-router', sel: proto, procs: { ...d.procs, [proto]: old ?? { id, networks: [], passive: [] } } }, out: '' }
}
const dropProc = (d: Dev, proto: Proto, id: number): { d?: Dev; out: string } => {
  if (d.procs[proto]?.id !== id) return { out: '% Routing process is not running' }
  const procs = { ...d.procs }
  delete procs[proto]
  return { d: { ...d, saved: false, procs, ...(d.sel === proto ? { mode: 'config' as const, sel: undefined } : {}) }, out: '' }
}
const procId = (a: string | undefined) => (/^\d+$/.test(a ?? '') && Number(a) >= 1 && Number(a) <= 65535 ? Number(a) : null)

function networkCmd(d: Dev, a: string[]): { d?: Dev; out: string } {
  if (!isIp(a[0] ?? '')) return { out: '% Incomplete command.' }
  const p = PROC(d)
  let wild = classWild(ipNum(a[0]))
  let area: string | undefined
  if (d.sel === 'ospf') {
    // network <ip> <wildcard> area <n>
    if (a.length < 4) return { out: '% Incomplete command.' }
    if (!isIp(a[1]) || !'area'.startsWith(a[2].toLowerCase()) || !(/^\d+$/.test(a[3]) || isIp(a[3]))) return { out: '% Invalid input detected.' }
    wild = ipNum(a[1])
    area = isIp(a[3]) ? String(ipNum(a[3])) : String(Number(a[3]))
  } else if (d.sel === 'eigrp' && a[1]) {
    if (!isIp(a[1])) return { out: '% Invalid input detected.' }
    wild = ipNum(a[1])
  } else if (a[1]) return { out: '% Invalid input detected.' }
  const net = (ipNum(a[0]) & ~wild) >>> 0
  const rest = p.networks.filter((n) => n.net !== net || n.wild !== wild)
  return { d: setProc(d, { networks: [...rest, { net, wild, area }] }), out: '' }
}

function staticRoute(a: string[]): StaticRoute | string {
  if (!isIp(a[0] ?? '') || !isIp(a[1] ?? '') || !isIp(a[2] ?? '')) return '% Incomplete command.'
  const len = prefixOfMask(ipNum(a[1]))
  if (len < 0 || (ipNum(a[0]) & ~maskOf(len)) >>> 0) return '%Inconsistent address and mask'
  const ad = a[3] === undefined ? 1 : Number(a[3])
  if (!Number.isInteger(ad) || ad < 1 || ad > 255) return '% Invalid input detected.'
  return { net: ipNum(a[0]), len, via: a[2], ad }
}

/** modes where IOS also accepts global configuration commands, so there is no need to exit first */
const GLOBAL: Mode[] = ['config', 'config-if', 'config-router']

const setTrunk = (d: Dev, trunk: boolean): Dev => ({ ...d, saved: false, ifaces: d.ifaces.map((i) => (i.name === d.sel ? { ...i, trunk } : i)) })

const CMDS: Cmd[] = [
  { path: ['enable'], modes: ['user'], es: 'Entrar en modo privilegiado', en: 'Enter privileged mode', run: (d) => ({ d: { ...d, mode: 'exec' }, out: '' }) },
  { path: ['disable'], modes: ['exec'], es: 'Volver al modo usuario', en: 'Back to user mode', run: (d) => ({ d: { ...d, mode: 'user' }, out: '' }) },
  {
    path: ['exit'],
    modes: ['user', 'exec', 'config', 'config-if', 'config-vlan', 'config-router'],
    es: 'Salir del modo actual',
    en: 'Leave the current mode',
    run: (d) => {
      const back: Record<Mode, Mode> = { user: 'user', exec: 'user', config: 'exec', 'config-if': 'config', 'config-vlan': 'config', 'config-router': 'config' }
      return { d: { ...d, mode: back[d.mode], sel: undefined }, out: '' }
    },
  },
  { path: ['end'], modes: ['config', 'config-if', 'config-vlan', 'config-router'], es: 'Volver al modo privilegiado', en: 'Back to privileged mode', run: (d) => ({ d: { ...d, mode: 'exec', sel: undefined }, out: '' }) },
  { path: ['configure', 'terminal'], modes: ['exec'], es: 'Entrar en configuración global', en: 'Enter global configuration', run: (d) => ({ d: { ...d, mode: 'config' }, out: 'Enter configuration commands, one per line.  End with end.' }) },
  {
    path: ['hostname'],
    args: '<nombre>',
    modes: ['config'],
    es: 'Cambiar el nombre del equipo',
    en: 'Change the device name',
    run: (d, a) => (a[0] && /^[A-Za-z][\w-]*$/.test(a[0]) ? { d: { ...d, hostname: a[0], saved: false }, out: '' } : { out: '% Invalid hostname' }),
  },
  {
    path: ['interface'],
    args: '<interfaz>',
    modes: GLOBAL,
    es: 'Configurar una interfaz (p. ej. g0/0)',
    en: 'Configure an interface (e.g. g0/0)',
    run: (d, a) => {
      const i = findIface(d, a)
      return i ? { d: { ...d, mode: 'config-if', sel: i.name }, out: '' } : { out: '% Invalid interface' }
    },
  },
  {
    path: ['ip', 'address'],
    args: '<ip> <máscara>',
    modes: ['config-if'],
    es: 'Poner dirección IP a la interfaz',
    en: 'Set the interface IP address',
    run: (d, a) => {
      if (!isIp(a[0] ?? '') || !isIp(a[1] ?? '')) return { out: '% Incomplete command.' }
      return { d: { ...d, saved: false, ifaces: d.ifaces.map((i) => (i.name === d.sel ? { ...i, ip: a[0], mask: a[1] } : i)) }, out: '' }
    },
  },
  {
    path: ['shutdown'],
    modes: ['config-if'],
    es: 'Apagar la interfaz',
    en: 'Shut the interface down',
    run: (d) => ({
      d: { ...d, saved: false, ifaces: d.ifaces.map((i) => (i.name === d.sel ? { ...i, admin: false } : i)) },
      out: `%LINK-5-CHANGED: Interface ${d.sel}, changed state to administratively down`,
    }),
  },
  {
    path: ['no', 'shutdown'],
    modes: ['config-if'],
    es: 'Encender la interfaz',
    en: 'Bring the interface up',
    run: (d) => ({
      d: { ...d, saved: false, ifaces: d.ifaces.map((i) => (i.name === d.sel ? { ...i, admin: true } : i)) },
      out: `%LINK-3-UPDOWN: Interface ${d.sel}, changed state to up`,
    }),
  },
  {
    path: ['ip', 'route'],
    args: '<red> <máscara> <salto> [AD]',
    modes: GLOBAL,
    kinds: ['router'],
    es: 'Crear una ruta estática (con AD, flotante)',
    en: 'Add a static route (with an AD, floating)',
    run: (d, a) => {
      const r = staticRoute(a)
      if (typeof r === 'string') return { out: r }
      return { d: { ...d, saved: false, statics: [...d.statics.filter((x) => x.net !== r.net || x.len !== r.len || x.via !== r.via), r] }, out: '' }
    },
  },
  {
    path: ['no', 'ip', 'route'],
    args: '<red> <máscara> <salto>',
    modes: GLOBAL,
    kinds: ['router'],
    es: 'Quitar una ruta estática',
    en: 'Remove a static route',
    run: (d, a) => {
      const r = staticRoute(a.slice(0, 3))
      if (typeof r === 'string') return { out: r }
      const statics = d.statics.filter((x) => x.net !== r.net || x.len !== r.len || x.via !== r.via)
      return statics.length === d.statics.length ? { out: '%No matching route to delete' } : { d: { ...d, saved: false, statics }, out: '' }
    },
  },
  {
    path: ['router', 'ospf'],
    args: '<proceso>',
    modes: GLOBAL,
    kinds: ['router'],
    es: 'Configurar OSPF (p. ej. router ospf 1)',
    en: 'Configure OSPF (e.g. router ospf 1)',
    run: (d, a) => (procId(a[0]) ? enterProc(d, 'ospf', procId(a[0])!) : { out: '% Incomplete command.' }),
  },
  {
    path: ['router', 'eigrp'],
    args: '<AS>',
    modes: GLOBAL,
    kinds: ['router'],
    es: 'Configurar EIGRP (el núcleo usa el AS 100)',
    en: 'Configure EIGRP (the core uses AS 100)',
    run: (d, a) => (procId(a[0]) ? enterProc(d, 'eigrp', procId(a[0])!) : { out: '% Incomplete command.' }),
  },
  { path: ['router', 'rip'], modes: GLOBAL, kinds: ['router'], es: 'Configurar RIP', en: 'Configure RIP', run: (d) => enterProc(d, 'rip', 0) },
  { path: ['no', 'router', 'ospf'], args: '<proceso>', modes: GLOBAL, kinds: ['router'], es: 'Quitar OSPF', en: 'Remove OSPF', run: (d, a) => dropProc(d, 'ospf', Number(a[0])) },
  { path: ['no', 'router', 'eigrp'], args: '<AS>', modes: GLOBAL, kinds: ['router'], es: 'Quitar EIGRP', en: 'Remove EIGRP', run: (d, a) => dropProc(d, 'eigrp', Number(a[0])) },
  { path: ['no', 'router', 'rip'], modes: GLOBAL, kinds: ['router'], es: 'Quitar RIP', en: 'Remove RIP', run: (d) => dropProc(d, 'rip', 0) },
  {
    path: ['network'],
    args: '<red> [wildcard] [area n]',
    modes: ['config-router'],
    es: 'Activar el protocolo en las interfaces de esa red',
    en: 'Enable the protocol on the interfaces of that network',
    run: networkCmd,
  },
  {
    path: ['router-id'],
    args: '<ip>',
    modes: ['config-router'],
    es: 'Fijar el identificador del router (OSPF)',
    en: 'Set the router ID (OSPF)',
    run: (d, a) => (d.sel !== 'ospf' ? { out: '% Invalid input detected.' } : isIp(a[0] ?? '') ? { d: setProc(d, { routerId: a[0] }), out: '' } : { out: '% Incomplete command.' }),
  },
  {
    path: ['passive-interface'],
    args: '<interfaz>',
    modes: ['config-router'],
    es: 'No enviar saludos ni actualizaciones por esa interfaz',
    en: 'Send no hellos or updates out of that interface',
    run: (d, a) => {
      const i = findIface(d, a)
      return i ? { d: setProc(d, { passive: [...new Set([...PROC(d).passive, i.name])] }), out: '' } : { out: '% Invalid interface' }
    },
  },
  {
    path: ['no', 'passive-interface'],
    args: '<interfaz>',
    modes: ['config-router'],
    es: 'Volver a hablar por esa interfaz',
    en: 'Speak out of that interface again',
    run: (d, a) => {
      const i = findIface(d, a)
      return i ? { d: setProc(d, { passive: PROC(d).passive.filter((x) => x !== i.name) }), out: '' } : { out: '% Invalid interface' }
    },
  },
  {
    path: ['distance'],
    args: '<1-255>',
    modes: ['config-router'],
    es: 'Cambiar la distancia administrativa del protocolo',
    en: "Change the protocol's administrative distance",
    run: (d, a) => {
      // EIGRP takes two values: distance eigrp <internal> <external>
      const n = Number(d.sel === 'eigrp' && a[0]?.toLowerCase() === 'eigrp' ? a[1] : a[0])
      return Number.isInteger(n) && n >= 1 && n <= 255 ? { d: setProc(d, { distance: n }), out: '' } : { out: '% Invalid input detected.' }
    },
  },
  {
    path: ['version'],
    args: '<1|2>',
    modes: ['config-router'],
    es: 'Versión de RIP (usa siempre la 2)',
    en: 'RIP version (always use 2)',
    run: (d, a) => (d.sel === 'rip' && /^[12]$/.test(a[0] ?? '') ? { d: setProc(d, { v2: a[0] === '2' }), out: '' } : { out: '% Invalid input detected.' }),
  },
  {
    path: ['no', 'auto-summary'],
    modes: ['config-router'],
    es: 'No resumir las redes a su clase (RIP, EIGRP)',
    en: 'Do not summarise networks to their class (RIP, EIGRP)',
    run: (d) => (d.sel === 'ospf' ? { out: '% Invalid input detected.' } : { d: setProc(d, { noAuto: true }), out: '' }),
  },
  {
    path: ['switchport', 'mode', 'access'],
    modes: ['config-if'],
    kinds: ['switch'],
    es: 'Poner el puerto en modo acceso',
    en: 'Put the port in access mode',
    run: (d) => (d.sel === 'Vlan1' ? { out: '% Invalid input detected.' } : { d: setTrunk(d, false), out: '' }),
  },
  {
    path: ['switchport', 'mode', 'trunk'],
    modes: ['config-if'],
    kinds: ['switch'],
    es: 'Poner el puerto en modo troncal (lleva todas las VLANs)',
    en: 'Put the port in trunk mode (carries every VLAN)',
    run: (d) => (d.sel === 'Vlan1' ? { out: '% Invalid input detected.' } : { d: setTrunk(d, true), out: '' }),
  },
  {
    path: ['switchport', 'access', 'vlan'],
    args: '<nº>',
    modes: ['config-if'],
    kinds: ['switch'],
    es: 'Asignar el puerto a una VLAN',
    en: 'Assign the port to a VLAN',
    run: (d, a) => {
      const n = Number(a[0])
      if (!Number.isInteger(n) || n < 1 || n > 4094) return { out: '% Invalid VLAN' }
      if (d.sel === 'Vlan1') return { out: '% Invalid input detected.' }
      const created = d.vlans.some((v) => v.id === n) ? d.vlans : [...d.vlans, { id: n, name: `VLAN${String(n).padStart(4, '0')}` }]
      return {
        d: { ...d, saved: false, vlans: created, ifaces: d.ifaces.map((i) => (i.name === d.sel ? { ...i, vlan: n } : i)) },
        out: created === d.vlans ? '' : `% Access VLAN does not exist. Creating vlan ${n}`,
      }
    },
  },
  {
    path: ['vlan'],
    args: '<nº>',
    modes: ['config'],
    kinds: ['switch'],
    es: 'Crear o editar una VLAN',
    en: 'Create or edit a VLAN',
    run: (d, a) => {
      const n = Number(a[0])
      if (!Number.isInteger(n) || n < 1 || n > 4094) return { out: '% Invalid VLAN' }
      const vlans = d.vlans.some((v) => v.id === n) ? d.vlans : [...d.vlans, { id: n, name: `VLAN${String(n).padStart(4, '0')}` }]
      return { d: { ...d, saved: false, mode: 'config-vlan', sel: String(n), vlans }, out: '' }
    },
  },
  {
    path: ['name'],
    args: '<nombre>',
    modes: ['config-vlan'],
    kinds: ['switch'],
    es: 'Nombrar la VLAN',
    en: 'Name the VLAN',
    run: (d, a) => (a[0] ? { d: { ...d, saved: false, vlans: d.vlans.map((v) => (String(v.id) === d.sel ? { ...v, name: a.join(' ') } : v)) }, out: '' } : { out: '% Incomplete command.' }),
  },
  {
    path: ['copy', 'running-config', 'startup-config'],
    modes: ['exec'],
    es: 'Guardar la configuración',
    en: 'Save the configuration',
    run: (d) => ({ d: { ...d, saved: true }, out: 'Destination filename [startup-config]?\nBuilding configuration...\n[OK]' }),
  },
  { path: ['ping'], args: '<ip>', modes: ['user', 'exec'], es: 'Comprobar si una IP responde', en: 'Check whether an IP answers', run: (d, a) => (isIp(a[0] ?? '') ? { out: ping(d, a[0]) } : { out: '% Incomplete command.' }) },
  { path: ['traceroute'], args: '<ip>', modes: ['user', 'exec'], es: 'Ver los saltos hasta una IP', en: 'See the hops to an IP', run: (d, a) => (isIp(a[0] ?? '') ? { out: trace(d, a[0]) } : { out: '% Incomplete command.' }) },
  { path: ['show', 'version'], modes: ['user', 'exec'], es: 'Versión y datos del equipo', en: 'Device version and facts', run: (d) => ({ out: showVersion(d) }) },
  { path: ['show', 'ip', 'interface', 'brief'], modes: ['user', 'exec'], es: 'Resumen de interfaces e IPs', en: 'Interface and IP summary', run: (d) => ({ out: ipIntBrief(d) }) },
  {
    path: ['show', 'interfaces'],
    args: '[interfaz]',
    modes: ['user', 'exec'],
    es: 'Detalle de las interfaces',
    en: 'Interface details',
    run: (d, a) => {
      if (!a.length) return { out: showInterfaces(d) }
      const i = findIface(d, a)
      return i ? { out: showInterfaces(d, i) } : { out: '% Invalid interface' }
    },
  },
  { path: ['show', 'ip', 'route'], modes: ['user', 'exec'], es: 'Tabla de enrutamiento', en: 'Routing table', run: (d) => ({ out: ipRoute(d) }) },
  { path: ['show', 'ip', 'protocols'], modes: ['user', 'exec'], kinds: ['router'], es: 'Protocolos de enrutamiento activos', en: 'Running routing protocols', run: (d) => ({ out: ipProtocols(d) }) },
  { path: ['show', 'ip', 'ospf', 'neighbor'], modes: ['user', 'exec'], kinds: ['router'], es: 'Vecinos OSPF y su estado', en: 'OSPF neighbours and their state', run: (d) => ({ out: ospfNeighbor(d) }) },
  { path: ['show', 'ip', 'ospf', 'interface', 'brief'], modes: ['user', 'exec'], kinds: ['router'], es: 'Interfaces con OSPF, coste y DR/BDR', en: 'OSPF interfaces, cost and DR/BDR', run: (d) => ({ out: ospfIfaces(d) }) },
  { path: ['show', 'ip', 'eigrp', 'neighbors'], modes: ['user', 'exec'], kinds: ['router'], es: 'Vecinos EIGRP', en: 'EIGRP neighbours', run: (d) => ({ out: eigrpNeighbors(d) }) },
  { path: ['show', 'arp'], modes: ['user', 'exec'], es: 'Tabla ARP (IP ↔ MAC)', en: 'ARP table (IP ↔ MAC)', run: (d) => ({ out: showArp(d) }) },
  { path: ['show', 'mac', 'address-table'], modes: ['user', 'exec'], kinds: ['switch'], es: 'Tabla de MACs aprendidas', en: 'Learned MAC table', run: () => ({ out: macTable() }) },
  { path: ['show', 'interfaces', 'trunk'], modes: ['user', 'exec'], kinds: ['switch'], es: 'Puertos troncales y sus VLANs', en: 'Trunk ports and their VLANs', run: (d) => ({ out: interfacesTrunk(d) }) },
  { path: ['show', 'vlan', 'brief'], modes: ['user', 'exec'], kinds: ['switch'], es: 'VLANs y sus puertos', en: 'VLANs and their ports', run: (d) => ({ out: vlanBrief(d) }) },
  { path: ['show', 'spanning-tree'], modes: ['user', 'exec'], kinds: ['switch'], es: 'Estado de STP', en: 'STP state', run: () => ({ out: spanningTree() }) },
  { path: ['show', 'cdp', 'neighbors'], modes: ['user', 'exec'], es: 'Vecinos descubiertos (CDP)', en: 'Discovered neighbours (CDP)', run: (d) => ({ out: neighbors(d) }) },
  { path: ['show', 'lldp', 'neighbors'], modes: ['user', 'exec'], es: 'Vecinos descubiertos (LLDP)', en: 'Discovered neighbours (LLDP)', run: (d) => ({ out: neighbors(d) }) },
  { path: ['show', 'ip', 'dhcp', 'binding'], modes: ['user', 'exec'], kinds: ['router'], es: 'Direcciones entregadas por DHCP', en: 'Leases handed out by DHCP', run: () => ({ out: dhcpBinding() }) },
  { path: ['show', 'running-config'], modes: ['exec'], es: 'Configuración en uso (requiere enable)', en: 'Live configuration (needs enable)', run: (d) => ({ out: runningConfig(d) }) },
]

const usable = (d: Dev) => CMDS.filter((c) => c.modes.includes(d.mode) && (!c.kinds || c.kinds.includes(d.kind)))

export const prompt = (d: Dev) => d.hostname + { user: '>', exec: '#', config: '(config)#', 'config-if': '(config-if)#', 'config-vlan': '(config-vlan)#', 'config-router': '(config-router)#' }[d.mode]

export interface RunResult {
  d: Dev
  out: string
  /** joined path of the matched command, for the challenges */
  cmd: string | null
  args: string[]
}

/** the messages IOS prints by itself when a neighbour appears or goes away */
function adjacencyLog(before: Dev, after: Dev): string[] {
  if (before === after || after.kind !== 'router') return []
  const log: string[] = []
  for (const proto of ['ospf', 'eigrp'] as const) {
    const was = neighbourOn(before, proto)
    const is = neighbourOn(after, proto)
    if (!!was === !!is) continue
    const { id } = (is ? after : before).procs[proto]!
    const port = (is ?? was)!.name
    if (proto === 'ospf') log.push(`%OSPF-5-ADJCHG: Process ${id}, Nbr ${CORE.ip} on ${port} from ${is ? 'LOADING to FULL, Loading Done' : 'FULL to DOWN, Neighbor Down'}`)
    else log.push(`%DUAL-5-NBRCHANGE: EIGRP-IPv4 ${id}: Neighbor ${CORE.ip} (${port}) is ${is ? 'up: new adjacency' : 'down: interface down'}`)
  }
  return log
}

export function run(d: Dev, input: string): RunResult {
  const tokens = input.trim().split(/\s+/).filter(Boolean)
  if (!tokens.length) return { d, out: '', cmd: null, args: [] }
  const lower = tokens.map((t) => t.toLowerCase())
  const cmds = usable(d)
  const matchesAt = (c: Cmd, n: number) => c.path.slice(0, n).every((w, i) => w.startsWith(lower[i]))
  const matched = cmds.filter((c) => tokens.length >= c.path.length && matchesAt(c, c.path.length) && (tokens.length === c.path.length || c.args))
  // 'show interfaces trunk' beats 'show interfaces <interfaz>': the longest fixed path wins
  const longest = Math.max(0, ...matched.map((c) => c.path.length))
  const full = matched.filter((c) => c.path.length === longest)
  if (full.length === 1) {
    const r = full[0].run(d, tokens.slice(full[0].path.length))
    const after = r.d ?? d
    return { d: after, out: [r.out, ...adjacencyLog(d, after)].filter(Boolean).join('\n'), cmd: full[0].path.join(' '), args: tokens.slice(full[0].path.length) }
  }
  if (full.length > 1) return { d, out: `% Ambiguous command:  "${input.trim()}"`, cmd: null, args: [] }
  const partial = cmds.some((c) => tokens.length < c.path.length && matchesAt(c, tokens.length))
  return { d, out: partial ? '% Incomplete command.' : "% Invalid input detected. Escribe ? para ver la ayuda. / Type ? for help.", cmd: null, args: [] }
}

/** contextual help for `?`: the usable commands that extend what is typed */
export function help(d: Dev, buffer: string, lang: Lang): string {
  const tokens = buffer.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const list = usable(d).filter((c) => tokens.every((tk, i) => c.path[i]?.startsWith(tk)))
  if (!list.length) return '% No match'
  return list.map((c) => '  ' + pad(c.path.join(' ') + (c.args ? ' ' + c.args : ''), 36) + (lang === 'en' ? c.en : c.es)).join('\n')
}

/** Tab: complete the last word when only one command fits */
export function complete(d: Dev, buffer: string): string | null {
  const endsSpace = /\s$/.test(buffer)
  const tokens = buffer.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length || endsSpace) return null
  const idx = tokens.length - 1
  const words = new Set(
    usable(d)
      .filter((c) => tokens.every((tk, i) => c.path[i]?.startsWith(tk)) && c.path.length > idx)
      .map((c) => c.path[idx]),
  )
  if (words.size !== 1) return null
  const word = [...words][0]
  return [...tokens.slice(0, idx), word].join(' ') + ' '
}

// ── challenges ───────────────────────────────────────────────────────
export interface Reto {
  id: string
  es: string
  en: string
  check: (e: { dev: Dev; cmd: string | null; args: string[]; out: string }) => boolean
}

export const RETOS: Reto[] = [
  { id: 'enable', es: 'Entra en modo privilegiado (verás el símbolo #)', en: 'Enter privileged mode (you will see the # sign)', check: (e) => e.cmd === 'enable' },
  { id: 'brief', es: 'Mira las interfaces del router con sus IPs', en: "See the router's interfaces and IPs", check: (e) => e.dev.id === 'r1' && e.cmd === 'show ip interface brief' },
  { id: 'route', es: 'Consulta la tabla de enrutamiento del router', en: "Look at the router's routing table", check: (e) => e.dev.id === 'r1' && e.cmd === 'show ip route' },
  { id: 'arp', es: 'Averigua la MAC del Cliente (192.168.1.10) en el router', en: "Find the client's MAC (192.168.1.10) on the router", check: (e) => e.dev.id === 'r1' && e.cmd === 'show arp' },
  { id: 'mact', es: 'En el switch, mira qué MAC se aprendió en cada puerto', en: 'On the switch, see which MAC was learned on each port', check: (e) => e.dev.id === 'sw1' && e.cmd === 'show mac address-table' },
  { id: 'vlanb', es: 'Lista las VLANs del switch y sus puertos', en: "List the switch's VLANs and their ports", check: (e) => e.dev.id === 'sw1' && e.cmd === 'show vlan brief' },
  { id: 'ping', es: 'Haz ping desde el router a 8.8.8.8', en: 'Ping 8.8.8.8 from the router', check: (e) => e.dev.id === 'r1' && e.cmd === 'ping' && e.args[0] === '8.8.8.8' && e.out.includes('100 percent') },
  {
    id: 'vlan30',
    es: 'Crea en el switch la VLAN 30 con el nombre Invitados',
    en: 'Create VLAN 30 on the switch, named Invitados',
    check: (e) => e.dev.id === 'sw1' && e.dev.vlans.some((v) => v.id === 30 && v.name.toLowerCase() === 'invitados'),
  },
  {
    id: 'nucleo',
    es: 'Enciende Gi0/2 con la IP 10.0.0.1/24 y haz ping al router núcleo (10.0.0.2)',
    en: 'Bring up Gi0/2 with IP 10.0.0.1/24 and ping the core router (10.0.0.2)',
    check: (e) => e.dev.id === 'r1' && e.cmd === 'ping' && e.args[0] === CORE.ip && e.out.includes('100 percent'),
  },
  {
    id: 'ospf',
    es: 'Configura OSPF (proceso 1, área 0) en 10.0.0.0/24 y comprueba que el vecino está en FULL',
    en: 'Configure OSPF (process 1, area 0) on 10.0.0.0/24 and check the neighbour is FULL',
    check: (e) => e.dev.id === 'r1' && e.cmd === 'show ip ospf neighbor' && e.out.includes('FULL'),
  },
  {
    id: 'ad',
    es: 'Añade RIP (network 10.0.0.0) sin quitar OSPF y mira en show ip route cuál gana por distancia administrativa',
    en: 'Add RIP (network 10.0.0.0) without removing OSPF and see in show ip route which one wins by administrative distance',
    check: (e) => e.dev.id === 'r1' && e.cmd === 'show ip route' && !!neighbourOn(e.dev, 'rip') && /^O /m.test(e.out),
  },
  {
    id: 'flotante',
    es: 'Crea una ruta estática flotante a 10.10.10.0/24 por el ISP (198.51.100.1) con distancia 130, que solo entre si cae OSPF',
    en: 'Create a floating static route to 10.10.10.0/24 through the ISP (198.51.100.1) with distance 130, used only if OSPF fails',
    check: (e) => e.dev.id === 'r1' && e.dev.statics.some((r) => toIp(r.net) === CORE.lans[0] && r.len === 24 && r.via === ISP && r.ad === 130),
  },
]
