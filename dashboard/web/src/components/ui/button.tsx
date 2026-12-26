import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const styles = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-semibold whitespace-nowrap transition-all duration-200 active:scale-[.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-royal text-white shadow-[0_6px_16px_-6px_rgb(37_99_235/.55)] hover:bg-blue-700 hover:-translate-y-px',
        brand: 'bg-linear-to-r from-royal to-iris-ink text-white shadow-[0_8px_20px_-8px_rgb(109_63_224/.6)] hover:brightness-110 hover:-translate-y-px',
        outline: 'border bg-white text-ink hover:border-violet-300 hover:bg-violet-50/60',
        ghost: 'text-muted hover:bg-slate-100 hover:text-ink',
        danger: 'bg-red-600 text-white shadow-[0_6px_16px_-6px_rgb(239_68_68/.55)] hover:bg-red-700 hover:-translate-y-px',
        dangerSoft: 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100',
      },
      size: { md: 'h-10 px-4 text-sm', sm: 'h-8 rounded-lg px-3 text-[13px]', icon: 'size-9 rounded-lg' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)
export function Button({ className, variant, size, ...p }: ComponentProps<'button'> & VariantProps<typeof styles>) {
  return <button type="button" className={cn(styles({ variant, size }), className)} {...p} />
}
