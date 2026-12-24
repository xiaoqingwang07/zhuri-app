import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../index.ts";

const APP_TOKEN = "public-app-token";
const ADMIN_TOKEN = "admin:secret";

function get(path: string, headers: Record<string, string>, adminToken?: string) {
  const env = {
    API_KEY: "fake",
    APP_TOKEN,
    ADMIN_TOKEN: adminToken,
    ZHURI_DB: { get: async () => null, put: async () => {}, delete: async () => {} },
  };
  return worker.fetch(new Request(`https://worker.test${path}`, { headers }), env, {
    waitUntil: () => {},
  });
}

const basic = (password: string) => ({ Authorization: `Basic ${btoa(`me:${password}`)}` });

for (const path of ["/stats", "/errors"]) {
  test(`${path} 不接受 app token 或错误密码`, async () => {
    const attempts: Record<string, string>[] = [
      {},
      { "x-app-token": APP_TOKEN },
      basic(APP_TOKEN),
      { Authorization: "Basic %%%" },
    ];
    for (const headers of attempts) {
      const response = await get(path, headers, ADMIN_TOKEN);
      assert.equal(response.status, 401);
      assert.match(response.headers.get("WWW-Authenticate") ?? "", /^Basic /);
    }
  });

  test(`${path} 凭管理密钥可读，未配置密钥时关闭`, async () => {
    assert.equal((await get(path, basic(ADMIN_TOKEN), ADMIN_TOKEN)).status, 200);
    assert.equal((await get(path, basic(""), undefined)).status, 401);
    assert.equal((await get(path, basic(""), "")).status, 401);
  });
}
