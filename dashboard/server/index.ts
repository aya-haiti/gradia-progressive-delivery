import express, { type NextFunction, type Request, type Response } from 'express'
import { timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ActionBody, AppConfig, LoadBody, Mode } from '../shared/types'
import { DemoEngine } from './demo'
import { IMAGES, SLO_ERROR_PCT, UserError } from './engine'
import { LiveEngine } from './live'

const PORT = Number(process.env.DASHBOARD_PORT ?? 4000)
const HOST = process.env.DASHBOARD_HOST ?? '127.0.0.1'
const TOKEN = process.env.DASHBOARD_TOKEN || null
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'].includes(HOST)
/** Écritures réelles : poste local, ou jeton obligatoire dès que le serveur est exposé. READ_ONLY=true les coupe. */
const WRITABLE = process.env.READ_ONLY !== 'true' && (LOOPBACK || !!TOKEN)

const demo = new DemoEngine()
const live = new LiveEngine()
const app = express()
app.disable('x-powered-by')

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  })
  // En local, refuse les noms d'hôte étrangers (DNS rebinding).
  if (LOOPBACK && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) { res.status(403).json({ error: 'Hôte refusé.' }); return }
  next()
})
app.use(express.json({ limit: '10kb' }))

app.get('/healthz', (_req, res) => { res.json({ status: 'ok' }) })
app.get('/api/config', (_req, res) => {
  const cfg: AppConfig = {
    live: { context: live.client?.context ?? null, inCluster: live.client?.inCluster ?? false, writable: WRITABLE, tokenRequired: !!TOKEN },
    slo: { errorRatePct: SLO_ERROR_PCT }, images: IMAGES,
  }
  res.json(cfg)
})

const engineOf = (req: Request) => {
  const mode = req.params.mode as Mode
  if (mode !== 'demo' && mode !== 'live') throw new UserError('Mode inconnu.')
  return mode === 'demo' ? demo : live
}

app.get('/api/:mode/stream', (req, res) => {
  const engine = engineOf(req)
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
  res.flushHeaders()
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  send('init', engine.init())
  engine.on('push', send)
  const beat = setInterval(() => res.write(': ping\n\n'), 15_000)
  req.on('close', () => { engine.off('push', send); clearInterval(beat) })
})

