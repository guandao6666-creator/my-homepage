import { describe, expect, it } from "vitest";
import {
  VAULT_CATEGORIES,
  normalizeVaultCategory,
  normalizeVaultLink,
  normalizeVaultTags,
} from "../../worker/api/community/vault.js";
import { matchRateRule } from "../../worker/api/ratelimit.js";
import {
  SHEET_TEMPLATES,
  colIndexToLabel,
  evaluateSheet,
  labelToColIndex,
  parseCsv,
  serializeCsv,
  sheetToMarkdown,
} from "../../src/lib/os35/sheets";
import {
  cardsToTsv,
  formatNextInterval,
  parseBatchCards,
  reviewCardSM2,
  type Flashcard,
} from "../../src/lib/os35/flashcards";
import {
  buildVCardPayload,
  buildWifiPayload,
  generateQrCode,
  qrToSvg,
} from "../../src/lib/os35/qr-engine";
import {
  computeTextStats,
  convertNamingCase,
  dedupeLines,
  extractEntities,
  panguSpacing,
} from "../../src/lib/os35/qrtool";
import {
  calculateCompound,
  calculateMortgage,
  estimateAnnualIncomeTax,
  evalMathExpression,
  settleGroupExpenses,
} from "../../src/lib/os35/finlab";
import { META_BY_ID } from "../../src/lib/os14/catalog";
import { MANIFEST_BY_ID } from "../../src/lib/os20/manifests";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";

