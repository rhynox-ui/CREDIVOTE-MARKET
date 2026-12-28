import {fallback, http} from "viem";
/** Base's own public address first. It is limited, so others take over when it says no. */
export const BASE_RPC = ["https://mainnet.base.org", "https://base-rpc.publicnode.com", "https://base.drpc.org"];
export const transport = (own?: string) => fallback([...(own ? [own] : []), ...BASE_RPC].map((u) => http(u, {timeout: 8000, retryCount: 1})), {retryCount: 1});