const tokenOk = (given: string) => {
  const a = Buffer.from(given), b = Buffer.from(TOKEN!)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Toute écriture exige un en-tête personnalisé (anti-CSRF) ; en réel, droits et confirmation en plus. */
const guardWrite = (req: Request, res: Response, next: NextFunction) => {
  if (req.get('x-dashboard') !== '1') { res.status(403).json({ error: 'Requête refusée.' }); return }
  if (req.params.mode !== 'live') { next(); return }
  if (!WRITABLE) { res.status(403).json({ error: 'Lecture seule : définissez DASHBOARD_TOKEN pour autoriser les actions.' }); return }
  if (TOKEN && !tokenOk(req.get('authorization')?.replace(/^Bearer /, '') ?? '')) { res.status(401).json({ error: 'Jeton opérateur requis ou invalide.' }); return }
  if (!live.snapshot().connected) { res.status(503).json({ error: live.snapshot().error ?? 'Cluster indisponible.' }); return }
  next()
}

const num = (v: unknown, min: number, max: number, label: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new UserError(`${label} doit être compris entre ${min} et ${max}.`)
  return v
}
const oneOf = <T extends string>(v: unknown, list: readonly T[], label: string): T => {
  if (!list.includes(v as T)) throw new UserError(`${label} invalide.`)
  return v as T
}

app.post('/api/:mode/actions', guardWrite, async (req, res) => {
  const b = req.body ?? {}
  const rollout = oneOf(b.rollout, ['api-canary', 'api-bluegreen'], 'Rollout')
  const action = oneOf(b.action, ['launch', 'promote', 'promote-full', 'set-weight', 'abort', 'restore', 'undo'], 'Action')
  if (req.params.mode === 'live' && b.confirm !== rollout) throw new UserError('Confirmation manquante pour une action sur le cluster réel.')
  let body: ActionBody
  if (action === 'launch') {
    body = { action, rollout, version: oneOf(b.version, ['v1', 'v2'], 'Version'), failureRate: Math.round(num(b.failureRate ?? 0, 0, 100, 'FAILURE_RATE')), latencyMs: Math.round(num(b.latencyMs ?? 0, 0, 2000, 'LATENCY_MS')) }
  } else if (action === 'set-weight') {
    if (rollout !== 'api-canary') throw new UserError('Le Blue/Green ne répartit pas le trafic.')
    body = { action, rollout, weight: num(b.weight, 0, 100, 'Le poids') }
  } else body = { action, rollout }
  res.json({ message: await engineOf(req).act(body) })
})

app.post('/api/:mode/load/start', guardWrite, (req, res) => {
  const b = req.body ?? {}
  const body: LoadBody = {
    target: oneOf(b.target, ['canary', 'bg-active', 'bg-preview'], 'Cible'), path: oneOf(b.path, ['/version', '/demo', '/health', '/ready'], 'Chemin'),
    total: Math.round(num(b.total, 0, 1000, 'Le nombre de requêtes')), rps: num(b.rps, 1, req.params.mode === 'live' ? 20 : 50, 'Le débit'),
  }
  res.json(engineOf(req).startLoad(body))
})
app.post('/api/:mode/load/stop', guardWrite, (req, res) => { engineOf(req).stopLoad(); res.json({ message: 'Test arrêté.' }) })
app.post('/api/:mode/guard', guardWrite, (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') throw new UserError('Paramètre « enabled » invalide.')
  engineOf(req).setGuard(req.body.enabled, num(req.body.threshold, 0.1, 50, 'Le seuil'))
  res.json({ message: req.body.enabled ? 'Garde-fou activé.' : 'Garde-fou désactivé.' })
})
app.post('/api/:mode/simulate/:what', guardWrite, (req, res) => {
  if (req.params.mode !== 'demo') throw new UserError('Disponible uniquement en démonstration.')
  if (req.params.what === 'reset') { demo.reset(); res.json({ message: 'Démonstration réinitialisée.' }) }
  else if (req.params.what === 'kill-pod') res.json({ message: demo.killPod(String(req.body?.name)) })
  else if (req.params.what === 'background') { demo.setBackground(num(req.body?.rps, 0, 40, 'Le trafic de fond')); res.json({ message: 'Trafic de fond modifié.' }) }
  else throw new UserError('Simulation inconnue.')
})
app.use('/api', (_req, res) => { res.status(404).json({ error: 'Route inconnue.' }) })

const web = path.resolve(process.env.WEB_DIR ?? 'dist/web')
if (fs.existsSync(web)) {
  app.use('/assets', express.static(path.join(web, 'assets'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(web))
  app.get('/{*any}', (_req, res) => { res.sendFile('index.html', { root: web }) })
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof UserError) { res.status(400).json({ error: err.message }); return }
  if (err?.status >= 400 && err.status < 500) { res.status(err.status).json({ error: 'Requête invalide.' }); return }
  console.error(err)
  res.status(500).json({ error: 'Erreur interne du serveur.' })
})

const server = app.listen(PORT, HOST, () => {
  console.log(`Dashboard : http://${LOOPBACK ? 'localhost' : HOST}:${PORT}  |  contexte Kubernetes : ${live.client?.context ?? 'aucun'}  |  actions réelles : ${WRITABLE ? 'autorisées' : 'lecture seule'}`)
})
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé : le dashboard tourne peut-être déjà. Sinon, changez DASHBOARD_PORT.` : e)
  process.exit(1)
})
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => { server.closeAllConnections(); server.close(() => process.exit(0)) })
