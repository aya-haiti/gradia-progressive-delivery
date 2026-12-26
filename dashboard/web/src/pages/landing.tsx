import { ArrowRight, Code2, FlaskConical } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

const REPO = 'https://github.com/aya-haiti/gradia-progressive-delivery'
const STEPS = [5, 20, 50, 100] as const

/** 20 hexagones, un par tranche de 5 % du trafic. */
function Traffic({ share, broken }: { share: number; broken: boolean }) {
  const on = share / 5, r = 26, w = r * Math.sqrt(3)
  return (
    <svg viewBox="0 0 262 196" role="img" aria-label={`${share} % du trafic va vers la nouvelle version`} className="w-full">
      {Array.from({ length: 20 }, (_, k) => {
        const row = 3 - Math.floor(k / 5), col = k % 5
        const cx = 24 + col * (w + 3) + (row % 2 ? (w + 3) / 2 : 0), cy = 30 + row * 45
        const pts = Array.from({ length: 6 }, (_, i) => { const a = ((60 * i - 30) * Math.PI) / 180; return `${(cx + (r - 3) * Math.cos(a)).toFixed(1)},${(cy + (r - 3) * Math.sin(a)).toFixed(1)}` }).join(' ')
        return <polygon key={k} points={pts} className="transition-[fill] duration-500" style={{ fill: k < on ? (broken ? '#DC2626' : share > 20 ? '#2563EB' : '#22D3EE') : '#A7E3CC', transitionDelay: `${(k % 5) * 40}ms` }} />
      })}
    </svg>
  )
}

