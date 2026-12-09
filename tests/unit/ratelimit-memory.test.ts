import { beforeEach, describe, expect, it } from "vitest";
import { matchRateRule, memoryBucketCount, rateLimit, resetMemoryBuckets } from "../../worker/api/ratelimit.js";

describe("worker/api/ratelimit · 社交限流规则与内存降级稳定性", () => {
  beforeEach(() => {
    resetMemoryBuckets();
  });

  it("精确匹配新增社交写接口限流规则", () => {
    expect(matchRateRule("/api/community/moments", "POST").rule).toBe("community-moment");
    expect(matchRateRule("/api/community/moments/abc/replies", "POST").rule).toBe("community-moment-reply");
    expect(matchRateRule("/api/community/messages/with/user-1", "POST").rule).toBe("community-message");
    expect(matchRateRule("/api/community/creators/user-1/block", "POST").rule).toBe("community-block");
    expect(matchRateRule("/api/community/creators/user-1/block", "DELETE").rule).toBe("community-block");
  });

  it("无 D1 降级时依赖内存桶稳定拦截超限请求", async () => {
    const req = new Request("https://guandao.xin/api/community/moments", {
      method: "POST",
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const rule = { rule: "test-social", label: "测试", limit: 2, windowMs: 60_000 };

    const r1 = await rateLimit({}, req, rule);
    const r2 = await rateLimit({}, req, rule);
    const r3 = await rateLimit({}, req, rule);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
    expect(memoryBucketCount()).toBe(1);
  });
});
