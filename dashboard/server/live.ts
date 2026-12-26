// Moteur « cluster réel » : lit et pilote les ressources existantes via l'API Kubernetes.
import type {
  ActionBody, AnalysisView, AppVersion, EventLevel, LogLine, MetricsPoint, Phase, PodView, RequestPath, Revision, Role,
  RolloutName, RolloutView, ServiceView, Snapshot, Step, Target, VersionMetrics,
} from '../shared/types'
import { emptyMetrics, Engine, IMAGES, launchMessage, NAMESPACE, UserError, versionOf, type Outcome } from './engine'
import { KubeClient, KubeError } from './kube'

const HASH = 'rollouts-pod-template-hash'
const NS = `/namespaces/${NAMESPACE}`
const ARGO = `/apis/argoproj.io/v1alpha1${NS}`
const ISTIO = `/apis/networking.istio.io/v1${NS}`
export const ROLLOUTS: RolloutName[] = ['api-canary', 'api-bluegreen']
const SERVICES = ['canary-stable', 'canary-canary', 'bg-active', 'bg-preview']
const POLL_MS = 2000
const MERGE = 'application/merge-patch+json'
const JSON_PATCH = 'application/json-patch+json'

export interface RawState { rollouts: any[]; replicaSets: any[]; pods: any[]; services: any[]; virtualService: any | null; podMetrics: any[]; analysisRuns: any[] }

const apiContainer = (spec: any) => spec?.containers?.find((c: any) => c.name === 'api') ?? spec?.containers?.[0]
const envOf = (spec: any, name: string) => Number(apiContainer(spec)?.env?.find((e: any) => e.name === name)?.value ?? 0) || 0

function analysisView(run: any): AnalysisView {
  const parse = (v?: string) => { const n = Number(v?.replace(/^\[|\]$/g, '')); return v && Number.isFinite(n) ? n : null }
  return {
    name: run.metadata.name, phase: run.status?.phase ?? 'Pending', message: run.status?.message ?? '',
    startedAt: run.status?.startedAt ? Date.parse(run.status.startedAt) : null,
    metrics: (run.spec?.metrics ?? []).map((m: any) => {
      const r = run.status?.metricResults?.find((x: any) => x.name === m.name)
      return {
        name: m.name, phase: r?.phase ?? 'Pending', value: parse(r?.measurements?.at(-1)?.value), done: r?.count ?? 0,
        total: Number(m.count) || null, condition: m.successCondition ?? '',
      }
    }),
  }
}
const revisionOf = (o: any) => Number(o.metadata?.annotations?.['rollout.argoproj.io/revision'] ?? 0)
const cpuMilli = (q = '0') => q.endsWith('n') ? parseFloat(q) / 1e6 : q.endsWith('u') ? parseFloat(q) / 1e3 : q.endsWith('m') ? parseFloat(q) : parseFloat(q) * 1000
const memMi = (q = '0') => q.endsWith('Ki') ? parseFloat(q) / 1024 : q.endsWith('Mi') ? parseFloat(q) : q.endsWith('Gi') ? parseFloat(q) * 1024 : parseFloat(q) / 1048576

