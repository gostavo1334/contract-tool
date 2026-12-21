export const CACHE_TTL = {
  BRANCHES: 600,     // 10 minutes
  SETTINGS: 600,     // 10 minutes
  AUTH_USERS: 300,   // 5 minutes
  CONTRACTS: 60,     // 1 minute (versioned, invalidated on write)
  AGENTS: 60,        // 1 minute (versioned, invalidated on write)
} as const;

export const CACHE_NAMESPACES = {
  CONTRACTS: "contracts",
  AGENTS: "agents",
} as const;

export const CACHE_KEYS = {
  branchesAll: "mfe:branches:all",
  settingsAll: "mfe:settings:all",
  authUsers: "mfe:auth:users",
  activeSession: (username: string) => `mfe:auth:session:${username.trim().toLowerCase()}`,
  version: (namespace: string) => `mfe:ver:${namespace}`,
  contractsRecent: (ver: number, branch: string | null, limit: number) =>
    `mfe:contracts:v${ver}:recent:${branch || "ALL"}:${limit}`,
  contractsSeq: (ver: number) => `mfe:contracts:v${ver}:seq`,
  agentsPage: (ver: number, branch: string | null, offset: number, limit: number, q: string) =>
    `mfe:agents:v${ver}:page:${branch || "ALL"}:${offset}:${limit}:${encodeURIComponent(q.toLowerCase())}`,
} as const;
