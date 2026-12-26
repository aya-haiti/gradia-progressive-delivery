// Moteur de démonstration : simule en mémoire le comportement d'Argo Rollouts, d'Istio et de l'API du projet.
// Mêmes ressources, mêmes paliers et mêmes transitions que les manifestes de kubernetes/.
import { createHash } from 'node:crypto'
import type {
  ActionBody, AppVersion, LogLine, MetricsPoint, Phase, PodView, RequestPath, Revision, RolloutName, RolloutView,
  Role, ServiceView, Snapshot, Step, Target, VersionMetrics,
} from '../shared/types'
import { emptyMetrics, Engine, IMAGES, launchMessage, NAMESPACE, percentile, UserError, type Outcome } from './engine'

const STEPS: Step[] = [{ setWeight: 5 }, { pause: true }, { setWeight: 20 }, { pause: true }, { setWeight: 50 }, { pause: true }]
const REPLICAS = 2
/** 30 s dans Argo Rollouts ; raccourci pour la démonstration. */
const SCALE_DOWN_MS = 10_000
const TICK = 500
const NODES = ['aks-nodepool1-demo-000000', 'aks-nodepool1-demo-000001']

// Hashs réellement observés sur le cluster (captures 10, 13 et 20).
const KNOWN_HASH: Record<string, string> = {
  'api-canary/v1/0': '66cd77b8b7', 'api-canary/v2/0': '84c76c66d6', 'api-canary/v2/20': '5c69b6f6b4',
  'api-bluegreen/v1/0': '7765499d7d', 'api-bluegreen/v2/0': '6dd45b5695',
}
const rnd = (n: number) => Array.from({ length: n }, () => 'bcdfghjklmnpqrstvwxz2456789'[Math.floor(Math.random() * 27)]).join('')
const hashFor = (name: string, v: string, f: number, l: number) =>
  (l ? undefined : KNOWN_HASH[`${name}/${v}/${f}`]) ?? createHash('sha1').update(`${name}/${v}/${f}/${l}`).digest('hex').slice(0, 10)

interface SimPod { name: string; node: string; ip: string; createdAt: number; readyAt: number; dieAt: number; restarts: number; cpu: number; mem: number }
interface SimRS { hash: string; revision: number; version: 'v1' | 'v2'; failureRate: number; latencyMs: number; pods: SimPod[]; scaleDownAt: number }

class SimRollout {
  sets: SimRS[] = []
  stable = ''
  current = ''
  stepIndex = STEPS.length
  weight = 0
  aborted = false
  paused = false
  fullAt = 0
  promoteFull = false

  constructor(readonly name: RolloutName, readonly strategy: 'canary' | 'blueGreen') {
    this.setTemplate('v1', 0, 0)
    this.stable = this.current
    this.stepIndex = STEPS.length
  }
  get rs() { return this.sets.find((s) => s.hash === this.current)! }
  get stableRs() { return this.sets.find((s) => s.hash === this.stable)! }
  get updating() { return this.current !== this.stable }

  setTemplate(version: 'v1' | 'v2', failureRate: number, latencyMs: number) {
    const hash = hashFor(this.name, version, failureRate, latencyMs)
    if (hash === this.current) return false
    const revision = Math.max(0, ...this.sets.map((s) => s.revision)) + 1
    let rs = this.sets.find((s) => s.hash === hash)
    if (rs) rs.revision = revision
    else this.sets.push((rs = { hash, revision, version, failureRate, latencyMs, pods: [], scaleDownAt: 0 }))
    this.current = hash
    this.stepIndex = hash === this.stable ? STEPS.length : 0
    this.weight = 0
    this.aborted = this.paused = this.promoteFull = false
    this.fullAt = 0
    return true
  }
}

const podReady = (p: SimPod, now: number) => now >= p.readyAt && !p.dieAt
const readyPods = (rs: SimRS | undefined, now: number) => rs?.pods.filter((p) => podReady(p, now)) ?? []

