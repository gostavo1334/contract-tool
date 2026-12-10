import "server-only";
import { supabase } from "@/lib/supabase";
import { type Branch, type ContractRecord } from "@/lib/shared";
import { CACHE_KEYS, CACHE_TTL, cacheDel, cacheGetOrSet } from "@/lib/cache";
import { getContractNumbersForSeq } from "./contracts";

export async function getRawBranches(): Promise<Branch[]> {
  return cacheGetOrSet<Branch[]>(
    CACHE_KEYS.branchesAll,
    CACHE_TTL.BRANCHES,
    async () => {
      const { data, error } = await supabase
        .from("branches")
        .select("*")
        .order("code", { ascending: true });
      if (error) throw error;
      return (data || []) as Branch[];
    }
  );
}

export async function getBranchByCode(code: string): Promise<Branch | null> {
  const normalized = (code || "").trim().toUpperCase();
  if (!normalized) return null;
  const branches = await getRawBranches();
  return branches.find((b) => b.code.toUpperCase() === normalized) ?? null;
}

export function computeNextContractNo(
  branches: Branch[],
  contracts: Pick<ContractRecord, "contract_no">[]
): Branch[] {
  return branches.map((b) => {
    const code = b.code.toUpperCase();
    let maxHist = 0;
    for (const c of contracts) {
      const cno = (c.contract_no || "").toUpperCase();
      if (cno.startsWith(code)) {
        const numPart = parseInt(cno.slice(code.length), 10);
        if (!isNaN(numPart) && numPart > maxHist) {
          maxHist = numPart;
        }
      }
    }
    const nextNum = Math.max(b.next_seq || 1, maxHist + 1);
    return {
      ...b,
      next_contract_no: `${code}${String(nextNum).padStart(3, "0")}`,
    };
  });
}

export async function getBranchesWithNextNo(): Promise<Branch[]> {
  const [branches, contractNos] = await Promise.all([
    getRawBranches(),
    getContractNumbersForSeq(),
  ]);
  return computeNextContractNo(branches, contractNos);
}

export async function invalidateBranchesCache(): Promise<void> {
  await cacheDel(CACHE_KEYS.branchesAll);
}
