import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { Dialog as D } from 'radix-ui'
import { useEffect, useRef, useState } from 'react'
import { useConfirm, useStore, type Pending } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Badge } from './ui/badge'
import { Button } from './ui/button'

export function ConfirmDialog() {
  const pending = useConfirm((s) => s.pending)
  const last = useRef<Pending | null>(null)
  if (pending) last.current = pending
  const p = last.current
  const live = useStore((s) => s.mode === 'live')
  const cluster = useStore((s) => s.snapshot?.cluster)
  const [typed, setTyped] = useState('')
  useEffect(() => setTyped(''), [pending])
  const ok = !live || typed === p?.body.rollout
  return (
    <D.Root open={!!pending} onOpenChange={(o) => { if (!o) pending?.resolve(false) }}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-slate-900/25 backdrop-blur-[3px]" />
        <D.Content className="fixed top-1/2 left-1/2 z-50 w-[min(94vw,480px)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border bg-white p-6 shadow-lift">
          {p && (
            <form onSubmit={(e) => { e.preventDefault(); if (ok) pending?.resolve(true) }}>
              <div className={cn('mb-4 grid size-12 place-items-center rounded-2xl', p.danger ? 'bg-red-50 text-red-600' : 'bg-violet-50 text-violet-600')}>{p.danger ? <ShieldAlert /> : <ShieldCheck />}</div>
              <D.Title className="text-lg font-bold">{p.title}</D.Title>
              <D.Description className="mt-1 text-muted">{p.detail}</D.Description>
              <p className="mt-4 mb-1 text-xs font-semibold text-muted">Commande équivalente</p>
              <code className="block rounded-xl bg-slate-50 p-3 font-mono text-xs break-words text-slate-700 ring-1 ring-line">{p.command}</code>
              {live ? (
                <label className="mt-4 block text-sm">
                  <Badge tone="bad" className="mb-2">Cluster réel : {cluster}</Badge>
                  <span className="block">Saisissez <b className="font-mono">{p.body.rollout}</b> pour confirmer.</span>
                  <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className="mt-2 h-10 w-full rounded-xl border px-3 font-mono text-sm" />
                </label>
              ) : <p className="mt-4 text-[13px] text-muted">Démonstration : aucun cluster n’est modifié.</p>}
              <div className="mt-6 flex justify-end gap-2">
                <Button variant="outline" onClick={() => pending?.resolve(false)}>Annuler</Button>
                <Button type="submit" variant={p.danger ? 'danger' : 'primary'} disabled={!ok}>Confirmer</Button>
              </div>
            </form>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
