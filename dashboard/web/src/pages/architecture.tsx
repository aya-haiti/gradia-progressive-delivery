import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useState } from 'react'
import type { Snapshot } from '@shared/types'
import { FlowDiagram, FlowLegend, type FlowScope } from '@/components/flow'
import { Ready } from '@/components/ready'
import { Button } from '@/components/ui/button'
import { Card, CardHead } from '@/components/ui/card'
import { Segmented } from '@/components/ui/controls'
import { age, num, PHASE, versionLabel } from '@/lib/utils'

function details(id: string, s: Snapshot): { title: string; kind: string; text: string; rows: [string, string][] } | null {
  const [kind, name] = id.split(':')
  if (kind === 'pod') {
    const p = s.pods.find((x) => x.name === name)
    return p ? { title: p.name, kind: 'Pod', text: 'Conteneur api (FastAPI, port 8000) et sidecar istio-proxy.', rows: [['Version', versionLabel(p.version)], ['État', p.status], ['Conteneurs prêts', p.containersReady], ['Redémarrages', String(p.restarts)], ['Nœud', p.node], ['IP', p.ip], ['Âge', age(p.createdAt)], ['CPU', p.cpuMilli == null ? '—' : `${p.cpuMilli} m / 250 m`], ['Mémoire', p.memoryMi == null ? '—' : `${p.memoryMi} Mi / 256 Mi`]] } : null
  }
  if (kind === 'svc') {
    const v = s.services.find((x) => x.name === name)
    const text: Record<string, string> = { 'canary-stable': 'Cible de la version stable dans le VirtualService.', 'canary-canary': 'Cible de la nouvelle version pendant un Canary.', 'bg-active': 'Service utilisé par les utilisateurs.', 'bg-preview': 'Service réservé à la validation avant bascule.' }
    return v ? { title: v.name, kind: 'Service', text: text[v.name], rows: [['Type', v.type], ['ClusterIP', v.clusterIP], ['Port', v.port], ['Pods prêts', String(v.endpoints)], ['Version servie', versionLabel(v.version)], ['ReplicaSet visé', v.hash ?? '—'], ...(v.weight != null ? [['Poids Istio', `${v.weight} %`] as [string, string]] : [])] } : null
  }
  if (kind === 'ro') {
    const r = s.rollouts[name as 'api-canary']
    return r ? { title: r.name, kind: 'Rollout (Argo)', text: r.strategy === 'canary' ? 'Augmente le trafic par paliers en modifiant les poids du VirtualService.' : 'Change le sélecteur de bg-active au moment de la promotion.', rows: [['État', PHASE[r.phase].label], ['Message', r.message || '—'], ['Réplicas voulus', String(r.desired)], ['Version stable', versionLabel(r.stable?.version)], ['Version candidate', versionLabel(r.candidate?.version)], ['Révisions', String(r.revisions.length)]] } : null
  }
  const w = (n: string) => num(s.services.find((x) => x.name === n)?.weight)
  const fixed: Record<string, ReturnType<typeof details>> = {
    client: { title: 'Utilisateurs', kind: 'Externe', text: 'Appellent l’adresse publique de l’Ingress Gateway.', rows: [['Adresse', s.gateway ?? '—']] },
    gw: { title: 'istio-ingressgateway', kind: 'Gateway Istio', text: 'Point d’entrée HTTP, configuré par la ressource api-gateway.', rows: [['Adresse', s.gateway ?? '—'], ['Port', '80 / HTTP'], ['Hôtes', '*'], ['Namespace', 'istio-system']] },
    vs: { title: 'api-vs', kind: 'VirtualService Istio', text: 'Répartit les requêtes selon les poids écrits par Argo Rollouts.', rows: [['Route', 'primary'], ['canary-stable', `${w('canary-stable')} %`], ['canary-canary', `${w('canary-canary')} %`]] },
    internal: { title: 'Clients internes', kind: 'Dans le cluster', text: 'Appellent bg-active : le Blue/Green n’est pas exposé par la Gateway.', rows: [['URL', 'http://bg-active/version']] },
    tester: { title: 'Équipe de test', kind: 'Dans le cluster', text: 'Valide la nouvelle version avant la bascule.', rows: [['URL', 'http://bg-preview/version']] },
  }
  return fixed[id] ?? null
}

export default function Architecture() {
  const [scope, setScope] = useState<FlowScope>('all'), [sel, setSel] = useState<string | null>(null)
  return (
    <Ready>{(s) => {
      const d = sel ? details(sel, s) : null
      return (
        <Card><CardHead title="Du client jusqu’aux pods" hint="Cliquez sur un élément pour afficher sa configuration."><Segmented label="Périmètre" value={scope} onChange={(v) => { setScope(v); setSel(null) }} options={[{ value: 'all', label: 'Tout' }, { value: 'canary', label: 'Canary' }, { value: 'bluegreen', label: 'Blue/Green' }]} /></CardHead>
          <div className="flex flex-col gap-4 lg:flex-row">
            <FlowDiagram scope={scope} selected={sel} onSelect={setSel} className="h-[460px] min-w-0 flex-1 lg:h-[600px]" />
            <AnimatePresence>
              {d && (
                <motion.aside key="d" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} className="shrink-0 rounded-xl p-4 ring-1 ring-line lg:w-72">
                  <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-semibold text-violet-700">{d.kind}</p><h3 className="font-bold break-all">{d.title}</h3></div><Button variant="ghost" size="icon" aria-label="Fermer le détail" onClick={() => setSel(null)}><X /></Button></div>
                  <p className="mt-2 text-[13px] text-muted">{d.text}</p>
                  <dl className="mt-4 divide-y text-[13px]">{d.rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold break-all">{v}</dd></div>)}</dl>
                </motion.aside>
              )}
            </AnimatePresence>
          </div><FlowLegend /></Card>
      )
    }}</Ready>
  )
}
