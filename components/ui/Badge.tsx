import { cn } from '@/lib/utils'

interface BadgeProps {
  children: React.ReactNode
  className?: string
  variant?: 'default' | 'sand' | 'green' | 'blue' | 'purple'
}

const variants = {
  default: 'bg-accent/10 text-accent',
  sand: 'bg-sand text-foreground/70',
  green: 'bg-forest-100 text-forest-800',
  blue: 'bg-blue-100 text-blue-800',
  purple: 'bg-terra-100 text-terra-800',
}

export function Badge({ children, className, variant = 'default' }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium',
        variants[variant],
        className
      )}
    >
      {children}
    </span>
  )
}
