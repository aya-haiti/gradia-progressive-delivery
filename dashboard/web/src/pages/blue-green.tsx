import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeftRight, FlaskConical, OctagonX, RotateCcw, Undo2 } from 'lucide-react'
import type { RolloutView, Target } from '@shared/types'
import { FlowDiagram, FlowLegend } from '@/components/flow'
import { WithRollout } from '@/components/ready'
import { ActionButton, LaunchCard, RevisionCard } from '@/components/rollout'
import { Badge, PhaseBadge, VersionTag } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/ui/card'
import { run, startLoad, useStore } from '@/lib/store'

const Stage = ({ n, title, text, on, done }: { n: number; title: string; text: string; on: boolean; done: boolean }) => (
  <li className={`flex-1 rounded-xl p-3 ring-1 transition-colors duration-300 ${on ? 'bg-violet-50 ring-violet-300' : 'ring-line'}`}>
    <p className="flex items-center gap-2 text-[13px] font-bold"><span className={`grid size-5 place-items-center rounded-full text-[11px] ${on || done ? 'bg-iris text-white' : 'bg-slate-200 text-slate-600'}`}>{n}</span>{title}</p>
    <p className="mt-1 text-xs text-muted">{text}</p>
  </li>
)

function Check({ r }: { r: RolloutView }) {
  const load = useStore((s) => s.load)
  const job = load && load.target !== 'canary' ? load : null
  const test = (target: Target) => startLoad({ target, path: '/version', total: 20, rps: 10 })
  return (
    <Card><CardHead title="Vérifier quelle version répond" hint="20 requêtes sur /version, comme la fonction Test-Svc de vos scripts." />
      <div className="flex flex-wrap gap-2">
        <ActionButton variant="outline" why={load?.running && 'Un test est en cours'} onClick={() => test('bg-active')}>Tester bg-active</ActionButton>
        <ActionButton variant="outline" why={load?.running ? 'Un test est en cours' : !r.candidate && 'Aucune preview en cours'} onClick={() => test('bg-preview')}><FlaskConical />Tester bg-preview</ActionButton>
      </div>
      <AnimatePresence>{job && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="overflow-hidden">
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-violet-100"><motion.div className="h-full rounded-full bg-iris" animate={{ width: `${job.total ? (job.done / job.total) * 100 : 100}%` }} /></div>
          <p className="mt-3 flex flex-wrap items-center gap-4 text-[13px]"><b className="font-mono">{job.target}</b>{(['v1', 'v2'] as const).map((v) => job.byVersion[v].count > 0 && <span key={v} className="flex items-center gap-1.5"><VersionTag version={v} />{job.byVersion[v].count} réponses</span>)}{job.errors > 0 && <Badge tone="bad">{job.errors} erreurs</Badge>}</p>
        </motion.div>
      )}</AnimatePresence>
    </Card>
  )
}

export default function BlueGreen() {
  return (
    <WithRollout name="api-bluegreen">{(r) => {
      const updating = !!r.candidate && !r.aborted, waiting = updating && r.paused
      return (
        <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-5">
            <Card>
              <CardHead title="api-bluegreen" hint={r.message || 'Une seule version en service'}><PhaseBadge phase={r.phase} /></CardHead>
              <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                <RevisionCard rev={r.stable} role="bg-active : les utilisateurs" tone={null} empty="Indisponible" />
                <motion.span key={r.stable?.hash} initial={{ rotate: -180, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 160, damping: 14 }} className="mx-auto grid size-11 shrink-0 place-items-center rounded-full bg-linear-to-br from-royal to-iris text-white shadow-lift"><ArrowLeftRight className="size-5" /></motion.span>
                <RevisionCard rev={r.candidate} role="bg-preview : l’équipe de test" tone={null} empty="Lancez une version pour la préparer sans toucher les utilisateurs." />
              </div>
              <ol className="mt-5 flex flex-col gap-3 sm:flex-row">
                <Stage n={1} title="Préparer" text="La nouvelle version démarre à côté." on={updating && !waiting} done={waiting} />
                <Stage n={2} title="Valider" text="On la teste via bg-preview." on={waiting} done={false} />
                <Stage n={3} title="Basculer" text="bg-active change de cible d’un coup." on={!r.candidate && r.revisions.length > 1} done={false} />
              </ol>
              <div className="mt-5 flex flex-wrap gap-2">
                <ActionButton variant="brand" why={!updating ? 'Aucune preview en cours' : !waiting && 'La preview démarre'} onClick={() => run({ action: 'promote', rollout: 'api-bluegreen' })}><ArrowLeftRight />Basculer les utilisateurs</ActionButton>
                <ActionButton variant="dangerSoft" why={!updating && 'Aucun déploiement en cours'} onClick={() => run({ action: 'abort', rollout: 'api-bluegreen' })}><OctagonX />Interrompre</ActionButton>
                {r.candidate
                  ? <ActionButton variant="outline" onClick={() => run({ action: 'restore', rollout: 'api-bluegreen' })}><RotateCcw />Restaurer {r.stable?.version.toUpperCase()}</ActionButton>
                  : <ActionButton variant="outline" why={r.revisions.length < 2 && 'Aucune révision précédente'} onClick={() => run({ action: 'undo', rollout: 'api-bluegreen' })}><Undo2 />Revenir à la version précédente</ActionButton>}
              </div>
            </Card>
            <Card><CardHead title="Flux de trafic" hint="Deux environnements complets, un seul en production." /><FlowDiagram scope="bluegreen" className="h-[320px]" /><FlowLegend /></Card>
          </div>
          <div className="space-y-5"><LaunchCard rollout="api-bluegreen" ro={r} /><Check r={r} /></div>
        </div>
      )
    }}</WithRollout>
  )
}
