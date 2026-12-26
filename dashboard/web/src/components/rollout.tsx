// Blocs communs aux pages de déploiement.
import { AnimatePresence, motion } from 'framer-motion'
import { useState, type ReactNode } from 'react'
import type { Revision, RolloutName, RolloutView, Snapshot } from '@shared/types'
import { post, run, useBlocked, useStore } from '@/lib/store'
import { cn, num, VERSION_COLOR, versionLabel } from '@/lib/utils'
import { Badge, VersionTag } from './ui/badge'
import { Button } from './ui/button'
import { Card, CardHead } from './ui/card'
import { Segmented, Slider, Switch, Tip } from './ui/controls'

export function ActionButton({ why, children, onClick, ...p }: { why?: string | null | false; children: ReactNode; onClick: () => unknown } & Omit<Parameters<typeof Button>[0], 'onClick'>) {
  const blocked = useBlocked()
  const [busy, setBusy] = useState(false)
  const reason = blocked || why || ''
  return (
    <Tip text={reason} className={p.className?.includes('w-full') ? 'w-full' : ''}>
      <Button {...p} disabled={!!reason || busy} onClick={async () => { setBusy(true); try { await onClick() } finally { setBusy(false) } }}>{children}</Button>
    </Tip>
  )
}

/** Part de trafic par version, à partir des poids Istio réels. */
export function trafficShare(s: Snapshot | null): { v1: number; v2: number } | null {
  const w = s?.services.filter((x) => x.weight != null) ?? []
  if (!w.length || w.some((x) => x.weight && x.version === 'inconnue')) return null
  const sum = (v: string) => w.filter((x) => x.version === v).reduce((n, x) => n + (x.weight ?? 0), 0)
  return { v1: sum('v1'), v2: sum('v2') }
}

export function SplitBar({ share, tall }: { share: { v1: number; v2: number } | null; tall?: boolean }) {
  if (!share) return <p className="text-[13px] text-muted">Répartition indisponible.</p>
  return (
    <div>
      <div className={cn('flex gap-0.5', tall ? 'h-7' : 'h-2')} role="img" aria-label={`V1 ${share.v1} %, V2 ${share.v2} %`}>
        {(['v1', 'v2'] as const).map((v) => (
          <motion.div key={v} initial={false} animate={{ width: `${share[v]}%` }} transition={{ type: 'spring', stiffness: 120, damping: 22 }}
            className={cn('flex items-center overflow-hidden', tall ? 'rounded' : 'rounded-full')} style={{ background: VERSION_COLOR[v] }}>
            {tall && share[v] >= 12 && <span className={cn('pl-2.5 text-[13px] font-bold', v === 'v1' ? 'text-white' : 'text-slate-900')}>{share[v]} %</span>}
          </motion.div>
        ))}
      </div>
      <div className="mt-2 flex justify-between"><VersionTag version="v1" /><span className="inline-flex items-center gap-2 text-[13px] text-muted">{share.v2 > 0 && share.v2 < 12 && tall ? `${share.v2} % ` : ''}<VersionTag version="v2" className="text-ink" /></span></div>
    </div>
  )
}

export function RevisionCard({ rev, role, tone, empty }: { rev: Revision | null; role: string; tone: 'v1' | 'v2' | null; empty?: string }) {
  const color = rev ? VERSION_COLOR[rev.version] : '#CBD5E1'
  return (
    <div className={cn('relative min-w-0 flex-1 overflow-hidden rounded-2xl border bg-white p-4 transition-shadow hover:shadow-lift', !rev && 'border-dashed bg-slate-50/60 shadow-none')}>
      {rev && <div className="absolute inset-0 opacity-[.07]" style={{ background: `linear-gradient(135deg, ${color}, transparent 60%)` }} />}
      <AnimatePresence mode="wait">
        <motion.div key={rev?.hash ?? 'none'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }} className="relative">
          <p className="text-xs font-semibold text-muted">{role}</p>
          {rev ? (
            <>
              <div className="mt-1 flex flex-wrap items-center gap-2"><span className="text-3xl font-extrabold tracking-tight">{versionLabel(rev.version)}</span>{rev.failureRate > 0 && <Badge tone="bad">{rev.failureRate} % d’erreurs</Badge>}{rev.latencyMs > 0 && <Badge tone="warn">+{rev.latencyMs} ms</Badge>}</div>
              <p className="mt-2 truncate font-mono text-xs text-muted" title={rev.image}>{rev.hash}</p>
              <p className="text-[13px]">{rev.ready}/{rev.desired} pods prêts · révision {rev.revision}</p>
            </>
          ) : <p className="mt-2 text-[13px] text-muted">{empty}</p>}
        </motion.div>
      </AnimatePresence>
      {tone && null}
    </div>
  )
}

