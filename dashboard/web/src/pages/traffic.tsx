import { motion } from 'framer-motion'
import { Play, Square } from 'lucide-react'
import { useState } from 'react'
import type { LoadJob, RequestPath, Target } from '@shared/types'
import { Ready } from '@/components/ready'
import { ActionButton, trafficShare } from '@/components/rollout'
import { Badge, VersionTag } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/ui/card'
import { Segmented, Select, Slider } from '@/components/ui/controls'
import { post, startLoad, useStore } from '@/lib/store'
import { clock, cn, num, VERSION_COLOR } from '@/lib/utils'

const TARGETS: { value: Target; label: string }[] = [{ value: 'canary', label: 'Canary, via la Gateway Istio' }, { value: 'bg-active', label: 'Blue/Green, bg-active' }, { value: 'bg-preview', label: 'Blue/Green, bg-preview' }]
const PATHS: { value: RequestPath; label: string }[] = [{ value: '/demo', label: '/demo (erreurs possibles)' }, { value: '/version', label: '/version' }, { value: '/health', label: '/health' }, { value: '/ready', label: '/ready' }]
// Mesures relevées sur le cluster AKS (README du projet, captures 12 à 18).
const REFERENCE = [[0, 100, 0], [5, 92, 8], [20, 73, 27], [50, 53, 47], [100, 0, 100]]

function Result({ job, expected }: { job: LoadJob; expected: { v1: number; v2: number } | null }) {
  const rate = job.done ? (job.errors / job.done) * 100 : 0
  return (
    <Card>
      <CardHead title={job.running ? 'Test en cours' : 'Résultat du test'} hint={`${job.path} sur ${job.target}, ${job.rps} req/s`}><Badge tone={rate > 1 ? 'bad' : 'ok'}>{rate > 1 ? 'SLO dépassé' : 'SLO respecté'}</Badge></CardHead>
      <div className="h-2 overflow-hidden rounded-full bg-violet-100"><motion.div className={cn('h-full rounded-full bg-linear-to-r from-royal to-iris', job.running && !job.total && 'animate-pulse')} animate={{ width: `${job.total ? (job.done / job.total) * 100 : 100}%` }} /></div>
      <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[['Réponses', job.total ? `${job.done}/${job.total}` : job.done], ['Erreurs', `${job.errors} (${num(rate)} %)`], ['Latence p50', `${num(job.p50)} ms`], ['Latence p95', `${num(job.p95)} ms`]].map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-xl font-extrabold">{v}</dd></div>)}
      </dl>
      <h3 className="mt-6 mb-2 text-[13px] font-bold">Réponses par version</h3>
      <div className="space-y-3">
        {(['v1', 'v2', 'inconnue'] as const).map((v) => {
          const b = job.byVersion[v], pct = job.done ? (b.count / job.done) * 100 : 0
          if (v === 'inconnue' && !b.count) return null
          return (
            <div key={v} className="flex items-center gap-3 text-[13px]"><VersionTag version={v} className="w-20" />
              <div className="relative h-3 flex-1"><motion.div className="h-full rounded-r" style={{ background: VERSION_COLOR[v] }} animate={{ width: `${pct}%` }} />
                {expected && job.target === 'canary' && v !== 'inconnue' && <i title={`Poids Istio actuel : ${expected[v]} %`} className="absolute -top-1 h-5 w-0.5 bg-slate-700" style={{ left: `min(${expected[v]}%, calc(100% - 2px))` }} />}</div>
              <span className="w-28 text-right tabular-nums"><b>{num(pct)} %</b> <span className="text-muted">({b.count})</span></span></div>
          )
        })}
      </div>
      {job.target === 'canary' && <p className="mt-3 text-xs text-muted">Le trait vertical indique le poids Istio actuel. Un écart de quelques points est normal sur un petit échantillon.</p>}
      {job.byVersion.inconnue.count > 0 && <p className="mt-1 text-xs text-muted">« Inconnue » : la réponse n’indique pas la version, ce qui arrive avec les erreurs.</p>}
    </Card>
  )
}

