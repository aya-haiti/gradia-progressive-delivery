// Scénarios guidés : reproduisent les expériences documentées dans le README du projet.
import { create } from 'zustand'
import { post, run, startLoad, useStore } from './store'

type S = ReturnType<typeof useStore.getState>
export interface ScenarioStep { title: string; say: string; run: () => Promise<boolean>; done: (s: S) => boolean }
const canary = (s: S) => s.snapshot?.rollouts['api-canary']
const weight = (s: S) => canary(s)?.candidateWeight ?? 0
// « Au moins » : sur le cluster réel, une pause minutée ou une analyse peut faire avancer le Rollout seul.
const at = (w: number) => (s: S) => weight(s) >= w && !!(canary(s)?.paused || canary(s)?.analyzing)
const loadDone = (s: S) => !!s.load && !s.load.running && s.load.done >= 200
const demo = () => useStore.getState().mode === 'demo'

const prepare: ScenarioStep = {
  title: 'Partir d’un état sain', say: 'V1 est stable et reçoit 100 % du trafic.',
  run: async () => {
    if (demo()) return !!(await post('simulate/reset', {}, true))
    const r = canary(useStore.getState())
    if (r?.stable?.version === 'v1') return r.candidate ? run({ action: 'restore', rollout: 'api-canary' }) : true
    // V2 est stable : on redéploie V1 sans passer par les paliers.
    if (!(await run({ action: 'launch', rollout: 'api-canary', version: 'v1', failureRate: 0, latencyMs: 0 }))) return false
    for (let i = 0; i < 60 && !canary(useStore.getState())?.candidate; i++) await new Promise((x) => setTimeout(x, 500))
    return run({ action: 'promote-full', rollout: 'api-canary' })
  },
  done: (s) => canary(s)?.phase === 'Healthy' && canary(s)?.stable?.version === 'v1',
}
const launch = (failureRate: number): ScenarioStep => ({
  title: failureRate ? 'Lancer une V2 défaillante' : 'Lancer V2 en canary',
  say: failureRate ? 'FAILURE_RATE=20 : une requête sur cinq échoue, mais 5 % des utilisateurs seulement sont exposés.' : 'Argo crée un pod V2 et règle Istio sur 95 / 5.',
  run: () => run({ action: 'launch', rollout: 'api-canary', version: 'v2', failureRate, latencyMs: 0 }, true), done: at(5),
})
const goTo = (w: 20 | 50, title: string, say: string): ScenarioStep => ({
  title, say, done: at(w), run: async () => weight(useStore.getState()) >= w || run({ action: 'set-weight', rollout: 'api-canary', weight: w }, true),
})
const measure = (title: string, say: string): ScenarioStep => ({
  title, say, run: async () => !!(await startLoad({ target: 'canary', path: '/demo', total: 200, rps: demo() ? 40 : 20 })), done: loadDone,
})

export const SCENARIOS = {
  incident: {
    title: 'Incident et rollback', summary: 'Une V2 défectueuse est détectée à 20 % du trafic, puis retirée.',
    steps: [
      prepare, launch(20), goTo(20, 'Passer à 20 % du trafic', 'On augmente l’exposition pour mesurer.'),
      measure('Mesurer : 200 requêtes', 'Le taux d’erreur global dépasse le SLO de 1 %.'),
      { title: 'Interrompre le déploiement', say: 'Istio renvoie immédiatement 100 % du trafic vers V1.', run: async () => !!canary(useStore.getState())?.aborted || run({ action: 'abort', rollout: 'api-canary' }, true), done: (s: S) => !!canary(s)?.aborted && canary(s)?.candidateWeight === 0 },
      measure('Vérifier : 200 requêtes', 'Plus aucune erreur : les utilisateurs sont protégés.'),
      { title: 'Restaurer V1', say: 'Le Rollout redevient stable.', run: () => run({ action: 'restore', rollout: 'api-canary' }, true), done: (s: S) => canary(s)?.phase === 'Healthy' && canary(s)?.stable?.version === 'v1' },
    ] as ScenarioStep[],
  },
  livraison: {
    title: 'Livraison réussie', summary: 'V2 saine passe par tous les paliers jusqu’à remplacer V1.',
    steps: [
      prepare, launch(0), measure('Mesurer à 5 %', 'V2 reçoit environ 10 requêtes sur 200, sans erreur.'),
      goTo(20, 'Passer à 20 %', 'La confiance augmente, l’exposition aussi.'), goTo(50, 'Passer à 50 %', 'Trafic partagé à parts égales.'),
      { title: 'Passer à 100 %', say: 'V2 devient la version stable ; V1 est arrêtée.', run: () => run({ action: 'promote-full', rollout: 'api-canary' }, true), done: (s: S) => canary(s)?.phase === 'Healthy' && canary(s)?.stable?.version === 'v2' },
    ] as ScenarioStep[],
  },
}
export type ScenarioId = keyof typeof SCENARIOS

interface Play { id: ScenarioId; index: number; status: 'idle' | 'working' | 'ready' | 'done' | 'error'; auto: boolean }
export const usePlay = create<Play>(() => ({ id: 'incident', index: 0, status: 'idle', auto: false }))

let ticket = 0
export const stopScenario = () => { ticket++; usePlay.setState({ status: 'idle', index: 0, auto: false }) }
export const selectScenario = (id: ScenarioId) => { stopScenario(); usePlay.setState({ id }) }

export async function playStep() {
  const mine = ++ticket
  const { id, index } = usePlay.getState()
  const steps = SCENARIOS[id].steps, step = steps[index]
  const mode = useStore.getState().mode
  const alive = () => mine === ticket && useStore.getState().mode === mode
  usePlay.setState({ status: 'working' })
  if (!(await step.run())) { if (alive()) usePlay.setState({ status: 'error', auto: false }); return }
  await new Promise((r) => setTimeout(r, 700)) // laisse arriver l'état mis à jour
  const deadline = Date.now() + (mode === 'demo' ? 40_000 : 180_000)
  while (alive() && !step.done(useStore.getState())) {
    if (Date.now() > deadline) { usePlay.setState({ status: 'error', auto: false }); return }
    await new Promise((r) => setTimeout(r, 250))
  }
  if (!alive()) { if (mine === ticket) stopScenario(); return }
  if (index + 1 >= steps.length) { usePlay.setState({ index: index + 1, status: 'done', auto: false }); return }
  usePlay.setState({ index: index + 1, status: 'ready' })
  if (usePlay.getState().auto) {
    await new Promise((r) => setTimeout(r, 1800))
    if (alive() && usePlay.getState().auto) playStep()
  }
}
