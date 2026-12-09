import { beforeEach, describe, expect, it } from "vitest";
import {
  apiRequest,
  breakerKeyFor,
  getBreakerState,
  listBreakerStates,
  NetError,
  recordBreakerFailure,
  recordBreakerSuccess,
  resetBreakers,
} from "../../src/lib/quality/net";

describe("src/lib/quality/net · 熔断器与弹性 apiRequest", () => {
  beforeEach(() => {
    resetBreakers();
  });

  it("按 API 服务前缀正确聚合熔断键", () => {
    expect(breakerKeyFor("/api/community/moments?page=1")).toBe("/api/community");
    expect(breakerKeyFor("https://guandao.xin/api/devices/heartbeat")).toBe("/api/devices");
    expect(breakerKeyFor("/api/health")).toBe("/api/health");
  });

  it("连续 5 次失败打开熔断，冷却后进入半开，成功后闭合恢复", () => {
    const key = "/api/community";
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) recordBreakerFailure(key, t0 + i);
    expect(getBreakerState(key, t0 + 10).status).toBe("closed");

    recordBreakerFailure(key, t0 + 20);
    const opened = getBreakerState(key, t0 + 100);
    expect(opened.status).toBe("open");
    expect(opened.retryAfterMs).toBeGreaterThan(0);

    expect(getBreakerState(key, t0 + 20_000).status).toBe("half_open");

    recordBreakerSuccess(key);
    expect(getBreakerState(key, t0 + 20_001).status).toBe("closed");
  });

  it("熔断打开期间 apiRequest 直接快速失败为 CIRCUIT_OPEN", async () => {
    const key = "/api/community";
    const now = Date.now();
    for (let i = 0; i < 5; i++) recordBreakerFailure(key, now);

    await expect(apiRequest("/api/community/moments")).rejects.toMatchObject({
      name: "NetError",
      code: "CIRCUIT_OPEN",
      status: 503,
      retryable: true,
    } satisfies Partial<NetError>);

    const states = listBreakerStates(now + 100);
    expect(states).toHaveLength(1);
    expect(states[0]).toMatchObject({ key: "/api/community", status: "open", failures: 5 });
  });
});