/** Traduit les objets Kubernetes en vue pour l'interface. Fonction pure, testée séparément. */
export function buildView(raw: RawState): Pick<Snapshot, 'rollouts' | 'pods' | 'services'> {
  const ownedBy = (rs: any, name: string) => rs.metadata.ownerReferences?.some((o: any) => o.kind === 'Rollout' && o.name === name)
  const podReady = (p: any) => !p.metadata.deletionTimestamp && !!p.status?.conditions?.some((c: any) => c.type === 'Ready' && c.status === 'True')
  const hashVersion = new Map<string, AppVersion>()
  for (const rs of raw.replicaSets) hashVersion.set(rs.metadata.labels?.[HASH], versionOf(apiContainer(rs.spec.template.spec)?.image ?? ''))

  const route = raw.virtualService?.spec?.http?.find((h: any) => h.name === 'primary') ?? raw.virtualService?.spec?.http?.[0]
  const weightOf = (host: string): number | null => {
    const d = route?.route?.find((x: any) => x.destination?.host?.split('.')[0] === host)
    return d ? d.weight ?? 0 : null
  }

  const view = (name: RolloutName): RolloutView | null => {
    const ro = raw.rollouts.find((r) => r.metadata.name === name)
    if (!ro) return null
    const st = ro.status ?? {}
    const bg = !!ro.spec.strategy?.blueGreen
    const active = st.blueGreen?.activeSelector, preview = st.blueGreen?.previewSelector
    const updating = !!st.currentPodHash && !!st.stableRS && st.currentPodHash !== st.stableRS
    const revisions = raw.replicaSets.filter((rs) => ownedBy(rs, name)).map((rs): Revision => {
      const hash = rs.metadata.labels?.[HASH] ?? ''
      const roles: Role[] = []
      if (hash === st.stableRS) roles.push('stable')
      if (bg && hash === active) roles.push('active')
      if (bg ? hash === preview && hash !== active : updating && hash === st.currentPodHash) roles.push(bg ? 'preview' : 'canary')
      const image = apiContainer(rs.spec.template.spec)?.image ?? ''
      return {
        hash, revision: revisionOf(rs), version: versionOf(image), image, failureRate: envOf(rs.spec.template.spec, 'FAILURE_RATE'), latencyMs: envOf(rs.spec.template.spec, 'LATENCY_MS'),
        desired: rs.spec.replicas ?? 0, ready: rs.status?.readyReplicas ?? 0, roles,
      }
    }).sort((a, b) => b.revision - a.revision)
    const steps: Step[] = (ro.spec.strategy?.canary?.steps ?? []).map((s: any): Step =>
      s.setWeight !== undefined ? { setWeight: s.setWeight } : s.pause !== undefined ? { pause: true, duration: s.pause?.duration != null ? String(s.pause.duration) : undefined }
      : s.analysis ? { analysis: s.analysis.templates?.map((t: any) => t.templateName).join(', ') ?? '' } : { other: Object.keys(s)[0] ?? '?' })
    const run = raw.analysisRuns.filter((a) => a.metadata.ownerReferences?.some((o: any) => o.kind === 'Rollout' && o.name === name) && a.metadata.labels?.[HASH] === st.currentPodHash)
      .sort((a, b) => Date.parse(b.metadata.creationTimestamp) - Date.parse(a.metadata.creationTimestamp))[0]
    return {
      analyzing: updating && !st.abort && 'analysis' in (steps[st.currentStepIndex ?? 0] ?? {}), analysis: updating && run ? analysisView(run) : null,
      name, strategy: bg ? 'blueGreen' : 'canary', phase: (st.phase as Phase) ?? 'Unknown', message: st.message ?? '',
      desired: ro.spec.replicas ?? 1, aborted: !!st.abort, paused: !!st.pauseConditions?.length || !!ro.spec.paused,
      stepIndex: st.currentStepIndex ?? 0, steps,
      stable: revisions.find((r) => r.hash === st.stableRS) ?? null,
      candidate: updating ? revisions.find((r) => r.hash === st.currentPodHash) ?? null : null,
      revisions, candidateWeight: bg || !updating ? 0 : weightOf('canary-canary') ?? 0,
    }
  }

  const usage = new Map(raw.podMetrics.map((m) => [m.metadata.name, m.containers?.find((c: any) => c.name === 'api')?.usage]))
  const pods = raw.pods.filter((p) => ROLLOUTS.includes(p.metadata.labels?.app)).map((p): PodView => {
    // Le sidecar Istio est un conteneur classique ou un initContainer « restartPolicy: Always » (sidecar natif).
    const native = (p.spec.initContainers ?? []).filter((c: any) => c.restartPolicy === 'Always').map((c: any) => c.name)
    const cs = [...(p.status?.containerStatuses ?? []), ...(p.status?.initContainerStatuses ?? []).filter((c: any) => native.includes(c.name))]
    const waiting = cs.find((c: any) => c.state?.waiting)?.state.waiting.reason
    const u = usage.get(p.metadata.name)
    return {
      name: p.metadata.name, rollout: p.metadata.labels.app, hash: p.metadata.labels[HASH] ?? '', version: versionOf(apiContainer(p.spec)?.image ?? ''),
      status: p.metadata.deletionTimestamp ? 'Terminating' : waiting ?? p.status?.phase ?? 'Unknown', ready: podReady(p),
      containersReady: `${cs.filter((c: any) => c.ready).length}/${p.spec.containers.length + native.length}`,
      restarts: cs.reduce((n: number, c: any) => n + (c.restartCount ?? 0), 0), node: p.spec.nodeName ?? '—', ip: p.status?.podIP ?? '',
      createdAt: Date.parse(p.metadata.creationTimestamp), terminating: !!p.metadata.deletionTimestamp,
      cpuMilli: u ? Math.round(cpuMilli(u.cpu)) : null, memoryMi: u ? Math.round(memMi(u.memory)) : null,
    }
  })

  const services = SERVICES.flatMap((name): ServiceView[] => {
    const s = raw.services.find((x) => x.metadata.name === name)
    if (!s) return []
    const sel = s.spec.selector ?? {}
    const hash = sel[HASH] ?? null
    return [{
      name, type: s.spec.type, clusterIP: s.spec.clusterIP, port: s.spec.ports.map((p: any) => `${p.port} → ${p.targetPort}`).join(', '),
      hash, version: hashVersion.get(hash) ?? 'inconnue', weight: weightOf(name),
      endpoints: raw.pods.filter((p) => podReady(p) && Object.entries(sel).every(([k, v]) => p.metadata.labels?.[k] === v)).length,
    }]
  })
  return { rollouts: { 'api-canary': view('api-canary'), 'api-bluegreen': view('api-bluegreen') }, pods, services }
}

