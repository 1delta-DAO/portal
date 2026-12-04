/**
 * The Solana wallet, over the Wallet Standard.
 *
 * No SDK: the standard is a small window-event protocol — the app announces
 * itself (`wallet-standard:app-ready`) and every installed wallet (Phantom,
 * Solflare, Backpack, …) hands over its wallet object; each exposes
 * `standard:connect`, `solana:signAndSendTransaction` and friends. Pulling
 * `@solana/web3.js` in for this would be hundreds of kB for calls the wallet
 * makes itself; the only encoding the app needs (base58) is `utils/address.ts`.
 *
 * One store outside React: the connected account survives whichever component
 * opened it, and `useSolWallet` is a `useSyncExternalStore` view of it.
 *
 * One account per VM: this is the Solana one, wagmi keeps the EVM one, and the
 * chain being viewed decides which one is "you" (`useSpyAccount(chainId)`).
 * Like wagmi here, this is a WALLET layer only — it connects and signs; every
 * number on screen still comes from the backend.
 */
import { useSyncExternalStore } from 'react'
import { BRAND } from '../config/brand'

// ---------------------------------------------------------------------------
// Wallet-standard shapes (the parts used)
// ---------------------------------------------------------------------------

export interface SolAccount {
  address: string
  publicKey: Uint8Array
  chains: readonly string[]
  features: readonly string[]
}
interface ConnectFeature {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly SolAccount[] }>
}
interface DisconnectFeature {
  disconnect(): Promise<void>
}
interface EventsFeature {
  on(event: 'change', cb: (p: { accounts?: readonly SolAccount[] }) => void): () => void
}
interface SignAndSendFeature {
  signAndSendTransaction(input: {
    transaction: Uint8Array
    account: SolAccount
    chain: string
  }): Promise<readonly { signature: Uint8Array }[]>
}
export interface StdWallet {
  name: string
  icon: string
  chains: readonly string[]
  accounts: readonly SolAccount[]
  features: Record<string, unknown>
}
const feature = <T>(w: StdWallet, name: string) => w.features[name] as T | undefined

export const SOLANA_MAINNET = 'solana:mainnet'

/** A wallet this app can use: it talks Solana mainnet and can connect and sign-and-send. */
const usable = (w: StdWallet) =>
  w.chains.some((c) => c === SOLANA_MAINNET) &&
  !!feature(w, 'standard:connect') &&
  !!feature(w, 'solana:signAndSendTransaction')

const mainnetAccount = (accounts: readonly SolAccount[]) =>
  accounts.find((x) => x.chains.some((c) => c === SOLANA_MAINNET)) ?? accounts[0] ?? null

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

interface State {
  wallets: StdWallet[]
  wallet: StdWallet | null
  account: SolAccount | null
  /** connect() rejected or threw — shown by the connect menu, cleared on the next attempt */
  error: string | null
}
let state: State = { wallets: [], wallet: null, account: null, error: null }
const subs = new Set<() => void>()
const emit = () => {
  for (const f of subs) f()
}
const set = (p: Partial<State>) => {
  state = { ...state, ...p }
  emit()
}

// The wallet last connected reconnects silently on the next visit, the way
// wagmi restores its connector.
const LS = `${BRAND.storagePrefix}solwallet`
const remembered = () => {
  try {
    return localStorage.getItem(LS) ?? undefined
  } catch {
    return undefined
  }
}
const remember = (name: string | null) => {
  try {
    if (name) localStorage.setItem(LS, name)
    else localStorage.removeItem(LS)
  } catch {
    /* private mode — the wallet simply is not remembered */
  }
}

function registered(w: StdWallet) {
  if (!usable(w) || state.wallets.some((x) => x.name === w.name)) return
  state = { ...state, wallets: [...state.wallets, w] }
  // A decline of the silent reconnect is simply "not connected".
  if (!state.account && w.name === remembered()) void connectSol(w, true).catch(() => {})
  // Account changes made in the wallet's own UI (switch, revoke) land in the store.
  feature<EventsFeature>(w, 'standard:events')?.on('change', (p) => {
    if (state.wallet?.name !== w.name || !p.accounts) return
    const a = mainnetAccount(p.accounts)
    set({ account: a, ...(a ? {} : { wallet: null }) })
  })
  emit()
}

let started = false
function start() {
  if (started || typeof window === 'undefined') return
  started = true
  const api = {
    register: (...ws: StdWallet[]) => {
      ws.forEach(registered)
      return () => {}
    },
  }
  // Wallets that load after the app announce themselves with this event…
  window.addEventListener('wallet-standard:register-wallet', (e) => {
    try {
      ;(e as CustomEvent<(a: typeof api) => void>).detail(api)
    } catch {
      /* a misbehaving wallet is not this app's crash */
    }
  })
  // …and the ones already loaded answer this one.
  try {
    window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }))
  } catch {
    /* old browser */
  }
}

// ---------------------------------------------------------------------------
// Connect / disconnect
// ---------------------------------------------------------------------------

export async function connectSol(w: StdWallet, silent = false): Promise<SolAccount | null> {
  set({ error: null })
  try {
    const r = await feature<ConnectFeature>(w, 'standard:connect')!.connect(
      silent ? { silent: true } : undefined
    )
    const a = mainnetAccount(r.accounts)
    if (a) {
      set({ wallet: w, account: a })
      remember(w.name)
    }
    return a
  } catch (e) {
    if (!silent) set({ error: (e as Error).message || 'The wallet declined' })
    throw e
  }
}

export function disconnectSol() {
  const w = state.wallet
  set({ wallet: null, account: null, error: null })
  remember(null)
  if (w)
    void feature<DisconnectFeature>(w, 'standard:disconnect')
      ?.disconnect()
      .catch(() => {})
}

// ---------------------------------------------------------------------------
// Signing
// ---------------------------------------------------------------------------

/**
 * Sign and send one serialized transaction (the API's base64 `transaction`
 * field, decoded). The wallet signs AND broadcasts; what comes back is the
 * raw signature, `base58Encode` it for the explorer and the status poll.
 *
 * The blob PERISHES (~60–90 s blockhash): on an expiry error the caller
 * re-calls the action endpoint for a fresh one — never this function with
 * the old bytes.
 */
export async function solSignAndSend(tx: Uint8Array): Promise<Uint8Array> {
  const { wallet, account } = state
  if (!wallet || !account) throw new Error('Connect a Solana wallet first')
  const out = await feature<SignAndSendFeature>(
    wallet,
    'solana:signAndSendTransaction'
  )!.signAndSendTransaction({ transaction: tx, account, chain: SOLANA_MAINNET })
  if (!out[0]?.signature) throw new Error('The wallet returned no signature')
  return out[0].signature
}

// ---------------------------------------------------------------------------
// The React view
// ---------------------------------------------------------------------------

const subscribe = (f: () => void) => {
  start()
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
const snapshot = () => state

/** The discovered wallets and the connected Solana account. Mounting anywhere starts discovery. */
export function useSolWallet(): State & {
  connect: typeof connectSol
  disconnect: typeof disconnectSol
} {
  const s = useSyncExternalStore(subscribe, snapshot)
  return { ...s, connect: connectSol, disconnect: disconnectSol }
}

/** The connected Solana address outside React. */
export const solAddress = () => state.account?.address