interface Sample { latency: number; ok: boolean }

export class DemoEngine extends Engine {
  readonly mode = 'demo' as const
  private ro!: Record<RolloutName, SimRollout>
  private samples!: Record<'canary' | 'bluegreen', Record<'v1' | 'v2', Sample[]>>
  private guardCount = new Map<string, { req: number; err: number }>()
  private lastMetrics = Date.now()
  private lastProbe = 0
  private logSeq = 0
  private carry = 0

  constructor() {
    super()
    this.backgroundRps = 10
    this.boot()
    setInterval(() => this.tick(), TICK).unref?.()
  }

  private boot() {
    this.ro = { 'api-canary': new SimRollout('api-canary', 'canary'), 'api-bluegreen': new SimRollout('api-bluegreen', 'blueGreen') }
    this.resetSamples()
    const now = Date.now()
    for (const r of Object.values(this.ro)) {
      this.scale(r, r.rs, REPLICAS, now)
      r.rs.pods.forEach((p) => { p.createdAt = now - 42 * 60_000; p.readyAt = p.createdAt + 4000 })
    }
    this.addEvents([{ level: 'success', source: 'argo', reason: 'Environnement prêt', message: 'Démonstration initialisée : v1 stable sur les deux Rollouts.', object: NAMESPACE }])
  }

  reset() {
    this.stopLoad()
    this.metrics = []; this.events = []; this.logs = []; this.requests = []; this.load = null
    this.guard = { ...this.guard, enabled: false }
    this.backgroundRps = 10
    this.boot()
    this.emit('push', 'init', this.init())
  }

  setBackground(rps: number) { this.backgroundRps = rps; this.emit('push', 'background', rps) }

  killPod(name: string) {
    for (const r of Object.values(this.ro)) for (const rs of r.sets) {
      const p = rs.pods.find((x) => x.name === name && !x.dieAt)
      if (!p) continue
      p.dieAt = Date.now() + 2500
      this.addEvents([{ level: 'warning', source: 'operateur', reason: 'Panne simulée', message: `Pod ${name} supprimé. Le ReplicaSet doit le recréer.`, object: name }])
      this.emit('push', 'snapshot', this.snapshot())
      return `Pod ${name} supprimé`
    }
    throw new UserError('Ce pod n’existe plus.')
  }

  private resetSamples() {
    this.samples = { canary: { v1: [], v2: [] }, bluegreen: { v1: [], v2: [] } }
  }

  // ---------- Actions ----------
  protected async perform(b: ActionBody): Promise<string> {
    const r = this.ro[b.rollout]
    const msg = this.apply(r, b)
    this.reconcile(r, Date.now())
    this.emit('push', 'snapshot', this.snapshot())
    return msg
  }

