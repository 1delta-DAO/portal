import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../sdk/http'
import { getChainName } from '../lib/lib-utils'
import { chainLogoUrl } from '../config/assets'
import { SOLANA_CHAIN_ID } from '../config/flags'

export interface ChainMeta {
  chainId: string
  name: string
  logoURI: string
}

interface ChainsData {
  count: number
  items: unknown[]
}

const enrich = (chainId: string): ChainMeta => ({
  chainId,
  name: getChainName(chainId),
  logoURI: chainLogoUrl(chainId),
})

const DEFAULT_CHAINS: ChainMeta[] = [enrich('1')]

/**
 * `/v1/data/chains` lists the EVM chains only, while the data and action
 * endpoints serve `solana` too — so it is appended here. Never twice: should the endpoint start listing it, that row wins.
 */
const withSolana = (chains: ChainMeta[]): ChainMeta[] =>
  !chains.some((c) => c.chainId === SOLANA_CHAIN_ID) ? [...chains, enrich(SOLANA_CHAIN_ID)] : chains

const isChainMeta = (v: unknown): v is ChainMeta =>
  typeof v === 'object' && v !== null && 'chainId' in v

export function useChains(): { chains: ChainMeta[]; isLoading: boolean } {
  const { data, isLoading } = useQuery<ChainMeta[]>({
    queryKey: ['chains'],
    queryFn: async () => {
      const data = await apiFetch<ChainsData>('/v1/data/chains')
      const items = data?.items
      if (!Array.isArray(items)) return withSolana(DEFAULT_CHAINS)

      const chains = items.map((item) => {
        if (typeof item === 'string') return enrich(item)
        if (isChainMeta(item)) {
          return {
            chainId: String(item.chainId),
            name: item.name ?? getChainName(String(item.chainId)),
            logoURI: item.logoURI ?? chainLogoUrl(item.chainId),
          }
        }
        return enrich(String(item))
      })
      return withSolana(chains)
    },
    staleTime: 5 * 60_000,
  })

  return { chains: data ?? DEFAULT_CHAINS, isLoading }
}