export default function Traffic() {
  const load = useStore((s) => s.load), requests = useStore((s) => s.requests), live = useStore((s) => s.mode === 'live'), bg = useStore((s) => s.backgroundRps)
  const [target, setTarget] = useState<Target>('canary'), [path, setPath] = useState<RequestPath>('/demo'), [total, setTotal] = useState('100'), [rps, setRps] = useState(20), [bgDraft, setBgDraft] = useState<number | null>(null)
  const max = live ? 20 : 50
  const mine = requests.filter((r) => r.generated).slice(-60).reverse()
  return (
    <Ready>{(s) => (
      <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
        <div className="space-y-5">
          <Card><CardHead title="Envoyer des requêtes" />
            <div className="space-y-5">
              <div><p className="mb-1.5 text-[13px] font-semibold">Destination</p><Select label="Destination" className="w-full" value={target} onChange={setTarget} options={TARGETS} disabled={load?.running} /></div>
              <div><p className="mb-1.5 text-[13px] font-semibold">Endpoint</p><Select label="Endpoint" className="w-full" value={path} onChange={setPath} options={PATHS} disabled={load?.running} /></div>
              <div><p className="mb-1.5 text-[13px] font-semibold">Nombre de requêtes</p><Segmented label="Nombre de requêtes" value={total} onChange={setTotal} options={[{ value: '20', label: '20' }, { value: '100', label: '100' }, { value: '200', label: '200' }, { value: '0', label: 'Continu' }]} /></div>
              <div><div className="flex justify-between text-[13px]"><span className="font-semibold">Débit</span><b>{Math.min(rps, max)} req/s</b></div><Slider label="Débit" min={1} max={max} value={Math.min(rps, max)} onChange={setRps} disabled={load?.running} /></div>
              {load?.running ? <ActionButton variant="danger" className="w-full" onClick={() => post('load/stop')}><Square />Arrêter</ActionButton>
                : <ActionButton variant="brand" className="w-full" onClick={() => startLoad({ target, path, total: +total, rps: Math.min(rps, max) })}><Play />Envoyer</ActionButton>}
            </div></Card>
          {!live && <Card><CardHead title="Trafic de fond simulé" hint="Représente les utilisateurs habituels." /><div className="flex items-center gap-3"><Slider label="Trafic de fond" max={40} value={bgDraft ?? bg} onChange={setBgDraft} onCommit={(v) => { post('simulate/background', { rps: v }, true).then(() => setBgDraft(null)) }} /><b className="w-20 text-right text-[13px]">{bgDraft ?? bg} req/s</b></div></Card>}
        </div>
        <div className="min-w-0 space-y-5">
          {load ? <Result job={load} expected={trafficShare(s)} /> : <Card className="grid min-h-48 place-items-center border-dashed text-center text-muted">Envoyez des requêtes pour mesurer la répartition, la latence et les erreurs.</Card>}
          <Card><CardHead title="Dernières réponses" hint="Requêtes envoyées depuis cette page" />
            <div className="scroll-slim max-h-80 overflow-auto"><table className="w-full min-w-[440px] text-left text-[13px]"><thead className="sticky top-0 bg-white text-xs text-muted"><tr>{['Heure', 'Endpoint', 'Version', 'Statut', 'Latence'].map((h) => <th key={h} className="py-2 pr-3 font-semibold last:pr-1 last:text-right">{h}</th>)}</tr></thead>
              <tbody>{mine.map((r) => <tr key={r.id} className="border-t"><td className="py-1.5 pr-3 tabular-nums">{clock(r.t)}</td><td className="pr-3 font-mono text-xs">{r.path}</td><td className="pr-3"><VersionTag version={r.version} /></td><td className="pr-3"><Badge tone={r.status >= 200 && r.status < 400 ? 'ok' : 'bad'}>{r.status || 'Échec réseau'}</Badge></td><td className="pr-1 text-right tabular-nums">{num(r.latencyMs)} ms</td></tr>)}</tbody></table>
              {!mine.length && <p className="py-8 text-center text-[13px] text-muted">Aucune requête envoyée.</p>}</div></Card>
          <Card><CardHead title="Référence : mesures du projet sur AKS" hint="100 requêtes sur /version, relevées pendant vos expériences."><Badge>Mesures archivées</Badge></CardHead>
            <table className="w-full text-right text-[13px] tabular-nums"><thead className="text-xs text-muted"><tr><th className="py-1.5 text-left font-semibold">Palier</th><th className="font-semibold">V1 mesuré</th><th className="font-semibold">V2 mesuré</th><th className="font-semibold">Écart</th></tr></thead><tbody>{REFERENCE.map(([w, a, b]) => <tr key={w} className="border-t"><td className="py-1.5 text-left font-semibold">{w} %</td><td>{a}</td><td>{b}</td><td>{b - w > 0 ? '+' : ''}{b - w} pts</td></tr>)}</tbody></table></Card>
        </div>
      </div>
    )}</Ready>
  )
}