export function LaunchCard({ rollout, ro }: { rollout: RolloutName; ro: RolloutView }) {
  const [version, setVersion] = useState<'v1' | 'v2'>(ro.stable?.version === 'v2' ? 'v1' : 'v2')
  const [rate, setRate] = useState(0), [latency, setLatency] = useState(0)
  const same = !ro.aborted && ro.revisions.find((r) => r.hash === (ro.candidate ?? ro.stable)?.hash)
  const why = same && same.version === version && same.failureRate === rate && same.latencyMs === latency && 'Cette version est déjà déployée'
  return (
    <Card>
      <CardHead title="Nouveau déploiement" hint="Seules les deux images du projet sont autorisées." />
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3"><span className="text-[13px] font-semibold">Version</span>
          <Segmented label="Version à déployer" value={version} onChange={setVersion} options={[{ value: 'v1', label: <VersionTag version="v1" /> }, { value: 'v2', label: <VersionTag version="v2" /> }]} /></div>
        <div>
          <div className="mb-1 flex justify-between text-[13px]"><span className="font-semibold">Erreurs injectées <code className="font-mono text-xs text-muted">FAILURE_RATE</code></span><b className="tabular-nums">{rate} %</b></div>
          <Slider label="Taux d’erreurs injectées" value={rate} onChange={setRate} step={5} />
          <div className="mt-2 flex gap-2">{[0, 20, 50].map((r) => <button key={r} type="button" onClick={() => setRate(r)} className={cn('rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 transition-colors', rate === r ? 'bg-violet-50 text-violet-700 ring-violet-300' : 'text-muted ring-line hover:bg-slate-50')}>{r === 0 ? 'Saine' : r === 20 ? '20 % (test du projet)' : '50 %'}</button>)}</div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[13px]"><span className="font-semibold">Latence ajoutée <code className="font-mono text-xs text-muted">LATENCY_MS</code></span><b className="tabular-nums">{latency} ms</b></div>
          <Slider label="Latence ajoutée" value={latency} onChange={setLatency} max={1000} step={50} />
        </div>
        <ActionButton variant="brand" className="w-full" why={why} onClick={() => run({ action: 'launch', rollout, version, failureRate: rate, latencyMs: latency })}>Lancer {version.toUpperCase()}</ActionButton>
        {ro.candidate && !ro.aborted && <p className="text-xs text-muted">Un déploiement est en cours : un nouveau lancement repart du premier palier.</p>}
      </div>
    </Card>
  )
}

const METRIC: Record<string, { label: string; format: (v: number) => string }> = {
  'error-rate': { label: 'Taux d’erreur', format: (v) => `${num(v * 100)} %` },
  'p95-latency': { label: 'Latence p95', format: (v) => `${num(v * 1000)} ms` },
  'minimum-request-volume': { label: 'Volume de requêtes', format: (v) => num(Math.round(v)) },
}
const RUN: Record<string, { label: string; tone: 'ok' | 'bad' | 'warn' | 'info' | 'neutral' }> = {
  Successful: { label: 'Réussie', tone: 'ok' }, Failed: { label: 'Échec', tone: 'bad' }, Error: { label: 'Erreur', tone: 'bad' },
  Running: { label: 'En cours', tone: 'info' }, Pending: { label: 'En attente', tone: 'neutral' }, Inconclusive: { label: 'Non concluante', tone: 'warn' },
}
/** Résultat de l'AnalysisRun Argo : mesures Prometheus qui décident de la suite du Canary. */
export function AnalysisCard({ r }: { r: RolloutView }) {
  const a = r.analysis
  if (!a) return null
  const badge = (p: string) => <Badge tone={RUN[p]?.tone ?? 'neutral'}>{RUN[p]?.label ?? p}</Badge>
  return (
    <Card><CardHead title="Analyse automatique Argo" hint={a.phase === 'Running' ? 'Prometheus est interrogé après 5 minutes de trafic. Un échec interrompt le canary.' : a.name}>{a.phase === 'Successful' && a.metrics.every((m) => !m.done) ? <Badge>Arrêtée avant mesure</Badge> : badge(a.phase)}</CardHead>
      <ul className="divide-y text-[13px]">{a.metrics.map((m) => (
        <li key={m.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5"><span className="mr-auto"><b>{METRIC[m.name]?.label ?? m.name}</b><code className="block font-mono text-xs text-muted">{m.condition.replace('result[0]', 'valeur')}</code></span>
          <b className="tabular-nums">{m.value == null ? '—' : METRIC[m.name]?.format(m.value) ?? num(m.value)}</b><span className="text-muted tabular-nums">{m.done}{m.total ? `/${m.total}` : ''} mesures</span>{badge(m.phase)}</li>
      ))}</ul>
    </Card>
  )
}

export function GuardCard() {
  const guard = useStore((s) => s.guard)
  const live = useStore((s) => s.mode === 'live')
  const blocked = useBlocked()
  const [draft, setDraft] = useState<number | null>(null)
  if (!guard) return null
  const threshold = draft ?? guard.threshold
  return (
    <Card className={cn('transition-colors', guard.enabled && 'border-violet-300 bg-violet-50/40')}>
      <div className="flex items-start justify-between gap-4">
        <div><h2 className="text-[15px] font-bold">Garde-fou SLO</h2><p className="mt-0.5 text-[13px] text-muted">Interrompt le canary si ses erreurs dépassent le seuil sur {guard.windowSec} s (au moins {guard.minRequests} requêtes).</p></div>
        <Switch label="Garde-fou SLO" checked={guard.enabled} disabled={!!blocked} onChange={(enabled) => post('guard', { enabled, threshold })} />
      </div>
      <div className="mt-4 flex items-center gap-3 text-[13px]"><span className="font-semibold whitespace-nowrap">Seuil</span>
        <Slider label="Seuil d’erreur" min={0.5} max={20} step={0.5} value={threshold} disabled={!!blocked} onChange={setDraft} onCommit={(v) => { setDraft(null); if (v !== guard.threshold) post('guard', { enabled: guard.enabled, threshold: v }) }} />
        <b className="w-14 text-right tabular-nums">{num(threshold)} %</b></div>
      <p className="mt-3 text-xs text-muted">Fonction du dashboard{live ? ' : elle envoie un vrai abort au cluster, sans autre confirmation' : ''}. Elle complète les analyses Argo du Rollout, sans les remplacer.</p>
    </Card>
  )
}
