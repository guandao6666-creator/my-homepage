import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../../worker/api/auth/crypto.js";
import { toPublicUser } from "../../worker/api/auth/store.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";

describe("email auth · PBKDF2 密码哈希与限流规则", () => {
  it("PBKDF2-SHA256 正确哈希并校验密码，且每次随机盐不同", async () => {
    const h1 = await hashPassword("Guandao2026!");
    const h2 = await hashPassword("Guandao2026!");
    expect(h1).toMatch(/^pbkdf2_sha256\$100000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(h1).not.toBe(h2);

    expect(await verifyPassword("Guandao2026!", h1)).toBe(true);
    expect(await verifyPassword("Guandao2026!", h2)).toBe(true);
    expect(await verifyPassword("WrongPass123", h1)).toBe(false);
    expect(await verifyPassword("Guandao2026!", "invalid-format")).toBe(false);
  });

  it("邮箱注册、登录与密码修改接口命中独立防爆破限流规则", () => {
    expect(matchRateRule("/api/auth/register", "POST").rule).toBe("auth-register");
    expect(matchRateRule("/api/auth/login", "POST").rule).toBe("auth-login");
    expect(matchRateRule("/api/auth/password", "POST").rule).toBe("auth-password");
  });

  it("toPublicUser 正确暴露 hasPassword 且不泄露 password_hash", () => {
    const emailUser = toPublicUser({
      id: "u1",
      email: "test@example.com",
      auth_provider: "email",
      password_hash: "pbkdf2_sha256$100000$salt$hash",
      display_name: "测试号",
      role: "member",
      created_at: 1,
      last_login_at: 2,
    });
    expect(emailUser).toMatchObject({ authProvider: "email", hasPassword: true, email: "test@example.com" });
    expect("password_hash" in (emailUser as Record<string, unknown>)).toBe(false);

    const ghUser = toPublicUser({
      id: "u2",
      email: "123+gh@users.noreply.github.com",
      github_id: "123",
      github_username: "ghuser",
      auth_provider: "github",
      password_hash: null,
      display_name: "GH",
      role: "member",
      created_at: 1,
      last_login_at: 2,
    });
    expect(ghUser).toMatchObject({ authProvider: "github", hasPassword: false, githubUsername: "ghuser" });
  });
});
