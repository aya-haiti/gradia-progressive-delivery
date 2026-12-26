// Version « navigateur » : le moteur de démonstration tourne dans la page, sans serveur ni cluster.
import type { ActionBody, AppConfig, LoadBody } from '@shared/types'
import { DemoEngine } from '../../../server/demo'
import { IMAGES, SLO_ERROR_PCT, UserError } from '../../../server/engine'

const engine = new DemoEngine()
const copy = <T,>(d: T): T => structuredClone(d) // l'interface ne doit pas partager les objets du moteur

export const localConfig: AppConfig = { live: { context: null, inCluster: false, writable: false, tokenRequired: false }, slo: { errorRatePct: SLO_ERROR_PCT }, images: IMAGES }

export function subscribe(send: (event: string, data: unknown) => void) {
  const push = (event: string, data: unknown) => send(event, copy(data))
  push('init', engine.init())
  engine.on('push', push)
  return () => { engine.off('push', push) }
}

export async function handle(path: string, body: any): Promise<unknown> {
  switch (path) {
    case 'actions': return { message: await engine.act(body as ActionBody) }
    case 'load/start': return copy(engine.startLoad(body as LoadBody))
    case 'load/stop': engine.stopLoad(); return { message: 'Test arrêté.' }
    case 'guard': engine.setGuard(body.enabled, body.threshold); return { message: body.enabled ? 'Garde-fou activé.' : 'Garde-fou désactivé.' }
    case 'simulate/reset': engine.reset(); return { message: 'Démonstration réinitialisée.' }
    case 'simulate/kill-pod': return { message: engine.killPod(String(body.name)) }
    case 'simulate/background': engine.setBackground(body.rps); return { message: 'Trafic de fond modifié.' }
    default: throw new UserError('Action inconnue.')
  }
}
