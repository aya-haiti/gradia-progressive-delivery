import { AnimatePresence, motion } from 'framer-motion'
import { Activity, ArrowLeft, ArrowLeftRight, Boxes, Cloud, CloudOff, FlaskConical, GitBranch, History, KeyRound, LayoutDashboard, Menu, Network, PanelLeftClose, PanelLeftOpen, ShieldAlert, SquareTerminal, X, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, useLocation, useOutlet } from 'react-router'
import type { Mode } from '@shared/types'
import { connect, setToken, STATIC, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'
import { Segmented, Tip } from './ui/controls'

const NAV = [
  { group: 'Observer', items: [['/', 'Vue d’ensemble', LayoutDashboard], ['/architecture', 'Architecture', Network], ['/performances', 'Performances', Activity], ['/pods', 'Pods et services', Boxes]] },
  { group: 'Déployer', items: [['/canary', 'Canary', GitBranch], ['/blue-green', 'Blue/Green', ArrowLeftRight]] },
  { group: 'Tester', items: [['/trafic', 'Requêtes HTTP', Zap], ['/pannes', 'Pannes et rollback', ShieldAlert]] },
  { group: 'Suivre', items: [['/evenements', 'Événements', History], ['/logs', 'Logs', SquareTerminal]] },
] as const

function Nav({ slim, onNavigate }: { slim: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Navigation principale" className="scroll-slim flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {NAV.map(({ group, items }) => (
        <div key={group}>
          <p className={cn('mb-1.5 h-4 px-3 text-xs font-semibold text-muted transition-opacity', slim && 'opacity-0')}>{group}</p>
          {items.map(([to, label, Icon]) => (
            <Tip key={to} text={slim ? label : ''}>
              <NavLink to={to} end={to === '/'} onClick={onNavigate} aria-label={label} className={({ isActive }) => cn('relative flex h-10 w-full items-center gap-3 rounded-xl px-3 text-[14px] font-semibold whitespace-nowrap transition-colors', isActive ? 'text-royal' : 'text-slate-600 hover:bg-slate-50 hover:text-ink')}>
                {({ isActive }) => (
                  <>
                    {isActive && <motion.span layoutId={onNavigate ? 'nav-m' : 'nav'} className="absolute inset-0 rounded-xl bg-linear-to-r from-blue-50 to-violet-50 ring-1 ring-blue-100" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                    <Icon className="relative size-[18px] shrink-0" />{!slim && <span className="relative">{label}</span>}
                  </>
                )}
              </NavLink>
            </Tip>
          ))}
        </div>
      ))}
    </nav>
  )
}

const Brand = ({ slim }: { slim?: boolean }) => (
  <div className="flex h-16 shrink-0 items-center gap-3 px-5"><img src="/favicon.svg" alt="" className="size-8 shrink-0" />{!slim && <span className="leading-tight font-extrabold whitespace-nowrap">Gradia</span>}</div>
)

function Banner() {
  const mode = useStore((s) => s.mode), link = useStore((s) => s.link), config = useStore((s) => s.config), token = useStore((s) => s.token)
  const connected = useStore((s) => s.snapshot?.connected), error = useStore((s) => s.snapshot?.error), cluster = useStore((s) => s.snapshot?.cluster)
  const [draft, setDraft] = useState('')
  const base = 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-[13px] ring-1 ring-inset [&_svg]:size-4 [&_svg]:shrink-0'
  if (link === 'lost') return <div role="alert" className={cn(base, 'bg-red-50 text-red-800 ring-red-200')}><CloudOff />Connexion au serveur du dashboard perdue. Nouvelle tentative automatique…</div>
  if (mode === 'demo') return <div className={cn(base, 'flex-nowrap bg-violet-50 text-violet-900 ring-violet-200')}><FlaskConical /><span><b>Données simulées.</b> {STATIC ? 'Cette démonstration tourne dans votre navigateur et reproduit la logique du projet, sans cluster réel.' : 'Même logique que vos manifestes, sans cluster. Rien n’est modifié sur Azure.'}</span></div>
  if (connected === false) return (
    <div role="alert" className={cn(base, 'bg-amber-50 text-amber-900 ring-amber-200')}><CloudOff /><span className="min-w-0 flex-1 basis-72">{error}{cluster?.startsWith('aks') && <> Pour le démarrer (facturé) : <code className="font-mono text-xs break-all">az aks start -g rg-progressive-delivery -n {cluster}</code></>}</span>
      <Button size="sm" variant="outline" onClick={() => connect('demo')}>Passer en démonstration</Button></div>
  )
  return (
    <div className={cn(base, 'bg-emerald-50 text-emerald-900 ring-emerald-200')}><Cloud /><span className="flex-1"><b>Données réelles</b> du cluster {cluster}. {config?.live.writable ? 'Chaque action modifie ce cluster.' : 'Lecture seule.'}</span>
      {config?.live.tokenRequired && config.live.writable && (token
        ? <Button size="sm" variant="outline" onClick={() => setToken('')}><KeyRound />Retirer le jeton</Button>
        : <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setToken(draft); setDraft('') }}><input type="password" aria-label="Jeton opérateur" placeholder="Jeton opérateur" value={draft} onChange={(e) => setDraft(e.target.value)} className="h-8 w-40 rounded-lg border bg-white px-2" /><Button size="sm" type="submit" disabled={!draft}>Activer</Button></form>)}
    </div>
  )
}

