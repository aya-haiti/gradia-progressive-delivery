import { motion } from 'framer-motion'
import { ArrowRight, Check, ChevronsUp, FastForward, OctagonX, RotateCcw, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { RolloutView } from '@shared/types'
import { FlowDiagram, FlowLegend } from '@/components/flow'
import { WithRollout } from '@/components/ready'
import { ActionButton, AnalysisCard, GuardCard, LaunchCard, RevisionCard, SplitBar, trafficShare } from '@/components/rollout'
import { PhaseBadge } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/ui/card'
import { Slider } from '@/components/ui/controls'
import { run, useBlocked } from '@/lib/store'
import { cn } from '@/lib/utils'

function Steps({ r }: { r: RolloutView }) {
  const blocked = useBlocked()
  const weights = [0, ...r.steps.flatMap((s) => ('setWeight' in s ? [s.setWeight] : [])), 100].filter((w, i, a) => a.indexOf(w) === i)
  const active = !!r.candidate && !r.aborted
  const current = active ? Math.max(0, weights.findLastIndex((w) => w <= r.candidateWeight)) : 0
  const [target, setTarget] = useState(current)
  useEffect(() => setTarget(current), [current, active])
  const goal = weights[target]
  /** Ce qui suit chaque palier : pause manuelle, pause minutée ou analyse Prometheus. */
  const after = (w: number) => {
    const next = r.steps[r.steps.findIndex((s) => 'setWeight' in s && s.setWeight === w) + 1]
    return w === 0 || w === 100 || !next ? '' : 'analysis' in next ? 'analyse' : 'pause' in next ? (next.duration ? `pause ${next.duration}` : 'pause') : ''
  }
  const apply = () => run(goal === 100 ? { action: 'promote-full', rollout: 'api-canary' } : { action: 'set-weight', rollout: 'api-canary', weight: goal })
  return (
    <Card>
      <CardHead title="Part du trafic envoyée au canary" hint={active ? 'Faites glisser vers un palier supérieur, puis appliquez.' : 'Le curseur s’active dès qu’un déploiement est lancé.'} />
      <div className="px-2 pt-1">
        <Slider label="Palier de trafic" valueText={`${goal} %`} min={0} max={weights.length - 1} value={target} disabled={!active || !!blocked} onChange={(v) => setTarget(Math.max(v, current))} />
        <div className="relative mt-3 h-16">
          {weights.map((w, i) => {
            const done = active && i <= current
            return (
              <button key={w} type="button" disabled={!active || !!blocked || i <= current} onClick={() => setTarget(i)} className="absolute flex -translate-x-1/2 flex-col items-center gap-1 text-[13px] font-bold tabular-nums disabled:cursor-default" style={{ left: `calc(10px + (100% - 20px) * ${i / (weights.length - 1)})` }}>
                <motion.span animate={{ scale: i === current && active ? 1.15 : 1 }} className={cn('grid size-5 place-items-center rounded-full text-white', done ? 'bg-iris' : i === target && active ? 'bg-white ring-2 ring-iris' : 'bg-slate-200')}>{done && <Check className="size-3" strokeWidth={3.5} />}</motion.span>
                <span className={i === target && active ? 'text-ink' : 'text-muted'}>{w}&nbsp;%</span><span className="-mt-1 text-[11px] font-medium whitespace-nowrap text-muted">{after(w)}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <ActionButton why={!active ? 'Aucun déploiement en cours' : target <= current && 'Choisissez un palier supérieur'} onClick={apply}>{active && target > current ? `Appliquer ${goal} %` : 'Appliquer le palier'}</ActionButton>
        <ActionButton variant="outline" why={!active ? 'Aucun déploiement en cours' : !r.paused && !r.analyzing && 'Palier en cours d’application'} onClick={() => run({ action: 'promote', rollout: 'api-canary' })}><ChevronsUp />{r.analyzing ? 'Ignorer l’analyse' : 'Palier suivant'}</ActionButton>
        <ActionButton variant="outline" why={!active && 'Aucun déploiement en cours'} onClick={() => run({ action: 'promote-full', rollout: 'api-canary' })}><FastForward />Tout promouvoir</ActionButton>
        <ActionButton variant="dangerSoft" why={!active && 'Aucun déploiement en cours'} onClick={() => run({ action: 'abort', rollout: 'api-canary' })}><OctagonX />Interrompre</ActionButton>
        {r.aborted || r.candidate
          ? <ActionButton variant={r.aborted ? 'primary' : 'outline'} onClick={() => run({ action: 'restore', rollout: 'api-canary' })}><RotateCcw />Restaurer {r.stable?.version.toUpperCase()}</ActionButton>
          : <ActionButton variant="outline" why={r.revisions.length < 2 && 'Aucune révision précédente'} onClick={() => run({ action: 'undo', rollout: 'api-canary' })}><Undo2 />Révision précédente</ActionButton>}
      </div>
    </Card>
  )
}

export default function Canary() {
  return (
    <WithRollout name="api-canary">{(r, s) => (
      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHead title="api-canary" hint={r.message || 'Aucun déploiement en cours'}><PhaseBadge phase={r.phase} /></CardHead>
            <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
              <RevisionCard rev={r.stable} role="Version stable" tone={null} empty="Indisponible" />
              <ArrowRight className="mx-auto size-5 shrink-0 rotate-90 text-violet-400 sm:rotate-0" />
              <RevisionCard rev={r.candidate} role="Version canary" tone={null} empty="Lancez un déploiement pour la créer." />
            </div>
            <div className="mt-6"><SplitBar share={trafficShare(s)} tall /></div>
          </Card>
          <Steps r={r} />
          <AnalysisCard r={r} />
          <Card><CardHead title="Flux de trafic" hint="Istio choisit la version, le Service choisit le pod." /><FlowDiagram scope="canary" className="h-[320px]" /><FlowLegend /></Card>
        </div>
        <div className="space-y-5"><LaunchCard rollout="api-canary" ro={r} /><GuardCard /></div>
      </div>
    )}</WithRollout>
  )
}