// ---------- Lecture du format Prometheus exposé par /metrics ----------
interface Counters { version: 'v1' | 'v2' | null; total: number; errors: number; buckets: Map<number, number> }

export function parseMetrics(text: string): Counters {
  const c: Counters = { version: null, total: 0, errors: 0, buckets: new Map() }
  for (const line of text.split('\n')) {
    const m = line.match(/^(http_requests_total|http_request_duration_seconds_bucket)\{(.*)\}\s+(\S+)/)
    if (!m) continue
    const labels = Object.fromEntries([...m[2].matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]))
    const value = Number(m[3])
    if (labels.app_version === 'v1' || labels.app_version === 'v2') c.version = labels.app_version
    if (m[1] === 'http_requests_total') {
      c.total += value
      if (labels.http_status?.startsWith('5')) c.errors += value
    } else {
      const le = labels.le === '+Inf' ? Infinity : Number(labels.le)
      c.buckets.set(le, (c.buckets.get(le) ?? 0) + value)
    }
  }
  return c
}

/** Quantile estimé par interpolation, comme histogram_quantile dans Prometheus. Résultat en ms. */
export function histogramQuantile(q: number, buckets: Map<number, number>): number | null {
  const b = [...buckets].sort((a, z) => a[0] - z[0])
  const total = b.at(-1)?.[1] ?? 0
  if (!total) return null
  const rank = q * total
  let lower = 0, below = 0
  for (const [le, n] of b) {
    if (n >= rank) return Math.round((le === Infinity ? lower : lower + (le - lower) * ((rank - below) / (n - below || 1))) * 1000)
    lower = le; below = n
  }
  return null
}

