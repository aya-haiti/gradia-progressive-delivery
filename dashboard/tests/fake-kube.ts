// Fausse API Kubernetes pour tester le moteur « cluster réel » sans cluster.
// Charge les vrais manifestes du projet et reproduit les transitions d'Argo Rollouts utiles aux tests.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import * as yaml from 'js-yaml'

const HASH = 'rollouts-pod-template-hash'
const ROOT = path.resolve(import.meta.dirname, '../../kubernetes')
const docs = (f: string) => yaml.loadAll(fs.readFileSync(path.join(ROOT, f), 'utf8')) as any[]

export async function startFakeCluster() {
  const rollouts = [...docs('canary/rollout.yaml'), ...docs('blue-green/rollout.yaml')]
  const services = [...docs('canary/services.yaml'), ...docs('blue-green/services.yaml')]
  const vs = docs('canary/istio.yaml').find((d) => d.kind === 'VirtualService')
  const rs: any[] = [], pods: any[] = [], events: any[] = []
  const counters = new Map<string, { ok: number; err: number }>()
  const patches: { url: string; body: any }[] = []
  let rv = 1, uid = 0
  const now = () => new Date().toISOString()
  const hashOf = (t: any) => createHash('sha1').update(JSON.stringify(t.spec)).digest('hex').slice(0, 10)
  const svc = (n: string) => services.find((s) => s.metadata.name === n)
  const setWeights = (c: number) => { vs.spec.http[0].route[0].weight = 100 - c; vs.spec.http[0].route[1].weight = c }

  for (const r of rollouts) r.metadata = { ...r.metadata, uid: `ro-${++uid}`, resourceVersion: '1' }
  for (const s of services) { s.spec.type = 'ClusterIP'; s.spec.clusterIP = `10.0.0.${++uid}` }

  function scale(set: any, n: number) {
    const hash = set.metadata.labels[HASH], app = set.metadata.labels.app
    const mine = pods.filter((p) => p.metadata.labels[HASH] === hash && p.metadata.labels.app === app)
    for (let i = mine.length; i < n; i++) {
      const name = `${app}-${hash}-${++uid}`
      counters.set(name, { ok: 0, err: 0 })
      pods.push({
        metadata: { name, labels: { app, [HASH]: hash }, creationTimestamp: now() },
        spec: { nodeName: 'fake-node', containers: [...set.spec.template.spec.containers, { name: 'istio-proxy' }] },
        status: { phase: 'Running', podIP: '10.1.0.9', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: 'api', ready: true, restartCount: 0, state: { running: {} } }, { name: 'istio-proxy', ready: true, restartCount: 0, state: { running: {} } }] },
      })
    }
    for (const p of mine.slice(n)) pods.splice(pods.indexOf(p), 1)
    set.spec.replicas = n; set.status = { readyReplicas: n }
  }

  function reconcile(r: any) {
    const st = (r.status ??= {}), app = r.metadata.name, hash = hashOf(r.spec.template)
    const mine = () => rs.filter((x) => x.metadata.labels.app === app)
    let cur = mine().find((x) => x.metadata.labels[HASH] === hash)
    if (hash !== st.currentPodHash) {
      const revision = String(Math.max(0, ...mine().map((x) => +x.metadata.annotations['rollout.argoproj.io/revision'])) + 1)
      if (!cur) {
        const template = structuredClone(r.spec.template)
        template.metadata.labels[HASH] = hash
        rs.push((cur = { metadata: { name: `${app}-${hash}`, labels: { app, [HASH]: hash }, annotations: {}, ownerReferences: [{ kind: 'Rollout', name: app, uid: r.metadata.uid }] }, spec: { replicas: 0, template } }))
      }
      cur.metadata.annotations['rollout.argoproj.io/revision'] = revision
      Object.assign(st, { currentPodHash: hash, abort: false, promoteFull: false, pauseConditions: null, currentStepIndex: 0 })
      st.stableRS ??= hash
      events.push({ metadata: { uid: `ev-${++uid}`, creationTimestamp: now() }, type: 'Normal', reason: 'RolloutUpdated', message: `Rollout updated to revision ${revision}`, involvedObject: { kind: 'Rollout', name: app }, lastTimestamp: now() })
    }
    const stable = mine().find((x) => x.metadata.labels[HASH] === st.stableRS)
    const finish = () => { st.stableRS = hash; mine().forEach((x) => scale(x, x === cur ? 2 : 0)); st.phase = 'Healthy'; st.message = ''; st.pauseConditions = null; st.promoteFull = false }
    const pause = (reason: string) => { st.pauseConditions = [{ reason, startTime: now() }]; st.phase = 'Paused'; st.message = reason }
    scale(stable, 2)
    if (r.spec.strategy.canary) {
      const steps = r.spec.strategy.canary.steps
      if (st.stableRS === hash) { finish(); setWeights(0); st.currentStepIndex = steps.length }
      else if (st.abort) { setWeights(0); st.currentStepIndex = 0; st.phase = 'Degraded'; st.message = 'RolloutAborted: Rollout aborted update'; st.pauseConditions = null; scale(cur, 0) }
      else if (!st.pauseConditions?.length) {
        if (st.promoteFull) st.currentStepIndex = steps.length
        // Une pause levée fait avancer d'une étape.
        if (steps[st.currentStepIndex]?.pause) st.currentStepIndex++
        if (st.currentStepIndex >= steps.length) { finish(); setWeights(0) }
        else { setWeights(steps[st.currentStepIndex].setWeight); scale(cur, 1); st.currentStepIndex++; pause('CanaryPauseStep') }
      }
      svc('canary-stable').spec.selector[HASH] = st.stableRS
      svc('canary-canary').spec.selector[HASH] = hash
    } else {
      if (st.stableRS === hash) finish()
      else if (st.abort) { st.phase = 'Degraded'; st.message = 'RolloutAborted'; scale(cur, 0) }
      else { scale(cur, 2); if (st.promoteFull || (st.phase === 'Paused' && !st.pauseConditions?.length)) finish(); else pause('BlueGreenPause') }
      svc('bg-active').spec.selector[HASH] = st.stableRS
      svc('bg-preview').spec.selector[HASH] = st.abort ? st.stableRS : hash
      st.blueGreen = { activeSelector: st.stableRS, previewSelector: svc('bg-preview').spec.selector[HASH] }
    }
    r.metadata.resourceVersion = String(++rv)
  }
  rollouts.forEach(reconcile)

  const merge = (t: any, p: any) => { for (const [k, v] of Object.entries(p)) { if (v && typeof v === 'object' && !Array.isArray(v)) merge((t[k] ??= {}), v); else t[k] = v } }
  const jsonPatch = (t: any, ops: any[]) => {
    for (const op of ops) {
      const keys = op.path.slice(1).split('/').map((k: string) => k.replace(/~1/g, '/').replace(/~0/g, '~'))
      const last = keys.pop()!, o = keys.reduce((a: any, k: string) => a[k], t)
      if (op.op === 'test') { if (o[last] !== op.value) throw new Error('test failed') }
      else if (Array.isArray(o) && op.op === 'add') o.splice(last === '-' ? o.length : +last, 0, op.value)
      else o[last] = op.value
    }
  }
  const imageVersion = (p: any) => p.spec.containers[0].image.includes(':v2') ? 'v2' : 'v1'
  const serve = (service: string, p: string) => {
    const sel = svc(service).spec.selector
    const c = pods.filter((x) => Object.entries(sel).every(([k, v]) => x.metadata.labels[k] === v))
    const pod = c[Math.floor(Math.random() * c.length)]
    if (!pod) return { status: 503, body: 'no healthy upstream' }
    const n = counters.get(pod.metadata.name)!
    const fail = p === '/demo' && Math.random() * 100 < +pod.spec.containers[0].env[0].value
    if (fail) n.err++; else n.ok++
    return fail ? { status: 500, body: '{"detail":"Erreur simulée"}' } : { status: 200, body: JSON.stringify({ application: 'Progressive Delivery Demo API', version: imageVersion(pod) }) }
  }
  const metrics = (pod: any) => {
    const n = counters.get(pod.metadata.name)!, v = imageVersion(pod), t = n.ok + n.err
    return `# TYPE http_requests_total counter
http_requests_total{app_version="${v}",method="GET",endpoint="/demo",http_status="200"} ${n.ok}
http_requests_total{app_version="${v}",method="GET",endpoint="/demo",http_status="500"} ${n.err}
http_request_duration_seconds_bucket{app_version="${v}",endpoint="/demo",le="0.05",method="GET"} ${Math.floor(t * 0.9)}
http_request_duration_seconds_bucket{app_version="${v}",endpoint="/demo",le="0.1",method="GET"} ${t}
http_request_duration_seconds_bucket{app_version="${v}",endpoint="/demo",le="+Inf",method="GET"} ${t}\n`
  }

  const gw = http.createServer((q, s) => {
    const canary = Math.random() * 100 < vs.spec.http[0].route[1].weight
    const r = serve(canary ? 'canary-canary' : 'canary-stable', q.url!)
    s.writeHead(r.status).end(r.body)
  })
  const api = http.createServer((q, s) => {
    const url = new URL(q.url!, 'http://x'), p = url.pathname
    const json = (o: any, code = 200) => { s.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o)) }
    let m: RegExpMatchArray | null
    if (q.headers.authorization !== 'Bearer fake') return json({ message: 'Unauthorized' }, 401)
    if (q.method === 'PATCH') {
      let b = ''
      q.on('data', (c) => (b += c)).on('end', () => {
        m = p.match(/rollouts\/([\w-]+)(\/status)?$/)!
        const r = rollouts.find((x) => x.metadata.name === m![1]), body = JSON.parse(b)
        patches.push({ url: p, body })
        try {
          if (q.headers['content-type']!.includes('json-patch')) jsonPatch(r, body)
          else merge(r, m[2] ? { status: body.status } : body)
        } catch (e: any) { return json({ message: e.message }, 422) }
        if (r.status.currentPodHash !== hashOf(r.spec.template)) r.status.phase = 'Progressing'
        reconcile(r); json(r)
      })
      return
    }
    if (/services\/istio-ingressgateway$/.test(p)) return json({ status: { loadBalancer: { ingress: [{ ip: `127.0.0.1:${(gw.address() as any).port}` }] } } })
    if ((m = p.match(/rollouts\/([\w-]+)$/))) return json(rollouts.find((r) => r.metadata.name === m![1]))
    if (p.endsWith('/analysisruns')) return json({ items: [] })
    if (p.endsWith('/rollouts')) return json({ items: rollouts })
    if (p.endsWith('/replicasets')) return json({ items: rs })
    if (p.includes('metrics.k8s.io')) return json({ items: pods.map((x) => ({ metadata: { name: x.metadata.name }, containers: [{ name: 'api', usage: { cpu: '7123456n', memory: '98304Ki' } }] })) })
    if ((m = p.match(/pods\/([\w-]+):8000\/proxy\/metrics$/))) return void s.end(metrics(pods.find((x) => x.metadata.name === m![1])))
    if ((m = p.match(/pods\/([\w-]+)\/log$/))) return void s.end(`${now()} INFO:     127.0.0.1:1 - "GET /demo HTTP/1.1" 200 OK\n`)
    if ((m = p.match(/services\/([\w-]+):80\/proxy(\/\w+)$/))) { const r = serve(m[1], m[2]); return void s.writeHead(r.status).end(r.body) }
    if (p.endsWith('/pods')) return json({ items: pods })
    if (p.endsWith('/services')) return json({ items: services })
    if (p.endsWith('/events')) return json({ items: events })
    if (p.endsWith('/virtualservices/api-vs')) return json(vs)
    json({ message: `not found ${p}` }, 404)
  })
  await Promise.all([gw, api].map((x) => new Promise<void>((r) => x.listen(0, '127.0.0.1', r))))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-kube-'))
  const kubeconfig = path.join(dir, 'config')
  fs.writeFileSync(kubeconfig, yaml.dump({
    'current-context': 'faux-cluster-de-test', contexts: [{ name: 'faux-cluster-de-test', context: { cluster: 'c', user: 'u' } }],
    clusters: [{ name: 'c', cluster: { server: `http://127.0.0.1:${(api.address() as any).port}` } }], users: [{ name: 'u', user: { token: 'fake' } }],
  }))
  return { kubeconfig, patches, vs, stop: () => { for (const x of [gw, api]) { x.closeAllConnections(); x.close() } fs.rmSync(dir, { recursive: true, force: true }) } }
}
