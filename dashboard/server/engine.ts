// Base commune aux moteurs « démonstration » et « cluster réel » :
// historique, diffusion temps réel, générateur de requêtes et garde-fou SLO.
import { EventEmitter } from 'node:events'
import type {
  ActionBody, AppVersion, Guard, InitPayload, LoadBody, LoadJob, LogLine, MetricsPoint, Mode, RequestPath,
  RequestRecord, Snapshot, Target, TimelineEvent, VersionMetrics,
} from '../shared/types'

export const NAMESPACE = process.env.APP_NAMESPACE || 'progressive-delivery'
export const SHA = '55bc0130065bf0fd4b7394c1f26d13060a2cbb09'
/** Seules images déployables depuis l'interface : celles du projet. */
export const IMAGES = {
  v1: process.env.IMAGE_V1 || `salmanechda/progressive-api:v1-${SHA}`,
  v2: process.env.IMAGE_V2 || `salmanechda/progressive-api:v2-${SHA}`,
}
export const SLO_ERROR_PCT = 1

/** Erreur dont le message est destiné à l'utilisateur. */
export class UserError extends Error {}

export const launchMessage = (b: { version: string; failureRate: number; latencyMs: number }) => {
  const extra = [b.failureRate && `FAILURE_RATE=${b.failureRate}`, b.latencyMs && `LATENCY_MS=${b.latencyMs}`].filter(Boolean)
  return `${b.version} lancée${extra.length ? ` avec ${extra.join(' et ')}` : ''}.`
}

export const versionOf = (image: string): AppVersion => {
  const m = image.split(':').pop()?.match(/^(v[12])(?:[-.]|$)/)
  return (m?.[1] as AppVersion) ?? 'inconnue'
}

export const percentile = (values: number[], p: number): number | null => {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  return Math.round(s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] * 10) / 10
}

export const emptyMetrics = (): VersionMetrics => ({ rps: 0, errorRate: null, p50: null, p95: null })

const push = <T>(buf: T[], items: T[], max: number) => {
  buf.push(...items)
  if (buf.length > max) buf.splice(0, buf.length - max)
}

export type Outcome = Omit<RequestRecord, 'id' | 't' | 'generated' | 'target' | 'path'>

export abstract class Engine extends EventEmitter {
  abstract readonly mode: Mode
  protected metrics: MetricsPoint[] = []
  protected events: TimelineEvent[] = []
  protected logs: LogLine[] = []
  protected requests: RequestRecord[] = []
  protected load: LoadJob | null = null
  guard: Guard = { enabled: false, threshold: SLO_ERROR_PCT, minRequests: 10, windowSec: 30 }
  backgroundRps = 0

  private seq = 0
  private latencies: number[] = []
  private loadTimer?: NodeJS.Timeout
  private pending: RequestRecord[] = []
  private guardSamples: { t: number; hash: string; req: number; err: number }[] = []
  private guardBusy = false

  constructor() {
    super()
    this.setMaxListeners(200)
    setInterval(() => {
      if (!this.pending.length) return
      this.emit('push', 'requests', this.pending)
      if (this.load) this.emit('push', 'load', this.load)
      this.pending = []
    }, 250).unref?.()
  }

  abstract snapshot(): Snapshot
  /** Exécute l'action et renvoie une phrase de confirmation. */
  protected abstract perform(body: ActionBody): Promise<string>
  protected abstract send(target: Target, path: RequestPath): Promise<Outcome>

  init(): InitPayload {
    return {
      snapshot: this.snapshot(), metrics: this.metrics, events: this.events, logs: this.logs,
      requests: this.requests, load: this.load, guard: this.guard, backgroundRps: this.backgroundRps,
    }
  }

  async act(body: ActionBody): Promise<string> {
    const message = await this.perform(body)
    this.addEvents([{ level: body.action === 'abort' ? 'warning' : 'info', source: 'operateur', reason: ACTION_LABEL[body.action], message, object: body.rollout }])
    return message
  }

  protected addEvents(items: (Omit<TimelineEvent, 'id' | 't'> & { id?: string; t?: number })[]) {
    if (!items.length) return
    const full = items.map((e) => ({ ...e, id: e.id ?? `e${++this.seq}`, t: e.t ?? Date.now() }))
    push(this.events, full, 400)
    this.emit('push', 'events', full)
  }

  protected addLogs(items: LogLine[]) {
    if (!items.length) return
    push(this.logs, items, 1500)
    this.emit('push', 'logs', items)
  }

  protected addMetrics(p: MetricsPoint) {
    push(this.metrics, [p], 200)
    this.emit('push', 'metrics', p)
  }

  protected record(target: Target, path: RequestPath, o: Outcome, generated: boolean): RequestRecord {
    const r: RequestRecord = { ...o, id: ++this.seq, t: Date.now(), target, path, generated }
    push(this.requests, [r], 500)
    this.pending.push(r)
    return r
  }