const explain = (e: any, ctx: string): string => {
  const code = e?.code
  if (['ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'ECONNRESET'].includes(code)) {
    return `Le cluster « ${ctx} » ne répond pas (${code}). Il est probablement arrêté.`
  }
  if (e instanceof KubeError) {
    if (e.status === 401) return 'Accès refusé (401) : identifiants expirés. Relancez az aks get-credentials.'
    if (e.status === 403) return `Permission insuffisante (403) : ${e.message}`
    if (e.status === 404) return `Ressource introuvable (404) : Argo Rollouts ou les manifestes du projet ne sont pas installés. ${e.message}`
    return `${e.message} (HTTP ${e.status})`
  }
  return String(e?.message ?? e)
}

export class LiveEngine extends Engine {
  readonly mode = 'live' as const
  readonly client: KubeClient | null = null
  private view: Snapshot
  private raw: RawState | null = null
  private gateway: string | null = process.env.GATEWAY_URL?.replace(/\/$/, '') || null
  private seenEvents = new Set<string>()
  private logSince = new Map<string, string>()
  private prev = new Map<string, Counters>()
  private prevAt = 0
  private round = 0
  private polling: Promise<void> | null = null

  constructor() {
    super()
    let error = 'Connexion au cluster en cours…'
    try { this.client = KubeClient.load() } catch (e: any) { error = e.message }
    this.view = {
      mode: 'live', connected: false, error, t: Date.now(), cluster: this.client?.context ?? 'Aucun', namespace: NAMESPACE, gateway: this.gateway,
      rollouts: { 'api-canary': null, 'api-bluegreen': null }, pods: [], services: [],
    }
    if (this.client) this.loop()
  }

  /** N'interroge le cluster que si quelqu'un regarde, ou si le garde-fou est actif. */
  private async loop() {
    const watched = this.listenerCount('push') > 0 || this.guard.enabled || this.load?.running
    if (watched) await this.poll()
    setTimeout(() => this.loop(), !watched ? 500 : this.view.connected ? POLL_MS : 6000).unref()
  }

  poll(): Promise<void> {
    this.polling ??= this.doPoll().finally(() => { this.polling = null })
    return this.polling
  }

  private async doPoll() {
    const k = this.client!
    const list = async (p: string) => (await k.get(p)).items as any[]
    const optional = <T>(p: Promise<T>, fallback: T) => p.catch((e) => { if (e instanceof KubeError) return fallback; throw e })
    try {
      const [rollouts, replicaSets, pods, services, virtualService, podMetrics, analysisRuns] = await Promise.all([
        list(`${ARGO}/rollouts`), list(`/apis/apps/v1${NS}/replicasets`), list(`/api/v1${NS}/pods`), list(`/api/v1${NS}/services`),
        optional(k.get(`${ISTIO}/virtualservices/api-vs`), null),
        this.round % 5 === 0 ? optional(list(`/apis/metrics.k8s.io/v1beta1${NS}/pods`), []) : Promise.resolve(this.raw?.podMetrics ?? []),
        optional(list(`${ARGO}/analysisruns`), []),
      ])
      if (!this.gateway) this.gateway = await this.findGateway()
      this.raw = { rollouts, replicaSets, pods, services, virtualService, podMetrics, analysisRuns }
      const wasDown = !this.view.connected
      this.view = { ...this.view, ...buildView(this.raw), connected: true, error: null, t: Date.now(), gateway: this.gateway }
      if (wasDown) this.addEvents([{ level: 'success', source: 'kubernetes', reason: 'Cluster connecté', message: `Connecté au contexte ${k.context}.`, object: NAMESPACE }])
      this.emit('push', 'snapshot', this.view)
      // Données secondaires : un échec ici ne doit pas faire passer le cluster pour déconnecté.
      await Promise.allSettled([this.pollMetrics(), this.pollLogs(), this.round % 2 === 0 ? this.pollEvents() : null])
      this.round++
    } catch (e) {
      const error = explain(e, k.context)
      if (this.view.connected) this.addEvents([{ level: 'error', source: 'kubernetes', reason: 'Connexion perdue', message: error, object: k.context }])
      this.view = { ...this.view, connected: false, error, t: Date.now() }
      this.emit('push', 'snapshot', this.view)
    }
  }

  private async findGateway(): Promise<string | null> {
    if (this.client!.inCluster) return 'http://istio-ingressgateway.istio-system.svc'
    try {
      const s = await this.client!.get('/api/v1/namespaces/istio-system/services/istio-ingressgateway')
      const lb = s.status?.loadBalancer?.ingress?.[0]
      return lb ? `http://${lb.ip ?? lb.hostname}` : null
    } catch { return null }
  }

  private async pollMetrics() {
    const pods = this.view.pods.filter((p) => p.ready)
    const now = Date.now()
    const dt = (now - this.prevAt) / 1000
    const next = new Map<string, Counters>()
    await Promise.all(pods.map(async (p) => {
      try { next.set(p.name, parseMetrics(await this.podMetrics(p))) } catch { /* pod en cours d'arrêt */ }
    }))
    const first = !this.prevAt || dt > 30
    const prev = this.prev
    this.prev = next
    this.prevAt = now
    if (first) return
    const sums: Record<string, { req: number; err: number; buckets: Map<number, number> }> = {}
    const guard: { hash: string; req: number; err: number }[] = []
    for (const p of pods) {
      const c = next.get(p.name)
      // Un pod vu pour la première fois part de zéro : ses compteurs sont ceux de sa courte vie.
      const o = prev.get(p.name) ?? (now - p.createdAt < 60_000 ? { total: 0, errors: 0, buckets: new Map<number, number>() } : undefined)
      if (!c || !o) continue
      const version = c.version ?? p.version
      if (version === 'inconnue') continue
      const req = Math.max(0, c.total - o.total), err = Math.max(0, c.errors - o.errors)
      const s = (sums[`${p.rollout}/${version}`] ??= { req: 0, err: 0, buckets: new Map() })
      s.req += req; s.err += err
      for (const [le, n] of c.buckets) s.buckets.set(le, (s.buckets.get(le) ?? 0) + Math.max(0, n - (o.buckets.get(le) ?? 0)))
      if (p.rollout === 'api-canary') guard.push({ hash: p.hash, req, err })
    }
    const agg = (key: string): VersionMetrics => {
      const s = sums[key]
      if (!s?.req) return emptyMetrics()
      return {
        rps: Math.round((s.req / dt) * 10) / 10, errorRate: Math.round((s.err / s.req) * 1000) / 10,
        p50: histogramQuantile(0.5, s.buckets), p95: histogramQuantile(0.95, s.buckets),
      }
    }
    const point: MetricsPoint = {
      t: now,
      canary: { v1: agg('api-canary/v1'), v2: agg('api-canary/v2') },
      bluegreen: { v1: agg('api-bluegreen/v1'), v2: agg('api-bluegreen/v2') },
    }
    this.addMetrics(point)
    this.feedGuard(guard)
  }

  private async podMetrics(p: PodView): Promise<string> {
    if (this.client!.inCluster) {
      const r = await fetch(`http://${p.ip}:8000/metrics`, { signal: AbortSignal.timeout(3000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.text()
    }
    const r = await this.client!.raw('GET', `/api/v1${NS}/pods/${p.name}:8000/proxy/metrics`)
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`)
    return r.body
  }

  private async pollLogs() {
    const batches = await Promise.all(this.view.pods.filter((p) => p.status === 'Running').map(async (p): Promise<LogLine[]> => {
      const since = this.logSince.get(p.name)
      const q = since ? `sinceTime=${encodeURIComponent(since.replace(/\.\d+Z$/, 'Z'))}&limitBytes=200000` : 'tailLines=40'
      const r = await this.client!.raw('GET', `/api/v1${NS}/pods/${p.name}/log?container=api&timestamps=true&${q}`)
      if (r.status !== 200) return []
      const lines = r.body.split('\n').flatMap((l) => { const i = l.indexOf(' '); return i > 0 ? [[l.slice(0, i), l.slice(i + 1)]] : [] })
        .filter(([ts]) => !since || ts > since)
      if (lines.length) this.logSince.set(p.name, lines.at(-1)![0])
      return lines.map(([ts, message], i) => ({
        id: `${p.name}/${ts}/${i}`, t: Date.parse(ts), pod: p.name, version: p.version, message,
        level: /" 5\d\d|\b(ERROR|CRITICAL|Traceback)\b/.test(message) ? 'ERROR' : /" 4\d\d|\bWARN(ING)?\b/.test(message) ? 'WARN' : 'INFO',
      }))
    }))
    this.addLogs(batches.flat().sort((a, b) => a.t - b.t))
  }

  private async pollEvents() {
    const { items } = await this.client!.get(`/api/v1${NS}/events?limit=300`)
    const fresh = (items as any[]).flatMap((e) => {
      const id = `${e.metadata.uid}/${e.count ?? e.series?.count ?? 1}`
      if (this.seenEvents.has(id)) return []
      this.seenEvents.add(id)
      const argo = e.involvedObject?.kind === 'Rollout'
      const level: EventLevel = /Aborted|Failed/.test(e.reason) ? 'error' : e.type === 'Warning' || /Paused/.test(e.reason) ? 'warning'
        : /Completed|Healthy/.test(e.reason) ? 'success' : 'info'
      return [{
        id, t: Date.parse(e.lastTimestamp ?? e.series?.lastObservedTime ?? e.eventTime ?? e.metadata.creationTimestamp),
        level, source: argo ? 'argo' as const : 'kubernetes' as const, reason: e.reason, message: e.message ?? '', object: e.involvedObject?.name ?? '',
      }]
    }).sort((a, b) => a.t - b.t)
    this.addEvents(fresh.slice(-200))
  }

  snapshot() { return this.view }

  // ---------- Requêtes réelles ----------
  protected async send(target: Target, path: RequestPath): Promise<Outcome> {
    const started = performance.now()
    let status: number, body: string
    if (target === 'canary' || this.client?.inCluster) {
      const base = target === 'canary' ? this.gateway : `http://${target}.${NAMESPACE}.svc`
      if (!base) throw new Error("Adresse de l'Ingress Gateway inconnue (définissez GATEWAY_URL).")
      const r = await fetch(base + path, { signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'progressive-dashboard' } })
      status = r.status; body = await r.text()
    } else {
      const r = await this.client!.raw('GET', `/api/v1${NS}/services/${target}:80/proxy${path}`, undefined, undefined, 5000)
      status = r.status; body = r.body
    }
    const latencyMs = Math.round((performance.now() - started) * 10) / 10
    let version: AppVersion = 'inconnue'
    try {
      const j = JSON.parse(body)
      const v = j?.version ?? j?.app_version ?? j?.detail?.version
      if (v === 'v1' || v === 'v2') version = v
    } catch { /* réponse non JSON */ }
    let service: string | null = target === 'canary' ? null : target
    if (version !== 'inconnue') {
      // Déduction possible seulement si une unique destination sert cette version.
      const hit = this.view.services.filter((s) => (target === 'canary' ? !!s.weight : s.name === target) && s.version === version)
      service = hit.length === 1 ? hit[0].name : service
    } else if (target !== 'canary') version = this.view.services.find((s) => s.name === target)?.version ?? 'inconnue'
    return { status, latencyMs, version, service, pod: null }
  }

  // ---------- Actions ----------
  protected async perform(b: ActionBody): Promise<string> {
    if (!this.client) throw new UserError(this.view.error ?? 'Aucun cluster configuré.')
    const url = `${ARGO}/rollouts/${b.rollout}`
    const status = (patch: object) => this.client!.json('PATCH', `${url}/status`, { status: patch }, MERGE)
    try {
      const ro = await this.client.get(url)
      const st = ro.status ?? {}
      const updating = st.currentPodHash !== st.stableRS
      const steps: any[] = ro.spec.strategy?.canary?.steps ?? []
      const needUpdate = () => { if (!updating || st.abort) throw new UserError('Aucun déploiement en cours sur ce Rollout.') }
      const rsList = async () => ((await this.client!.get(`/apis/apps/v1${NS}/replicasets`)).items as any[])
        .filter((r) => r.metadata.ownerReferences?.some((o: any) => o.uid === ro.metadata.uid))
      // « test » sur resourceVersion : refuse d'écraser une modification concurrente.
      const guardOp = { op: 'test', path: '/metadata/resourceVersion', value: ro.metadata.resourceVersion }
      const applyTemplate = (rs: any) => {
        const template = structuredClone(rs.spec.template)
        delete template.metadata?.labels?.[HASH]
        return this.client!.json('PATCH', url, [guardOp, { op: 'replace', path: '/spec/template', value: template }], JSON_PATCH)
      }

      const run = async (): Promise<string> => {
        switch (b.action) {
          case 'launch': {
            const containers: any[] = ro.spec.template.spec.containers
            const ci = containers.findIndex((c) => c.name === 'api')
            if (ci < 0) throw new UserError('Conteneur « api » introuvable dans le Rollout.')
            const c = containers[ci], base = `/spec/template/spec/containers/${ci}`
            const env: any[] = structuredClone(c.env ?? [])
            const get = (n: string) => env.find((e) => e.name === n)?.value ?? '0'
            const same = c.image === IMAGES[b.version] && get('FAILURE_RATE') === String(b.failureRate) && get('LATENCY_MS') === String(b.latencyMs)
            if (same) {
              if (st.abort) { await status({ abort: false }); return `Nouvelle tentative de déploiement de ${b.version}.` }
              throw new UserError('Cette version est déjà déployée avec la même configuration.')
            }
            // Les deux réglages sont toujours explicites : une latence ou des erreurs d'un test précédent ne doivent pas survivre.
            for (const [name, value] of [['FAILURE_RATE', b.failureRate], ['LATENCY_MS', b.latencyMs]] as const) {
              const e = env.find((x) => x.name === name)
              if (e) { e.value = String(value); delete e.valueFrom } else if (value || name === 'FAILURE_RATE') env.push({ name, value: String(value) })
            }
            await this.client!.json('PATCH', url, [guardOp, { op: 'replace', path: `${base}/image`, value: IMAGES[b.version] }, { op: c.env ? 'replace' : 'add', path: `${base}/env`, value: env }], JSON_PATCH)
            return launchMessage(b)
          }
          case 'promote':
            needUpdate()
            if (!st.pauseConditions?.length && steps[st.currentStepIndex ?? 0]?.analysis) { // même effet que « promote » du plugin Argo
              await status({ pauseConditions: null, currentStepIndex: (st.currentStepIndex ?? 0) + 1 })
              return 'Analyse en cours ignorée, passage à l’étape suivante.'
            }
            if (!st.pauseConditions?.length) throw new UserError('Le palier est encore en cours : attendez la pause.')
            await status({ pauseConditions: null })
            return b.rollout === 'api-canary' ? 'Passage au palier suivant demandé.' : 'Bascule de bg-active demandée.'
          case 'promote-full':
            needUpdate()
            await status({ promoteFull: true })
            return 'Promotion complète demandée.'
          case 'set-weight': {
            needUpdate()
            const i = steps.findIndex((s) => s.setWeight === b.weight)
            if (i < 0) throw new UserError('Ce palier n’existe pas dans le Rollout.')
            if (i <= (st.currentStepIndex ?? 0)) throw new UserError('Argo Rollouts avance uniquement : interrompez le déploiement pour réduire le trafic.')
            await status({ pauseConditions: null, currentStepIndex: i })
            return `Passage au palier ${b.weight} % demandé.`
          }
          case 'abort':
            needUpdate()
            await status({ abort: true })
            return 'Interruption demandée : le trafic revient sur la version stable.'
          case 'restore': {
            if (!updating) throw new UserError('Le Rollout est déjà sur sa version stable.')
            const rs = (await rsList()).find((r) => r.metadata.labels?.[HASH] === st.stableRS)
            if (!rs) throw new UserError('ReplicaSet stable introuvable.')
            await applyTemplate(rs)
            return 'Spécification rétablie sur la version stable.'
          }
          case 'undo': {
            const prev = (await rsList()).filter((r) => r.metadata.labels?.[HASH] !== st.currentPodHash).sort((a, z) => revisionOf(z) - revisionOf(a))[0]
            if (!prev) throw new UserError('Aucune révision précédente disponible.')
            await applyTemplate(prev)
            return `Retour à la révision ${revisionOf(prev)} (${versionOf(apiContainer(prev.spec.template.spec)?.image ?? '')}) demandé.`
          }
        }
      }
      const msg = await run()
      this.poll().catch(() => {})
      return msg
    } catch (e) {
      if (e instanceof UserError) throw e
      throw new UserError(explain(e, this.client.context))
    }
  }
}
