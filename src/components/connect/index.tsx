import { useConnectModal } from '@rainbow-me/rainbowkit'
import { useRef, useState } from 'react'
import { useAccount, useDisconnect } from 'wagmi'
import { useSpyMode } from '../../contexts/SpyMode'
import { useSolWallet } from '../../wallet/solana'

const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`

const EyeIcon = ({ className }: { className: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

const CopyIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="size-3.5"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2-2v1" />
  </svg>
)

const LogoutIcon = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="size-3.5"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
)

/**
 * The wallet control. One account per VM: an EVM wallet (RainbowKit, through
 * wagmi) and a Solana wallet (Wallet Standard),
 * connectable side by side. Which one is "you" is decided by the chain being
 * viewed (`useSpyAccount(chainId)`), never here.
 */
export function WalletConnect() {
  const { address, isConnected } = useAccount()
  const { disconnect } = useDisconnect()
  const { openConnectModal } = useConnectModal()
  const sol = useSolWallet()
  const solAddress = sol.account?.address
  const { spyAddress, isSpyMode, enableSpy, disableSpy } = useSpyMode()
  const [open, setOpen] = useState(false)
  const [spyInput, setSpyInput] = useState('')
  const [showSpyInput, setShowSpyInput] = useState(false)
  const [spyError, setSpyError] = useState(false)
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  const handleSpySubmit = () => {
    if (enableSpy(spyInput)) {
      setSpyInput('')
      setShowSpyInput(false)
      setSpyError(false)
      setOpen(false)
    } else {
      setSpyError(true)
    }
  }

  const spyField = (
    <div className="flex gap-1">
      <input
        type="text"
        className={`input input-xs input-bordered flex-1 font-mono text-[11px] ${spyError ? 'input-error' : ''}`}
        placeholder="0x... or a Solana address"
        value={spyInput}
        onChange={(e) => {
          setSpyInput(e.target.value)
          setSpyError(false)
        }}
        onKeyDown={(e) => e.key === 'Enter' && handleSpySubmit()}
        autoFocus
      />
      <button type="button" className="btn btn-primary btn-xs" onClick={handleSpySubmit}>
        Go
      </button>
    </div>
  )

  // Spy mode active: show spy badge
  if (isSpyMode && spyAddress) {
    return (
      <div className="flex items-center gap-1.5">
        <div className="badge badge-warning badge-sm gap-1 font-mono text-[10px]">
          SPY {short(spyAddress)}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-xs text-warning"
          onClick={disableSpy}
          title="Exit Spy Mode"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="size-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    )
  }

  const handleBlur = () => {
    timeoutRef.current = setTimeout(() => setOpen(false), 150)
  }

  const handleFocus = () => {
    clearTimeout(timeoutRef.current)
  }

  const copy = (a: string) => {
    navigator.clipboard.writeText(a)
    setOpen(false)
  }

  const anyConnected = isConnected || !!solAddress

  /** The Solana wallets this browser has, one row each; a hint when it has none. */
  const solanaChoices = (
    <>
      {sol.wallets.map((w) => (
        <li key={w.name}>
          <button
            onClick={() => {
              setOpen(false)
              void sol.connect(w).catch(() => {})
            }}
            className="flex items-center gap-2"
          >
            <img src={w.icon} alt="" className="size-4 rounded" />
            {w.name}
          </button>
        </li>
      ))}
      {sol.wallets.length === 0 && (
        <li className="px-3 py-1 text-[11px] text-base-content/50 pointer-events-none">
          No Solana wallet found in this browser — install Phantom, Solflare or Backpack.
        </li>
      )}
    </>
  )

  return (
    <div className="flex items-center gap-1.5">
      <div className="relative" onBlur={handleBlur} onFocus={handleFocus}>
        <button
          type="button"
          className="btn btn-primary btn-sm flex items-center gap-2"
          onClick={() => setOpen((v) => !v)}
        >
          {!anyConnected && 'Connect Wallet'}
          {address && isConnected && <span className="text-xs font-mono">{short(address)}</span>}
          {isConnected && solAddress && <span className="opacity-50">·</span>}
          {solAddress && <span className="text-xs font-mono">{short(solAddress)}</span>}
        </button>

        {open && (
          <ul className="menu menu-sm bg-base-200 rounded-box shadow-lg absolute right-0 top-full mt-1 z-50 w-64 p-1">
            <li className="menu-title text-[10px]">EVM wallet</li>
            {isConnected && address ? (
              <>
                <li>
                  <button onClick={() => copy(address)} className="flex items-center gap-2">
                    <CopyIcon />
                    <span className="font-mono">{short(address)}</span>
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => {
                      setOpen(false)
                      disconnect()
                    }}
                    className="text-error flex items-center gap-2"
                  >
                    <LogoutIcon />
                    Disconnect
                  </button>
                </li>
              </>
            ) : (
              <li>
                <button
                  onClick={() => {
                    setOpen(false)
                    openConnectModal?.()
                  }}
                >
                  Connect EVM wallet
                </button>
              </li>
            )}

            <li className="menu-title text-[10px]">Solana wallet</li>
            {solAddress ? (
              <>
                <li>
                  <button onClick={() => copy(solAddress)} className="flex items-center gap-2">
                    {sol.wallet?.icon ? (
                      <img src={sol.wallet.icon} alt="" className="size-3.5 rounded" />
                    ) : (
                      <CopyIcon />
                    )}
                    <span className="font-mono">{short(solAddress)}</span>
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => {
                      setOpen(false)
                      sol.disconnect()
                    }}
                    className="text-error flex items-center gap-2"
                  >
                    <LogoutIcon />
                    Disconnect
                  </button>
                </li>
              </>
            ) : (
              solanaChoices
            )}
            {sol.error && !solAddress && (
              <li className="px-3 py-1 text-[11px] text-error pointer-events-none">{sol.error}</li>
            )}

            <div className="divider my-0.5" />
            <li>
              <button
                onClick={() => {
                  setShowSpyInput((v) => !v)
                }}
                className="flex items-center gap-2"
              >
                <EyeIcon className="size-3.5" />
                Spy Mode
              </button>
            </li>
            {showSpyInput && (
              <li className="px-2 py-1">
                <div className="p-0 hover:bg-transparent active:bg-transparent">{spyField}</div>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
