import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { LiveEngine } from '../server/live'
import { startFakeCluster } from './fake-kube'
import { until } from './helpers'

let cluster: Awaited<ReturnType<typeof startFakeCluster>>
let live: LiveEngine
let mod: typeof import('../server/live')
const canary = () => live.snapshot().rollouts['api-canary']!
const bg = () => live.snapshot().rollouts['api-bluegreen']!

before(async () => {
  cluster = await startFakeCluster()
  process.env.KUBECONFIG = cluster.kubeconfig
  delete process.env.KUBE_CONTEXT
  mod = await import('../server/live')
  live = new mod.LiveEngine()
  live.on('push', () => {})
  await until(() => live.snapshot().connected, 'connexion')
})
after(() => { live.removeAllListeners(); cluster.stop() })

test('lit les ressources du projet', () => {
  const s = live.snapshot()
  assert.equal(canary().phase, 'Healthy')
  assert.equal(canary().stable?.version, 'v1')
  assert.deepEqual(canary().steps.filter((x) => 'setWeight' in x).map((x: any) => x.setWeight), [5, 20, 50])
  assert.equal(s.pods.length, 4)
  assert.equal(s.pods[0].containersReady, '2/2')
  assert.equal(s.pods[0].memoryMi, 96)
  assert.equal(s.services.find((x) => x.name === 'canary-stable')?.weight, 100)
  assert.equal(s.services.find((x) => x.name === 'bg-active')?.version, 'v1')
})

test('Canary avec erreurs : palier, trafic, garde-fou, restauration', async () => {
  await live.act({ action: 'launch', rollout: 'api-canary', version: 'v2', failureRate: 20, latencyMs: 0 })
  await until(() => canary().candidateWeight === 5, 'palier 5')
  await live.act({ action: 'promote', rollout: 'api-canary' })
  await until(() => canary().candidateWeight === 20, 'palier 20')
  await live.act({ action: 'set-weight', rollout: 'api-canary', weight: 50 })
  await until(() => canary().candidateWeight === 50, 'palier 50')
  await assert.rejects(live.act({ action: 'set-weight', rollout: 'api-canary', weight: 20 }), /avance uniquement/)
  live.setGuard(true, 1)
  const job = live.startLoad({ target: 'canary', path: '/demo', total: 200, rps: 100 })
  await until(() => !job.running, 'fin du test')
  assert.equal(job.done, 200)
  assert.ok(job.errors > 5, `erreurs : ${job.errors}`)
  await until(() => canary().aborted, 'rollback automatique')
  assert.equal(canary().candidateWeight, 0)
  assert.ok(live.init().events.some((e) => e.source === 'garde-fou'))
  assert.ok(live.init().metrics.some((m) => (m.canary.v2.errorRate ?? 0) > 0))
  await live.act({ action: 'restore', rollout: 'api-canary' })
  await until(() => canary().phase === 'Healthy' && !canary().candidate, 'restauration')
  assert.equal(canary().stable?.version, 'v1')
})

test('Blue/Green : preview, bascule, retour', async () => {
  await live.act({ action: 'launch', rollout: 'api-bluegreen', version: 'v2', failureRate: 0, latencyMs: 0 })
  await until(() => bg().phase === 'Paused', 'preview')
  const versions = async (target: 'bg-active' | 'bg-preview') => {
    const j = live.startLoad({ target, path: '/version', total: 5, rps: 50 })
    await until(() => !j.running, target)
    return j.byVersion
  }
  assert.equal((await versions('bg-active')).v1.count, 5)
  assert.equal((await versions('bg-preview')).v2.count, 5)
  await live.act({ action: 'promote', rollout: 'api-bluegreen' })
  await until(() => bg().stable?.version === 'v2', 'bascule')
  await live.act({ action: 'undo', rollout: 'api-bluegreen' })
  await until(() => bg().candidate?.version === 'v1', 'undo')
})

test('refuse une promotion sans déploiement en cours', async () => {
  await assert.rejects(live.act({ action: 'promote', rollout: 'api-canary' }), /Aucun déploiement/)
})

test('histogramQuantile interpole comme Prometheus', () => {
  assert.equal(mod.histogramQuantile(0.5, new Map([[0.1, 50], [0.2, 100], [Infinity, 100]])), 100)
  assert.equal(mod.histogramQuantile(0.75, new Map([[0.1, 50], [0.2, 100], [Infinity, 100]])), 150)
  assert.equal(mod.histogramQuantile(0.5, new Map()), null)
})

test('affiche les étapes et mesures d’analyse du cluster AKS', () => {
  const hash = 'rollouts-pod-template-hash', own = [{ kind: 'Rollout', name: 'api-canary' }]
  const rs = (h: string, v: string) => ({ metadata: { labels: { [hash]: h }, annotations: {}, ownerReferences: own }, spec: { replicas: 1, template: { spec: { containers: [{ name: 'api', image: `x:${v}-abc`, env: [{ name: 'LATENCY_MS', value: '500' }] }] } } } })
  const v = mod.buildView({
    rollouts: [{ metadata: { name: 'api-canary' }, spec: { strategy: { canary: { steps: [{ setWeight: 5 }, { pause: { duration: '1m' } }, { setWeight: 20 }, { analysis: { templates: [{ templateName: 'api-canary-slo' }] } }] } } }, status: { stableRS: 'a', currentPodHash: 'b', currentStepIndex: 3 } }],
    replicaSets: [rs('a', 'v1'), rs('b', 'v2')], pods: [], services: [], virtualService: null, podMetrics: [],
    analysisRuns: [{ metadata: { name: 'run', creationTimestamp: '2026-12-05T19:00:00Z', labels: { [hash]: 'b' }, ownerReferences: own }, spec: { metrics: [{ name: 'p95-latency', count: 3, successCondition: 'result[0] < 0.3' }] }, status: { phase: 'Failed', metricResults: [{ name: 'p95-latency', phase: 'Failed', count: 1, measurements: [{ value: '[0.95]' }] }] } }],
  }).rollouts['api-canary']!
  assert.equal(v.analyzing, true)
  assert.equal(v.candidate?.latencyMs, 500)
  assert.deepEqual(v.steps[1], { pause: true, duration: '1m' })
  assert.deepEqual(v.analysis?.metrics[0], { name: 'p95-latency', phase: 'Failed', value: 0.95, done: 1, total: 3, condition: 'result[0] < 0.3' })
})

test('garde la dernière adresse du cluster quand le DNS échoue', async () => {
  const { resilientLookup } = await import('../server/kube')
  let up = true
  const fail = async () => { throw Object.assign(new Error('introuvable'), { code: 'ENOTFOUND' }) }
  const lookup = resilientLookup(async () => (up ? [{ address: '10.0.0.1', family: 4 }] : fail()), fail)
  const ask = (h: string) => new Promise((ok, ko) => lookup(h, { all: false }, (e, a) => (e ? ko(e) : ok(a))))
  assert.equal(await ask('aks'), '10.0.0.1')
  up = false
  assert.equal(await ask('aks'), '10.0.0.1')
  await assert.rejects(ask('autre'), { code: 'ENOTFOUND' })
})
