import { CloudOff } from 'lucide-react'
import type { ReactNode } from 'react'
import type { RolloutName, RolloutView, Snapshot } from '@shared/types'
import { useStore } from '@/lib/store'
import { Card } from './ui/card'

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <Card className="grid min-h-72 place-items-center border-dashed text-center"><div className="max-w-md"><div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-slate-100 text-muted"><CloudOff /></div><h2 className="font-bold">{title}</h2><p className="mt-1 text-muted">{children}</p></div></Card>
)

/** N'affiche le contenu que lorsqu'il existe des données ; aucune donnée simulée ne remplace le cluster réel. */
export function Ready({ children }: { children: (s: Snapshot) => ReactNode }) {
  const s = useStore((x) => x.snapshot)
  if (!s) return <div className="grid gap-5 md:grid-cols-3" aria-label="Chargement">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-200/60" />)}</div>
  if (!s.connected && !s.pods.length) return <Empty title="Aucune donnée réelle disponible">Les vues se rempliront dès que le cluster répondra. La démonstration reste utilisable en attendant.</Empty>
  return children(s)
}

export function WithRollout({ name, children }: { name: RolloutName; children: (r: RolloutView, s: Snapshot) => ReactNode }) {
  return <Ready>{(s) => { const r = s.rollouts[name]; return r ? children(r, s) : <Empty title={`${name} n’est pas installé`}>Appliquez les manifestes du dossier kubernetes/ sur ce cluster.</Empty> }}</Ready>
}
