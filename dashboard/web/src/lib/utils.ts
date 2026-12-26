import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import type { AppVersion, Phase } from '@shared/types'

export const cn = (...c: ClassValue[]) => twMerge(clsx(c))

/** Couleur d'une version, identique partout. V1 bleu / V2 turquoise : paire validée pour le daltonisme. */
export const VERSION_COLOR: Record<AppVersion, string> = { v1: '#2563EB', v2: '#14B8A6', inconnue: '#94A3B8' }
export const versionLabel = (v?: AppVersion | null) => (!v ? '—' : v === 'inconnue' ? 'Inconnue' : v.toUpperCase())

export const PHASE: Record<Phase, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' | 'neutral' }> = {
  Healthy: { label: 'Stable', tone: 'ok' }, Paused: { label: 'En pause', tone: 'warn' }, Progressing: { label: 'En cours', tone: 'info' },
  Degraded: { label: 'Interrompu', tone: 'bad' }, Unknown: { label: 'Inconnu', tone: 'neutral' },
}

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const clock = (t: number) => time.format(t)
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
export const num = (v: number | null | undefined) => (v == null ? '—' : nf.format(v))
export const age = (from: number, now = Date.now()) => {
  const s = Math.max(0, Math.round((now - from) / 1000))
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} j`
}
