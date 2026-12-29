// Theory of /enrutamiento/. Both languages live together (like the console's challenges) so this
// text is only downloaded with the section.

export interface Txt {
  es: string
  en: string
}

export interface Topic {
  id: string
  /** tab name; the same in both languages unless `en` differs */
  label: Txt
  /** lesson with its packets, byte by byte */
  lesson?: string
  intro: Txt
  facts?: [Txt, Txt][]
  blocks: { title: Txt; items: Txt[] }[]
  config?: string
}

const x = (es: string, en: string = es): Txt => ({ es, en })

const AD = x('Distancia administrativa', 'Administrative distance')
const METRIC = x('Métrica', 'Metric')
const TIMERS = x('Temporizadores', 'Timers')
const TRANSPORT = x('Transporte', 'Transport')
const LOOPS = x('Cómo evita los bucles', 'How it avoids loops')

export const TOPICS: Topic[] = [
  {
    id: 'conceptos',
    label: x('Conceptos', 'Concepts'),
    intro: x(
      'Un router solo conoce las redes que tiene conectadas. Las demás se las escribes tú (rutas estáticas) o se las cuentan otros routers (enrutamiento dinámico).',
      'A router only knows the networks connected to it. You write the others by hand (static routes) or other routers tell it about them (dynamic routing).',
    ),
    blocks: [
      {
        title: x('Estático o dinámico', 'Static or dynamic'),
        items: [
          x('Estático: sin tráfico extra y predecible, pero no reacciona si cae un enlace. Ideal para redes pequeñas y la ruta por defecto.', 'Static: no extra traffic and predictable, but it does not react when a link fails. Ideal for small networks and the default route.'),
          x('Dinámico: los routers descubren las redes y recalculan solos cuando algo cambia, a cambio de CPU, memoria y algo de tráfico.', 'Dynamic: routers discover networks and recompute by themselves when something changes, at the cost of CPU, memory and some traffic.'),
          x('Convergencia: el tiempo hasta que todos los routers vuelven a estar de acuerdo después de un cambio.', 'Convergence: the time until every router agrees again after a change.'),
        ],
      },
      {
        title: x('Las familias', 'The families'),
        items: [
          x('IGP (RIP, EIGRP, OSPF, IS-IS): dentro de una organización. EGP (BGP): entre organizaciones, es decir, entre sistemas autónomos.', 'IGP (RIP, EIGRP, OSPF, IS-IS): inside an organisation. EGP (BGP): between organisations, that is, between autonomous systems.'),
          x('Vector distancia: solo sé lo que me cuentan mis vecinos («a esa red se llega por mí, a 3 saltos»).', 'Distance vector: I only know what my neighbours tell me ("that network is 3 hops away through me").'),
          x('Estado de enlace: todos tienen el mismo mapa completo y cada uno calcula sus caminos.', 'Link state: everyone holds the same full map and each router computes its own paths.'),
          x('Con clase o sin clase: RIPv1 no enviaba la máscara; RIPv2, EIGRP, OSPF y BGP sí, y por eso admiten VLSM.', 'Classful or classless: RIPv1 did not send the mask; RIPv2, EIGRP, OSPF and BGP do, so they support VLSM.'),
        ],
      },
      {
        title: x('Cómo elige el router', 'How the router chooses'),
        items: [
          x('1. Prefijo más largo: para cada paquete gana la ruta más específica (/26 antes que /24).', '1. Longest prefix: for each packet the most specific route wins (/26 before /24).'),
          x('2. Distancia administrativa: si varios orígenes ofrecen la misma red, se instala el más fiable (número menor).', '2. Administrative distance: if several sources offer the same network, the most trusted one (lowest number) is installed.'),
          x('3. Métrica: entre rutas del mismo protocolo, la menor. Si empatan, se reparte la carga (ECMP).', '3. Metric: among routes from the same protocol, the lowest. If they tie, the load is shared (ECMP).'),
        ],
      },
    ],
    config: `ip route 10.20.0.0 255.255.0.0 10.0.0.2
ip route 0.0.0.0 0.0.0.0 198.51.100.1
ip route 10.20.0.0 255.255.0.0 10.0.9.2 130
!
show ip route
show ip route 10.20.0.1`,
  },
  {
    id: 'rip',
    label: x('RIP'),
    lesson: 'rip',
    intro: x(
      'El más sencillo: cada 30 segundos envía su tabla a los vecinos y elige el camino con menos routers. Hoy se usa sobre todo para aprender y en redes muy pequeñas.',
      'The simplest one: every 30 seconds it sends its table to its neighbours and picks the path with the fewest routers. Today it is mostly used for learning and in very small networks.',
    ),
    facts: [
      [x('Tipo', 'Type'), x('Vector distancia (Bellman-Ford)', 'Distance vector (Bellman-Ford)')],
      [METRIC, x('Saltos: 15 como máximo, 16 = inalcanzable', 'Hops: 15 at most, 16 = unreachable')],
      [AD, x('120')],
      [TRANSPORT, x('UDP 520, a 224.0.0.9 (RIPv2)', 'UDP 520, to 224.0.0.9 (RIPv2)')],
      [TIMERS, x('update 30 s · invalid 180 s · holddown 180 s · flush 240 s')],
    ],
    blocks: [
      {
        title: LOOPS,
        items: [
          x('Horizonte dividido (split horizon): no anuncia una ruta por la interfaz por la que la aprendió.', 'Split horizon: it never announces a route out of the interface where it learned it.'),
          x('Envenenamiento de ruta: cuando una red cae, la anuncia con métrica 16.', 'Route poisoning: when a network fails, it announces it with metric 16.'),
          x('Envenenamiento inverso (poison reverse): devuelve esa ruta envenenada a quien se la dio.', 'Poison reverse: it sends the poisoned route back to whoever provided it.'),
          x('Holddown: durante 180 s no se fía de rutas peores hacia la red caída.', 'Holddown: for 180 s it does not trust worse routes to the failed network.'),
          x('Actualización inmediata (triggered update): avisa del cambio sin esperar a los 30 s.', 'Triggered update: it announces the change without waiting for the 30 s.'),
        ],
      },
      {
        title: x('Versiones y límites', 'Versions and limits'),
        items: [
          x('RIPv1: con clase, por difusión y sin autenticación. RIPv2: envía la máscara, usa multicast y admite autenticación. RIPng: para IPv6 (UDP 521).', 'RIPv1: classful, broadcast and without authentication. RIPv2: sends the mask, uses multicast and supports authentication. RIPng: for IPv6 (UDP 521).'),
          x('No mira el ancho de banda: prefiere un salto a 1,5 Mb/s antes que dos a 1 Gb/s. Compruébalo en el simulador.', 'It ignores bandwidth: it prefers one hop at 1.5 Mb/s over two at 1 Gb/s. Try it in the simulator.'),
          x('Converge despacio: sin actualización inmediata, una caída puede tardar minutos en propagarse.', 'It converges slowly: without triggered updates, a failure can take minutes to spread.'),
        ],
      },
    ],
    config: `router rip
 version 2
 no auto-summary
 network 10.0.0.0
 passive-interface GigabitEthernet0/0
!
show ip protocols
show ip route rip`,
  },
  {
    id: 'ospf',
    label: x('OSPF'),
    lesson: 'ospf',
    intro: x(
      'El estándar en empresas. Cada router describe sus enlaces en LSA, todos los del área comparten la misma base de datos y cada uno calcula con Dijkstra el árbol de caminos más cortos.',
      'The standard in companies. Each router describes its links in LSAs, everyone in the area shares the same database and each one computes the shortest-path tree with Dijkstra.',
    ),
    facts: [
      [x('Tipo', 'Type'), x('Estado de enlace (Dijkstra)', 'Link state (Dijkstra)')],
      [METRIC, x('Coste = referencia (100 Mb/s) ÷ ancho de banda, mínimo 1', 'Cost = reference (100 Mb/s) ÷ bandwidth, at least 1')],
      [AD, x('110')],
      [TRANSPORT, x('Protocolo IP 89, a 224.0.0.5 y 224.0.0.6', 'IP protocol 89, to 224.0.0.5 and 224.0.0.6')],
      [TIMERS, x('hello 10 s · dead 40 s (30 / 120 en NBMA)', 'hello 10 s · dead 40 s (30 / 120 on NBMA)')],
    ],
    blocks: [
      {
        title: x('De desconocidos a vecinos completos', 'From strangers to full neighbours'),
        items: [
          x('Down → Init → 2-Way: se saludan y cada uno se ve en la lista del otro.', 'Down → Init → 2-Way: they greet each other and each one sees itself in the other’s list.'),
          x('ExStart → Exchange: acuerdan quién es maestro e intercambian el índice de su base de datos (DBD).', 'ExStart → Exchange: they agree on a master and exchange the index of their databases (DBD).'),
          x('Loading → Full: piden los LSA que faltan (LSR), los reciben (LSU) y los confirman (LSAck).', 'Loading → Full: they request the missing LSAs (LSR), receive them (LSU) and acknowledge them (LSAck).'),
          x('Deben coincidir: área, subred y máscara, hello y dead, autenticación y tipo de área. La MTU también, o se quedan en ExStart. El router-id debe ser único.', 'These must match: area, subnet and mask, hello and dead, authentication and area type. The MTU too, or they get stuck in ExStart. The router ID must be unique.'),
        ],
      },
      {
        title: x('DR y BDR', 'DR and BDR'),
        items: [
          x('En una red Ethernet con muchos routers, todos forman adyacencia solo con el designado (DR) y su reserva (BDR): menos tráfico.', 'On an Ethernet network with many routers, they all form an adjacency only with the designated router (DR) and its backup (BDR): less traffic.'),
          x('Gana la mayor prioridad (1 por defecto; con 0 no participa) y, si empatan, el mayor router-id.', 'The highest priority wins (1 by default; 0 means it does not take part) and, if tied, the highest router ID.'),
          x('No hay relevo automático: un router mejor que llega tarde no le quita el puesto al DR.', 'There is no preemption: a better router that arrives late does not replace the DR.'),
          x('En enlaces punto a punto no hay DR ni BDR.', 'Point-to-point links have no DR or BDR.'),
        ],
      },
      {
        title: x('Áreas', 'Areas'),
        items: [
          x('Dividir en áreas reduce el mapa que guarda cada router. Todas se conectan al área 0, la troncal.', 'Splitting into areas shrinks the map each router keeps. They all connect to area 0, the backbone.'),
          x('ABR: une áreas y resume entre ellas. ASBR: inyecta rutas de fuera de OSPF.', 'ABR: joins areas and summarises between them. ASBR: injects routes from outside OSPF.'),
          x('Una área stub no recibe rutas externas (LSA 5); una totally stubby tampoco las de otras áreas; una NSSA admite externas propias (LSA 7).', 'A stub area receives no external routes (LSA 5); a totally stubby one receives none from other areas either; an NSSA allows external routes of its own (LSA 7).'),
          x('Orden de preferencia: O (misma área) → O IA (otra área) → E1/N1 → E2/N2.', 'Order of preference: O (same area) → O IA (other area) → E1/N1 → E2/N2.'),
        ],
      },
    ],
    config: `router ospf 1
 router-id 1.1.1.1
 auto-cost reference-bandwidth 10000
 passive-interface GigabitEthernet0/0
 network 10.0.0.0 0.0.0.255 area 0
 network 192.168.1.0 0.0.0.255 area 0
!
show ip ospf neighbor
show ip ospf interface brief
show ip route ospf`,
  },
  {
    id: 'eigrp',
    label: x('EIGRP'),
    lesson: 'eigrp',
    intro: x(
      'Vector distancia avanzado de Cisco (publicado después como RFC 7868). Solo envía cambios y tiene lista la ruta de reserva, así que puede reaccionar casi al instante.',
      'Cisco’s advanced distance vector (later published as RFC 7868). It only sends changes and keeps the backup route ready, so it can react almost instantly.',
    ),
    facts: [
      [x('Tipo', 'Type'), x('Vector distancia avanzado (DUAL)', 'Advanced distance vector (DUAL)')],
      [METRIC, x('256 × (10⁷ ÷ kb/s mínimo + Σ retardo en µs ÷ 10)', '256 × (10⁷ ÷ lowest kb/s + Σ delay in µs ÷ 10)')],
      [AD, x('90 interna · 170 externa · 5 resumen', '90 internal · 170 external · 5 summary')],
      [TRANSPORT, x('Protocolo IP 88, a 224.0.0.10', 'IP protocol 88, to 224.0.0.10')],
      [TIMERS, x('hello 5 s · hold 15 s (60 / 180 en enlaces lentos NBMA)', 'hello 5 s · hold 15 s (60 / 180 on slow NBMA links)')],
    ],
    blocks: [
      {
        title: x('DUAL y las rutas de reserva', 'DUAL and backup routes'),
        items: [
          x('FD (distancia factible): mi mejor métrica hasta la red. RD (distancia anunciada): la métrica que tiene el vecino.', 'FD (feasible distance): my best metric to the network. RD (reported distance): the metric the neighbour has.'),
          x('Sucesor: el vecino de la mejor ruta. Es la que va a la tabla de enrutamiento.', 'Successor: the neighbour on the best route. That one goes into the routing table.'),
          x('Sucesor factible: reserva cuya RD es menor que mi FD. Esa condición garantiza que no hay bucle.', 'Feasible successor: a backup whose RD is lower than my FD. That condition guarantees there is no loop.'),
          x('Sin sucesor factible, la ruta pasa a «activa» y se pregunta a los vecinos (Query / Reply).', 'Without a feasible successor, the route becomes "active" and the neighbours are asked (Query / Reply).'),
        ],
      },
      {
        title: x('Para que se formen vecinos', 'To become neighbours'),
        items: [
          x('Deben coincidir el número de AS, los valores K, la subred y la autenticación. Los temporizadores pueden ser distintos.', 'The AS number, K values, subnet and authentication must match. The timers may differ.'),
          x('Guarda tres tablas: vecinos, topología (todas las rutas conocidas) y enrutamiento (las mejores).', 'It keeps three tables: neighbours, topology (every known route) and routing (the best ones).'),
          x('Con variance puede repartir carga entre rutas de métrica distinta: es el único IGP que lo hace.', 'With variance it can share load across routes with different metrics: the only IGP that does so.'),
        ],
      },
    ],
    config: `router eigrp 100
 no auto-summary
 passive-interface GigabitEthernet0/0
 network 10.0.0.0 0.0.0.255
 network 192.168.1.0
!
show ip eigrp neighbors
show ip eigrp topology
show ip route eigrp`,
  },
  {
    id: 'bgp',
    label: x('BGP'),
    lesson: 'bgp',
    intro: x(
      'El protocolo que une Internet. No busca el camino más rápido, sino el que permiten las políticas de cada sistema autónomo (AS).',
      'The protocol that holds the Internet together. It does not look for the fastest path but for the one each autonomous system’s (AS) policies allow.',
    ),
    facts: [
      [x('Tipo', 'Type'), x('Vector de caminos', 'Path vector')],
      [METRIC, x('Atributos: no hay un único número', 'Attributes: there is no single number')],
      [AD, x('20 (eBGP) · 200 (iBGP)')],
      [TRANSPORT, x('TCP 179; los vecinos se configuran a mano', 'TCP 179; neighbours are configured by hand')],
      [TIMERS, x('keepalive 60 s · hold 180 s (Cisco)')],
    ],
    blocks: [
      {
        title: x('eBGP e iBGP', 'eBGP and iBGP'),
        items: [
          x('eBGP: entre AS distintos, normalmente con los routers conectados directamente.', 'eBGP: between different ASes, usually with directly connected routers.'),
          x('iBGP: dentro del mismo AS. No reenvía a otro vecino iBGP lo aprendido por iBGP, así que hace falta malla completa o reflectores de rutas.', 'iBGP: inside the same AS. Routes learned over iBGP are not passed to another iBGP neighbour, so a full mesh or route reflectors are needed.'),
          x('Bucles: si un AS se ve a sí mismo en el AS_PATH, descarta la ruta.', 'Loops: if an AS sees itself in the AS_PATH, it drops the route.'),
        ],
      },
      {
        title: x('Cómo elige la mejor ruta (Cisco, resumido)', 'How it picks the best route (Cisco, shortened)'),
        items: [
          x('1. Mayor weight (solo en ese router). 2. Mayor local preference (en todo el AS). 3. Ruta originada aquí.', '1. Highest weight (this router only). 2. Highest local preference (whole AS). 3. Route originated here.'),
          x('4. AS_PATH más corto. 5. Mejor origen (IGP, EGP, incompleto). 6. Menor MED.', '4. Shortest AS_PATH. 5. Best origin (IGP, EGP, incomplete). 6. Lowest MED.'),
          x('7. eBGP antes que iBGP. 8. Menor métrica IGP hasta el siguiente salto. Después, desempates como el menor router-id.', '7. eBGP before iBGP. 8. Lowest IGP metric to the next hop. Then tie-breakers such as the lowest router ID.'),
        ],
      },
    ],
    config: `router bgp 64500
 neighbor 192.0.2.2 remote-as 64510
 network 203.0.113.0 mask 255.255.255.0
!
show ip bgp summary
show ip bgp`,
  },
  {
    id: 'isis',
    label: x('IS-IS'),
    intro: x(
      'Estado de enlace, como OSPF, pero viaja directamente sobre la capa 2 en vez de sobre IP. Es muy común en las redes troncales de los operadores.',
      'Link state, like OSPF, but it travels directly over layer 2 instead of IP. It is very common in service provider backbones.',
    ),
    facts: [
      [x('Tipo', 'Type'), x('Estado de enlace (Dijkstra)', 'Link state (Dijkstra)')],
      [METRIC, x('10 por enlace, sea cual sea su velocidad', '10 per link, whatever its speed')],
      [AD, x('115')],
      [TRANSPORT, x('Tramas de capa 2, sin IP', 'Layer 2 frames, no IP')],
    ],
    blocks: [
      {
        title: x('En qué se parece y en qué no', 'What is alike and what is not'),
        items: [
          x('Dos niveles en lugar de áreas alrededor de una troncal: nivel 1 dentro del área y nivel 2 entre áreas.', 'Two levels instead of areas around a backbone: level 1 inside the area and level 2 between areas.'),
          x('Cada router se identifica con una dirección NET, por ejemplo 49.0001.0000.0000.0001.00.', 'Each router is identified by a NET address, for example 49.0001.0000.0000.0001.00.'),
          x('Elige un DIS (parecido al DR), pero sin reserva y con relevo automático.', 'It elects a DIS (similar to the DR), but with no backup and with preemption.'),
          x('Lleva IPv4 e IPv6 en el mismo proceso.', 'It carries IPv4 and IPv6 in the same process.'),
        ],
      },
    ],
    config: `router isis
 net 49.0001.0000.0000.0001.00
 is-type level-2-only
!
interface GigabitEthernet0/2
 ip router isis`,
  },
]
