import { createElement } from 'react'
import type { LucideProps } from 'lucide-react'
import logo from '../../../../../../resources/logo.png'
import { cn } from '@/lib/class-names'

export function OmniLogoSettingsIcon({ className }: LucideProps): React.JSX.Element {
  return createElement('img', {
    src: logo,
    alt: '',
    'aria-hidden': true,
    className: cn('object-contain', className)
  })
}
