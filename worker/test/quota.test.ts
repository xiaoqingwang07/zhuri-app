import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import worker, { QuotaCounter } from "../index.ts";
import { ipBucket } from "../quota.ts";

const TOKEN = "test-token";
const realFetch = globalThis.fetch;

let llmPrompts: string[] = [];
let quotaData: Map<string, unknown>;

function fakeQuota() {
  quotaData = new Map();
  const counter = new QuotaCounter({
    storage: {
      get: async (key: string) => quotaData.get(key),
      put: async (entries: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(entries)) quotaData.set(key, value);
      },
      deleteAll: async () => quotaData.clear(),
    },
  });
  return {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: (url: string, init: RequestInit) => counter.fetch(new Request(url, init)),
    }),
  };
}

function fakeEnv(overrides: Record<string, unknown> = {}) {
  const kv = new Map<string, string>();
  return {
    API_KEY: "fake",
    APP_TOKEN: TOKEN,
    QUOTA: fakeQuota(),
    ZHURI_DB: {
      get: async (key: string) => kv.get(key) ?? null,
      put: async (key: string, value: string) => void kv.set(key, value),
      delete: async (key: string) => void kv.delete(key),
    },
    ...overrides,
  };
}

async function call(
  env: ReturnType<typeof fakeEnv>,
  path: string,
  body: unknown,
  { device = "device-0001", ip = "203.0.113.1" } = {}
) {
  const pending: Promise<unknown>[] = [];
  const response = await worker.fetch(
    new Request(`https://worker.test${path}`, {
      method: "POST",
      headers: { "x-app-token": TOKEN, "x-device-id": device, "CF-Connecting-IP": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
    { waitUntil: (promise: Promise<unknown>) => void pending.push(promise) }
  );
  const data = JSON.parse(await response.text());
  await Promise.all(pending);
  return { status: response.status, data };
}

const COACH = { persona: "gentle", goalName: "读书", todayTask: "读第一章" };
const DIAGNOSE = { goal: "读完红楼梦", totalDays: 7 };

beforeEach(() => {
  llmPrompts = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    llmPrompts.push(JSON.parse(String(init.body)).messages[1].content);
    return Response.json({ choices: [{ message: { content: '{"domainKey":"reading"}' } }] });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
});

test("同一设备超过每日上限后被拒，且不再调用模型", async () => {
  const env = fakeEnv();
  for (let i = 0; i < 10; i++) assert.equal((await call(env, "/coach", COACH)).status, 200);
  const blocked = await call(env, "/coach", COACH);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.data.code, "rate_limited");
  assert.equal(llmPrompts.length, 10);
});

test("/diagnose 有上限，但不占用生成计划的额度", async () => {
  const env = fakeEnv();
  for (let i = 0; i < 10; i++) assert.equal((await call(env, "/diagnose", DIAGNOSE)).status, 200);
  assert.equal((await call(env, "/diagnose", DIAGNOSE)).status, 429);
  assert.equal((await call(env, "/coach", COACH)).status, 200);
});

test("更换设备 ID 绕不过 IP 上限，其他 IP 不受影响", async () => {
  const env = fakeEnv({ IP_DAILY_LIMIT: "3" });
  for (let i = 0; i < 3; i++) {
    assert.equal((await call(env, "/coach", COACH, { device: `rotating-${i}` })).status, 200);
  }
  assert.equal((await call(env, "/coach", COACH, { device: "rotating-9" })).status, 429);
  assert.equal(
    (await call(env, "/coach", COACH, { device: "rotating-9", ip: "203.0.113.2" })).status,
    200
  );
});

test("全站模型调用封顶，更换设备和 IP 也不能突破", async () => {
  const env = fakeEnv({ LLM_DAILY_CALL_LIMIT: "2" });
  for (let i = 0; i < 2; i++) {
    await call(env, "/coach", COACH, { device: `device-${i}xx`, ip: `198.51.100.${i}` });
  }
  const blocked = await call(env, "/coach", COACH, { device: "device-new", ip: "198.51.100.9" });
  assert.equal(blocked.status, 503);
  assert.equal(blocked.data.code, "budget_exhausted");
  assert.equal(llmPrompts.length, 2);
});

test("一次生成中途用完全站额度时，流里返回错误且不再调用模型", async () => {
  const env = fakeEnv({ LLM_DAILY_CALL_LIMIT: "1" });
  const result = await call(env, "/", DIAGNOSE);
  assert.match(result.data.error, /名额已用完/);
  assert.equal(llmPrompts.length, 1);
});

test("上限设为 0 时停用 AI，写错时回到默认值", async () => {
  assert.equal((await call(fakeEnv({ LLM_DAILY_CALL_LIMIT: "0" }), "/coach", COACH)).status, 503);
  assert.equal((await call(fakeEnv({ LLM_DAILY_CALL_LIMIT: "abc" }), "/coach", COACH)).status, 200);
});

test("计数器缺失时拒绝服务，不会变成不限量", async () => {
  const result = await call(fakeEnv({ QUOTA: undefined }), "/coach", COACH);
  assert.equal(result.status, 503);
  assert.equal(llmPrompts.length, 0);
});

test("无效请求被拒，且不消耗额度", async () => {
  const env = fakeEnv();
  assert.equal((await call(env, "/coach", "{")).status, 400);
  assert.equal((await call(env, "/coach", "null")).status, 400);
  assert.equal((await call(env, "/unknown", COACH)).status, 404);
  assert.equal((await call(env, "/diagnose", { goal: "读书", totalDays: 9999 })).status, 400);
  assert.equal((await call(env, "/coach", { ...COACH, pad: "x".repeat(300_000) })).status, 413);
  assert.equal((await call(env, "/coach", COACH, { device: "x".repeat(65) })).status, 400);
  assert.equal(quotaData.size, 0);
});

test("超长输入会被截断后再进 prompt", async () => {
  const env = fakeEnv();
  await call(env, "/coach", { ...COACH, goalName: "长".repeat(20_000), streak: "长".repeat(20_000) });
  await call(env, "/diagnose", { ...DIAGNOSE, goal: "长".repeat(20_000) });
  assert.equal(llmPrompts.length, 2);
  for (const prompt of llmPrompts) assert.ok(prompt.length < 1000, `prompt 长 ${prompt.length}`);
});

test("365 天目标落后后延长到 368 天仍能重排", async () => {
  const result = await call(fakeEnv(), "/adjust", {
    goal: "读完红楼梦",
    totalDays: 365,
    remainingDays: 368,
    remainingTasks: Array.from({ length: 365 }, () => ({ task: "读一回", pages: "1回" })),
    rescueMode: "relaxed",
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.error, undefined);
});

test("换日后额度重置，旧数据清空，存储里没有原始 IP", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-23T23:59:00Z") });
  const env = fakeEnv({ IP_DAILY_LIMIT: "1" });
  assert.equal((await call(env, "/coach", COACH)).status, 200);
  assert.equal((await call(env, "/coach", COACH)).status, 429);
  assert.ok(!JSON.stringify([...quotaData]).includes("203.0.113.1"));
  const oldKeys = [...quotaData.keys()].filter((key) => key.startsWith("ip:"));

  mock.timers.setTime(new Date("2026-12-24T00:01:00Z").getTime());
  assert.equal((await call(env, "/coach", COACH)).status, 200);
  for (const key of oldKeys) assert.ok(!quotaData.has(key));
});

test("IPv6 按 /64 归并", () => {
  assert.equal(ipBucket("2001:db8:1:2:aaaa::1"), ipBucket("2001:0db8:1:2:bbbb:cccc:dddd:eeee"));
  assert.notEqual(ipBucket("2001:db8:1:2::1"), ipBucket("2001:db8:1:3::1"));
  assert.equal(ipBucket("2001:db8::1"), "2001:db8:0:0");
  assert.equal(ipBucket("203.0.113.1"), "203.0.113.1");
});
