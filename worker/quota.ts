/**
 * AI 每日限流计数器。
 *
 * 全站只用一个 Durable Object 实例：三种额度要在同一处原子地「先全部检查、再一起扣」，
 * 分散到多个实例就会出现扣了设备额度却被全站上限拒绝的情况。
 *
 * 不保存原始 IP，只存加了当日随机盐的哈希；换日后第一次请求会清空前一天的全部数据。
 */

interface QuotaStorage {
  get(key: string): Promise<unknown>;
  put(entries: Record<string, unknown>): Promise<void>;
  deleteAll(): Promise<void>;
}

export interface QuotaNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string, init: RequestInit): Promise<Response> };
}

export interface RequestQuota {
  bucket: "ai" | "diagnose";
  deviceId: string;
  deviceLimit: number;
  ip: string;
  /** null 表示不限 */
  ipLimit: number | null;
  llmLimit: number;
}

export type RequestVerdict = "ok" | "device" | "ip" | "llm";

type QuotaOperation =
  | ({ op: "request" } & RequestQuota)
  | { op: "llm"; llmLimit: number };

/** IPv6 用户通常独占整个 /64，逐个地址计数等于没有限制 */
export function ipBucket(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = ip.includes("::") ? Array(Math.max(0, 8 - left.length - right.length)).fill("0") : [];
  return [...left, ...zeros, ...right]
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":");
}

async function hashIp(ip: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}|${ipBucket(ip)}`)
  );
  return [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export class QuotaCounter {
  private storage: QuotaStorage;

  constructor(state: { storage: QuotaStorage }) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    const operation = (await request.json()) as QuotaOperation;
    const salt = await this.saltForToday();
    const verdict =
      operation.op === "llm"
        ? await this.takeLLMCall(operation.llmLimit)
        : await this.takeRequest(operation, await hashIp(operation.ip, salt));
    return Response.json({ verdict });
  }

  private async saltForToday(): Promise<string> {
    const today = new Date().toISOString().split("T")[0];
    if ((await this.storage.get("day")) === today) {
      return (await this.storage.get("salt")) as string;
    }
    const salt = crypto.randomUUID();
    await this.storage.deleteAll();
    await this.storage.put({ day: today, salt });
    return salt;
  }

  private async count(key: string): Promise<number> {
    return Number((await this.storage.get(key)) || 0);
  }

  // 下面两个方法从读到写之间只等待存储操作，Durable Object 的 input gate
  // 会保证期间不插入别的请求。中间不要加 fetch、crypto 之类的 await。

  private async takeRequest(quota: RequestQuota, ipHash: string): Promise<RequestVerdict> {
    const deviceKey = `device:${quota.bucket}:${quota.deviceId}`;
    const ipKey = `ip:${ipHash}`;
    const llm = await this.count("llm");
    const ip = await this.count(ipKey);
    const device = await this.count(deviceKey);

    if (llm >= quota.llmLimit) return "llm";
    if (device >= quota.deviceLimit) return "device";
    if (quota.ipLimit !== null && ip >= quota.ipLimit) return "ip";

    const updates: Record<string, number> = { [deviceKey]: device + 1 };
    if (quota.ipLimit !== null) updates[ipKey] = ip + 1;
    await this.storage.put(updates);
    return "ok";
  }

  private async takeLLMCall(limit: number): Promise<RequestVerdict> {
    const llm = await this.count("llm");
    if (llm >= limit) return "llm";
    await this.storage.put({ llm: llm + 1 });
    return "ok";
  }
}

async function send(
  namespace: QuotaNamespace | undefined,
  operation: QuotaOperation
): Promise<RequestVerdict> {
  if (!namespace) throw new Error("QUOTA binding missing");
  const stub = namespace.get(namespace.idFromName("global"));
  const response = await stub.fetch("https://quota/", {
    method: "POST",
    body: JSON.stringify(operation),
  });
  if (!response.ok) throw new Error(`Quota counter ${response.status}`);
  return ((await response.json()) as { verdict: RequestVerdict }).verdict;
}

export function consumeRequest(
  namespace: QuotaNamespace | undefined,
  quota: RequestQuota
): Promise<RequestVerdict> {
  return send(namespace, { op: "request", ...quota });
}

export async function consumeLLMCall(
  namespace: QuotaNamespace | undefined,
  llmLimit: number
): Promise<boolean> {
  return (await send(namespace, { op: "llm", llmLimit })) === "ok";
}
