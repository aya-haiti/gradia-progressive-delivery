// Client REST Kubernetes minimal : kubeconfig (certificat ou jeton) ou ServiceAccount dans le cluster.
import dns from 'node:dns'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import * as yaml from 'js-yaml'

const SA = '/var/run/secrets/kubernetes.io/serviceaccount'

export class KubeError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message) }
}

export interface RawResponse { status: number; body: string }

interface Auth { server: string; ca?: Buffer; cert?: Buffer; key?: Buffer; token?: () => string; insecure?: boolean }

type Addresses = dns.LookupAddress[]
/**
 * Résolution DNS tolérante : après un « az aks start », Windows garde parfois en cache un « introuvable ».
 * On interroge alors directement le serveur DNS, puis on reprend la dernière adresse connue. Le certificat reste vérifié.
 */
export function resilientLookup(
  system = async (h: string): Promise<Addresses> => dns.promises.lookup(h, { all: true }),
  direct = async (h: string): Promise<Addresses> => (await dns.promises.resolve4(h)).map((address) => ({ address, family: 4 })),
) {
  const known = new Map<string, Addresses>()
  return (host: string, options: dns.LookupOptions, cb: (e: NodeJS.ErrnoException | null, address: any, family?: number) => void) => {
    system(host).catch((e) => direct(host).catch(() => known.get(host) ?? Promise.reject(e))).then((list) => {
      known.set(host, list)
      if (options.all) cb(null, list)
      else cb(null, list[0].address, list[0].family)
    }, (e) => cb(e, options.all ? [] : ''))
  }
}

export class KubeClient {
  readonly context: string
  readonly inCluster: boolean
  private auth: Auth
  private agent: http.Agent | https.Agent

  private constructor(context: string, inCluster: boolean, auth: Auth) {
    this.context = context
    this.inCluster = inCluster
    this.auth = auth
    this.agent = auth.server.startsWith('https:')
      ? new https.Agent({ keepAlive: true, maxSockets: 24, lookup: resilientLookup(), ca: auth.ca, cert: auth.cert, key: auth.key, rejectUnauthorized: !auth.insecure })
      : new http.Agent({ keepAlive: true, maxSockets: 24 })
  }

  /** Lève une erreur explicite si aucune configuration n'est utilisable. */
  static load(): KubeClient {
    if (process.env.KUBERNETES_SERVICE_HOST && fs.existsSync(`${SA}/token`)) {
      const host = process.env.KUBERNETES_SERVICE_HOST
      return new KubeClient('in-cluster', true, {
        server: `https://${host.includes(':') ? `[${host}]` : host}:${process.env.KUBERNETES_SERVICE_PORT ?? 443}`,
        ca: fs.readFileSync(`${SA}/ca.crt`),
        token: () => fs.readFileSync(`${SA}/token`, 'utf8').trim(), // relu : le jeton est renouvelé
      })
    }
    const file = process.env.KUBECONFIG?.split(path.delimiter)[0] || path.join(os.homedir(), '.kube', 'config')
    if (!fs.existsSync(file)) throw new Error(`Aucun kubeconfig trouvé (${file}).`)
    const cfg = yaml.load(fs.readFileSync(file, 'utf8')) as any
    const name = process.env.KUBE_CONTEXT || cfg['current-context']
    const ctx = cfg.contexts?.find((c: any) => c.name === name)?.context
    if (!ctx) throw new Error(`Contexte Kubernetes « ${name} » introuvable dans le kubeconfig.`)
    const cluster = cfg.clusters?.find((c: any) => c.name === ctx.cluster)?.cluster
    if (!cluster) throw new Error(`Cluster « ${ctx.cluster} » introuvable dans le kubeconfig.`)
    const user = cfg.users?.find((u: any) => u.name === ctx.user)?.user ?? {}
    if (user.exec || user['auth-provider']) {
      throw new Error("Ce contexte utilise une authentification externe (exec). Régénérez l'accès avec : az aks get-credentials")
    }
    const pem = (o: any, k: string): Buffer | undefined => {
      if (o[`${k}-data`]) return Buffer.from(o[`${k}-data`], 'base64')
      if (o[k]) return fs.readFileSync(path.resolve(path.dirname(file), o[k]))
    }
    return new KubeClient(name, false, {
      server: cluster.server,
      ca: pem(cluster, 'certificate-authority'),
      insecure: cluster['insecure-skip-tls-verify'] === true,
      cert: pem(user, 'client-certificate'),
      key: pem(user, 'client-key'),
      token: user.token ? () => user.token : undefined,
    })
  }

  raw(method: string, urlPath: string, body?: unknown, contentType = 'application/json', timeout = 8000): Promise<RawResponse> {
    const url = new URL(this.auth.server.replace(/\/$/, '') + urlPath)
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const headers: http.OutgoingHttpHeaders = { accept: 'application/json, */*' }
    if (this.auth.token) headers.authorization = `Bearer ${this.auth.token()}`
    if (payload) { headers['content-type'] = contentType; headers['content-length'] = Buffer.byteLength(payload) }
    return new Promise((resolve, reject) => {
      const lib = url.protocol === 'https:' ? https : http
      const req = lib.request(url, { method, headers, agent: this.agent as any }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c) => chunks.push(c))
        res.on('error', reject)
        res.on('end', () => { clearTimeout(timer); resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }) })
      })
      const timer = setTimeout(() => req.destroy(Object.assign(new Error('Délai dépassé'), { code: 'ETIMEDOUT' })), timeout)
      req.on('error', (e) => { clearTimeout(timer); reject(e) })
      req.end(payload)
    })
  }

  async json<T = any>(method: string, urlPath: string, body?: unknown, contentType?: string): Promise<T> {
    const r = await this.raw(method, urlPath, body, contentType)
    if (r.status >= 300) {
      let msg = r.body.slice(0, 300)
      try { msg = JSON.parse(r.body).message ?? msg } catch { /* corps non JSON */ }
      throw new KubeError(msg || `HTTP ${r.status}`, r.status)
    }
    return JSON.parse(r.body) as T
  }

  get<T = any>(p: string) { return this.json<T>('GET', p) }
}
