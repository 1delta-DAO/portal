const STROKE = {
  xmlns: 'http://www.w3.org/2000/svg',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

export const EyeIcon = ({ className = 'size-3.5' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

export const CopyIcon = ({ className = 'size-3.5' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
)

export const CheckIcon = ({ className = 'size-3.5' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

export const PowerIcon = ({ className = 'size-3.5' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
    <line x1="12" y1="2" x2="12" y2="12" />
  </svg>
)

export const CloseIcon = ({ className = 'size-3.5' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
)

export const ExternalIcon = ({ className = 'size-3' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
    <polyline points="15 3 21 3 21 9" />
    <line x1="10" y1="14" x2="21" y2="3" />
  </svg>
)

export const ChevronDownIcon = ({ className = 'size-3' }: { className?: string }) => (
  <svg {...STROKE} className={className}>
    <polyline points="6 9 12 15 18 9" />
  </svg>
)
