import { Table2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MetricsPoint, VersionMetrics } from '@shared/types'
import { clock, num, VERSION_COLOR } from '@/lib/utils'
import { Card, CardHead } from './ui/card'
import { Button } from './ui/button'

export type Scope = 'canary' | 'bluegreen'
type Metric = 'rps' | 'errorRate' | 'p95' | 'p50'
const UNIT: Record<Metric, string> = { rps: 'req/s', errorRate: '%', p95: 'ms', p50: 'ms' }

const Tip = ({ active, payload, label, unit }: any) => !active || !payload?.length ? null : (
  <div className="rounded-xl border bg-white px-3 py-2 text-xs shadow-lift">
    <p className="mb-1 text-muted">{clock(label)}</p>
    {payload.map((p: any) => (
      <p key={p.dataKey} className="flex items-center gap-2"><i className="h-0.5 w-3 rounded" style={{ background: p.stroke }} /><b className="tabular-nums">{num(p.value)} {unit}</b><span className="text-muted">{p.dataKey.toUpperCase()}</span></p>
    ))}
  </div>
)

export function MetricChart({ title, hint, metric, scope, points, limit, height = 220, extra }: {
  title: string; hint?: string; metric: Metric; scope: Scope; points: MetricsPoint[]; limit?: { value: number; label: string }; height?: number; extra?: ReactNode
}) {
  const [table, setTable] = useState(false)
  const data = useMemo(() => points.map((p) => ({ t: p.t, v1: p[scope].v1[metric as keyof VersionMetrics], v2: p[scope].v2[metric as keyof VersionMetrics] })), [points, scope, metric])
  const unit = UNIT[metric]
  const shared = { data, margin: { top: 8, right: 8, bottom: 0, left: 0 } }
  const axes = [
    <CartesianGrid key="g" vertical={false} stroke="#EDF1F6" />,
    <XAxis key="x" dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={clock} tick={{ fontSize: 11, fill: '#55637A' }} tickLine={false} axisLine={false} minTickGap={60} />,
    <YAxis key="y" width={40} tick={{ fontSize: 11, fill: '#55637A' }} tickLine={false} axisLine={false} tickCount={5} tickFormatter={(v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} />,
    <Tooltip key="t" content={<Tip unit={unit} />} cursor={{ stroke: '#CBD5E1' }} isAnimationActive={false} />,
    limit && <ReferenceLine key="r" ifOverflow="extendDomain" y={limit.value} stroke="#55637A" strokeDasharray="6 4" strokeWidth={1.5} label={{ value: limit.label, position: 'insideTopRight', fontSize: 11, fill: '#55637A' }} />,
  ]
  const last = (v: 'v1' | 'v2') => data.at(-1)?.[v]
  return (
    <Card>
      <CardHead title={title} hint={hint}>
        {extra}
        <Button variant="ghost" size="icon" aria-pressed={table} aria-label={table ? 'Afficher le graphique' : 'Afficher les valeurs'} onClick={() => setTable(!table)}><Table2 /></Button>
      </CardHead>
      <div className="mb-2 flex gap-5 text-[13px]">
        {(['v1', 'v2'] as const).map((v) => <span key={v} className="inline-flex items-center gap-1.5"><i className="h-1 w-4 rounded-full" style={{ background: VERSION_COLOR[v] }} /><span className="text-muted">{v.toUpperCase()}</span><b className="tabular-nums">{num(last(v))}{last(v) != null && ` ${unit}`}</b></span>)}
      </div>
      <div style={{ height }}>
        {data.length < 2 ? <div className="grid h-full place-items-center text-center text-[13px] text-muted">Les mesures s’affichent après quelques secondes de trafic.</div>
          : table ? (
            <div className="scroll-slim h-full overflow-auto"><table className="w-full text-right text-[13px] tabular-nums"><thead className="sticky top-0 bg-white text-muted"><tr><th className="py-1 text-left font-medium">Heure</th><th className="font-medium">V1 ({unit})</th><th className="font-medium">V2 ({unit})</th></tr></thead>
              <tbody>{[...data].reverse().map((d) => <tr key={d.t} className="border-t"><td className="py-1 text-left">{clock(d.t)}</td><td>{num(d.v1)}</td><td>{num(d.v2)}</td></tr>)}</tbody></table></div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {metric === 'rps'
                ? <AreaChart {...shared}>{axes}{(['v1', 'v2'] as const).map((v) => <Area key={v} dataKey={v} type="monotone" stroke={VERSION_COLOR[v]} strokeWidth={2} fill={VERSION_COLOR[v]} fillOpacity={0.1} isAnimationActive={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} />)}</AreaChart>
                : <LineChart {...shared}>{axes}{(['v1', 'v2'] as const).map((v) => <Line key={v} dataKey={v} type="monotone" stroke={VERSION_COLOR[v]} strokeWidth={2} dot={false} isAnimationActive={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} />)}</LineChart>}
            </ResponsiveContainer>
          )}
      </div>
    </Card>
  )
}
