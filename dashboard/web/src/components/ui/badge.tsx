import type { ReactNode } from 'react'
import { CircleCheck, CircleX, Info, Loader, TriangleAlert } from 'lucide-react'
import type { AppVersion, Phase } from '@shared/types'
import { cn, PHASE, VERSION_COLOR, versionLabel } from '@/lib/utils'

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'iris'
export const TONE: Record<Tone, string> = {
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-200', warn: 'bg-amber-50 text-amber-800 ring-amber-200', bad: 'bg-red-50 text-red-700 ring-red-200',
  info: 'bg-blue-50 text-blue-700 ring-blue-200', neutral: 'bg-slate-50 text-slate-600 ring-slate-200', iris: 'bg-violet-50 text-violet-700 ring-violet-200',
}
export const TONE_ICON = { ok: CircleCheck, warn: TriangleAlert, bad: CircleX, info: Info, neutral: Info, iris: Info }

export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset [&_svg]:size-3.5', TONE[tone], className)}>{children}</span>
}
export function PhaseBadge({ phase }: { phase: Phase }) {
  const p = PHASE[phase]
  const Icon = phase === 'Progressing' ? Loader : TONE_ICON[p.tone]
  return <Badge tone={p.tone}><Icon className={phase === 'Progressing' ? 'animate-spin' : ''} />{p.label}</Badge>
}
export function VersionTag({ version, className }: { version?: AppVersion | null; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-semibold whitespace-nowrap', className)}>
      <i className="size-2.5 rounded-full" style={{ background: VERSION_COLOR[version ?? 'inconnue'] }} />{versionLabel(version)}
    </span>
  )
}