  private apply(r: SimRollout, b: ActionBody): string {
    switch (b.action) {
      case 'launch':
        if (r.aborted && hashFor(r.name, b.version, b.failureRate, b.latencyMs) === r.current) { // équivaut à « argo rollouts retry »
          r.aborted = false
          return `Nouvelle tentative de déploiement de ${b.version}.`
        }
        return this.changeTemplate(r, b.version, b.failureRate, b.latencyMs, launchMessage(b))
      case 'promote':
        if (!r.updating || r.aborted) throw new UserError('Aucun déploiement en attente de promotion.')
        if (!r.paused) throw new UserError('Le palier est encore en cours : attendez la pause.')
        r.paused = false
        if (r.strategy === 'blueGreen') { this.cutover(r); return 'Bascule de bg-active vers la nouvelle version.' }
        r.stepIndex++
        return r.stepIndex >= STEPS.length ? 'Promotion finale vers 100 %.' : `Passage au palier ${(STEPS[r.stepIndex] as any).setWeight} %.`
      case 'promote-full':
        if (!r.updating || r.aborted) throw new UserError('Aucun déploiement en cours à promouvoir.')
        r.paused = false
        r.promoteFull = true
        if (r.strategy === 'canary') r.stepIndex = STEPS.length
        return 'Promotion complète : les paliers restants sont ignorés.'
      case 'set-weight': {
        if (!r.updating || r.aborted) throw new UserError('Lancez d’abord un déploiement Canary.')
        const i = STEPS.findIndex((s) => 'setWeight' in s && s.setWeight === b.weight)
        if (i < 0) throw new UserError('Ce palier n’existe pas dans le Rollout.')
        if (i <= r.stepIndex) throw new UserError('Argo Rollouts avance uniquement : interrompez le déploiement pour réduire le trafic.')
        r.paused = false
        r.stepIndex = i
        return `Passage au palier ${b.weight} %.`
      }
      case 'abort': {
        if (!r.updating || r.aborted) throw new UserError('Aucun déploiement en cours à interrompre.')
        r.aborted = true; r.paused = false; r.weight = 0; r.stepIndex = 0
        r.rs.scaleDownAt = Date.now() + SCALE_DOWN_MS
        this.addEvents([{ level: 'error', source: 'argo', reason: 'RolloutAborted', message: `Rollout aborted update to revision ${r.rs.revision}`, object: r.name }])
        return `Déploiement interrompu : 100 % du trafic sur ${r.stableRs.version}.`
      }
      case 'restore': {
        if (!r.updating) throw new UserError('Le Rollout est déjà sur sa version stable.')
        const s = r.stableRs
        return this.changeTemplate(r, s.version, s.failureRate, s.latencyMs, `Spécification rétablie sur la version stable (${s.version}).`)
      }
      case 'undo': {
        const prev = r.sets.filter((s) => s.hash !== r.current).sort((a, z) => z.revision - a.revision)[0]
        if (!prev) throw new UserError('Aucune révision précédente.')
        return this.changeTemplate(r, prev.version, prev.failureRate, prev.latencyMs, `Retour à la révision ${prev.revision} (${prev.version}).`)
      }
    }
  }

  private changeTemplate(r: SimRollout, v: 'v1' | 'v2', f: number, l: number, msg: string) {
    const old = r.rs
    if (!r.setTemplate(v, f, l)) throw new UserError('Cette version est déjà déployée avec la même configuration.')
    if (old.hash !== r.stable) old.scaleDownAt = Date.now() + 1000
    // Retour arrière rapide Blue/Green : l'ancien ReplicaSet tourne encore, Argo saute la pause.
    if (r.strategy === 'blueGreen' && r.updating && r.rs.scaleDownAt && readyPods(r.rs, Date.now()).length >= REPLICAS) r.promoteFull = true
    if (!r.updating) this.addEvents([{ level: 'success', source: 'argo', reason: 'RolloutCompleted', message: `Rollout ${r.name} Healthy sur ${v}.`, object: r.name }])
    else this.addEvents([{ level: 'info', source: 'argo', reason: 'RolloutUpdated', message: `Rollout updated to revision ${r.rs.revision}`, object: r.name }])
    r.rs.scaleDownAt = 0
    return msg
  }

  private cutover(r: SimRollout) {
    r.stableRs.scaleDownAt = Date.now() + SCALE_DOWN_MS
    r.stable = r.current
    r.stepIndex = STEPS.length
    r.weight = 0
    r.fullAt = 0
    r.promoteFull = false
    r.rs.scaleDownAt = 0
    this.addEvents([{ level: 'success', source: 'argo', reason: 'RolloutCompleted', message: `${r.rs.version} (révision ${r.rs.revision}) est maintenant la version stable.`, object: r.name }])
  }