export function Layout() {
  const [slim, setSlim] = useState(localStorage.getItem('slim') === '1')
  const [open, setOpen] = useState(false)
  const mode = useStore((s) => s.mode)
  const loc = useLocation(), outlet = useOutlet()
  useEffect(() => { localStorage.setItem('slim', slim ? '1' : '0') }, [slim])
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  const title = NAV.flatMap((g) => [...g.items] as (readonly [string, string, unknown])[]).find(([to]) => to === loc.pathname)?.[1] ?? 'Page introuvable'
  return (
    <div className="flex min-h-dvh">
      <motion.aside initial={false} animate={{ width: slim ? 72 : 244 }} transition={{ type: 'spring', stiffness: 320, damping: 34 }} className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r bg-white lg:flex">
        <Brand slim={slim} /><Nav slim={slim} />
        <button type="button" onClick={() => setSlim(!slim)} aria-expanded={!slim} aria-label={slim ? 'Déplier le menu' : 'Replier le menu'} className="flex h-12 items-center gap-3 border-t px-6 text-[13px] font-semibold whitespace-nowrap text-muted hover:text-ink">
          {slim ? <PanelLeftOpen className="size-[18px] shrink-0" /> : <><PanelLeftClose className="size-[18px] shrink-0" />Replier</>}
        </button>
      </motion.aside>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} className="absolute inset-0 bg-slate-900/25 backdrop-blur-[2px]" />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: 'spring', stiffness: 380, damping: 38 }} className="relative flex h-full w-[268px] flex-col bg-white shadow-lift">
              <Brand /><Button variant="ghost" size="icon" aria-label="Fermer le menu" className="absolute top-3.5 right-3" onClick={() => setOpen(false)}><X /></Button>
              <Nav slim={false} onNavigate={() => setOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-white/85 px-4 py-2.5 backdrop-blur-md sm:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Ouvrir le menu" onClick={() => setOpen(true)}><Menu /></Button>
          <h1 className="mr-auto text-lg font-extrabold">{title}</h1>
          {STATIC ? <a href="/" className="flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold text-royal hover:bg-blue-50"><ArrowLeft className="size-4" />Le projet</a> : <Segmented<Mode> label="Source des données" value={mode} onChange={(m) => m !== mode && connect(m)} options={[
            { value: 'demo', label: <><FlaskConical /><span>Démo<span className="hidden sm:inline">nstration</span></span></> }, { value: 'live', label: <><Cloud /><span>Cluster<span className="hidden sm:inline"> réel</span></span></> }]} />}
        </header>
        <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-8 sm:py-6">
          <Banner />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={loc.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2, ease: 'easeOut' }}>{outlet}</motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}
