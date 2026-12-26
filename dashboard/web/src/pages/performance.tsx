import { useState } from 'react'
import { MetricChart, type Scope } from '@/components/charts'
import { Ready } from '@/components/ready'
import { Segmented } from '@/components/ui/controls'
import { useStore } from '@/lib/store'

export default function Performance() {
  const metrics = useStore((s) => s.metrics), slo = useStore((s) => s.config?.slo.errorRatePct ?? 1), live = useStore((s) => s.mode === 'live')
  const [scope, setScope] = useState<Scope>('canary'), [span, setSpan] = useState('60')
  const points = metrics.filter((m) => m.t > (metrics.at(-1)?.t ?? 0) - +span * 1000)
  return (
    <Ready>{() => (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Rollout" value={scope} onChange={setScope} options={[{ value: 'canary', label: 'Canary' }, { value: 'bluegreen', label: 'Blue/Green' }]} />
          <Segmented label="Période" value={span} onChange={setSpan} options={[{ value: '60', label: '1 min' }, { value: '180', label: '3 min' }, { value: '400', label: 'Tout' }]} />
          <p className="text-[13px] text-muted">{live ? 'Source : compteurs /metrics lus sur chaque pod.' : 'Source : requêtes simulées.'}</p>
        </div>
        <MetricChart title="Débit" hint="Requêtes par seconde et par version" metric="rps" scope={scope} points={points} height={240} />
        <div className="grid gap-5 xl:grid-cols-2">
          <MetricChart title="Taux d’erreur" hint="Réponses 5xx" metric="errorRate" scope={scope} points={points} limit={{ value: slo, label: `SLO ${slo} %` }} />
          <MetricChart title="Latence p95" hint={live ? '95 % des requêtes sont plus rapides. Estimée depuis l’histogramme (premier seau : 50 ms).' : '95 % des requêtes sont plus rapides.'} metric="p95" scope={scope} points={points} />
        </div>
      </div>
    )}</Ready>
  )
}