  // ---------- Contrôleur simulé ----------
  private scale(r: SimRollout, rs: SimRS, n: number, now: number) {
    const alive = rs.pods.filter((p) => !p.dieAt)
    for (let i = alive.length; i < n; i++) {
      const pod: SimPod = {
        name: `${r.name}-${rs.hash}-${rnd(5)}`, node: NODES[i % 2], ip: `10.244.${i % 2}.${20 + Math.floor(Math.random() * 200)}`,
        createdAt: now, readyAt: now + 2800 + Math.random() * 1400, dieAt: 0, restarts: 0, cpu: 6, mem: 92 + Math.random() * 12,
      }
      rs.pods.push(pod)
      this.addEvents([{ level: 'info', source: 'kubernetes', reason: 'SuccessfulCreate', message: `Created pod: ${pod.name}`, object: `${r.name}-${rs.hash}` }])
    }
    for (const p of alive.slice(n)) {
      p.dieAt = now + 2000
      this.addEvents([{ level: 'info', source: 'kubernetes', reason: 'SuccessfulDelete', message: `Deleted pod: ${p.name}`, object: `${r.name}-${rs.hash}` }])
    }
  }

  private reconcile(r: SimRollout, now: number) {
    for (const rs of r.sets) rs.pods = rs.pods.filter((p) => !p.dieAt || now < p.dieAt)
    for (const rs of r.sets) {
      if (rs.hash === r.stable) { this.scale(r, rs, REPLICAS, now); continue }
      if (rs.hash === r.current && !r.aborted) {
        const step = STEPS[r.stepIndex]
        const w = r.strategy === 'blueGreen' || r.stepIndex >= STEPS.length ? 100
          : step && 'setWeight' in step ? step.setWeight : r.weight
        this.scale(r, rs, Math.max(1, Math.ceil((REPLICAS * w) / 100)), now)
        continue
      }
      if (rs.pods.length && now >= rs.scaleDownAt) this.scale(r, rs, 0, now)
    }
    if (!r.updating || r.aborted) return
    const ready = readyPods(r.rs, now).length
    const alive = r.rs.pods.filter((p) => !p.dieAt).length
    if (r.strategy === 'blueGreen') {
      if (ready < REPLICAS) return
      if (r.promoteFull) this.cutover(r)
      else if (!r.paused) {
        r.paused = true
        this.addEvents([{ level: 'warning', source: 'argo', reason: 'RolloutPaused', message: 'BlueGreenPause : la preview est prête, promotion manuelle attendue.', object: r.name }])
      }
      return
    }
    if (r.paused || ready < alive || !ready) return
    const step = STEPS[r.stepIndex]
    if (!step) {
      if (ready < REPLICAS) return
      r.weight = 100
      r.fullAt ||= now + 4000
      if (now >= r.fullAt) this.cutover(r)
    } else if ('setWeight' in step) {
      r.weight = step.setWeight
      r.stepIndex++
      r.paused = true
      this.addEvents([{ level: 'warning', source: 'argo', reason: 'RolloutPaused', message: `CanaryPauseStep : ${step.setWeight} % du trafic sur ${r.rs.version}, en attente de promotion.`, object: r.name }])
    }
  }

  private tick() {
    const now = Date.now()
    for (const r of Object.values(this.ro)) this.reconcile(r, now)
    // Trafic de fond : 70 % sur la gateway Canary, 30 % sur bg-active.
    this.carry += (this.backgroundRps * TICK) / 1000
    for (; this.carry >= 1; this.carry--) {
      const target: Target = Math.random() < 0.7 ? 'canary' : 'bg-active'
      const o = this.simulate(target, '/demo')
      setTimeout(() => this.record(target, '/demo', o, false), Math.random() * TICK)
    }
    if (now - this.lastProbe > 10_000) { this.lastProbe = now; this.probeLogs(now) }
    this.jitter(now)
    if (now - this.lastMetrics >= 2000) this.flushMetrics(now)
    this.emit('push', 'snapshot', this.snapshot())
  }

