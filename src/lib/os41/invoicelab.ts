/**
 * Guandao OS 1.12 · 极光发票报价与收支账单工坊（Aurora Invoice & Quote Studio）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - 左侧高密度实时编辑器（单据类型/币种/主题/甲乙方/明细行/整单折扣/定金/收款条款）
 *   - 右侧仿真 A4 纸张实时预览（3 套出版视觉主题 + 自动分税率汇总 + 人民币财务大写）
 *   - 本地账本抽屉（自动保存多份单据、一键复制编号递增、状态流转 草稿/已发出/已结清/已逾期）
 *   - 导出离线可打印 A4 HTML、明细 CSV、完整 JSON 快照与导入恢复，一键存 Notes
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  buildInvoiceCsv,
  buildInvoiceMarkdown,
  buildInvoiceStandaloneHtml,
  calculateInvoiceTotals,
  CURRENCIES,
  formatMoney,
  getKindMeta,
  INVOICE_TEMPLATES,
  STATUS_META,
  type CurrencyCode,
  type InvoiceDocument,
  type InvoiceKind,
  type InvoiceStatus,
  type InvoiceTheme,
} from "./invoice-engine";

export const renderInvoiceLabStudio = (): string =>
  `<div data-invoicelab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

const STORAGE_KEY = "guandao:invoicelab:vault:v1";

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

function loadVault(): InvoiceDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [INVOICE_TEMPLATES["dev-quote-cny"].create()];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as InvoiceDocument[];
  } catch {
    /* ignore */
  }
  return [INVOICE_TEMPLATES["dev-quote-cny"].create()];
}

function saveVault(docs: InvoiceDocument[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(docs.slice(0, 40)));
  } catch {
    /* ignore */
  }
}