  // ---------- Générateur de requêtes ----------
  startLoad(b: LoadBody): LoadJob {
    if (this.load?.running) throw new UserError('Un test est déjà en cours. Arrêtez-le avant d’en lancer un autre.')
    this.latencies = []
    const stats = () => ({ count: 0, errors: 0 })
    const job: LoadJob = {
      id: ++this.seq, ...b, sent: 0, done: 0, running: true, ok: 0, errors: 0,
      byVersion: { v1: stats(), v2: stats(), inconnue: stats() }, p50: null, p95: null, startedAt: Date.now(), endedAt: null,
    }
    this.load = job
    const fire = () => {
      if (!job.running || (job.total && job.sent >= job.total)) { clearInterval(this.loadTimer); return }
      if (job.sent - job.done >= 20) return // limite de concurrence
      job.sent++
      this.send(job.target, job.path)
        .catch((e): Outcome => ({ status: 0, latencyMs: 0, version: 'inconnue', service: null, pod: null, error: String(e?.message ?? e) }))
        .then((o) => {
          const good = o.status >= 200 && o.status < 400
          job.done++
          if (good) job.ok++
          else job.errors++
          job.byVersion[o.version].count++
          if (!good) job.byVersion[o.version].errors++
          if (o.status) push(this.latencies, [o.latencyMs], 2000)
          job.p50 = percentile(this.latencies, 0.5)
          job.p95 = percentile(this.latencies, 0.95)
          this.record(job.target, job.path, o, true)
          if (job.total && job.done >= job.total) this.finishLoad(job)
        })
    }
    this.loadTimer = setInterval(fire, 1000 / b.rps)
    fire()
    this.emit('push', 'load', job)
    return job
  }

  stopLoad() { if (this.load?.running) this.finishLoad(this.load) }

  private finishLoad(job: LoadJob) {
    if (!job.running) return
    job.running = false
    job.endedAt = Date.now()
    clearInterval(this.loadTimer)
    const pct = job.done ? ((job.errors / job.done) * 100).toFixed(1).replace('.', ',') : '0'
    this.addEvents([{
      level: job.done && (job.errors / job.done) * 100 > SLO_ERROR_PCT ? 'warning' : 'success', source: 'operateur', reason: 'Test HTTP terminé',
      message: `${job.done} requêtes sur ${job.path} : ${job.ok} succès, ${job.errors} erreurs (${pct} %).`, object: job.target,
    }])
    this.emit('push', 'load', job)
  }

  // ---------- Garde-fou SLO (fonction du dashboard, pas une AnalysisRun Argo) ----------
  setGuard(enabled: boolean, threshold: number) {
    this.guard = { ...this.guard, enabled, threshold }
    this.guardSamples = []
    this.addEvents([{
      level: 'info', source: 'operateur', reason: enabled ? 'Garde-fou activé' : 'Garde-fou désactivé', object: 'api-canary',
      message: enabled ? `Abort automatique si le taux d'erreur du canary dépasse ${threshold} %.` : 'Le canary ne sera plus interrompu automatiquement.',
    }])
    this.emit('push', 'guard', this.guard)
  }

  /** hash = pod-template-hash de la révision observée. */
  protected feedGuard(samples: { hash: string; req: number; err: number }[]) {
    const g = this.guard
    if (!g.enabled || this.guardBusy) return
    const now = Date.now()
    this.guardSamples.push(...samples.map((s) => ({ ...s, t: now })))
    this.guardSamples = this.guardSamples.filter((s) => now - s.t <= g.windowSec * 1000)
    const ro = this.snapshot().rollouts['api-canary']
    if (!ro?.candidate || ro.aborted || ro.candidateWeight === 0) return
    let req = 0, err = 0
    for (const s of this.guardSamples) if (s.hash === ro.candidate.hash) { req += s.req; err += s.err }
    const rate = req ? (err / req) * 100 : 0
    if (req < g.minRequests || rate <= g.threshold) return
    this.guardBusy = true
    this.guardSamples = []
    this.perform({ action: 'abort', rollout: 'api-canary' })
      .then(() => this.addEvents([{
        level: 'error', source: 'garde-fou', reason: 'Rollback automatique', object: 'api-canary',
        message: `Taux d'erreur du canary : ${rate.toFixed(1).replace('.', ',')} % (${Math.round(err)}/${Math.round(req)}) > SLO ${g.threshold} %. Trafic renvoyé vers la version stable.`,
      }]))
      .catch((e) => this.addEvents([{ level: 'error', source: 'garde-fou', reason: 'Échec du rollback', message: String(e.message ?? e), object: 'api-canary' }]))
      .finally(() => { this.guardBusy = false })
  }
}

const ACTION_LABEL: Record<ActionBody['action'], string> = {
  launch: 'Lancement', promote: 'Promotion', 'promote-full': 'Promotion complète', 'set-weight': 'Changement de palier',
  abort: 'Interruption', restore: 'Restauration', undo: 'Retour arrière',
}
