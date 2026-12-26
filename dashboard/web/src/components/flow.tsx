import { BaseEdge, getBezierPath, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import { Box, Globe, Router, Server, Split, Users, Workflow, type LucideIcon } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { AppVersion, PodView, RequestRecord, ServiceView, Snapshot } from '@shared/types'
import { onRequests, useStore } from '@/lib/store'
import { cn, PHASE, VERSION_COLOR, versionLabel } from '@/lib/utils'

export type FlowScope = 'all' | 'canary' | 'bluegreen'
type NodeData = { title: string; sub: string; icon: LucideIcon; version?: AppVersion | null; state?: 'ok' | 'wait' | 'bad'; dim?: boolean; chip?: string; selected?: boolean }
type EdgeData = { match: (r: RequestRecord) => boolean; stage: number; color: string; dim?: boolean; label?: string; dashed?: boolean }

const Card = memo(({ data }: NodeProps<Node<NodeData>>) => {
  const { icon: Icon, version } = data
  const color = version ? VERSION_COLOR[version] : '#8B5CF6'
  return (
    <div className={cn('flex h-[58px] w-[196px] items-center gap-3 rounded-2xl border bg-white px-3 shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lift', data.dim && 'opacity-45', data.selected && 'border-violet-400 ring-2 ring-violet-200')}>
      <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-slate-300" />
      <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: `${color}14`, color }}><Icon className="size-[18px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] leading-tight font-bold" title={data.title}>{data.title}</span>
        <span className="block truncate text-[11px] text-muted" title={data.sub}>{data.sub}</span>
      </span>
      {data.chip && <span className="absolute -top-2.5 right-3 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold shadow-sm ring-1 ring-line">{data.chip}</span>}
      {data.state && <i className={cn('size-2 shrink-0 rounded-full', data.state === 'ok' ? 'halo bg-ok' : data.state === 'wait' ? 'animate-pulse bg-warn' : 'bg-bad')} />}
      <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-slate-300" />
    </div>
  )
})

const HOP = 650
type Particle = { id: number; color: string; big: boolean }
/** Chaque particule correspond à une requête réellement reçue du backend. */
function TrafficEdge(p: EdgeProps<Edge<EdgeData>>) {
  const [path, lx, ly] = getBezierPath(p)
  const [dots, setDots] = useState<Particle[]>([])
  const data = useRef(p.data!)
  data.current = p.data!
  useEffect(() => {
    const timers = new Set<number>()
    const off = onRequests((batch) => {
      if (document.hidden) return
      const mine = batch.filter((r) => data.current.match(r)).slice(-8)
      mine.forEach((r, i) => {
        const bad = r.status === 0 || r.status >= 500
        const t = window.setTimeout(() => {
          timers.delete(t)
          setDots((d) => [...d.slice(-24), { id: r.id, color: bad ? '#EF4444' : VERSION_COLOR[r.version], big: bad }])
        }, data.current.stage * HOP + i * 60)
        timers.add(t)
      })
    })
    return () => { off(); timers.forEach(clearTimeout) }
  }, [])
  const d = p.data!
  return (
    <>
      <BaseEdge path={path} className={cn(!d.dim && 'edge-live')} style={{ stroke: d.dim ? '#CBD5E1' : d.color, strokeWidth: d.dim ? 1.2 : 2, opacity: d.dim ? 0.6 : 0.55, ...(d.dashed ? { strokeDasharray: '2 6' } : {}) }} />
      {d.label && (
        <foreignObject x={lx - 32} y={ly - 13} width={64} height={26}>
          <div className="mx-auto w-fit rounded-full bg-white px-2 py-0.5 text-center text-[11px] font-bold shadow-sm ring-1 ring-line">{d.label}</div>
        </foreignObject>
      )}
      {dots.map((q) => (
        <circle key={q.id} r={q.big ? 5.5 : 4} fill={q.color} stroke="#fff" strokeWidth={1.5} className="particle"
          style={{ offsetPath: `path("${path}")`, ['--dur' as any]: `${HOP}ms` }} onAnimationEnd={() => setDots((s) => s.filter((x) => x.id !== q.id))} />
      ))}
    </>
  )
}

const W = 196, H = 58
// Dimensions déclarées : sans elles, React Flow re-mesure les nœuds à chaque mise à jour et démonte les liens (et leurs particules).
const FIXED = {
  width: W, height: H,
  handles: [
    { type: 'target' as const, position: Position.Left, x: 0, y: H / 2, width: 1, height: 1 },
    { type: 'source' as const, position: Position.Right, x: W, y: H / 2, width: 1, height: 1 },
  ],
}
const nodeTypes = { card: Card }
const edgeTypes = { traffic: TrafficEdge }
const WIDE = [0, 232, 464, 700, 940]
/** Colonnes étroites : le nœud « Utilisateurs » est omis pour garder un texte lisible. */
const COMPACT = [0, 0, 218, 440, 664]

