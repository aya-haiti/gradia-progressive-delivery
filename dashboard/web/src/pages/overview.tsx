import { ArrowRight, Boxes, Gauge, Timer, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import type { RolloutView } from '@shared/types'
import { MetricChart } from '@/components/charts'
import { FlowDiagram, FlowLegend } from '@/components/flow'
import { Ready } from '@/components/ready'
import { SplitBar, trafficShare } from '@/components/rollout'
import { Badge, PhaseBadge, VersionTag } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/ui/card'
import { EventList } from '@/components/event-list'
import { useStore } from '@/lib/store'
import { cn, num } from '@/lib/utils'

const RolloutRow = ({ r, to, title }: { r: RolloutView; to: string; title: string }) => (
  <Link to={to} className="group flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl p-3 ring-1 ring-line transition-all hover:-translate-y-0.5 hover:shadow-lift hover:ring-violet-300">
    <div className="mr-auto min-w-0"><p className="font-bold">{title}</p><p className="font-mono text-xs text-muted">{r.name}</p></div>
    <span className="flex items-center gap-2"><VersionTag version={r.stable?.version} />{r.candidate && <><ArrowRight className="size-3.5 text-muted" /><VersionTag version={r.candidate.version} /></>}</span>
    <PhaseBadge phase={r.phase} />
    <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-1" />
  </Link>
)

export default function Overview() {
  const metrics = useStore((s) => s.metrics), events = useStore((s) => s.events), slo = useStore((s) => s.config?.slo.errorRatePct ?? 1)
  const recent = metrics.slice(-5)
  const all = recent.flatMap((m) => [m.canary.v1, m.canary.v2, m.bluegreen.v1, m.bluegreen.v2])
  const vol = all.reduce((n, x) => n + x.rps, 0)
  const rps = recent.length ? vol / recent.length : null
  const err = vol ? all.reduce((n, x) => n + (x.errorRate ?? 0) * x.rps, 0) / vol : null
  const p95 = all.reduce<number | null>((m, x) => (x.p95 != null && (m == null || x.p95 > m) ? x.p95 : m), null)
  return (
    <Ready>{(s) => {
      const ready = s.pods.filter((p) => p.ready).length, bad = err != null && err > slo
      const tiles = [
        { label: 'Pods prêts', value: `${ready}/${s.pods.length}`, note: `namespace ${s.namespace}`, icon: Boxes },
        { label: 'Débit', value: num(rps), unit: 'req/s', note: '10 dernières secondes', icon: Gauge },
        { label: 'Taux d’erreur', value: num(err), unit: err == null ? '' : '%', note: bad ? `SLO de ${slo} % dépassé` : `SLO : moins de ${slo} %`, icon: TriangleAlert, bad },
        { label: 'Latence p95 maximale', value: num(p95), unit: p95 == null ? '' : 'ms', note: 'version la plus lente', icon: Timer },
      ]
      return (
        <div className="space-y-5">
          <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
            <Card className="relative overflow-hidden bg-linear-to-br from-blue-50 via-white to-violet-100/70 p-6 sm:p-7">
              <p className="text-[13px] font-semibold text-violet-700">Trafic utilisateur, route Istio « primary »</p>
              <div className="mt-2 mb-6 flex flex-wrap items-end gap-x-8 gap-y-2">
                {(['v1', 'v2'] as const).map((v) => <p key={v} className="flex items-baseline gap-2"><span className="text-5xl font-extrabold tracking-tight">{trafficShare(s)?.[v] ?? '—'}<span className="text-2xl"> %</span></span><span className="font-semibold text-muted">vers {v.toUpperCase()}</span></p>)}
              </div>
              <SplitBar share={trafficShare(s)} tall />
            </Card>
            <Card><CardHead title="Déploiements" hint="Pilotés par Argo Rollouts" />
              <div className="space-y-3">{s.rollouts['api-canary'] && <RolloutRow r={s.rollouts['api-canary']} to="/canary" title="Canary" />}{s.rollouts['api-bluegreen'] && <RolloutRow r={s.rollouts['api-bluegreen']} to="/blue-green" title="Blue/Green" />}</div></Card>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
            {tiles.map((t) => (
              <Card key={t.label} className={cn('p-4 transition-all hover:-translate-y-0.5 hover:shadow-lift sm:p-5', t.bad && 'border-red-200 bg-red-50/40')}>
                <div className="flex items-center justify-between text-[13px] font-semibold text-muted">{t.label}<t.icon className={cn('size-4 shrink-0', t.bad ? 'text-red-600' : 'text-violet-500')} /></div>
                <p className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{t.value} <span className="text-sm font-semibold text-muted">{t.unit}</span></p>
                <p className={cn('mt-1 text-xs', t.bad ? 'font-semibold text-red-700' : 'text-muted')}>{t.note}</p>
              </Card>
            ))}
          </div>
          <Card><CardHead title="Requêtes en direct" hint="Chaque point est une requête reçue par le dashboard."><Badge tone="iris">api-canary</Badge></CardHead><FlowDiagram scope="canary" className="h-[300px] sm:h-[340px]" /><FlowLegend /></Card>
          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <MetricChart title="Taux d’erreur du Canary" hint="Réponses 5xx par version" metric="errorRate" scope="canary" points={metrics} limit={{ value: slo, label: `SLO ${slo} %` }} />
            <Card><CardHead title="Derniers événements"><Link to="/evenements" className="text-[13px] font-semibold text-royal hover:underline">Tout voir</Link></CardHead><EventList events={events.slice(-5).reverse()} compact /></Card>
          </div>
        </div>
      )
    }}</Ready>
  )
}
