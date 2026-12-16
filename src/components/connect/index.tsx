import { useConnectModal } from '@rainbow-me/rainbowkit'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAccount, useDisconnect } from 'wagmi'
import { useSpyMode } from '../../contexts/SpyMode'
import { SOLANA_CHAIN_ID } from '../../config/flags'
import { chainLogoUrl } from '../../config/assets'
import { isSvmChain } from '../../utils/address'
import { useSolWallet, type StdWallet } from '../../wallet/solana'
import { Spinner } from '../common/Loader'
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  ExternalIcon,
  EyeIcon,
  PowerIcon,
} from './icons'

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

/** The two wallet families, as the slots render them. */
const VM = {
  evm: { label: 'EVM', hint: 'Ethereum & EVM chains', logo: chainLogoUrl('1') },
  sol: {
    label: 'Solana',
    hint: 'Phantom, Solflare, Backpack, …',
    logo: chainLogoUrl(SOLANA_CHAIN_ID),
  },
} as const
type VmKey = keyof typeof VM

/** Where to get a Solana wallet when the browser has none. */
const SOLANA_INSTALL = [
  { name: 'Phantom', url: 'https://phantom.com/download' },
  { name: 'Solflare', url: 'https://solflare.com/download' },
  { name: 'Backpack', url: 'https://backpack.app/download' },
]

/** A chain-family mark with the wallet's own icon tucked in its corner. */
function VmAvatar({
  vm,
  walletIcon,
  size = 'md',
}: {
  vm: VmKey
  walletIcon?: string
  size?: 'sm' | 'md'
}) {
  const box = size === 'sm' ? 'size-4' : 'size-7'
  const badge = size === 'sm' ? 'size-2.5 -right-1 -bottom-1' : 'size-3.5 -right-1 -bottom-1'
  return (
    <span className={`relative inline-flex shrink-0 ${box}`}>
      <img src={VM[vm].logo} alt={VM[vm].label} className={`${box} rounded-full`} />
      {walletIcon && (
        <img
          src={walletIcon}
          alt=""
          className={`absolute ${badge} rounded-sm ring-2 ring-base-200 bg-base-200`}
        />
      )}
    </span>
  )
}

/** Copy with a short-lived check mark instead of closing the panel. */
function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1200)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <button
      type="button"
      className="btn btn-ghost btn-xs btn-square text-base-content/50 hover:text-base-content"
      title={copied ? 'Copied' : 'Copy address'}
      onClick={() => {
        void navigator.clipboard.writeText(value)
        setCopied(true)
      }}
    >
      {copied ? <CheckIcon className="size-3.5 text-success" /> : <CopyIcon />}
    </button>
  )
}

/** One wallet family: connected (who, copy, disconnect) or how to connect it. */
function WalletSlot({
  vm,
  address,
  walletName,
  walletIcon,
  highlight,
  onDisconnect,
  children,
}: {
  vm: VmKey
  address?: string
  walletName?: string
  walletIcon?: string
  /** This family is the one the surrounding view needs. */
  highlight?: boolean
  onDisconnect: () => void
  /** The connect affordance, shown while nothing is connected. */
  children: ReactNode
}) {
  return (
    <div
      className={`rounded-box border bg-base-100 p-3 ${highlight && !address ? 'border-primary/60' : 'border-base-300'}`}
    >
      <div className="flex items-center gap-2.5">
        <VmAvatar vm={vm} walletIcon={address ? walletIcon : undefined} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold">{VM[vm].label}</span>
            {address ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-success">
                <span className="size-1.5 rounded-full bg-success" />
                {walletName ?? 'Connected'}
              </span>
            ) : (
              <span className="text-[10px] font-semibold uppercase tracking-wide text-base-content/40">
                Not connected
              </span>
            )}
          </div>
          {address ? (
            <div className="font-mono text-xs tabular-nums text-base-content/70" title={address}>
              {short(address)}
            </div>
          ) : (
            <div className="text-[10px] text-base-content/50">{VM[vm].hint}</div>
          )}
        </div>
        {address && (
          <div className="flex items-center">
            <CopyButton value={address} />
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square text-base-content/50 hover:text-error"
              title="Disconnect"
              onClick={onDisconnect}
            >
              <PowerIcon />
            </button>
          </div>
        )}
      </div>
      {!address && <div className="mt-2.5">{children}</div>}
    </div>
  )
}