export function initInvoiceLabStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-invoicelab-root]");
  if (!root) return;

  let vault = loadVault();
  let currentId = vault[0].id;
  let activeTab: "edit" | "ledger" = "edit";

  const currentDoc = (): InvoiceDocument => {
    const found = vault.find((d) => d.id === currentId);
    if (found) return found;
    currentId = vault[0].id;
    return vault[0];
  };

  const persist = () => {
    currentDoc().updatedAt = Date.now();
    saveVault(vault);
  };

  const shell = el("div", {
    css: "height:100%;display:flex;flex-direction:column;gap:8px;padding:10px;box-sizing:border-box;overflow:hidden;font-size:12px;",
  });

  // 顶部工具栏
  const topBar = el("div", {
    css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.10);",
  });
  const tabRow = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
  const editTabBtn = el("button", { text: "🧾 编辑与实时 A4 预览" });
  const ledgerTabBtn = el("button", { text: "🗂️ 本地单据账本" });
  editTabBtn.type = "button";
  ledgerTabBtn.type = "button";

  const tplSel = el("select", {
    css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(15,23,42,.85);color:inherit;font-size:11.5px;",
  });
  const tplPlaceholder = el("option", { text: "＋ 从模板新建单据…" });
  tplPlaceholder.value = "";
  tplSel.append(tplPlaceholder);
  for (const [key, meta] of Object.entries(INVOICE_TEMPLATES)) {
    const o = el("option", { text: meta.label });
    o.value = key;
    tplSel.append(o);
  }
  tplSel.addEventListener("change", () => {
    const key = tplSel.value;
    if (!key || !INVOICE_TEMPLATES[key]) return;
    const fresh = INVOICE_TEMPLATES[key].create();
    vault.unshift(fresh);
    currentId = fresh.id;
    activeTab = "edit";
    saveVault(vault);
    tplSel.value = "";
    ctx.toast(`已从模板新建 ${fresh.number}`);
    render();
  });
  tabRow.append(editTabBtn, ledgerTabBtn, tplSel);

  const exportRow = el("div", { css: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;" });
  const btnCss =
    "padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  const htmlBtn = el("button", {
    text: "🖨️ 导出 A4 打印 HTML",
    css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,.48);background:rgba(56,189,248,.2);color:inherit;font-size:11.5px;font-weight:600;cursor:pointer;",
  });
  const csvBtn = el("button", { text: "📊 导出 CSV", css: btnCss });
  const notesBtn = el("button", { text: "📝 存 Notes", css: btnCss });
  const jsonBtn = el("button", { text: "💾 备份 JSON", css: btnCss });
  [htmlBtn, csvBtn, notesBtn, jsonBtn].forEach((b) => {
    b.type = "button";
  });

  htmlBtn.addEventListener("click", () => {
    const doc = currentDoc();
    const safeNo = doc.number.replace(/[^A-Za-z0-9_-]/g, "_") || "invoice";
    const html = buildInvoiceStandaloneHtml(doc);
    downloadBlob(`${safeNo}.html`, new Blob([html], { type: "text/html;charset=utf-8" }));
    ctx.toast(`已导出 ${safeNo}.html（双击浏览器打开即可直接另存为 A4 PDF）`);
  });

  csvBtn.addEventListener("click", () => {
    const doc = currentDoc();
    const safeNo = doc.number.replace(/[^A-Za-z0-9_-]/g, "_") || "invoice";
    downloadBlob(`${safeNo}-items.csv`, new Blob([buildInvoiceCsv(doc)], { type: "text/csv;charset=utf-8" }));
    ctx.toast(`已导出明细表 ${safeNo}-items.csv`);
  });

  notesBtn.addEventListener("click", () => {
    const doc = currentDoc();
    saveMarkdownToNotes({
      title: `${getKindMeta(doc.kind).zh} ${doc.number} (${doc.buyerName})`,
      body: buildInvoiceMarkdown(doc),
      tags: ["财务单据", getKindMeta(doc.kind).zh, doc.currency],
    });
    ctx.toast("已将单据明细保存至 Guandao Notes");
  });

  jsonBtn.addEventListener("click", () => {
    const doc = currentDoc();
    const safeNo = doc.number.replace(/[^A-Za-z0-9_-]/g, "_") || "invoice";
    downloadBlob(
      `${safeNo}.json`,
      new Blob([JSON.stringify(doc, null, 2)], { type: "application/json;charset=utf-8" }),
    );
    ctx.toast(`已备份单据快照 ${safeNo}.json`);
  });

  exportRow.append(htmlBtn, csvBtn, notesBtn, jsonBtn);
  topBar.append(tabRow, exportRow);

  const mainArea = el("div", { css: "flex:1;min-height:0;overflow:hidden;display:flex;" });
  shell.append(topBar, mainArea);
  root.replaceChildren(shell);

  const inputCss =
    "width:100%;box-sizing:border-box;padding:5px 7px;border-radius:7px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.22);color:inherit;font-size:11.5px;";
  const selectCss =
    "width:100%;box-sizing:border-box;padding:5px 7px;border-radius:7px;border:1px solid rgba(255,255,255,.15);background:rgba(15,23,42,.88);color:inherit;font-size:11.5px;";

  function labeledField(label: string, control: HTMLElement): HTMLElement {
    const box = el("label", { css: "display:flex;flex-direction:column;gap:3px;font-size:11px;opacity:.9;" });
    box.append(el("span", { text: label, css: "opacity:.72;" }), control);
    return box;
  }

  let previewContainer: HTMLElement | null = null;

  function renderPreviewPaper(target: HTMLElement, doc: InvoiceDocument): void {
    const totals = calculateInvoiceTotals(doc);
    const km = getKindMeta(doc.kind);
    const accent =
      doc.theme === "aurora" ? "#0284c7" : doc.theme === "classic" ? "#1e293b" : "#334155";
    const heroBg =
      doc.theme === "aurora"
        ? "linear-gradient(135deg,#0f172a,#0369a1)"
        : doc.theme === "classic"
          ? "#111827"
          : "#1e293b";

    const paper = el("div", {
      css: "background:#ffffff;color:#0f172a;border-radius:10px;overflow:hidden;box-shadow:0 10px 28px rgba(0,0,0,.28);font-size:11.5px;line-height:1.5;",
    });

    const hero = el("div", {
      css: `background:${heroBg};color:#fff;padding:16px 18px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;`,
    });
    const hLeft = el("div");
    hLeft.append(
      el("div", { text: km.en, css: "font-size:9.5px;letter-spacing:1.8px;opacity:.75;" }),
      el("div", { text: km.zh, css: "font-size:17px;font-weight:700;" }),
    );
    const hRight = el("div", { css: "text-align:right;font-size:10.5px;opacity:.92;" });
    hRight.append(
      el("div", { text: doc.number, css: "font-size:12.5px;font-weight:700;" }),
      el("div", { text: `开具：${doc.issueDate}` }),
      el("div", { text: `到期：${doc.dueDate}` }),
    );
    hero.append(hLeft, hRight);

    const body = el("div", { css: "padding:16px 18px;display:flex;flex-direction:column;gap:12px;" });

    const parties = el("div", {
      css: "display:grid;grid-template-columns:1fr 1fr;gap:14px;padding-bottom:10px;border-bottom:1px solid #e2e8f0;",
    });
    const mkParty = (head: string, name: string, contact: string, taxId: string) => {
      const box = el("div");
      box.append(
        el("div", { text: head, css: `font-size:10px;font-weight:700;color:${accent};letter-spacing:.8px;` }),
        el("div", { text: name || "—", css: "font-size:13px;font-weight:700;margin:2px 0;" }),
        el("div", { text: contact || "", css: "font-size:10.5px;color:#475569;white-space:pre-line;" }),
      );
      if (taxId) {
        box.append(el("div", { text: `税号 / ID：${taxId}`, css: "font-size:10.5px;color:#64748b;" }));
      }
      return box;
    };
    parties.append(
      mkParty("开具方 / FROM", doc.sellerName, doc.sellerContact, doc.sellerTaxId),
      mkParty("客户方 / BILL TO", doc.buyerName, doc.buyerContact, doc.buyerTaxId),
    );

    const table = el("table", { css: "width:100%;border-collapse:collapse;font-size:11px;" });
    const thead = el("thead");
    const hr = el("tr", { css: "background:#f8fafc;border-bottom:2px solid #cbd5e1;" });
    for (const [label, right] of [
      ["项目", false],
      ["数量", true],
      ["单价", true],
      ["折扣", true],
      ["税率", true],
      ["含税小计", true],
    ] as const) {
      hr.append(
        el("th", {
          text: label,
          css: `padding:6px 5px;color:#475569;font-weight:600;text-align:${right ? "right" : "left"};`,
        }),
      );
    }
    thead.append(hr);

    const tbody = el("tbody");
    doc.items.forEach((it, idx) => {
      const c = totals.lines[idx];
      const tr = el("tr", { css: "border-bottom:1px solid #e2e8f0;" });
      const tdName = el("td", { css: "padding:7px 5px;" });
      tdName.append(el("div", { text: it.name || "未命名项目", css: "font-weight:600;" }));
      if (it.detail) {
        tdName.append(el("div", { text: it.detail, css: "font-size:10px;color:#64748b;" }));
      }
      tr.append(
        tdName,
        el("td", { text: `${it.qty} ${it.unit}`, css: "padding:7px 5px;text-align:right;white-space:nowrap;" }),
        el("td", { text: formatMoney(it.unitPrice, doc.currency), css: "padding:7px 5px;text-align:right;white-space:nowrap;" }),
        el("td", { text: it.discountPct > 0 ? `-${it.discountPct}%` : "—", css: "padding:7px 5px;text-align:right;" }),
        el("td", { text: it.taxRatePct > 0 ? `${it.taxRatePct}%` : "免税", css: "padding:7px 5px;text-align:right;" }),
        el("td", {
          text: formatMoney(c?.lineTotal ?? 0, doc.currency),
          css: "padding:7px 5px;text-align:right;font-weight:700;white-space:nowrap;",
        }),
      );
      tbody.append(tr);
    });
    table.append(thead, tbody);

    const sumWrap = el("div", { css: "margin-left:auto;width:270px;max-width:100%;display:flex;flex-direction:column;gap:4px;" });
    const addSumRow = (k: string, v: string, bold = false, topBorder = false) => {
      const r = el("div", {
        css: `display:flex;justify-content:space-between;font-size:${topBorder ? "13.5px" : "11.5px"};font-weight:${bold ? "700" : "400"};${topBorder ? `border-top:2px solid ${accent};padding-top:6px;margin-top:3px;` : ""}`,
      });
      r.append(el("span", { text: k }), el("span", { text: v }));
      sumWrap.append(r);
    };
    addSumRow("项目原价合计", formatMoney(totals.subtotalBeforeDiscount, doc.currency));
    if (totals.itemDiscountTotal > 0) {
      addSumRow("分项折扣减免", `-${formatMoney(totals.itemDiscountTotal, doc.currency)}`);
    }
    if (totals.globalDiscountAmount > 0) {
      addSumRow("整单优惠", `-${formatMoney(totals.globalDiscountAmount, doc.currency)}`);
    }
    for (const tb of totals.taxBreakdown) {
      addSumRow(`税费 (${tb.ratePct}%)`, formatMoney(tb.taxAmount, doc.currency));
    }
    if (totals.extraFee !== 0) {
      addSumRow(doc.extraFeeLabel || "附加费用", formatMoney(totals.extraFee, doc.currency));
    }
    addSumRow("含税总金额", formatMoney(totals.grandTotal, doc.currency), true);
    if (totals.depositPaid > 0) {
      addSumRow("已付定金 / 预付款", `-${formatMoney(totals.depositPaid, doc.currency)}`);
    }
    addSumRow("本期应付余额", formatMoney(totals.balanceDue, doc.currency), true, true);
    if (doc.currency === "CNY") {
      sumWrap.append(
        el("div", {
          text: `人民币大写：${totals.rmbUppercase}`,
          css: `text-align:right;font-size:11px;font-weight:700;color:${accent};margin-top:2px;`,
        }),
      );
    }

    const foot = el("div", {
      css: "display:grid;grid-template-columns:1fr 1fr;gap:12px;padding-top:10px;border-top:1px dashed #cbd5e1;font-size:10.5px;color:#475569;",
    });
    const f1 = el("div");
    f1.append(
      el("div", { text: "收款账户信息", css: "font-weight:700;color:#0f172a;margin-bottom:3px;" }),
      el("div", { text: doc.paymentInfo || "—", css: "white-space:pre-line;" }),
    );
    const f2 = el("div");
    f2.append(
      el("div", { text: "备注与条款", css: "font-weight:700;color:#0f172a;margin-bottom:3px;" }),
      el("div", { text: doc.notes || "—", css: "white-space:pre-line;" }),
    );
    foot.append(f1, f2);

    body.append(parties, table, sumWrap, foot);
    paper.append(hero, body);
    target.replaceChildren(paper);
  }

  function refreshPreviewOnly() {
    if (previewContainer) {
      renderPreviewPaper(previewContainer, currentDoc());
    }
  }

  function renderEditor(): void {
    const doc = currentDoc();
    const split = el("div", {
      css: "display:grid;grid-template-columns:1.08fr .92fr;gap:10px;width:100%;height:100%;min-height:0;",
    });

    const leftPane = el("div", {
      css: "overflow:auto;display:flex;flex-direction:column;gap:10px;padding-right:4px;",
    });

    // 1. 基本属性
    const sec1 = el("div", {
      css: "padding:10px;border-radius:10px;background:rgba(15,23,42,.34);border:1px solid rgba(255,255,255,.10);display:grid;grid-template-columns:repeat(3,1fr);gap:8px;",
    });

    const kindSel = el("select", { css: selectCss });
    for (const [k, v] of [
      ["quote", "商业报价单"],
      ["invoice", "商业发票"],
      ["settlement", "对账结算单"],
    ] as const) {
      const o = el("option", { text: v });
      o.value = k;
      o.selected = doc.kind === k;
      kindSel.append(o);
    }
    kindSel.addEventListener("change", () => {
      doc.kind = kindSel.value as InvoiceKind;
      persist();
      refreshPreviewOnly();
    });

    const curSel = el("select", { css: selectCss });
    for (const c of Object.values(CURRENCIES)) {
      const o = el("option", { text: c.label });
      o.value = c.code;
      o.selected = doc.currency === c.code;
      curSel.append(o);
    }
    curSel.addEventListener("change", () => {
      doc.currency = curSel.value as CurrencyCode;
      persist();
      refreshPreviewOnly();
    });

    const themeSel = el("select", { css: selectCss });
    for (const [k, v] of [
      ["aurora", "极光蓝 Aurora"],
      ["slate", "极简商务 Slate"],
      ["classic", "经典财务 Classic"],
    ] as const) {
      const o = el("option", { text: v });
      o.value = k;
      o.selected = doc.theme === k;
      themeSel.append(o);
    }
    themeSel.addEventListener("change", () => {
      doc.theme = themeSel.value as InvoiceTheme;
      persist();
      refreshPreviewOnly();
    });

    const numIn = el("input", { css: inputCss });
    numIn.value = doc.number;
    numIn.addEventListener("input", () => {
      doc.number = numIn.value;
      persist();
      refreshPreviewOnly();
    });

    const issueIn = el("input", { css: inputCss });
    issueIn.type = "date";
    issueIn.value = doc.issueDate;
    issueIn.addEventListener("input", () => {
      doc.issueDate = issueIn.value;
      persist();
      refreshPreviewOnly();
    });

    const dueIn = el("input", { css: inputCss });
    dueIn.type = "date";
    dueIn.value = doc.dueDate;
    dueIn.addEventListener("input", () => {
      doc.dueDate = dueIn.value;
      persist();
      refreshPreviewOnly();
    });

    sec1.append(
      labeledField("单据类型", kindSel),
      labeledField("结算币种", curSel),
      labeledField("纸张主题", themeSel),
      labeledField("单据编号", numIn),
      labeledField("开具日期", issueIn),
      labeledField("到期 / 有效至", dueIn),
    );

    // 2. 甲乙方
    const sec2 = el("div", {
      css: "padding:10px;border-radius:10px;background:rgba(15,23,42,.34);border:1px solid rgba(255,255,255,.10);display:grid;grid-template-columns:1fr 1fr;gap:8px;",
    });
    const mkInput = (val: string, onChange: (v: string) => void) => {
      const i = el("input", { css: inputCss });
      i.value = val;
      i.addEventListener("input", () => {
        onChange(i.value);
        persist();
        refreshPreviewOnly();
      });
      return i;
    };
    sec2.append(
      labeledField("开具方名称", mkInput(doc.sellerName, (v) => (doc.sellerName = v))),
      labeledField("客户方名称", mkInput(doc.buyerName, (v) => (doc.buyerName = v))),
      labeledField("开具方联系/地址", mkInput(doc.sellerContact, (v) => (doc.sellerContact = v))),
      labeledField("客户方联系/邮箱", mkInput(doc.buyerContact, (v) => (doc.buyerContact = v))),
      labeledField("开具方税号/ID", mkInput(doc.sellerTaxId, (v) => (doc.sellerTaxId = v))),
      labeledField("客户方税号/ID", mkInput(doc.buyerTaxId, (v) => (doc.buyerTaxId = v))),
    );

    // 3. 明细行
    const sec3 = el("div", {
      css: "padding:10px;border-radius:10px;background:rgba(15,23,42,.34);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:8px;",
    });
    const sec3Head = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
    sec3Head.append(el("strong", { text: `📋 费用明细项（${doc.items.length}）` }));
    const addItemBtn = el("button", {
      text: "＋ 添加明细行",
      css: "padding:4px 9px;border-radius:7px;border:1px solid rgba(52,211,153,.45);background:rgba(52,211,153,.18);color:inherit;font-size:11px;cursor:pointer;",
    });
    addItemBtn.type = "button";
    addItemBtn.addEventListener("click", () => {
      doc.items.push({
        id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: "新增服务项",
        detail: "",
        qty: 1,
        unit: "项",
        unitPrice: 1000,
        discountPct: 0,
        taxRatePct: doc.currency === "CNY" ? 6 : 0,
      });
      persist();
      render();
    });
    sec3Head.append(addItemBtn);
    sec3.append(sec3Head);

    doc.items.forEach((it, idx) => {
      const card = el("div", {
        css: "padding:8px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);display:flex;flex-direction:column;gap:6px;",
      });
      const r1 = el("div", { css: "display:flex;gap:6px;align-items:center;" });
      const nameIn = mkInput(it.name, (v) => (it.name = v));
      nameIn.placeholder = "项目名称";
      const delBtn = el("button", {
        text: "✕",
        css: "padding:4px 7px;border-radius:6px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.14);color:inherit;cursor:pointer;",
      });
      delBtn.type = "button";
      delBtn.addEventListener("click", () => {
        if (doc.items.length <= 1) {
          ctx.toast("至少保留一条明细项");
          return;
        }
        doc.items.splice(idx, 1);
        persist();
        render();
      });
      r1.append(nameIn, delBtn);

      const detIn = mkInput(it.detail, (v) => (it.detail = v));
      detIn.placeholder = "规格/交付物补充说明（选填）";

      const r2 = el("div", { css: "display:grid;grid-template-columns:.8fr .7fr 1.1fr .8fr .8fr;gap:6px;" });
      const mkNum = (val: number, onCh: (n: number) => void) => {
        const i = el("input", { css: inputCss });
        i.type = "number";
        i.step = "any";
        i.value = String(val);
        i.addEventListener("input", () => {
          onCh(Number(i.value) || 0);
          persist();
          refreshPreviewOnly();
        });
        return i;
      };
      r2.append(
        labeledField("数量", mkNum(it.qty, (n) => (it.qty = n))),
        labeledField("单位", mkInput(it.unit, (v) => (it.unit = v))),
        labeledField("单价", mkNum(it.unitPrice, (n) => (it.unitPrice = n))),
        labeledField("折扣%", mkNum(it.discountPct, (n) => (it.discountPct = n))),
        labeledField("税率%", mkNum(it.taxRatePct, (n) => (it.taxRatePct = n))),
      );
      card.append(r1, detIn, r2);
      sec3.append(card);
    });

    // 4. 整单优惠、附加费、定金与条款
    const sec4 = el("div", {
      css: "padding:10px;border-radius:10px;background:rgba(15,23,42,.34);border:1px solid rgba(255,255,255,.10);display:flex;flex-direction:column;gap:8px;",
    });
    const rFin = el("div", { css: "display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:6px;" });
    const gdMode = el("select", { css: selectCss });
    for (const [k, v] of [
      ["percent", "百分比 (%)"],
      ["fixed", "固定减免"],
    ] as const) {
      const o = el("option", { text: v });
      o.value = k;
      o.selected = doc.globalDiscountMode === k;
      gdMode.append(o);
    }
    gdMode.addEventListener("change", () => {
      doc.globalDiscountMode = gdMode.value as "percent" | "fixed";
      persist();
      refreshPreviewOnly();
    });
    const mkN = (val: number, cb: (n: number) => void) => {
      const i = el("input", { css: inputCss });
      i.type = "number";
      i.step = "any";
      i.value = String(val);
      i.addEventListener("input", () => {
        cb(Number(i.value) || 0);
        persist();
        refreshPreviewOnly();
      });
      return i;
    };
    rFin.append(
      labeledField("整单优惠方式", gdMode),
      labeledField("优惠数值", mkN(doc.globalDiscountValue, (n) => (doc.globalDiscountValue = n))),
      labeledField("附加费用", mkN(doc.extraFee, (n) => (doc.extraFee = n))),
      labeledField("已付定金", mkN(doc.depositPaid, (n) => (doc.depositPaid = n))),
    );

    const payArea = el("textarea", {
      css: `${inputCss}min-height:54px;resize:vertical;font-family:inherit;`,
    });
    payArea.value = doc.paymentInfo;
    payArea.addEventListener("input", () => {
      doc.paymentInfo = payArea.value;
      persist();
      refreshPreviewOnly();
    });

    const noteArea = el("textarea", {
      css: `${inputCss}min-height:54px;resize:vertical;font-family:inherit;`,
    });
    noteArea.value = doc.notes;
    noteArea.addEventListener("input", () => {
      doc.notes = noteArea.value;
      persist();
      refreshPreviewOnly();
    });

    sec4.append(
      rFin,
      labeledField("收款账户 / 支付信息", payArea),
      labeledField("备注与付款条款", noteArea),
    );

    leftPane.append(sec1, sec2, sec3, sec4);

    const rightPane = el("div", {
      css: "overflow:auto;padding:8px;border-radius:10px;background:rgba(15,23,42,.45);border:1px solid rgba(255,255,255,.10);",
    });
    previewContainer = rightPane;
    renderPreviewPaper(rightPane, doc);

    split.append(leftPane, rightPane);
    mainArea.replaceChildren(split);
  }

  function renderLedger(): void {
    previewContainer = null;
    const box = el("div", {
      css: "width:100%;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:4px;",
    });

    // 顶部汇总与 JSON 导入
    const sumBar = el("div", {
      css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,.38);border:1px solid rgba(255,255,255,.10);",
    });
    const totalCount = vault.length;
    const paidCount = vault.filter((d) => d.status === "paid").length;
    sumBar.append(
      el("div", { text: `共保存 ${totalCount} 份本地单据 · 已结清 ${paidCount} 份（全部存储在当前浏览器本机）` }),
    );

    const fileIn = el("input");
    fileIn.type = "file";
    fileIn.accept = ".json,application/json";
    fileIn.style.display = "none";
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text()) as InvoiceDocument;
        if (!parsed || !Array.isArray(parsed.items)) throw new Error("不是有效的单据 JSON 文件");
        parsed.id = `doc-${Date.now()}`;
        vault.unshift(parsed);
        currentId = parsed.id;
        saveVault(vault);
        activeTab = "edit";
        ctx.toast(`已导入单据 ${parsed.number}`);
        render();
      } catch (err) {
        ctx.toast(err instanceof Error ? err.message : "JSON 导入失败");
      }
      fileIn.value = "";
    });
    const importBtn = el("button", { text: "📥 导入单据 JSON", css: btnCss });
    importBtn.type = "button";
    importBtn.addEventListener("click", () => fileIn.click());
    sumBar.append(fileIn, importBtn);
    box.append(sumBar);

    for (const d of vault) {
      const tot = calculateInvoiceTotals(d);
      const km = getKindMeta(d.kind);
      const st = STATUS_META[d.status];
      const row = el("div", {
        css: `display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,.32);border:1px solid ${d.id === currentId ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.10)"};flex-wrap:wrap;`,
      });

      const info = el("div", { css: "flex:1;min-width:200px;" });
      info.append(
        el("div", {
          text: `${km.zh} · ${d.number} — ${d.buyerName}`,
          css: "font-weight:700;font-size:13px;",
        }),
        el("div", {
          text: `开具 ${d.issueDate} · ${d.items.length} 项明细 · 总额 ${formatMoney(tot.grandTotal, d.currency)} · 余额 ${formatMoney(tot.balanceDue, d.currency)}`,
          css: "font-size:11px;opacity:.75;margin-top:2px;",
        }),
      );

      const stSel = el("select", {
        css: `padding:4px 7px;border-radius:7px;border:1px solid ${st.color};background:rgba(15,23,42,.88);color:${st.color};font-size:11px;`,
      });
      for (const [k, m] of Object.entries(STATUS_META)) {
        const o = el("option", { text: m.label });
        o.value = k;
        o.selected = d.status === k;
        stSel.append(o);
      }
      stSel.addEventListener("change", () => {
        d.status = stSel.value as InvoiceStatus;
        saveVault(vault);
        renderLedger();
      });

      const openBtn = el("button", { text: "编辑", css: btnCss });
      openBtn.type = "button";
      openBtn.addEventListener("click", () => {
        currentId = d.id;
        activeTab = "edit";
        render();
      });

      const dupBtn = el("button", { text: "复制新单", css: btnCss });
      dupBtn.type = "button";
      dupBtn.addEventListener("click", () => {
        const clone: InvoiceDocument = JSON.parse(JSON.stringify(d));
        clone.id = `doc-${Date.now()}`;
        clone.status = "draft";
        clone.number = `${clone.number}-COPY`;
        vault.unshift(clone);
        currentId = clone.id;
        saveVault(vault);
        activeTab = "edit";
        ctx.toast(`已复制单据 ${clone.number}`);
        render();
      });

      const delBtn = el("button", {
        text: "删除",
        css: "padding:5px 9px;border-radius:8px;border:1px solid rgba(248,113,113,.38);background:rgba(248,113,113,.14);color:inherit;font-size:11.5px;cursor:pointer;",
      });
      delBtn.type = "button";
      delBtn.addEventListener("click", () => {
        if (vault.length <= 1) {
          ctx.toast("至少保留一份单据");
          return;
        }
        vault = vault.filter((x) => x.id !== d.id);
        if (currentId === d.id) currentId = vault[0].id;
        saveVault(vault);
        renderLedger();
      });

      row.append(info, stSel, openBtn, dupBtn, delBtn);
      box.append(row);
    }

    mainArea.replaceChildren(box);
  }

  function styleTabs() {
    const mk = (on: boolean) =>
      `padding:5px 11px;border-radius:8px;border:1px solid ${on ? "rgba(56,189,248,.55)" : "rgba(255,255,255,.14)"};background:${on ? "rgba(56,189,248,.22)" : "rgba(255,255,255,.05)"};color:inherit;font-size:12px;font-weight:${on ? "700" : "500"};cursor:pointer;`;
    editTabBtn.style.cssText = mk(activeTab === "edit");
    ledgerTabBtn.style.cssText = mk(activeTab === "ledger");
    ledgerTabBtn.textContent = `🗂️ 本地单据账本 (${vault.length})`;
  }

  function render() {
    styleTabs();
    if (activeTab === "edit") renderEditor();
    else renderLedger();
  }

  editTabBtn.addEventListener("click", () => {
    activeTab = "edit";
    render();
  });
  ledgerTabBtn.addEventListener("click", () => {
    activeTab = "ledger";
    render();
  });

  render();
}
