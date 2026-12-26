import { toast } from 'sonner'
import { create } from 'zustand'
import { STATIC } from './env'
import type {
  ActionBody, AppConfig, Guard, InitPayload, LoadBody, LoadJob, LogLine, MetricsPoint, Mode, RequestRecord, Snapshot, TimelineEvent,
} from '@shared/types'

export { STATIC }

interface Store {
  mode: Mode
  link: 'connecting' | 'open' | 'lost'
  config: AppConfig | null
  token: string
  snapshot: Snapshot | null
  metrics: MetricsPoint[]
  events: TimelineEvent[]
  logs: LogLine[]
  requests: RequestRecord[]
  load: LoadJob | null
  guard: Guard | null
  backgroundRps: number
}

const EMPTY = { snapshot: null, metrics: [], events: [], logs: [], requests: [], load: null, guard: null, backgroundRps: 0 }

export const useStore = create<Store>(() => ({
  mode: !STATIC && localStorage.getItem('mode') === 'live' ? 'live' : 'demo',
  link: 'connecting', config: null, token: sessionStorage.getItem('token') ?? '', ...EMPTY,
}))

/** Flux des requêtes, consommé par les particules du diagramme sans re-rendu global. */
const requestListeners = new Set<(r: RequestRecord[]) => void>()
export const onRequests = (fn: (r: RequestRecord[]) => void) => { requestListeners.add(fn); return () => { requestListeners.delete(fn) } }

let source: { close(): void } | null = null
const cap = <T,>(a: T[], b: T[], n: number) => { const x = a.concat(b); return x.length > n ? x.slice(-n) : x }

export function connect(mode: Mode) {
  source?.close()
  localStorage.setItem('mode', mode)
  useStore.setState({ mode, link: 'connecting', ...EMPTY })
  const handlers = new Map<string, (d: any) => void>()
  const on = <T,>(name: string, fn: (d: T) => void) => { handlers.set(name, fn) }
  const es: { close(): void } = STATIC ? openLocal(handlers) : openStream(mode, handlers)
  source = es
  on<InitPayload>('init', (d) => useStore.setState({ ...d }))
  on<Snapshot>('snapshot', (snapshot) => useStore.setState({ snapshot }))
  on<MetricsPoint>('metrics', (p) => useStore.setState((s) => ({ metrics: cap(s.metrics, [p], 200) })))
  on<TimelineEvent[]>('events', (e) => useStore.setState((s) => ({ events: cap(s.events, e, 400) })))
  on<LogLine[]>('logs', (() => {
    let buf: LogLine[] = [], timer = 0 // regroupe les lignes pour limiter les rendus
    return (l: LogLine[]) => {
      buf.push(...l)
      timer ||= window.setTimeout(() => { const b = buf; buf = []; timer = 0; if (source === es) useStore.setState((s) => ({ logs: cap(s.logs, b, 1500) })) }, 300)
    }
  })())
  on<RequestRecord[]>('requests', (r) => {
    useStore.setState((s) => ({ requests: cap(s.requests, r, 500) }))
    requestListeners.forEach((fn) => fn(r))
  })
  on<LoadJob>('load', (load) => useStore.setState({ load }))
  on<Guard>('guard', (guard) => useStore.setState({ guard }))
  on<number>('background', (backgroundRps) => useStore.setState({ backgroundRps }))
}

function openStream(mode: Mode, handlers: Map<string, (d: any) => void>) {
  const es = new EventSource(`/api/${mode}/stream`)
  for (const name of ['init', 'snapshot', 'metrics', 'events', 'logs', 'requests', 'load', 'guard', 'background'])
    es.addEventListener(name, (e) => { if (source === es) handlers.get(name)?.(JSON.parse((e as MessageEvent).data)) })
  es.onopen = () => source === es && useStore.setState({ link: 'open' })
  es.onerror = () => source === es && useStore.setState({ link: 'lost' })
  return es
}

function openLocal(handlers: Map<string, (d: any) => void>) {
  let stop: (() => void) | null = null, closed = false
  import('./local').then((m) => {
    if (closed) return
    stop = m.subscribe((name, data) => handlers.get(name)?.(data))
    useStore.setState({ link: 'open' })
  }).catch(() => { if (!closed) useStore.setState({ link: 'lost' }) })
  return { close() { closed = true; stop?.() } }
}

export async function loadConfig() {
  if (STATIC) { useStore.setState({ config: (await import('./local')).localConfig }); return }
  try { useStore.setState({ config: await (await fetch('/api/config')).json() }) } catch { /* le bandeau de connexion l'indique */ }
}

export function setToken(token: string) { sessionStorage.setItem('token', token); useStore.setState({ token }) }

