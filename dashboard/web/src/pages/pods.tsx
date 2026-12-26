import { AnimatePresence, motion } from 'framer-motion'
import { Trash2 } from 'lucide-react'
import type { PodView } from '@shared/types'
import { Ready } from '@/components/ready'
import { ActionButton } from '@/components/rollout'
import { Badge, VersionTag } from '@/components/ui/badge'
import { Card, CardHead } from '@/components/ui/card'
import { post, useStore } from '@/lib/store'
import { age, cn } from '@/lib/utils'

const Meter = ({ label, value, max, unit }: { label: string; value: number | null; max: number; unit: string }) => {
  const pct = value == null ? 0 : Math.min(100, (value / max) * 100)
  return (
    <div><div className="flex justify-between text-xs"><span className="text-muted">{label}</span><b className="tabular-nums">{value == null ? 'Non mesuré' : `${value} / ${max} ${unit}`}</b></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={cn('h-full rounded-full transition-all duration-700', pct > 90 ? 'bg-bad' : pct > 75 ? 'bg-warn' : 'bg-iris')} style={{ width: `${pct}%` }} /></div></div>
  )
}

export function PodCard({ p }: { p: PodView }) {
  const demo = useStore((s) => s.mode === 'demo')
  return (
    <motion.article layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: p.terminating ? 0.55 : 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.25 }} className="min-w-0 rounded-2xl border bg-white p-4 shadow-card transition-shadow hover:shadow-lift">
      <div className="flex items-start justify-between gap-2"><VersionTag version={p.version} /><Badge tone={p.ready ? 'ok' : /Error|BackOff|Failed/.test(p.status) ? 'bad' : 'warn'}>{p.ready ? 'Prêt' : p.status === 'Running' ? 'Démarrage' : p.status}</Badge></div>
      <h3 className="mt-2 truncate font-mono text-[13px] font-semibold" title={p.name}>{p.name}</h3>
      <p className="truncate text-xs text-muted">{p.containersReady} conteneurs · {p.restarts} redémarrage{p.restarts > 1 ? 's' : ''} · {age(p.createdAt)}</p>
      <p className="truncate text-xs text-muted" title={p.node}>{p.node}</p>
      <div className="mt-4 space-y-3"><Meter label="CPU" value={p.cpuMilli} max={250} unit="m" /><Meter label="Mémoire" value={p.memoryMi} max={256} unit="Mi" /></div>
      {demo && <ActionButton size="sm" variant="ghost" className="mt-3 -ml-2 hover:bg-red-50 hover:text-red-700" why={p.terminating && 'Arrêt en cours'} onClick={() => post('simulate/kill-pod', { name: p.name })}><Trash2 />Simuler une panne</ActionButton>}
    </motion.article>
  )
}

export default function Pods() {
  return (
    <Ready>{(s) => (
      <div className="space-y-6">
        {(['api-canary', 'api-bluegreen'] as const).map((name) => {
          const pods = s.pods.filter((p) => p.rollout === name).sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name))
          return (
            <section key={name}><h2 className="mb-3 font-bold">{name} <span className="font-medium text-muted">{pods.filter((p) => p.ready).length}/{pods.length} prêts</span></h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><AnimatePresence>{pods.map((p) => <PodCard key={p.name} p={p} />)}</AnimatePresence></div>{!pods.length && <p className="text-muted">Aucun pod.</p>}</section>
          )
        })}
        <Card><CardHead title="Services" hint="Le sélecteur de chaque Service est géré par Argo Rollouts." />
          <div className="scroll-slim overflow-x-auto"><table className="w-full min-w-[620px] text-left text-[13px]"><thead className="text-xs text-muted"><tr>{['Nom', 'Version', 'Pods prêts', 'ClusterIP', 'Port', 'ReplicaSet', 'Poids Istio'].map((h) => <th key={h} className="py-2 pr-4 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{s.services.map((v) => <tr key={v.name} className="border-t transition-colors hover:bg-slate-50"><td className="py-2.5 pr-4 font-mono font-semibold">{v.name}</td><td className="pr-4"><VersionTag version={v.version} /></td><td className="pr-4 tabular-nums">{v.endpoints}</td><td className="pr-4 font-mono text-xs">{v.clusterIP}</td><td className="pr-4 whitespace-nowrap">{v.port}</td><td className="pr-4 font-mono text-xs">{v.hash ?? '—'}</td><td className="tabular-nums">{v.weight == null ? 'Sans objet' : `${v.weight} %`}</td></tr>)}</tbody></table></div></Card>
      </div>
    )}</Ready>
  )
}