  private jitter(now: number) {
    for (const r of Object.values(this.ro)) for (const rs of r.sets) for (const p of rs.pods) {
      const goal = podReady(p, now) ? 5 + this.backgroundRps * 0.9 + (this.load?.running ? this.load.rps * 0.8 : 0) : 60
      p.cpu += (goal + Math.random() * 6 - p.cpu) * 0.2
      p.mem += (Math.random() - 0.5) * 0.8
    }
  }

  private probeLogs(now: number) {
    const lines: LogLine[] = []
    for (const r of Object.values(this.ro)) for (const rs of r.sets) for (const p of readyPods(rs, now)) {
      lines.push(this.logLine(p, rs.version, 'INFO', `INFO:     ${p.ip}:${40000 + Math.floor(Math.random() * 9999)} - "GET /ready HTTP/1.1" 200 OK`))
    }
    this.addLogs(lines)
  }

  private logLine(p: SimPod, version: AppVersion, level: LogLine['level'], message: string): LogLine {
    return { id: `l${++this.logSeq}`, t: Date.now(), level, pod: p.name, version, message }
  }

  // ---------- Requêtes ----------
  protected async send(target: Target, path: RequestPath): Promise<Outcome> {
    const o = this.simulate(target, path)
    await new Promise((r) => setTimeout(r, Math.min(o.latencyMs, 1000)))
    return o
  }

  private simulate(target: Target, path: RequestPath): Outcome {
    const now = Date.now()
    const r = this.ro[target === 'canary' ? 'api-canary' : 'api-bluegreen']
    const toNew = target === 'canary' ? Math.random() * 100 < r.weight : target === 'bg-preview' && !r.aborted
    const service = target === 'canary' ? (toNew ? 'canary-canary' : 'canary-stable') : target
    const rs = toNew ? r.rs : r.stableRs
    const pods = readyPods(rs, now)
    const pod = pods[Math.floor(Math.random() * pods.length)]
    if (!pod) return { status: 503, latencyMs: 3, version: 'inconnue', service, pod: null, error: 'no healthy upstream' }
    const base = path === '/demo' ? (rs.version === 'v1' ? 34 : 27) : 8
    const latencyMs = Math.round((base * Math.exp((Math.random() + Math.random() + Math.random() - 1.5) * 0.9) + (path === '/demo' ? rs.latencyMs : 0)) * 10) / 10
    const failed = path === '/demo' && Math.random() * 100 < rs.failureRate
    if (path === '/demo' || path === '/version') {
      this.samples[target === 'canary' ? 'canary' : 'bluegreen'][rs.version].push({ latency: latencyMs, ok: !failed })
      if (target === 'canary') {
        const g = this.guardCount.get(rs.hash) ?? { req: 0, err: 0 }
        g.req++
        if (failed) g.err++
        this.guardCount.set(rs.hash, g)
      }
    }
    this.addLogs([this.logLine(pod, rs.version, failed ? 'ERROR' : 'INFO',
      `INFO:     10.244.0.7:${40000 + Math.floor(Math.random() * 9999)} - "GET ${path} HTTP/1.1" ${failed ? '500 Internal Server Error' : '200 OK'}`)])
    return { status: failed ? 500 : 200, latencyMs, version: rs.version, service, pod: pod.name }
  }

  private flushMetrics(now: number) {
    const dt = (now - this.lastMetrics) / 1000
    this.lastMetrics = now
    const agg = (s: Sample[]): VersionMetrics => s.length
      ? {
          rps: Math.round((s.length / dt) * 10) / 10,
          errorRate: Math.round((s.filter((x) => !x.ok).length / s.length) * 1000) / 10,
          p50: percentile(s.map((x) => x.latency), 0.5), p95: percentile(s.map((x) => x.latency), 0.95),
        }
      : emptyMetrics()
    const point: MetricsPoint = {
      t: now,
      canary: { v1: agg(this.samples.canary.v1), v2: agg(this.samples.canary.v2) },
      bluegreen: { v1: agg(this.samples.bluegreen.v1), v2: agg(this.samples.bluegreen.v2) },
    }
    this.resetSamples()
    this.addMetrics(point)
    this.feedGuard([...this.guardCount].map(([hash, g]) => ({ hash, ...g })))
    this.guardCount.clear()
  }

