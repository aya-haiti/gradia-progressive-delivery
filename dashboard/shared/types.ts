// Contrat partagé entre le backend et l'interface.
export type Mode = 'demo' | 'live'
export type RolloutName = 'api-canary' | 'api-bluegreen'
export type AppVersion = 'v1' | 'v2' | 'inconnue'
export type Phase = 'Healthy' | 'Paused' | 'Progressing' | 'Degraded' | 'Unknown'
export type Role = 'stable' | 'canary' | 'active' | 'preview'

export interface Revision {
  hash: string
  revision: number
  version: AppVersion
  image: string
  failureRate: number
  latencyMs: number
  desired: number
  ready: number
  roles: Role[]
}

export type Step = { setWeight: number } | { pause: true; duration?: string } | { analysis: string } | { other: string }

/** Dernière AnalysisRun Argo (mesures Prometheus) de la révision en cours. */
export interface AnalysisView {
  name: string
  phase: string
  message: string
  startedAt: number | null
  metrics: { name: string; phase: string; value: number | null; done: number; total: number | null; condition: string }[]
}

export interface RolloutView {
  name: RolloutName
  strategy: 'canary' | 'blueGreen'
  phase: Phase
  message: string
  desired: number
  aborted: boolean
  paused: boolean
  stepIndex: number
  steps: Step[]
  /** Révision qui sert les utilisateurs. */
  stable: Revision | null
  /** Nouvelle révision en cours d'évaluation, sinon null. */
  candidate: Revision | null
  revisions: Revision[]
  /** Part du trafic utilisateur (0-100) reçue par la révision candidate. */
  candidateWeight: number
  /** L'étape courante est une analyse automatique. */
  analyzing: boolean
  analysis: AnalysisView | null
}

export interface PodView {
  name: string
  rollout: RolloutName
  hash: string
  version: AppVersion
  status: string
  ready: boolean
  containersReady: string
  restarts: number
  node: string
  ip: string
  createdAt: number
  terminating: boolean
  cpuMilli: number | null
  memoryMi: number | null
}

export interface ServiceView {
  name: string
  type: string
  clusterIP: string
  port: string
  hash: string | null
  version: AppVersion
  endpoints: number
  /** Poids Istio (services canary uniquement). */
  weight: number | null
}

export interface Snapshot {
  mode: Mode
  connected: boolean
  error: string | null
  t: number
  cluster: string
  namespace: string
  gateway: string | null
  rollouts: Record<RolloutName, RolloutView | null>
  pods: PodView[]
  services: ServiceView[]
}

export type Target = 'canary' | 'bg-active' | 'bg-preview'
export type RequestPath = '/version' | '/demo' | '/health' | '/ready'

export interface RequestRecord {
  id: number
  t: number
  target: Target
  path: RequestPath
  status: number
  latencyMs: number
  version: AppVersion
  /** Service Kubernetes atteint, quand il est connu. */
  service: string | null
  /** Pod ayant répondu : connu seulement en démonstration (l'API ne l'expose pas). */
  pod: string | null
  /** true = envoyée par le générateur, false = trafic de fond simulé. */
  generated: boolean
  error?: string
}

export interface VersionMetrics {
  rps: number
  errorRate: number | null
  p50: number | null
  p95: number | null
}

export interface MetricsPoint {
  t: number
  canary: Record<'v1' | 'v2', VersionMetrics>
  bluegreen: Record<'v1' | 'v2', VersionMetrics>
}

export interface VersionStats { count: number; errors: number }

export interface LoadJob {
  id: number
  target: Target
  path: RequestPath
  /** 0 = trafic continu. */
  total: number
  sent: number
  done: number
  rps: number
  running: boolean
  ok: number
  errors: number
  byVersion: Record<AppVersion, VersionStats>
  p50: number | null
  p95: number | null
  startedAt: number
  endedAt: number | null
}

export type EventLevel = 'info' | 'success' | 'warning' | 'error'
export interface TimelineEvent {
  id: string
  t: number
  level: EventLevel
  source: 'operateur' | 'argo' | 'kubernetes' | 'garde-fou'
  reason: string
  message: string
  object: string
}

export type LogLevel = 'INFO' | 'WARN' | 'ERROR'
export interface LogLine {
  id: string
  t: number
  level: LogLevel
  pod: string
  version: AppVersion
  message: string
}

export interface Guard { enabled: boolean; threshold: number; minRequests: number; windowSec: number }

export interface InitPayload {
  snapshot: Snapshot
  metrics: MetricsPoint[]
  events: TimelineEvent[]
  logs: LogLine[]
  requests: RequestRecord[]
  load: LoadJob | null
  guard: Guard
  backgroundRps: number
}

export type ActionBody =
  | { action: 'launch'; rollout: RolloutName; version: 'v1' | 'v2'; failureRate: number; latencyMs: number }
  | { action: 'promote'; rollout: RolloutName }
  | { action: 'promote-full'; rollout: RolloutName }
  | { action: 'set-weight'; rollout: 'api-canary'; weight: number }
  | { action: 'abort'; rollout: RolloutName }
  | { action: 'restore'; rollout: RolloutName }
  | { action: 'undo'; rollout: RolloutName }

export interface LoadBody { target: Target; path: RequestPath; total: number; rps: number }

export interface AppConfig {
  live: { context: string | null; inCluster: boolean; writable: boolean; tokenRequired: boolean }
  slo: { errorRatePct: number }
  images: Record<'v1' | 'v2', string>
}
