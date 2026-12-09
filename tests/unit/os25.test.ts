import { describe, expect, it } from "vitest";
import { computeLineDiff, formatUnifiedDiff, runRegexLab } from "../../src/lib/os25/difflab";
import {
  estimateEntropyBits,
  generatePassphrase,
  generatePassword,
  generateSecretKey,
} from "../../src/lib/os25/passgen";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";

describe("2.5 · Diff & Regex Lab 纯函数", () => {
  it("LCS 行级 Diff 正确识别新增、删除与未变更行并输出 Unified Diff", () => {
    const diff = computeLineDiff("a\nb\nc", "a\nb2\nc\nd");
    expect(diff.map((d) => `${d.kind}:${d.text}`)).toEqual(["same:a", "del:b", "add:b2", "same:c", "add:d"]);
    expect(formatUnifiedDiff(diff)).toBe("  a\n- b\n+ b2\n  c\n+ d");
  });

  it("支持忽略空白与忽略大小写比对", () => {
    const diff = computeLineDiff("  Hello   World ", "hello world", { ignoreCase: true, ignoreSpace: true });
    expect(diff).toHaveLength(1);
    expect(diff[0].kind).toBe("same");
  });

  it("正则实验室正确提取捕获组、执行替换并安全拦截非法正则", () => {
    const ok = runRegexLab("(\\d{4})-(\\d{2})", "g", "date: 2026-11 and 2027-01", "$1/$2");
    expect(ok.ok).toBe(true);
    expect(ok.matches).toHaveLength(2);
    expect(ok.matches[0].groups).toEqual(["2026", "11"]);
    expect(ok.replaced).toBe("date: 2026/11 and 2027/01");

    const bad = runRegexLab("[unclosed", "g", "abc");
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();
  });
});

describe("2.5 · Password Studio 纯函数与清单注册", () => {
  it("生成强密码满足长度、字符集与排除易混淆字符约束", () => {
    const pw = generatePassword({
      length: 24,
      upper: true,
      lower: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    });
    expect(pw).toHaveLength(24);
    expect(/[0O1lI|]/.test(pw)).toBe(false);
    expect(estimateEntropyBits(pw).level).toBe("excellent");
  });

  it("生成词组密码与各类开发者密钥格式正确", () => {
    const phrase = generatePassphrase(4, "-", true);
    expect(phrase.split("-")).toHaveLength(5);

    expect(generateSecretKey("hex256")).toMatch(/^[0-9a-f]{64}$/);
    expect(generateSecretKey("apikey")).toMatch(/^gd_live_[A-Za-z0-9_-]{36}$/);
    expect(generateSecretKey("uuid")).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("2.5 新应用 difflab 与 passgen 已登记到系统清单", () => {
    expect(MANIFEST_BY_ID.difflab?.entry).toBe("os25/difflab");
    expect(MANIFEST_BY_ID.passgen?.entry).toBe("os25/passgen");
  });
});