function build(s: Snapshot, scope: FlowScope, selected: string | null, compact: boolean): { nodes: Node<NodeData>[]; edges: Edge<EdgeData>[] } {
  const COL = compact ? COMPACT : WIDE
  const nodes: Node<NodeData>[] = [], edges: Edge<EdgeData>[] = []
  const node = (id: string, x: number, y: number, data: NodeData) => nodes.push({ id, type: 'card', ...FIXED, position: { x, y }, data: { ...data, selected: id === selected } })
  const edge = (source: string, target: string, data: EdgeData) => edges.push({ id: `${source}>${target}`, source, target, type: 'traffic', data })
  const podNode = (p: PodView, x: number, y: number) => node(`pod:${p.name}`, x, y, {
    title: `Pod ${p.name.split('-').at(-1)}`, sub: `${versionLabel(p.version)} · ${p.containersReady} · ${p.status}`, icon: Box, version: p.version,
    state: p.ready ? 'ok' : p.terminating || !/Running|Creating|Pending|Init/.test(p.status) ? 'bad' : 'wait', dim: p.terminating,
  })
  /** Une ligne par pod, groupés par ReplicaSet ; renvoie la hauteur utilisée. */
  const lane = (y0: number, x: number, pods: PodView[], svcs: (ServiceView | undefined)[], svcX: number, link: (v: ServiceView, i: number, y: number) => void) => {
    const hashes = [...new Set([...svcs.map((v) => v?.hash).filter(Boolean) as string[], ...pods.map((p) => p.hash)])]
    let y = y0
    for (const h of hashes) {
      const group = pods.filter((p) => p.hash === h).sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name))
      if (!group.length) continue
      for (const p of group) { podNode(p, x, y); y += 74 }
      y += 22
    }
    const h = Math.max(y - y0 - 22, 200)
    svcs.forEach((v, i) => {
      if (!v) return
      const sy = y0 + (h - 60) * (i ? 0.85 : 0.15)
      link(v, i, sy)
      const idle = v.weight === 0
      node(`svc:${v.name}`, svcX, sy, { title: v.name, sub: `Service · ${versionLabel(v.version)}`, icon: Server, version: v.version, dim: idle, chip: v.weight != null ? `${v.weight} %` : undefined })
      for (const p of pods.filter((p) => p.hash === v.hash)) edge(`svc:${v.name}`, `pod:${p.name}`, { match: (r) => r.service === v.name && r.pod === p.name, stage: 3, color: VERSION_COLOR[v.version], dim: idle || !p.ready })
    })
    return { h, mid: y0 + h / 2 - 30, end: y0 + h }
  }
  const svc = (n: string) => s.services.find((x) => x.name === n)
  let y = 0
  if (scope !== 'bluegreen') {
    const canary = (r: RequestRecord) => r.target === 'canary'
    const l = lane(0, COL[4], s.pods.filter((p) => p.rollout === 'api-canary'), [svc('canary-stable'), svc('canary-canary')], COL[3], (v) =>
      edge('vs', `svc:${v.name}`, { match: (r) => canary(r) && r.service === v.name, stage: 2, color: VERSION_COLOR[v.version], dim: v.weight === 0, label: undefined }))
    if (!compact) node('client', COL[0], l.mid, { title: 'Utilisateurs', sub: 'Requêtes HTTP', icon: Users })
    node('gw', COL[1], l.mid, { title: 'Istio Gateway', sub: 'istio-ingressgateway', icon: Globe })
    node('vs', COL[2], l.mid, { title: 'api-vs', sub: 'VirtualService · primary', icon: Split })
    if (!compact) edge('client', 'gw', { match: canary, stage: 0, color: '#8B5CF6' })
    edge('gw', 'vs', { match: canary, stage: 1, color: '#8B5CF6' })
    const ro = s.rollouts['api-canary']
    if (ro && scope === 'all') {
      node('ro:api-canary', COL[1], l.mid - 122, { title: 'api-canary', sub: `Argo Rollout · ${PHASE[ro.phase].label}`, icon: Workflow })
      edge('ro:api-canary', 'vs', { match: () => false, stage: 0, color: '#94A3B8', dashed: true, dim: true, label: 'poids' })
    }
    y = l.end + 70
  }
  if (scope !== 'canary') {
    const l = lane(y, COL[4], s.pods.filter((p) => p.rollout === 'api-bluegreen'), [svc('bg-active'), svc('bg-preview')], COL[3], (v, i, sy) => {
      const id = i ? 'tester' : 'internal'
      node(id, COL[compact ? 1 : 2] - (compact ? 0 : 20), sy, i ? { title: 'Équipe de test', sub: 'Validation de la preview', icon: Users } : { title: 'Clients internes', sub: 'Trafic de production', icon: Users })
      const same = i === 1 && svc('bg-active')?.hash === v.hash
      edge(id, `svc:${v.name}`, { match: (r) => r.target === v.name, stage: 2, color: VERSION_COLOR[v.version], dim: same })
    })
    const ro = s.rollouts['api-bluegreen']
    if (ro && scope === 'all') node('ro:api-bluegreen', COL[1] - (compact ? 0 : 20), l.mid - (compact ? 116 : 0), { title: 'api-bluegreen', sub: `Argo Rollout · ${PHASE[ro.phase].label}`, icon: Router })
  }
  return { nodes, edges }
}

