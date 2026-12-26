import { AnimatePresence, motion } from 'framer-motion'
import { useState } from 'react'
import type { TimelineEvent } from '@shared/types'
import { clock, cn } from '@/lib/utils'
import { TONE, TONE_ICON, type Tone } from './ui/badge'

export const SOURCE = { operateur: 'Opérateur', argo: 'Argo Rollouts', kubernetes: 'Kubernetes', 'garde-fou': 'Garde-fou' }
const tone: Record<TimelineEvent['level'], Tone> = { info: 'info', success: 'ok', warning: 'warn', error: 'bad' }

export function EventList({ events, compact }: { events: TimelineEvent[]; compact?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!events.length) return <p className="py-8 text-center text-[13px] text-muted">Aucun événement pour le moment.</p>
  return (
    <ol className="relative before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-line">
      <AnimatePresence initial={false}>
        {events.map((e) => {
          const Icon = TONE_ICON[tone[e.level]], expanded = open === e.id
          return (
            <motion.li key={e.id} layout="position" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
              <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : e.id)} className="relative flex w-full gap-3 rounded-xl py-2 pr-2 text-left transition-colors hover:bg-slate-50">
                <span className={cn('z-10 grid size-8 shrink-0 place-items-center rounded-full ring-1 ring-inset', TONE[tone[e.level]])}><Icon className="size-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2"><b className="truncate text-[13px]">{e.reason}</b><time className="shrink-0 text-xs text-muted tabular-nums">{clock(e.t)}</time></span>
                  <span className={cn('block text-[13px] text-muted', !expanded && (compact ? 'line-clamp-1' : 'line-clamp-2'))}>{e.message}</span>
                  {expanded && <span className="mt-1 block font-mono text-xs break-all text-slate-600">{SOURCE[e.source]} · {e.object}</span>}
                </span>
              </button>
            </motion.li>
          )
        })}
      </AnimatePresence>
    </ol>
  )
}
