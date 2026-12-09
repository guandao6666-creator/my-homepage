import { describe, expect, it } from "vitest";
import { isTransientDbError, withDbRetry } from "../../worker/api/db.js";
import { ApiError } from "../../worker/api/http.js";

describe("worker/api/db · D1 瞬时故障识别与重试", () => {
  it("准确识别可重试的 D1 / SQLite 瞬时错误", () => {
    expect(isTransientDbError(new Error("D1_ERROR: SQLITE_BUSY: database is locked"))).toBe(true);
    expect(isTransientDbError(new Error("D1_ERROR: overloaded, please retry"))).toBe(true);
    expect(isTransientDbError(new Error("Network connection lost"))).toBe(true);
    expect(isTransientDbError(new Error("Request timed out"))).toBe(true);
  });

  it("绝不将业务 ApiError 或约束冲突判定为瞬时错误", () => {
    expect(isTransientDbError(new ApiError("CONFLICT", "已存在", 409))).toBe(false);
    expect(isTransientDbError(new Error("UNIQUE constraint failed: users.id"))).toBe(false);
    expect(isTransientDbError(new Error("FOREIGN KEY constraint failed"))).toBe(false);
    expect(isTransientDbError(new Error("no such table: foo"))).toBe(false);
  });

  it("瞬时故障后按指数退避重试并在恢复后返回结果", async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await withDbRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error("SQLITE_BUSY: database is locked");
        return "ok";
      },
      {
        maxRetries: 2,
        baseDelayMs: 10,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);
    expect(delays).toEqual([10, 20]);
  });

  it("非瞬时错误立即抛出，不浪费重试次数", async () => {
    let calls = 0;
    await expect(
      withDbRetry(
        async () => {
          calls += 1;
          throw new Error("UNIQUE constraint failed");
        },
        { maxRetries: 2, sleep: async () => undefined },
      ),
    ).rejects.toThrow("UNIQUE constraint failed");
    expect(calls).toBe(1);
  });
});
