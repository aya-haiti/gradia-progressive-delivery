import { useState } from 'react'
import { EventList, SOURCE } from '@/components/event-list'
import { Card, CardHead } from '@/components/ui/card'
import { Segmented, Select } from '@/components/ui/controls'
import { useStore } from '@/lib/store'

export default function Events() {
  const events = useStore((s) => s.events)
  const [level, setLevel] = useState<'all' | 'issues'>('all'), [source, setSource] = useState('all')
  const shown = events.filter((e) => (level === 'all' || e.level === 'warning' || e.level === 'error') && (source === 'all' || e.source === source)).sort((a, b) => b.t - a.t).slice(0, 150)
  return (
    <Card><CardHead title="Chronologie" hint={`${shown.length} événements. Cliquez sur une ligne pour voir son origine.`}>
      <Segmented label="Niveau" value={level} onChange={setLevel} options={[{ value: 'all', label: 'Tous' }, { value: 'issues', label: 'À surveiller' }]} />
      <Select label="Origine" value={source} onChange={setSource} options={[{ value: 'all', label: 'Toutes les origines' }, ...Object.entries(SOURCE).map(([value, label]) => ({ value, label }))]} />
    </CardHead><EventList events={shown} /></Card>
  )
}