  // ---------- Vue ----------
  snapshot(): Snapshot {
    const now = Date.now()
    const view = (r: SimRollout): RolloutView => {
      const bg = r.strategy === 'blueGreen'
      const revisions = r.sets.map((s): Revision => {
        const roles: Role[] = []
        if (s.hash === r.stable) roles.push('stable')
        if (bg && s.hash === r.stable) roles.push('active')
        if (s.hash === r.current && r.updating) roles.push(bg ? 'preview' : 'canary')
        return {
          hash: s.hash, revision: s.revision, version: s.version, image: IMAGES[s.version], failureRate: s.failureRate, latencyMs: s.latencyMs,
          desired: s.pods.filter((p) => !p.dieAt).length, ready: readyPods(s, now).length, roles,
        }
      }).sort((a, b) => b.revision - a.revision)
      const phase: Phase = r.aborted ? 'Degraded' : r.paused ? 'Paused' : r.updating || readyPods(r.stableRs, now).length < REPLICAS ? 'Progressing' : 'Healthy'
      return {
        name: r.name, strategy: r.strategy, phase,
        message: r.aborted ? `RolloutAborted: Rollout aborted update to revision ${r.rs.revision}`
          : r.paused ? (bg ? 'BlueGreenPause' : 'CanaryPauseStep') : phase === 'Progressing' ? 'updated replicas are still becoming available' : '',
        desired: REPLICAS, aborted: r.aborted, paused: r.paused, stepIndex: bg ? 0 : r.stepIndex, steps: bg ? [] : STEPS,
        stable: revisions.find((x) => x.hash === r.stable)!,
        candidate: r.updating ? revisions.find((x) => x.hash === r.current)! : null,
        revisions, candidateWeight: r.weight, analyzing: false, analysis: null,
      }
    }
    const pods: PodView[] = []
    for (const r of Object.values(this.ro)) for (const rs of r.sets) for (const p of rs.pods) {
      const ready = podReady(p, now)
      const creating = !ready && !p.dieAt && now - p.createdAt < 1500
      pods.push({
        name: p.name, rollout: r.name, hash: rs.hash, version: rs.version, ready, terminating: !!p.dieAt,
        status: p.dieAt ? 'Terminating' : creating ? 'ContainerCreating' : 'Running', containersReady: ready ? '2/2' : creating ? '0/2' : '1/2',
        restarts: p.restarts, node: p.node, ip: p.ip, createdAt: p.createdAt, cpuMilli: Math.round(p.cpu), memoryMi: Math.round(p.mem),
      })
    }
    const c = this.ro['api-canary'], b = this.ro['api-bluegreen']
    const svc = (name: string, ip: string, rs: SimRS, weight: number | null): ServiceView => ({
      name, type: 'ClusterIP', clusterIP: ip, port: '80 → 8000', hash: rs.hash, version: rs.version, endpoints: readyPods(rs, now).length, weight,
    })
    return {
      mode: 'demo', connected: true, error: null, t: now, cluster: 'Simulation en mémoire', namespace: NAMESPACE, gateway: 'http://demo.local',
      rollouts: { 'api-canary': view(c), 'api-bluegreen': view(b) }, pods,
      services: [
        svc('canary-stable', '10.0.41.12', c.stableRs, 100 - c.weight),
        svc('canary-canary', '10.0.41.13', c.rs, c.weight),
        svc('bg-active', '10.0.87.20', b.stableRs, null),
        svc('bg-preview', '10.0.87.21', b.aborted ? b.stableRs : b.rs, null),
      ],
    }
  }
}
