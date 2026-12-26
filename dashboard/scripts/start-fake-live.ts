// Démarre le dashboard branché sur le faux cluster de test (http://localhost:4001).
import { startFakeCluster } from '../tests/fake-kube'
const c = await startFakeCluster()
process.env.KUBECONFIG = c.kubeconfig
delete process.env.KUBE_CONTEXT
process.env.DASHBOARD_PORT = '4001'
await import('../server/index')
