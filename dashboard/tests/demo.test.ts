import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { DemoEngine } from '../server/demo'
import { until } from './helpers'

describe('moteur de démonstration', { concurrency: true }, () => {
test('Canary : 5 → 20 → 50 → 100 %, puis v2 stable', async () => {
  const d = new DemoEngine(), c = () => d.snapshot().rollouts['api-canary']!
  await d.act({ action: 'launch', rollout: 'api-canary', version: 'v2', failureRate: 0, latencyMs: 0 })
  for (const w of [5, 20, 50]) {
    await until(() => c().paused && c().candidateWeight === w, `palier ${w}`)
    await d.act({ action: 'promote', rollout: 'api-canary' })
  }
  await until(() => c().phase === 'Healthy' && c().stable?.version === 'v2', 'v2 stable', 20_000)
  d.reset()
  assert.equal(c().stable?.version, 'v1')
})

test('Panne : garde-fou, abort, restauration', async () => {
  const d = new DemoEngine(), c = () => d.snapshot().rollouts['api-canary']!
  d.setGuard(true, 1)
  await d.act({ action: 'launch', rollout: 'api-canary', version: 'v2', failureRate: 60, latencyMs: 0 })
  await until(() => c().paused, 'pause')
  await d.act({ action: 'set-weight', rollout: 'api-canary', weight: 50 })
  d.startLoad({ target: 'canary', path: '/demo', total: 100, rps: 50 })
  await until(() => c().aborted, 'abort automatique')
  assert.equal(c().phase, 'Degraded')
  await d.act({ action: 'restore', rollout: 'api-canary' })
  assert.equal(c().phase, 'Healthy')
})

test('Blue/Green et recréation d’un pod', async () => {
  const d = new DemoEngine(), b = () => d.snapshot().rollouts['api-bluegreen']!
  await d.act({ action: 'launch', rollout: 'api-bluegreen', version: 'v2', failureRate: 0, latencyMs: 0 })
  await until(() => b().phase === 'Paused', 'preview')
  assert.equal(b().stable?.version, 'v1')
  await d.act({ action: 'promote', rollout: 'api-bluegreen' })
  assert.equal(b().stable?.version, 'v2')
  const pod = d.snapshot().pods.find((p) => p.rollout === 'api-canary')!
  d.killPod(pod.name)
  await until(() => !d.snapshot().pods.some((p) => p.name === pod.name) && d.snapshot().pods.filter((p) => p.rollout === 'api-canary' && p.ready).length === 2, 'pod recréé')
})
})