describe("Guandao OS 1.6 · Prism Workbench", () => {
  describe("Community Vault 后端校验与限流", () => {
    it("支持 6 大高频实用分类并正确归一化", () => {
      expect(Object.keys(VAULT_CATEGORIES)).toEqual(["prompt", "snippet", "shortcut", "tool", "study", "life"]);
      expect(normalizeVaultCategory("SNIPPET")).toBe("snippet");
      expect(normalizeVaultCategory("unknown")).toBe("prompt");
    });

    it("严格校验外链协议仅允许空串或 https://", () => {
      expect(normalizeVaultLink("")).toBe("");
      expect(normalizeVaultLink("https://guandao.xin/docs")).toBe("https://guandao.xin/docs");
      expect(() => normalizeVaultLink("javascript:alert(1)")).toThrow();
      expect(() => normalizeVaultLink("http://insecure.example.com")).toThrow();
    });

    it("标签去重并裁剪至最多 3 个", () => {
      expect(normalizeVaultTags("#AI, prompt，效率, #ai, 多余标签")).toEqual(["AI", "prompt", "效率"]);
      expect(normalizeVaultTags(["git", "GIT", "linux", "cli", "extra"])).toEqual(["git", "linux", "cli"]);
    });

    it("限流规则准确命中 /api/community/vault", () => {
      expect(matchRateRule("/api/community/vault", "POST")?.rule).toBe("community-vault");
    });

    it("vault_helpful 通知文案完整", () => {
      const mockItem = {
        id: "n1",
        type: "vault_helpful",
        actor: { id: "u1", displayName: "小林", avatarUrl: null },
        payload: { title: "代码审查 Prompt" },
        createdAt: Date.now(),
        readAt: null,
      } as unknown as Parameters<typeof notificationTitle>[0];
      expect(notificationTitle(mockItem)).toBe("实用卡片获得认可");
      expect(notificationBody(mockItem)).toContain("代码审查 Prompt");
    });
  });

  describe("Aurora Sheet Studio 公式引擎与 CSV / Markdown", () => {
    it("列标转换双向一致", () => {
      expect(colIndexToLabel(0)).toBe("A");
      expect(colIndexToLabel(25)).toBe("Z");
      expect(colIndexToLabel(26)).toBe("AA");
      expect(labelToColIndex("A")).toBe(0);
      expect(labelToColIndex("AA")).toBe(26);
    });

    it("准确求值四则运算、区域函数、条件 IF、循环引用与除零保护", () => {
      const ev = evaluateSheet({
        rows: 5,
        cols: 5,
        cells: {
          A1: "10",
          A2: "20",
          A3: "30",
          B1: "=SUM(A1:A3)",
          B2: "=AVG(A1:A3)",
          B3: "=IF(B1>=60,\"达标\",\"未达标\")",
          C1: "=ROUND(10/3,2)",
          C2: "=10/0",
          D1: "=D2+1",
          D2: "=D1+1",
        },
      });
      expect(ev.B1.value).toBe(60);
      expect(ev.B2.value).toBe(20);
      expect(ev.B3.value).toBe("达标");
      expect(ev.C1.value).toBe(3.33);
      expect(ev.C2.isError).toBe(true);
      expect(ev.C2.display).toBe("#DIV/0!");
      expect(ev.D1.isError).toBe(true);
      expect(ev.D1.display).toBe("#CYCLE!");
    });

    it("全部 3 套内置实用模板求值零报错且支持 CSV / Markdown 导出", () => {
      for (const tpl of Object.values(SHEET_TEMPLATES)) {
        const sheet = { id: "t1", ...tpl.sheet };
        const ev = evaluateSheet(sheet);
        const errors = Object.values(ev).filter((c) => c.isError);
        expect(errors).toHaveLength(0);

        const csv = serializeCsv(sheet, ev);
        const parsed = parseCsv(csv);
        expect(parsed.length).toBeGreaterThanOrEqual(5);

        const md = sheetToMarkdown(sheet, ev);
        expect(md).toContain("| ---");
      }
    });

    it("RFC-4180 CSV 解析支持带引号逗号与双引号转义", () => {
      const rows = parseCsv('名称,说明\n"A,B","带""引号""内容"\n普通,值');
      expect(rows).toEqual([
        ["名称", "说明"],
        ["A,B", '带"引号"内容'],
        ["普通", "值"],
      ]);
    });
  });

  describe("Aurora Flashcards SM-2 间隔重复算法", () => {
    const baseCard: Flashcard = {
      id: "c1",
      front: "idempotent",
      back: "幂等的",
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      dueAt: 0,
      createdAt: 0,
    };

    it("Good 连续复习遵循 1 天 -> 6 天 -> round(interval * EF) 曲线", () => {
      const r1 = reviewCardSM2(baseCard, 3, 1000);
      expect(r1.repetitions).toBe(1);
      expect(r1.intervalDays).toBe(1);
      const r2 = reviewCardSM2(r1, 3, 2000);
      expect(r2.repetitions).toBe(2);
      expect(r2.intervalDays).toBe(6);
      const r3 = reviewCardSM2(r2, 3, 3000);
      expect(r3.repetitions).toBe(3);
      expect(r3.intervalDays).toBe(15);
    });

    it("Again 重置复习进度并增加遗忘计数，EF 不低于 1.3", () => {
      const lowEf = { ...baseCard, easeFactor: 1.35, repetitions: 3, intervalDays: 12 };
      const after = reviewCardSM2(lowEf, 1, 10_000);
      expect(after.repetitions).toBe(0);
      expect(after.intervalDays).toBe(0);
      expect(after.lapses).toBe(1);
      expect(after.easeFactor).toBe(1.3);
      expect(formatNextInterval(baseCard, 1)).toBe("10 分钟");
      expect(formatNextInterval(baseCard, 4)).toBe("4 天");
    });

    it("批量文本导入与 TSV 序列化保持一致", () => {
      const cards = parseBatchCards("正面1 | 背面1 | 提示1\n正面2\t背面2");
      expect(cards).toHaveLength(2);
      expect(cards[0].hint).toBe("提示1");
      const tsv = cardsToTsv(cards);
      expect(tsv).toContain("正面1\t背面1\t提示1");
    });
  });

  describe("离线二维码编码器与文本工具台", () => {
    it("成功生成标准 ISO 二维码并包含三大定位角与暗模块", () => {
      const qr = generateQrCode("https://guandao.xin/", "M");
      expect(qr.version).toBeGreaterThanOrEqual(1);
      expect(qr.size).toBe(17 + 4 * qr.version);
      // 左上角定位块中心 3x3 必为暗
      expect(qr.modules[2][2]).toBe(true);
      expect(qr.modules[3][3]).toBe(true);
      // 标准固定暗模块 (size - 8, 8)
      expect(qr.modules[qr.size - 8][8]).toBe(true);

      const svg = qrToSvg(qr, { fg: "#0f172a", bg: "#ffffff", rounded: true });
      expect(svg.startsWith("<svg ")).toBe(true);
      expect(svg).toContain("</svg>");
    });

    it("支持 UTF-8 中文、Wi-Fi、vCard 及高版本（V7+）编码", () => {
      const wifi = buildWifiPayload("Guandao-5G", "pass;123", "WPA");
      expect(wifi).toBe("WIFI:T:WPA;S:Guandao-5G;P:pass\\;123;H:false;;");
      const qrWifi = generateQrCode(wifi, "Q");
      expect(qrWifi.size).toBeGreaterThanOrEqual(25);

      const vcard = buildVCardPayload({ name: "管道", email: "hi@guandao.xin", url: "https://guandao.xin" });
      expect(vcard).toContain("BEGIN:VCARD");
      expect(generateQrCode(vcard, "L").modules.length).toBeGreaterThanOrEqual(29);

      // 测试超过 V6 容量的长文本触发 V7+ 版本位编码（V9-H 容量 98 字节）
      const longText = "GuandaoOS-1.6-PrismWorkbench-".repeat(3);
      const qrLong = generateQrCode(longText, "H");
      expect(qrLong.version).toBeGreaterThanOrEqual(7);
    });

    it("文本清洗：盘古空格、去重、命名转换与实体提取准确", () => {
      expect(panguSpacing("使用GuandaoOS1.6很顺手")).toBe("使用 GuandaoOS1.6 很顺手");
      expect(dedupeLines("a\nb\na\nc")).toBe("a\nb\nc");
      expect(convertNamingCase("user_profile_id", "camel")).toBe("userProfileId");
      expect(convertNamingCase("userProfileId", "kebab")).toBe("user-profile-id");
      expect(convertNamingCase("user-profile-id", "constant")).toBe("USER_PROFILE_ID");
      expect(extractEntities("访问 https://guandao.xin 联系 a@b.com 金额 99.5", "url")).toEqual(["https://guandao.xin"]);
      expect(extractEntities("访问 https://guandao.xin 联系 a@b.com 金额 99.5", "email")).toEqual(["a@b.com"]);
      expect(computeTextStats("你好 world").cjk).toBe(2);
    });
  });

  describe("财务规划与科学计算工坊", () => {
    it("房贷对比：等额本金总利息显著低于等额本息且逐年余额归零", () => {
      const m = calculateMortgage(100, 30, 3.1);
      expect(m.equalPaymentMonthly).toBeGreaterThan(4200);
      expect(m.equalPaymentMonthly).toBeLessThan(4350);
      expect(m.interestSaved).toBeGreaterThan(50_000);
      expect(m.yearly).toHaveLength(30);
      expect(m.yearly[29].equalPaymentRemain).toBe(0);
      expect(m.yearly[29].equalPrincipalRemain).toBe(0);
    });

    it("复利与定投计算单调增长且通胀折现低于名义资产", () => {
      const pts = calculateCompound(50000, 2000, 7, 10, 2);
      expect(pts).toHaveLength(11);
      const last = pts[10];
      expect(last.balance).toBeGreaterThan(last.invested);
      expect(last.realBalance).toBeLessThan(last.balance);
    });

    it("表达式科学计算器支持函数、常量与自定义变量赋值", () => {
      const vars: Record<string, number> = { ans: 0 };
      const r1 = evalMathExpression("rate = 0.05", vars);
      expect(r1.assignedVar).toBe("rate");
      expect(r1.value).toBe(0.05);
      vars.rate = r1.value;
      expect(evalMathExpression("1000 * (1 + rate)^2", vars).value).toBeCloseTo(1102.5, 6);
      expect(evalMathExpression("sqrt(144) + sin(pi / 6) * 20", vars).value).toBeCloseTo(22, 6);
      expect(() => evalMathExpression("10 / 0", vars)).toThrow();
    });

    it("个税估算与多人 AA 最小转账结算严格守恒", () => {
      const tax = estimateAnnualIncomeTax(20000, 3500, 2000);
      expect(tax.monthlyAvgNet).toBeGreaterThan(15000);
      expect(tax.annualTax).toBeGreaterThan(0);

      const aa = settleGroupExpenses([
        { name: "管道", paid: 400 },
        { name: "小陈", paid: 200 },
        { name: "小林", paid: 0 },
        { name: "小周", paid: 0 },
      ]);
      expect(aa.total).toBe(600);
      expect(aa.average).toBe(150);
      // 管道应收 250，小陈应收 50；小林和小周各付 150 -> 最多 3 笔转账结清
      const paidBy = new Map<string, number>();
      const recvBy = new Map<string, number>();
      for (const t of aa.transfers) {
        paidBy.set(t.from, (paidBy.get(t.from) || 0) + t.amount);
        recvBy.set(t.to, (recvBy.get(t.to) || 0) + t.amount);
      }
      expect(recvBy.get("管道")).toBeCloseTo(250, 2);
      expect(recvBy.get("小陈")).toBeCloseTo(50, 2);
      expect(paidBy.get("小林")).toBeCloseTo(150, 2);
      expect(paidBy.get("小周")).toBeCloseTo(150, 2);
    });
  });

  describe("1.6.0 应用目录与 Manifest 登记", () => {
    it("sheets / flashcards / qrtool / finlab 均已正确注册", () => {
      expect(META_BY_ID.sheets?.name).toBe("极光公式表格工坊");
      expect(META_BY_ID.flashcards?.name).toBe("极光间隔记忆卡片");
      expect(META_BY_ID.qrtool?.name).toBe("离线二维码与文本工坊");
      expect(META_BY_ID.finlab?.name).toBe("财务规划与科学计算工坊");

      expect(MANIFEST_BY_ID.sheets?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.flashcards?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.qrtool?.minimumOSVersion).toBe("1.0.0");
      expect(MANIFEST_BY_ID.finlab?.minimumOSVersion).toBe("1.0.0");
    });
  });
});
