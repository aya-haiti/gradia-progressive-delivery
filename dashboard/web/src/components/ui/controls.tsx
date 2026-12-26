import { Check, ChevronDown } from 'lucide-react'
import { motion } from 'framer-motion'
import { Select as S, Slider as Sl, Switch as Sw, Tooltip as T } from 'radix-ui'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Slider({ value, onChange, onCommit, min = 0, max = 100, step = 1, disabled, label, valueText }: {
  value: number; onChange: (v: number) => void; onCommit?: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; label: string; valueText?: string
}) {
  return (
    <Sl.Root className="group relative flex h-6 w-full touch-none items-center data-disabled:opacity-50" value={[value]} min={min} max={max} step={step} disabled={disabled}
      onValueChange={(v) => onChange(v[0])} onValueCommit={(v) => onCommit?.(v[0])}>
      <Sl.Track className="relative h-2 grow rounded-full bg-violet-100"><Sl.Range className="absolute h-full rounded-full bg-linear-to-r from-royal to-iris" /></Sl.Track>
      <Sl.Thumb aria-label={label} aria-valuetext={valueText} className="block size-5 cursor-grab rounded-full border-[3px] border-iris bg-white shadow-md transition-transform hover:scale-115 active:cursor-grabbing data-disabled:cursor-not-allowed" />
    </Sl.Root>
  )
}

export function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <Sw.Root checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} className="h-6 w-11 shrink-0 rounded-full bg-slate-300 p-0.5 transition-colors disabled:opacity-45 data-[state=checked]:bg-iris">
      <Sw.Thumb className="block size-5 rounded-full bg-white shadow transition-transform duration-200 data-[state=checked]:translate-x-5" />
    </Sw.Root>
  )
}

export function Select<V extends string>({ value, onChange, options, label, className, disabled }: { value: V; onChange: (v: V) => void; options: { value: V; label: string }[]; label: string; className?: string; disabled?: boolean }) {
  return (
    <S.Root value={value} onValueChange={(v) => onChange(v as V)} disabled={disabled}>
      <S.Trigger aria-label={label} className={cn('inline-flex h-10 min-w-0 items-center justify-between gap-2 rounded-xl border bg-white px-3 text-sm font-medium transition-colors hover:border-violet-300 disabled:opacity-50', className)}>
        <span className="truncate"><S.Value /></span><ChevronDown className="size-4 shrink-0 text-muted" />
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={6} className="z-50 max-h-72 min-w-(--radix-select-trigger-width) overflow-hidden rounded-xl border bg-white p-1 shadow-lift">
          <S.Viewport>
            {options.map((o) => (
              <S.Item key={o.value} value={o.value} className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2 text-sm outline-none data-highlighted:bg-violet-50">
                <S.ItemText>{o.label}</S.ItemText><S.ItemIndicator><Check className="size-4 text-iris" /></S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  )
}

export function Segmented<V extends string>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: { value: V; label: ReactNode }[]; label: string }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-1">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('relative rounded-lg px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors', value === o.value ? 'text-ink' : 'text-muted hover:text-ink')}>
          {value === o.value && <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-white shadow-sm ring-1 ring-black/5" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
          <span className="relative flex items-center gap-1.5 [&_svg]:size-3.5">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

export function Tip({ text, children, className }: { text: ReactNode; children: ReactNode; className?: string }) {
  if (!text) return children
  return (
    <T.Root><T.Trigger asChild><span className={cn('inline-flex', className)}>{children}</span></T.Trigger>
      <T.Portal><T.Content sideOffset={6} className="z-50 max-w-64 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white shadow-lg">{text}</T.Content></T.Portal>
    </T.Root>
  )
}
