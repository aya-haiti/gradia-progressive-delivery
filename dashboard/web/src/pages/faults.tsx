import { motion } from 'framer-motion'
import { Check, CirclePlay, Loader, Play, RotateCcw, SkipForward, Square, TriangleAlert } from 'lucide-react'
import { MetricChart } from '@/components/charts'
import { FlowDiagram, FlowLegend } from '@/components/flow'
import { WithRollout } from '@/components/ready'
import { ActionButton, AnalysisCard, GuardCard, SplitBar, trafficShare } from '@/components/rollout'
import { Badge, PhaseBadge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHead } from '@/components/ui/card'
import { Segmented } from '@/components/ui/controls'
import { playStep, SCENARIOS, selectScenario, stopScenario, usePlay, type ScenarioId } from '@/lib/scenario'
import { post, useStore } from '@/lib/store'
import { cn, num } from '@/lib/utils'

function Scenario() {
  const { id, index, status, auto } = usePlay()
  const demo = useStore((s) => s.mode === 'demo'), guard = useStore((s) => s.guard?.enabled)
  const sc = SCENARIOS[id], working = status === 'working', finished = status === 'done'
  return (
    <Card>
      <CardHead title="Scénario guidé" hint={sc.summary}><Segmented<ScenarioId> label="Scénario" value={id} onChange={selectScenario} options={[{ value: 'incident', label: SCENARIOS.incident.title }, { value: 'livraison', label: SCENARIOS.livraison.title }]} /></CardHead>
      <ol className="space-y-1">
        {sc.steps.map((s, i) => {
          const done = i < index, on = i === index && status !== 'idle'
          return (
            <li key={i} aria-current={on ? 'step' : undefined} className="relative flex gap-3 rounded-xl px-3 py-2.5">
              {on && <motion.span layoutId="step" className={cn('absolute inset-0 rounded-xl ring-1', status === 'error' ? 'bg-red-50 ring-red-200' : 'bg-violet-50 ring-violet-200')} transition={{ type: 'spring', stiffness: 300, damping: 30 }} />}
              <span className={cn('relative grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold transition-colors [&_svg]:size-3.5', done ? 'bg-ok text-white' : on ? 'bg-iris text-white' : 'bg-slate-100 text-slate-600')}>{done ? <Check strokeWidth={3.5} /> : on && working ? <Loader className="animate-spin" /> : on && status === 'error' ? <TriangleAlert /> : i + 1}</span>
              <span className="relative"><b className="block text-[14px]">{s.title}</b><span className="text-[13px] text-muted">{s.say}</span></span>
            </li>
          )
        })}
      </ol>
      {guard && id === 'incident' && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">Le garde-fou est actif : il peut interrompre le canary avant l’étape 5.</p>}
      {status === 'error' && <p role="alert" className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-800">Cette étape n’a pas abouti. Réessayez-la ou recommencez le scénario.</p>}
      <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
        {finished ? <Button variant="brand" onClick={stopScenario}><RotateCcw />Recommencer</Button> : (
          <>
            {demo && !auto && <ActionButton variant="brand" why={working && 'Étape en cours'} onClick={() => { usePlay.setState({ auto: true }); playStep() }}><CirclePlay />Lecture automatique</ActionButton>}
            <ActionButton variant={demo ? 'outline' : 'brand'} why={(working || auto) && 'Étape en cours'} onClick={() => { playStep() }}>{status === 'idle' ? <Play /> : <SkipForward />}{status === 'idle' ? 'Commencer pas à pas' : status === 'error' ? 'Réessayer l’étape' : 'Étape suivante'}</ActionButton>
            {status !== 'idle' && <Button variant="ghost" onClick={stopScenario}><Square />Arrêter</Button>}
          </>
        )}
        {finished && <Badge tone="ok">Scénario terminé</Badge>}
      </div>
    </Card>
  )
}

export default function Faults() {
  const metrics = useStore((s) => s.metrics), load = useStore((s) => s.load), slo = useStore((s) => s.config?.slo.errorRatePct ?? 1), demo = useStore((s) => s.mode === 'demo')
  return (
    <WithRollout name="api-canary">{(r, s) => (
      <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
        <div className="space-y-5"><Scenario /><GuardCard />
          {demo && <ActionButton variant="outline" className="w-full" onClick={() => { stopScenario(); return post('simulate/reset') }}><RotateCcw />Réinitialiser la démonstration</ActionButton>}
        </div>
        <div className="min-w-0 space-y-5">
          <Card><CardHead title="Effet sur les utilisateurs" hint={r.message || 'Situation normale'}><PhaseBadge phase={r.phase} /></CardHead><SplitBar share={trafficShare(s)} tall />
            {load && load.target === 'canary' && <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-[13px]">Dernier test : <b>{load.done} requêtes</b>, <b className={load.errors ? 'text-red-700' : 'text-emerald-700'}>{load.errors} erreurs ({num(load.done ? (load.errors / load.done) * 100 : 0)} %)</b>, pour un SLO de {slo} %.</p>}
            <FlowDiagram scope="canary" className="mt-4 h-[300px]" /><FlowLegend /></Card>
          <AnalysisCard r={r} />
          <MetricChart title="Taux d’erreur par version" hint="Réponses 5xx" metric="errorRate" scope="canary" points={metrics.slice(-60)} limit={{ value: slo, label: `SLO ${slo} %` }} />
        </div>
      </div>
    )}</WithRollout>
  )
}
