import { createContext, useContext, useMemo, useState, useCallback, type ReactNode } from 'react'
import { useAccount } from 'wagmi'
import { isAddress, getAddress } from 'viem'
import { isSolAddr, isSvmChain } from '../utils/address'
import { useSolWallet } from '../wallet/solana'
import { SOLANA_CHAIN_ID } from '../config/flags'

interface SpyModeState {
  /** A checksummed 0x address, or a base58 Solana one kept verbatim. */
  spyAddress: string | null
  isSpyMode: boolean
  enableSpy: (address: string) => boolean
  disableSpy: () => void
}

const SpyModeContext = createContext<SpyModeState>({
  spyAddress: null,
  isSpyMode: false,
  enableSpy: () => false,
  disableSpy: () => {},
})

export function SpyModeProvider({ children }: { children: ReactNode }) {
  const [spyAddress, setSpyAddress] = useState<string | null>(null)

  const enableSpy = useCallback((raw: string) => {
    const trimmed = raw.trim()
    if (isAddress(trimmed)) setSpyAddress(getAddress(trimmed))
    // base58 is case-significant: kept exactly as typed.
    else if (isSolAddr(trimmed)) setSpyAddress(trimmed)
    else return false
    return true
  }, [])

  const disableSpy = useCallback(() => setSpyAddress(null), [])

  // Memoised: an inline object here is a new identity on every render of this
  // provider, which re-renders every consumer — and `useSpyAccount` is called
  // from most of the data hooks in the app. `BatchMode` and `RiskMode` do the
  // same; keep all three in step.
  const value = useMemo<SpyModeState>(
    () => ({ spyAddress, isSpyMode: !!spyAddress, enableSpy, disableSpy }),
    [spyAddress, enableSpy, disableSpy]
  )

  return <SpyModeContext.Provider value={value}>{children}</SpyModeContext.Provider>
}

export function useSpyMode() {
  return useContext(SpyModeContext)
}

export interface ViewAccount {
  address: string | undefined
  isConnected: boolean
}

/**
 * The account the UI reads for `chainId` — the spy address when spy mode is
 * active, else the connected wallet OF THAT CHAIN'S VM: wagmi's on an EVM
 * chain, the Solana wallet's on `solana`. One account per VM, so a spy
 * address of the other VM reads as "not connected" here rather than being
 * sent to an endpoint that cannot parse it. `chainId` omitted means EVM.
 *
 * Use this in read-only components (balances, positions, etc). Do NOT use it
 * in transaction-signing hooks — those need the real wallet.
 */
export function useSpyAccount(chainId?: string): ViewAccount {
  const { address: evm } = useAccount()
  const { account: solAccount } = useSolWallet()
  const { spyAddress, isSpyMode } = useSpyMode()
  const svm = isSvmChain(chainId)
  const sol = solAccount?.address

  // Memoised so the returned object keeps a stable identity — the hooks that
  // put `account` in a dependency array or a query key would churn otherwise.
  return useMemo(() => {
    if (isSpyMode && spyAddress) {
      const address = isSolAddr(spyAddress) === svm ? spyAddress : undefined
      return { address, isConnected: !!address }
    }
    const address = svm ? sol : evm
    return { address, isConnected: !!address }
  }, [isSpyMode, spyAddress, svm, sol, evm])
}

/** The read account of each VM — for views whose selection spans both (Unified). */
export interface VmAccounts {
  evm?: string
  sol?: string
}

/** `useSpyAccount` for both VMs at once, same spy rules. */
export function useVmAccounts(): VmAccounts {
  const { address: evm } = useSpyAccount()
  const { address: sol } = useSpyAccount(SOLANA_CHAIN_ID)
  return useMemo(() => ({ evm, sol }), [evm, sol])
}

/** The account that reads `chainId`: the Solana one on `solana`, the EVM one elsewhere. */
export const accountOn = (accounts: VmAccounts, chainId: string): string | undefined =>
  isSvmChain(chainId) ? accounts.sol : accounts.evm
