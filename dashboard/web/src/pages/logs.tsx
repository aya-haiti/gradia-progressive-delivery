import { ArrowDown, Download, Pause, Play, Search } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import type { LogLine } from '@shared/types'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Segmented, Select } from '@/components/ui/controls'
import { useStore } from '@/lib/store'
import { clock, cn, VERSION_COLOR } from '@/lib/utils'

function Mark({ text, q }: { text: string; q: string }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  return i < 0 ? text : <>{text.slice(0, i)}<mark className="rounded bg-violet-200 text-ink">{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>
}

export default function Logs() {
  const logs = useStore((s) => s.logs), mode = useStore((s) => s.mode)
  const [frozen, setFrozen] = useState<LogLine[] | null>(null)
  const [level, setLevel] = useState<'all' | 'ERROR'>('all'), [version, setVersion] = useState<'all' | 'v1' | 'v2'>('all'), [pod, setPod] = useState('all'), [query, setQuery] = useState('')
  const [stick, setStick] = useState(true)
  const q = useDeferredValue(query), box = useRef<HTMLDivElement>(null)
  const src = frozen ?? logs
  const pods = useMemo(() => [...new Set(src.map((l) => l.pod))].sort(), [src])
  useEffect(() => { setFrozen(null); setPod('all') }, [mode])
  const matched = useMemo(() => src.filter((l) => (level === 'all' || l.level === level) && (version === 'all' || l.version === version) && (pod === 'all' || l.pod === pod) && (!q || `${l.pod} ${l.message}`.toLowerCase().includes(q.toLowerCase()))), [src, level, version, pod, q])
  const lines = matched.slice(-400)
  useEffect(() => { if (stick && box.current) box.current.scrollTop = box.current.scrollHeight }, [lines, stick])
  const save = () => {
    const url = URL.createObjectURL(new Blob([matched.map((l) => `${new Date(l.t).toISOString()} ${l.level} ${l.pod} ${l.message}`).join('\n')], { type: 'text/plain' }))
    Object.assign(document.createElement('a'), { href: url, download: `logs-${mode}.txt` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <Card className="relative">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-52 flex-1"><Search className="absolute top-3 left-3 size-4 text-muted" /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher dans les logs" aria-label="Rechercher dans les logs" className="h-10 w-full rounded-xl border bg-white pr-3 pl-9 text-sm transition-colors hover:border-violet-300" /></label>
        <Segmented label="Niveau" value={level} onChange={setLevel} options={[{ value: 'all', label: 'Tout' }, { value: 'ERROR', label: 'Erreurs' }]} />
        <Segmented label="Version" value={version} onChange={setVersion} options={[{ value: 'all', label: 'V1 + V2' }, { value: 'v1', label: 'V1' }, { value: 'v2', label: 'V2' }]} />
        <Select label="Pod" className="w-52" value={pods.includes(pod) ? pod : 'all'} onChange={setPod} options={[{ value: 'all', label: 'Tous les pods' }, ...pods.map((p) => ({ value: p, label: p }))]} />
        <Button variant={frozen ? 'primary' : 'outline'} onClick={() => setFrozen(frozen ? null : logs)}>{frozen ? <><Play />Reprendre</> : <><Pause />Figer</>}</Button>
        <Button variant="outline" onClick={save} disabled={!matched.length}><Download />Exporter</Button>
      </div>
      <div ref={box} role="log" aria-live="off" tabIndex={0} aria-label="Logs des pods" onScroll={(e) => { const t = e.currentTarget; setStick(t.scrollHeight - t.scrollTop - t.clientHeight < 40) }}
        className="scroll-slim h-[calc(100dvh-330px)] min-h-80 overflow-auto rounded-xl bg-slate-50 py-2 font-mono text-xs leading-6 ring-1 ring-line">
        {lines.map((l) => (
          <div key={l.id} className={cn('flex min-w-max gap-3 border-l-[3px] border-transparent px-3 hover:bg-white', l.level === 'ERROR' && 'border-bad bg-red-50/70 text-red-800', l.level === 'WARN' && 'border-warn bg-amber-50/70')}>
            <time className="text-muted">{clock(l.t)}</time><span className="flex w-64 items-center gap-2 truncate text-slate-600"><i className="size-2 shrink-0 rounded-full" style={{ background: VERSION_COLOR[l.version] }} /><Mark text={l.pod} q={q} /></span><span className="whitespace-pre"><Mark text={l.message} q={q} /></span>
          </div>
        ))}
        {!lines.length && <p className="p-8 text-center font-sans text-[13px] text-muted">{src.length ? 'Aucune ligne ne correspond à ces filtres.' : 'Aucun log reçu pour le moment.'}</p>}
      </div>
      <p className="mt-3 text-xs text-muted">{matched.length} lignes{frozen ? ', affichage figé' : ' en direct'}{matched.length > lines.length && `, ${lines.length} dernières affichées`}. Conteneur : api.</p>
      {!stick && <Button size="sm" className="absolute right-9 bottom-16" onClick={() => setStick(true)}><ArrowDown />Suivre</Button>}
    </Card>
  )
}