function Hero() {
  const [share, setShare] = useState<number>(20), [state, setState] = useState<'ok' | 'broken' | 'back'>('ok')
  const go = (s: number) => { setShare(s); setState('ok') }
  const text = state === 'broken' ? `V2 a une anomalie : seulement ${share} % du trafic est exposé.`
    : state === 'back' ? 'Interruption : V1 reprend 100 % du trafic.'
      : share === 100 ? 'V2 est validée. Elle devient la version stable.' : `V2 reçoit ${share} % du trafic. V1 sert tout le reste.`
  return (
    <div className="rounded-3xl bg-white p-6 shadow-card ring-1 ring-line sm:p-8">
      <Traffic share={share} broken={state === 'broken'} />
      <p aria-live="polite" className="mt-5 min-h-12 text-[15px] font-semibold">{text}</p>
      <div className="mt-3 grid grid-cols-4 gap-2" role="group" aria-label="Part du trafic envoyée à V2">
        {STEPS.map((s) => <button key={s} type="button" aria-pressed={share === s && state !== 'back'} onClick={() => go(s)} className={cn('h-11 rounded-xl text-sm font-bold ring-1 transition-colors', share === s && state !== 'back' ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white ring-line hover:bg-slate-50')}>{s}&nbsp;%</button>)}
      </div>
      <button type="button" disabled={state === 'back'} onClick={() => { if (state === 'broken') { setShare(0); setState('back') } else setState('broken') }} className={cn('mt-2 h-11 w-full rounded-xl text-sm font-bold ring-1 transition-colors disabled:opacity-50', state === 'broken' ? 'bg-[#0A1730] text-white ring-[#0A1730]' : 'text-red-700 ring-red-200 hover:bg-red-50')}>
        {state === 'broken' ? 'Interrompre et revenir à V1' : 'Provoquer une panne sur V2'}
      </button>
    </div>
  )
}

const H2 = ({ children }: { children: ReactNode }) => <h2 className="font-display text-[28px] leading-tight sm:text-4xl">{children}</h2>
const Section = ({ id, title, lead, children }: { id: string; title: string; lead?: string; children: ReactNode }) => (
  <section id={id} className="mx-auto max-w-6xl scroll-mt-20 px-5 py-14 sm:px-8 sm:py-20"><H2>{title}</H2>{lead && <p className="mt-4 max-w-2xl text-[17px] text-muted">{lead}</p>}<div className="mt-9">{children}</div></section>
)

const HOW = [
  ['Canary', 'V2 reçoit 5, 20, 50 puis 100 % du trafic. Argo Rollouts change les poids, Istio répartit les requêtes.'],
  ['Blue/Green', 'V2 démarre à côté de V1 et se teste à part. La bascule est immédiate, et le retour aussi.'],
  ['Analyse automatique', 'Prometheus mesure V2 à 20 et 50 %. Au-delà de 1 % d’erreurs ou de 300 ms de latence p95, le déploiement s’arrête.'],
] as const

const RESULTS = [
  ['Blue/Green, bascule vers V2', '20 réponses sur 20 viennent de V2', 'ok'],
  ['Blue/Green, retour vers V1', '20 réponses sur 20 viennent de V1', 'ok'],
  ['Canary sain, quatre paliers', '0 erreur sur 400 requêtes', 'ok'],
  ['V2 défectueuse à 20 % du trafic', '9 erreurs sur 200 requêtes (4,5 %)', 'bad'],
  ['Après l’interruption', '0 erreur sur 200 requêtes', 'ok'],
] as const

const TEAM = [
  ['Aya Haiti', 'Cluster AKS, Argo Rollouts, Istio, stratégies Canary et Blue/Green, essais de panne, dashboard'],
  ['Salma N.', 'API FastAPI, images Docker, intégration continue'],
  ['Hasnae E.', 'Prometheus et analyse automatique des métriques'],
] as const

export default function Landing() {
  return (
    <div className="bg-white text-[#0A1730]">
      <header className="sticky top-0 z-20 border-b bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
          <a href="/" className="mr-auto flex items-center gap-2.5"><img src="/favicon.svg" alt="" className="size-7" /><span className="font-display text-lg">Gradia</span></a>
          <nav aria-label="Sections" className="hidden gap-6 text-sm font-semibold text-muted md:flex"><a className="hover:text-ink" href="#principe">Principe</a><a className="hover:text-ink" href="#essais">Essais</a><a className="hover:text-ink" href="#architecture">Architecture</a><a className="hover:text-ink" href="#equipe">Équipe</a></nav>
          <a href={REPO} className="flex items-center gap-2 text-sm font-semibold hover:text-royal"><Code2 className="size-4" />Code</a>
        </div>
      </header>

      <main>
        <div className="bg-canvas">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-12 sm:px-8 sm:py-20 lg:grid-cols-[1fr_380px] lg:gap-16">
            <div>
              <h1 className="font-display text-[40px] leading-[1.08] sm:text-6xl">L’innovation avance. <span className="text-royal">La confiance demeure.</span></h1>
              <p className="mt-6 max-w-xl text-lg text-muted">Gradia met une nouvelle version en ligne sur une petite partie du trafic, la mesure, puis avance ou revient en arrière. Projet Kubernetes testé sur un vrai cluster Azure AKS.</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href="/demo" className="flex h-12 items-center gap-2 rounded-xl bg-blue-600 px-6 font-bold text-white hover:bg-blue-700">Essayer la démo<ArrowRight className="size-4" /></a>
                <a href={REPO} className="flex h-12 items-center gap-2 rounded-xl bg-white px-6 font-bold ring-1 ring-line hover:bg-slate-50"><Code2 className="size-4" />Voir le code</a>
              </div>
              <p className="mt-4 flex items-center gap-2 text-sm text-muted"><FlaskConical className="size-4 shrink-0" />La démo est une simulation dans votre navigateur.</p>
            </div>
            <Hero />
          </div>
        </div>

        <Section id="principe" title="Limiter l’effet d’une mauvaise version" lead="Quand une version défectueuse part d’un coup, tout le monde la subit. Gradia réduit le nombre de personnes exposées et garde toujours une version stable prête.">
          <dl className="grid gap-x-10 gap-y-8 md:grid-cols-3">{HOW.map(([t, d]) => <div key={t} className="border-t-2 border-[#0A1730] pt-4"><dt className="text-lg font-bold">{t}</dt><dd className="mt-2 text-[15px] text-muted">{d}</dd></div>)}</dl>
        </Section>

        <div className="bg-canvas">
          <Section id="essais" title="Essais sur le cluster réel" lead="La vidéo montre le dashboard relié au cluster AKS. Les mesures du tableau viennent de cet enregistrement.">
            <video controls preload="none" poster="/demo.jpg" className="aspect-video w-full rounded-2xl bg-slate-200 ring-1 ring-line" aria-label="Démonstration de trois minutes sur le cluster AKS, sans son"><source src="/demo.mp4" type="video/mp4" /></video>
            <p className="mt-3 text-sm text-muted">3 minutes, sans son. Les attentes sont accélérées et l’analyse Prometheus est passée manuellement, car elle dure plus de 5 minutes.</p>
            <table className="mt-9 w-full text-left text-[15px]"><caption className="sr-only">Résultats des essais</caption>
              <thead><tr className="border-b-2 border-[#0A1730]"><th scope="col" className="py-3 pr-4">Essai</th><th scope="col" className="py-3">Mesure</th></tr></thead>
              <tbody>{RESULTS.map(([a, b, s]) => <tr key={a} className="border-b"><th scope="row" className="py-3.5 pr-4 font-medium">{a}</th><td className={cn('py-3.5 font-bold', s === 'ok' ? 'text-emerald-700' : 'text-red-700')}>{b}</td></tr>)}</tbody>
            </table>
          </Section>
        </div>

        <Section id="architecture" title="Architecture" lead="GitHub Actions construit les images. Le déploiement sur AKS se lance avec kubectl, puis Argo Rollouts pilote le trafic.">
          <div className="overflow-x-auto rounded-2xl ring-1 ring-line"><img src="/architecture.webp" width={1760} height={785} loading="lazy" className="w-full min-w-[820px]" alt="Le code passe par GitHub, GitHub Actions et Docker Hub, puis arrive dans le cluster AKS. Istio répartit les requêtes entre V1 et V2, Argo Rollouts règle les poids, Prometheus collecte les métriques et Grafana les affiche." /></div>
          <p className="mt-6 text-[15px] text-muted"><b className="text-ink">Technologies : </b>Kubernetes, Azure AKS, Argo Rollouts, Istio, Prometheus, Grafana, Docker, GitHub Actions, FastAPI. Dashboard : TypeScript, React, Express.</p>
        </Section>

        <div className="bg-canvas">
          <Section id="equipe" title="Équipe" lead="Projet DevOps et Cloud Computing réalisé à trois.">
            <dl className="divide-y border-y">{TEAM.map(([n, r]) => <div key={n} className="grid gap-1 py-4 sm:grid-cols-[200px_1fr]"><dt className="font-bold">{n}</dt><dd className="text-muted">{r}</dd></div>)}</dl>
          </Section>
        </div>
      </main>

      <footer className="bg-[#0A1730] text-white"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-5 py-8 text-sm sm:px-8"><span className="mr-auto font-display text-lg">Gradia</span><a className="font-semibold hover:underline" href="/demo">Démo simulée</a><a className="font-semibold hover:underline" href={REPO}>Code source</a><a className="font-semibold hover:underline" href="https://aya-haiti-portfolio.vercel.app">Portfolio d’Aya Haiti</a></div></footer>
    </div>
  )
}