function Inner({ scope, selected, onSelect }: { scope: FlowScope; selected: string | null; onSelect?: (id: string | null) => void }) {
  const snapshot = useStore((s) => s.snapshot)
  const { setViewport } = useReactFlow()
  const box = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const graph = useMemo(() => (snapshot ? build(snapshot, scope, selected, compact) : { nodes: [], edges: [] }), [snapshot, scope, selected, compact])
  const cache = useRef(new Map<string, { key: string; node: Node<NodeData> }>())
  const nodes = useMemo(() => {
    const next = new Map<string, { key: string; node: Node<NodeData> }>()
    for (const node of graph.nodes) {
      const key = JSON.stringify([node.position, { ...node.data, icon: null }])
      const old = cache.current.get(node.id)
      next.set(node.id, old?.key === key ? old : { key, node })
    }
    cache.current = next
    return [...next.values()].map((x) => x.node)
  }, [graph])
  const count = nodes.length
  // Cadre calculé directement : les dimensions des nœuds sont connues.
  const xs = nodes.map((n) => n.position.x), ys = nodes.map((n) => n.position.y)
  const bounds = [Math.min(...xs), Math.min(...ys) - 12, Math.max(...xs) + W, Math.max(...ys) + H].map(Math.round).join(',')
  useEffect(() => {
    const el = box.current
    if (!el || !count) return
    let t = 0
    const fit = () => {
      const [x0, y0, x1, y1] = bounds.split(',').map(Number)
      const { clientWidth: w, clientHeight: h } = el
      if (!w || !h) return
      const zoom = Math.min((w - 40) / (x1 - x0), (h - 32) / (y1 - y0), 1.1)
      setViewport({ zoom, x: (w - (x0 + x1) * zoom) / 2, y: (h - (y0 + y1) * zoom) / 2 }, { duration: 300 })
    }
    const later = () => { clearTimeout(t); t = window.setTimeout(fit, 120) }
    later()
    const ro = new ResizeObserver(([e]) => { setCompact(e.contentRect.width < 860); later() })
    ro.observe(el)
    return () => { clearTimeout(t); ro.disconnect() }
  }, [bounds, count, setViewport])
  return (
    <div ref={box} className="h-full min-w-[600px]">
      <ReactFlow nodes={nodes} edges={graph.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} minZoom={0.15} maxZoom={1.6}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={!!onSelect} zoomOnScroll={false} preventScrolling={false}
        onNodeClick={(_, n) => onSelect?.(n.id)} onPaneClick={() => onSelect?.(null)} />
    </div>
  )
}

export function FlowDiagram({ scope, className, selected = null, onSelect }: { scope: FlowScope; className?: string; selected?: string | null; onSelect?: (id: string | null) => void }) {
  return <div className={cn('scroll-slim overflow-x-auto overflow-y-hidden rounded-xl bg-linear-to-br from-blue-50/50 via-white to-violet-50/60 ring-1 ring-line', className)}><ReactFlowProvider><Inner scope={scope} selected={selected} onSelect={onSelect} /></ReactFlowProvider></div>
}

export function FlowLegend() {
  const items: [string, string][] = [[VERSION_COLOR.v1, 'Requête servie par V1'], [VERSION_COLOR.v2, 'Requête servie par V2'], ['#EF4444', 'Erreur']]
  const live = useStore((s) => s.mode === 'live')
  return (
    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
      {items.map(([c, l]) => <span key={l} className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full" style={{ background: c }} />{l}</span>)}
      {live && <span>En réel, l’animation s’arrête au service : l’API n’indique pas quel pod a répondu.</span>}
    </div>
  )
}