/** Appel d'écriture. Affiche toujours un retour ; renvoie null en cas d'échec. */
export async function post<T = { message: string }>(path: string, body: object = {}, quiet = false): Promise<T | null> {
  const { mode, token } = useStore.getState()
  try {
    if (STATIC) {
      const d = (await (await import('./local')).handle(path, body)) as { message?: string }
      if (!quiet && d.message) toast.success(d.message)
      return d as T
    }
    const r = await fetch(`/api/${mode}/${path}`, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', 'x-dashboard': '1', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error ?? `Erreur HTTP ${r.status}`)
    if (!quiet && d.message) toast.success(d.message)
    return d as T
  } catch (e: any) {
    toast.error(e instanceof TypeError ? 'Le serveur du dashboard ne répond pas.' : e.message)
    return null
  }
}

export const startLoad = (b: LoadBody) => post<LoadJob>('load/start', b, true)

/** Les écritures sont-elles possibles dans l'état actuel ? Sinon, la raison. */
export function useBlocked(): string | null {
  return useStore((s) => {
    if (s.link !== 'open' || !s.snapshot) return 'Connexion au serveur en cours'
    if (s.mode === 'demo') return null
    if (!s.snapshot.connected) return 'Cluster non connecté'
    if (!s.config?.live.writable) return 'Dashboard en lecture seule'
    if (s.config.live.tokenRequired && !s.token) return 'Jeton opérateur requis'
    return null
  })
}

// ---------- Confirmation des opérations sensibles ----------
export interface Pending { body: ActionBody; title: string; detail: string; danger: boolean; command: string; resolve: (ok: boolean) => void }
export const useConfirm = create<{ pending: Pending | null }>(() => ({ pending: null }))

const NS = '-n progressive-delivery'
const describe = (b: ActionBody): Omit<Pending, 'body' | 'resolve'> => {
  const cmd = (verb: string, extra = '') => `kubectl argo rollouts ${verb} ${b.rollout}${extra} ${NS}`
  const bg = b.rollout === 'api-bluegreen'
  switch (b.action) {
    case 'launch': return {
      title: `Lancer ${b.version.toUpperCase()} sur ${b.rollout}`, danger: b.failureRate > 0 || b.latencyMs > 0,
      detail: `${bg ? 'La version démarre derrière bg-preview ; les utilisateurs ne la voient pas.' : 'Un pod canary démarre et reçoit 5 % du trafic.'}${b.failureRate ? ` Environ ${b.failureRate} % des appels à /demo renverront une erreur 500.` : ''}${b.latencyMs ? ` Chaque appel à /demo prendra ${b.latencyMs} ms de plus.` : ''}`,
      command: b.failureRate || b.latencyMs ? `kubectl patch rollout ${b.rollout} ${NS} --type json -p '[image ${b.version}, FAILURE_RATE=${b.failureRate}, LATENCY_MS=${b.latencyMs}]'` : cmd('set image', ` api=salmanechda/progressive-api:<tag-${b.version}>`),
    }
    case 'promote': return { title: bg ? 'Basculer les utilisateurs' : 'Passer au palier suivant', danger: false, detail: bg ? 'bg-active pointera vers la nouvelle version. La bascule est immédiate pour tous les utilisateurs.' : useStore.getState().snapshot?.rollouts[b.rollout]?.analyzing ? 'L’analyse automatique en cours sera ignorée et le Rollout passera à l’étape suivante.' : 'Argo Rollouts augmentera la part de trafic envoyée au canary.', command: cmd('promote') }
    case 'promote-full': return { title: 'Promouvoir à 100 %', danger: true, detail: 'Les paliers restants et leurs pauses sont ignorés. Tous les utilisateurs recevront la nouvelle version.', command: cmd('promote', ' --full') }
    case 'set-weight': return { title: `Envoyer ${b.weight} % du trafic au canary`, danger: false, detail: 'Le Rollout avance directement à ce palier. Il ne peut pas revenir à un palier inférieur sans interruption.', command: `kubectl patch rollout ${b.rollout} ${NS} --subresource status  # palier ${b.weight} %` }
    case 'abort': return { title: `Interrompre ${b.rollout}`, danger: true, detail: 'Tout le trafic revient sur la version stable. Le Rollout reste « Interrompu » jusqu’à sa restauration.', command: cmd('abort') }
    case 'restore': return { title: 'Restaurer la version stable', danger: false, detail: 'La spécification du Rollout est réalignée sur la version stable, qui redevient « Stable ».', command: `kubectl patch rollout ${b.rollout} ${NS} --type json --patch-file patch-retour-v1.json` }
    case 'undo': return { title: 'Revenir à la révision précédente', danger: true, detail: 'La révision précédente est redéployée. Si ses pods tournent encore, Argo peut la remettre en service immédiatement, sans étape de validation.', command: cmd('undo') }
  }
}
const SENSITIVE: ActionBody['action'][] = ['abort', 'promote-full', 'undo']

/** Exécute une action, après confirmation si elle est sensible ou si le cluster est réel. */
export async function run(body: ActionBody, skipConfirm = false): Promise<boolean> {
  const { mode } = useStore.getState()
  const needs = mode === 'live' || (!skipConfirm && (SENSITIVE.includes(body.action) || (body.action === 'promote' && body.rollout === 'api-bluegreen')))
  if (needs) {
    const ok = await new Promise<boolean>((resolve) => useConfirm.setState({ pending: { body, resolve, ...describe(body) } }))
    useConfirm.setState({ pending: null })
    if (!ok) return false
    if (useStore.getState().mode !== mode) return false
  }
  return !!(await post('actions', mode === 'live' ? { ...body, confirm: body.rollout } : body))
}