/** The Solana wallets this browser has, as buttons; install links when it has none. */
function SolanaChoices({
  wallets,
  connecting,
  onPick,
}: {
  wallets: StdWallet[]
  connecting: string | null
  onPick: (w: StdWallet) => void
}) {
  if (wallets.length === 0) {
    return (
      <div className="space-y-1.5">
        <p className="text-[10px] text-base-content/50">No Solana wallet found in this browser.</p>
        <div className="flex flex-wrap gap-1.5">
          {SOLANA_INSTALL.map((w) => (
            <a
              key={w.name}
              href={w.url}
              target="_blank"
              rel="noreferrer"
              className="btn btn-xs btn-ghost border border-base-300 gap-1"
            >
              {w.name}
              <ExternalIcon />
            </a>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {wallets.map((w) => (
        <button
          key={w.name}
          type="button"
          disabled={!!connecting}
          onClick={() => onPick(w)}
          className="btn btn-sm btn-ghost border border-base-300 justify-start gap-2 font-medium normal-case"
        >
          {connecting === w.name ? (
            <Spinner size="xs" />
          ) : (
            <img src={w.icon} alt="" className="size-4 rounded-sm" />
          )}
          <span className="truncate text-xs">{w.name}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * The wallet control. One account per VM: an EVM wallet (RainbowKit, through
 * wagmi) and a Solana wallet (Wallet Standard), connectable side by side as
 * two slots. Which one is "you" is decided by the chain being viewed
 * (`useSpyAccount(chainId)`), never here.
 *
 * Two shapes:
 *  - in the navbar (no `chainId`): the account trigger — "Connect Wallet", or
 *    one segment per connected family — opening the wallets panel;
 *  - in an action panel (`chainId` given, rendered where that chain's wallet
 *    is missing): a call to connect THAT family. EVM goes straight to
 *    RainbowKit; Solana opens the panel with its slot highlighted.
 */
export function WalletConnect({ chainId }: { chainId?: string } = {}) {
  const { address, isConnected, connector } = useAccount()
  const { disconnect } = useDisconnect()
  const { openConnectModal } = useConnectModal()
  const sol = useSolWallet()
  const solAddress = sol.account?.address
  const evmAddress = isConnected ? address : undefined
  const { spyAddress, isSpyMode, enableSpy, disableSpy } = useSpyMode()

  const [open, setOpen] = useState(false)
  const [connecting, setConnecting] = useState<string | null>(null)
  const [spyInput, setSpyInput] = useState('')
  const [spyError, setSpyError] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Close on a click outside or Escape — not on blur, which fires when the
  // wallet's own popup takes focus and would shut the panel mid-connect.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const connectEvm = () => {
    setOpen(false)
    openConnectModal?.()
  }

  const connectSol = async (w: StdWallet) => {
    setConnecting(w.name)
    try {
      await sol.connect(w)
      setOpen(false)
    } catch {
      /* `sol.error` says why; the panel stays open to try again */
    } finally {
      setConnecting(null)
    }
  }

  const submitSpy = () => {
    if (enableSpy(spyInput)) {
      setSpyInput('')
      setSpyError(false)
      setOpen(false)
    } else {
      setSpyError(true)
    }
  }

  // Spy mode replaces the control: what is on screen is someone else's.
  if (isSpyMode && spyAddress) {
    return (
      <div className="flex items-center gap-1 rounded-full bg-warning/15 text-warning pl-2.5 pr-1 py-0.5">
        <EyeIcon />
        <span className="text-[10px] font-semibold uppercase tracking-wide">Viewing</span>
        <span className="font-mono text-xs tabular-nums" title={spyAddress}>
          {short(spyAddress)}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-xs btn-circle text-warning"
          onClick={disableSpy}
          title="Stop viewing"
        >
          <CloseIcon />
        </button>
      </div>
    )
  }

  const wantVm: VmKey | undefined = chainId ? (isSvmChain(chainId) ? 'sol' : 'evm') : undefined
  const anyConnected = !!evmAddress || !!solAddress

  const trigger = wantVm ? (
    <button
      type="button"
      className="btn btn-primary btn-sm gap-2"
      onClick={wantVm === 'evm' ? connectEvm : () => setOpen((v) => !v)}
    >
      <VmAvatar vm={wantVm} size="sm" />
      Connect {VM[wantVm].label} wallet
    </button>
  ) : !anyConnected ? (
    <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen((v) => !v)}>
      Connect Wallet
    </button>
  ) : (
    <button
      type="button"
      className={`btn btn-sm btn-ghost border border-base-300 bg-base-200 gap-0 px-1 ${open ? 'border-primary/60' : ''}`}
      onClick={() => setOpen((v) => !v)}
    >
      {evmAddress && (
        <span className="flex items-center gap-1.5 px-1.5">
          <VmAvatar vm="evm" size="sm" />
          <span
            className={`font-mono text-xs tabular-nums ${solAddress ? 'hidden sm:inline' : ''}`}
          >
            {short(evmAddress)}
          </span>
        </span>
      )}
      {evmAddress && solAddress && <span className="h-4 w-px bg-base-300" />}
      {solAddress && (
        <span className="flex items-center gap-1.5 px-1.5">
          <VmAvatar vm="sol" size="sm" />
          <span
            className={`font-mono text-xs tabular-nums ${evmAddress ? 'hidden sm:inline' : ''}`}
          >
            {short(solAddress)}
          </span>
        </span>
      )}
      {/* Both connected: icons only on a phone, the two addresses would not fit.
          One family missing: a quiet "+" says there is another to add. */}
      {!(evmAddress && solAddress) && (
        <span
          className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full border border-dashed border-base-content/40 text-[10px] text-base-content/50"
          title={`Connect ${evmAddress ? 'Solana' : 'EVM'} wallet`}
        >
          +
        </span>
      )}
      <ChevronDownIcon className={`size-3 mx-1 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  )

  return (
    <div className="relative" ref={rootRef}>
      {trigger}
      {open && (
        <div
          className={`absolute top-full mt-2 z-50 w-[min(20rem,calc(100vw-2rem))] rounded-box border border-base-300 bg-base-200 p-3 shadow-xl animate-in fade-in zoom-in-95 duration-100 ${
            wantVm ? 'left-1/2 -translate-x-1/2 origin-top' : 'right-0 origin-top-right'
          }`}
        >
          <div className="mb-2.5 flex items-baseline justify-between">
            <span className="text-sm font-semibold">Wallets</span>
            <span className="text-[10px] text-base-content/50">One per chain family</span>
          </div>

          <div className="space-y-2">
            <WalletSlot
              vm="evm"
              address={evmAddress}
              walletName={connector?.name}
              walletIcon={connector?.icon}
              highlight={wantVm === 'evm'}
              onDisconnect={() => disconnect()}
            >
              <button
                type="button"
                className="btn btn-sm btn-primary btn-outline w-full"
                onClick={connectEvm}
              >
                Connect EVM wallet
              </button>
            </WalletSlot>

            <WalletSlot
              vm="sol"
              address={solAddress}
              walletName={sol.wallet?.name}
              walletIcon={sol.wallet?.icon}
              highlight={wantVm === 'sol'}
              onDisconnect={() => sol.disconnect()}
            >
              <SolanaChoices wallets={sol.wallets} connecting={connecting} onPick={connectSol} />
              {sol.error && <p className="mt-1.5 text-[10px] text-error">{sol.error}</p>}
            </WalletSlot>
          </div>

          <div className="mt-3 border-t border-base-300 pt-2.5">
            <label className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-base-content/50">
              <EyeIcon className="size-3" />
              View as address
            </label>
            <div className="flex gap-1">
              <input
                type="text"
                className={`input input-xs input-bordered flex-1 font-mono ${spyError ? 'input-error' : ''}`}
                placeholder="0x… or a Solana address"
                spellCheck={false}
                autoComplete="off"
                value={spyInput}
                onChange={(e) => {
                  setSpyInput(e.target.value)
                  setSpyError(false)
                }}
                onKeyDown={(e) => e.key === 'Enter' && submitSpy()}
              />
              <button
                type="button"
                className="btn btn-xs btn-ghost border border-base-300"
                disabled={!spyInput.trim()}
                onClick={submitSpy}
              >
                View
              </button>
            </div>
            {spyError && <p className="mt-1 text-[10px] text-error">Not a 0x or Solana address.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
