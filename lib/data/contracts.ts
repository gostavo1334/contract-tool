import "server-only";
import { supabase } from "@/lib/supabase";
import { type ContractRecord } from "@/lib/shared";
import {
  CACHE_KEYS,
  CACHE_NAMESPACES,
  CACHE_TTL,
  bumpCacheVersion,
  cacheGetOrSet,
  getCacheVersion,
} from "@/lib/cache";

export async function getRecentContracts(
  userBranch: string | null,
  limit = 50
): Promise<ContractRecord[]> {
  const ver = await getCacheVersion(CACHE_NAMESPACES.CONTRACTS);
  const key = CACHE_KEYS.contractsRecent(ver, userBranch, limit);

  return cacheGetOrSet<ContractRecord[]>(key, CACHE_TTL.CONTRACTS, async () => {
    let query = supabase
      .from("contracts")
      .select("*")
      .order("id", { ascending: false });

    if (userBranch) {
      query = query.eq("branch_code", userBranch);
    }

    const { data, error } = await query.limit(limit);
    if (error) throw error;
    return (data || []) as ContractRecord[];
  });
}

export async function getContractNumbersForSeq(): Promise<
  Pick<ContractRecord, "contract_no" | "branch_code">[]
> {
  const ver = await getCacheVersion(CACHE_NAMESPACES.CONTRACTS);
  const key = CACHE_KEYS.contractsSeq(ver);

  return cacheGetOrSet(key, CACHE_TTL.CONTRACTS, async () => {
    const { data, error } = await supabase
      .from("contracts")
      .select("contract_no, branch_code");
    if (error) throw error;
    return (data || []) as Pick<ContractRecord, "contract_no" | "branch_code">[];
  });
}

export async function invalidateContractsCache(): Promise<void> {
  await bumpCacheVersion(CACHE_NAMESPACES.CONTRACTS);
}
