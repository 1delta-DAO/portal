/**
 * The one Solana RPC consumer — what `publicClient.ts` is for EVM. Every
 * number on screen comes from the backend; the ONLY chain read is following a
 * sent signature to `confirmed`, so the post-transaction refresh reads state
 * that includes it.
 *
 * Reads rotate over public endpoints that serve browsers (CORS, no key), so no
 * single free tier's rate limit stalls a confirmation: one that fails (403,
 * 429, network) sits out a cooldown while the rest carry on. `VITE_RPC_SOLANA`
 * (a keyed node) is always asked first.
 *
 * Not in the list: `api.mainnet-beta.solana.com`, which answers 403 to every
 * browser request.
 */
const KEYED = (import.meta.env.VITE_RPC_SOLANA as string | undefined)?.trim() || undefined
const PUBLIC = [
  'https://solana-rpc.publicnode.com',
  'https://public.rpc.solanavibestation.com',
  'https://solana.leorpc.com/?api_key=FREE',
  'https://api.tatum.io/v3/blockchain/node/solana-mainnet',
]
const COOLDOWN_MS = 60_000
const benched = new Map<string, number>()
let seq = 0
let turn = 0

async function call<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++seq, method, params }),
    signal: AbortSignal.timeout(8_000),
  })
  const j = (await r.json().catch(() => ({}))) as { result?: T; error?: { message?: string } }
  if (j.error || !r.ok || !('result' in j)) {
    throw new Error(j.error?.message || `${method}: HTTP ${r.status}`)
  }
  return j.result as T
}

/** The keyed node, then the public ones from the next in turn; benched ones only once every other has failed. */
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const start = turn++ % PUBLIC.length
  const ring = [...PUBLIC.slice(start), ...PUBLIC.slice(0, start)]
  const now = Date.now()
  const fresh = (u: string) => (benched.get(u) ?? 0) <= now
  const order = [...(KEYED ? [KEYED] : []), ...ring.filter(fresh), ...ring.filter((u) => !fresh(u))]
  let last: unknown
  for (const url of order) {
    try {
      const v = await call<T>(url, method, params)
      benched.delete(url)
      return v
    } catch (e) {
      last = e
      benched.set(url, Date.now() + COOLDOWN_MS)
    }
  }
  throw last
}

interface SigStatus {
  slot: number
  confirmations: number | null
  err: unknown
  confirmationStatus?: 'processed' | 'confirmed' | 'finalized'
}

/** One signature's status; `null` while the cluster has not seen it. */
async function getSignatureStatus(signature: string): Promise<SigStatus | null> {
  const r = await rpc<{ value: (SigStatus | null)[] }>('getSignatureStatuses', [
    [signature],
    { searchTransactionHistory: true },
  ])
  return r.value?.[0] ?? null
}

/**
 * Poll a signature until it is `confirmed` (or `finalized`). Throws when it
 * landed with an error — the Solana analogue of a revert. Resolves `false`
 * when it was not seen confirmed within `timeoutMs`: a blockhash outlives
 * ~90 s, so by then it has either landed or expired, and the caller treats
 * that like an EVM receipt poll that gave up (refresh anyway).
 */
export async function waitForSolSignature(
  signature: string,
  { timeoutMs = 120_000, intervalMs = 2_000 } = {}
): Promise<boolean> {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    const s = await getSignatureStatus(signature).catch(() => null)
    if (s?.err) throw new Error('The Solana transaction failed on chain')
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return true
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  return false
}
