/**
 * Guandao OS 2.7 · Budget Studio（记账与预算工坊）
 *
 * 100% 本地离线个人记账与月度预算管理：
 * - 支出 / 收入快速记账（金额、分类、本地日期、备注）
 * - 按月切换查看总收入、总支出、月度结余与预算剩余进度条（超支预警）
 * - 分类占比可视化横条图 + 关键词/类型实时筛选
 * - 支持 CSV 表格导出与 JSON 完整备份导入导出
 * - 变更时派发 `guandao:budget-updated` 实时刷新桌面「本月账单」小组件
 */
import { todayKey, type Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export type TxKind = "expense" | "income";

export interface BudgetTx {
  id: string;
  kind: TxKind;
  amount: number; // 正数，保留两位小数
  category: string;
  date: string; // YYYY-MM-DD
  note: string;
  createdAt: number;
}

export interface BudgetStore {
  version: 1;
  monthlyBudget: number;
  items: BudgetTx[];
}

export const BUDGET_KEY = "guandao.os27.budget.v1";

export const EXPENSE_CATS = ["餐饮", "交通", "日用", "数码", "学习", "娱乐", "房租水电", "其他"];
export const INCOME_CATS = ["工资", "兼职", "奖金", "理财", "红包", "其他"];

const makeId = () => `tx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

export function currentMonthKey(dateStr = todayKey()): string {
  return dateStr.slice(0, 7);
}

export function createDefaultBudgetStore(now = Date.now(), today = todayKey()): BudgetStore {
  const ym = currentMonthKey(today);
  return {
    version: 1,
    monthlyBudget: 2500,
    items: [
      {
        id: "tx_demo_1",
        kind: "expense",
        amount: 28.5,
        category: "餐饮",
        date: today,
        note: "午饭与咖啡（示例账单，可自由删除）",
        createdAt: now - 3600_000 * 3,
      },
      {
        id: "tx_demo_2",
        kind: "expense",
        amount: 69,
        category: "学习",
        date: `${ym}-01`,
        note: "技术电子书订阅",
        createdAt: now - 3600_000 * 24,
      },
      {
        id: "tx_demo_3",
        kind: "income",
        amount: 1200,
        category: "兼职",
        date: `${ym}-01`,
        note: "月初零花入账",
        createdAt: now - 3600_000 * 26,
      },
    ],
  };
}

export function loadBudgetStore(): BudgetStore {
  try {
    const raw = localStorage.getItem(BUDGET_KEY);
    if (!raw) return createDefaultBudgetStore();
    const parsed = JSON.parse(raw) as Partial<BudgetStore>;
    if (!parsed || !Array.isArray(parsed.items)) return createDefaultBudgetStore();
    const rawBudget = Number(parsed.monthlyBudget);
    const monthlyBudget = Number.isFinite(rawBudget) && rawBudget >= 0 ? rawBudget : 2500;
    const items: BudgetTx[] = parsed.items
      .filter((t): t is BudgetTx => Boolean(t && typeof t.id === "string" && Number(t.amount) > 0))
      .map((t) => ({
        id: t.id,
        kind: t.kind === "income" ? "income" : "expense",
        amount: Math.round(Number(t.amount) * 100) / 100,
        category: typeof t.category === "string" && t.category.trim() ? t.category.trim().slice(0, 20) : "其他",
        date: typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : todayKey(),
        note: typeof t.note === "string" ? t.note.slice(0, 140) : "",
        createdAt: Number(t.createdAt) || Date.now(),
      }));
    return { version: 1, monthlyBudget, items };
  } catch {
    return createDefaultBudgetStore();
  }
}

export function saveBudgetStore(store: BudgetStore): void {
  try {
    localStorage.setItem(BUDGET_KEY, JSON.stringify(store));
    window.dispatchEvent(new CustomEvent("guandao:budget-updated"));
  } catch {}
}

export function addBudgetTx(
  store: BudgetStore,
  input: { kind: TxKind; amount: number; category: string; date?: string; note?: string },
): BudgetTx | null {
  const amt = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amt) || amt <= 0) return null;
  const tx: BudgetTx = {
    id: makeId(),
    kind: input.kind === "income" ? "income" : "expense",
    amount: amt,
    category: (input.category || "其他").trim().slice(0, 20) || "其他",
    date: input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : todayKey(),
    note: (input.note || "").trim().slice(0, 140),
    createdAt: Date.now(),
  };
  store.items.unshift(tx);
  return tx;
}

export function deleteBudgetTx(store: BudgetStore, id: string): boolean {
  const before = store.items.length;
  store.items = store.items.filter((t) => t.id !== id);
  return store.items.length !== before;
}

export function summarizeMonth(store: BudgetStore, monthKey = currentMonthKey()): {
  month: string;
  expense: number;
  income: number;
  balance: number;
  budget: number;
  remaining: number;
  usedPct: number;
  overBudget: boolean;
  byCategory: Array<{ category: string; total: number; pct: number }>;
} {
  let expense = 0;
  let income = 0;
  const catMap = new Map<string, number>();
  for (const t of store.items) {
    if (!t.date.startsWith(monthKey)) continue;
    if (t.kind === "income") {
      income += t.amount;
    } else {
      expense += t.amount;
      catMap.set(t.category, (catMap.get(t.category) || 0) + t.amount);
    }
  }
  expense = Math.round(expense * 100) / 100;
  income = Math.round(income * 100) / 100;
  const balance = Math.round((income - expense) * 100) / 100;
  const budget = Math.max(0, store.monthlyBudget);
  const remaining = Math.round((budget - expense) * 100) / 100;
  const usedPct = budget > 0 ? Math.min(999, Math.round((expense / budget) * 100)) : 0;
  const byCategory = Array.from(catMap.entries())
    .map(([category, total]) => ({
      category,
      total: Math.round(total * 100) / 100,
      pct: expense > 0 ? Math.round((total / expense) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);
  return {
    month: monthKey,
    expense,
    income,
    balance,
    budget,
    remaining,
    usedPct,
    overBudget: budget > 0 && expense > budget,
    byCategory,
  };
}

export function exportBudgetCsv(items: BudgetTx[]): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const header = ["日期", "类型", "分类", "金额", "备注"].map(esc).join(",");
  const rows = items.map((t) =>
    [t.date, t.kind === "income" ? "收入" : "支出", t.category, t.amount.toFixed(2), t.note].map(esc).join(","),
  );
  return `\uFEFF${[header, ...rows].join("\n")}`;
}

export function formatMoney(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}¥${Math.abs(n).toFixed(2)}`;
}

const BTN =
  "padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.06);color:inherit;font:inherit;font-size:12px;cursor:pointer";
const INPUT =
  "padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.24);color:inherit;font:inherit;font-size:12px;outline:none;box-sizing:border-box";

export const renderBudgetStudio = () => `
  <div class="os27-budget" style="display:flex;flex-direction:column;height:100%;padding:12px 14px;gap:10px;color:var(--text,#eef1f7);box-sizing:border-box">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <input type="month" data-bg-month style="${INPUT};width:136px" />
      <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;opacity:.88">
        月度预算 ¥
        <input type="number" data-bg-budget min="0" step="100" style="${INPUT};width:88px" />
      </label>
      <div style="flex:1;min-width:8px"></div>
      <input type="search" data-bg-search placeholder="搜索备注或分类…" style="${INPUT};width:145px" />
      <select data-bg-kindfilter style="${INPUT};width:auto">
        <option value="all">全部收支</option>
        <option value="expense">仅支出</option>
        <option value="income">仅收入</option>
      </select>
      <button type="button" data-bg-csv style="${BTN}" title="导出当前筛选为 CSV">导出 CSV</button>
      <button type="button" data-bg-json style="${BTN}" title="导出 JSON 备份">备份</button>
      <button type="button" data-bg-import style="${BTN}" title="导入 JSON 备份">恢复</button>
      <input type="file" data-bg-file accept="application/json,.json" hidden />
    </div>

    <div data-bg-summary style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px"></div>

    <div data-bg-barbox style="display:flex;flex-direction:column;gap:4px"></div>

    <form data-bg-form style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09)">
      <select data-bg-kind style="${INPUT};width:auto">
        <option value="expense">支出</option>
        <option value="income">收入</option>
      </select>
      <select data-bg-cat style="${INPUT};width:auto"></select>
      <input type="number" data-bg-amt placeholder="金额 (¥)" min="0.01" step="0.01" required style="${INPUT};width:105px" />
      <input type="date" data-bg-date style="${INPUT};width:128px" />
      <input type="text" data-bg-note placeholder="备注（可选）" style="${INPUT};flex:1;min-width:130px" />
      <button type="submit" style="${BTN};background:var(--accent,#6f8cff);color:#fff;border-color:transparent;font-weight:600">记一笔</button>
    </form>

    <div style="flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1.6fr) minmax(190px,1fr);gap:10px;overflow:hidden">
      <div style="display:flex;flex-direction:column;min-height:0;border-radius:12px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.09);padding:10px;gap:6px">
        <div style="font-size:12px;font-weight:600;opacity:.88">本月流水明细</div>
        <div data-bg-list style="flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:6px;padding-right:2px"></div>
      </div>
      <div style="display:flex;flex-direction:column;min-height:0;border-radius:12px;background:rgba(255,255,255,0.035);border:1px solid rgba(255,255,255,0.09);padding:10px;gap:8px">
        <div style="font-size:12px;font-weight:600;opacity:.88">支出分类占比</div>
        <div data-bg-cats style="flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding-right:2px"></div>
      </div>
    </div>
  </div>
`;

export function initBudgetStudio(win: HTMLElement, ctx: Ctx): void {
  const monthEl = win.querySelector<HTMLInputElement>("[data-bg-month]");
  const budgetEl = win.querySelector<HTMLInputElement>("[data-bg-budget]");
  const searchEl = win.querySelector<HTMLInputElement>("[data-bg-search]");
  const kindFilterEl = win.querySelector<HTMLSelectElement>("[data-bg-kindfilter]");
  const csvBtn = win.querySelector<HTMLButtonElement>("[data-bg-csv]");
  const jsonBtn = win.querySelector<HTMLButtonElement>("[data-bg-json]");
  const importBtn = win.querySelector<HTMLButtonElement>("[data-bg-import]");
  const fileEl = win.querySelector<HTMLInputElement>("[data-bg-file]");
  const summaryEl = win.querySelector<HTMLElement>("[data-bg-summary]");
  const barBoxEl = win.querySelector<HTMLElement>("[data-bg-barbox]");
  const form = win.querySelector<HTMLFormElement>("[data-bg-form]");
  const kindEl = win.querySelector<HTMLSelectElement>("[data-bg-kind]");
  const catEl = win.querySelector<HTMLSelectElement>("[data-bg-cat]");
  const amtEl = win.querySelector<HTMLInputElement>("[data-bg-amt]");
  const dateEl = win.querySelector<HTMLInputElement>("[data-bg-date]");
  const noteEl = win.querySelector<HTMLInputElement>("[data-bg-note]");
  const listEl = win.querySelector<HTMLElement>("[data-bg-list]");
  const catsEl = win.querySelector<HTMLElement>("[data-bg-cats]");

  if (!summaryEl || !barBoxEl || !listEl || !catsEl) return;

  let store = loadBudgetStore();
  let activeMonth = currentMonthKey();
  if (monthEl) monthEl.value = activeMonth;
  if (budgetEl) budgetEl.value = String(store.monthlyBudget);
  if (dateEl) dateEl.value = todayKey();

  const populateCats = () => {
    if (!catEl) return;
    const cats = kindEl?.value === "income" ? INCOME_CATS : EXPENSE_CATS;
    catEl.textContent = "";
    for (const c of cats) {
      const opt = document.createElement("option");
      opt.value = c;
      opt.textContent = c;
      catEl.appendChild(opt);
    }
  };
  populateCats();

  const filteredItems = (): BudgetTx[] => {
    const q = (searchEl?.value || "").trim().toLowerCase();
    const kf = kindFilterEl?.value || "all";
    return store.items
      .filter((t) => {
        if (!t.date.startsWith(activeMonth)) return false;
        if (kf !== "all" && t.kind !== kf) return false;
        if (!q) return true;
        return t.category.toLowerCase().includes(q) || t.note.toLowerCase().includes(q);
      })
      .sort((a, b) => (b.date === a.date ? b.createdAt - a.createdAt : b.date.localeCompare(a.date)));
  };

  const render = () => {
    const sum = summarizeMonth(store, activeMonth);

    // 1. 顶部四张汇总卡
    summaryEl.textContent = "";
    const cards: Array<{ label: string; value: string; color: string }> = [
      { label: "本月支出", value: formatMoney(sum.expense), color: "#ff7675" },
      { label: "本月收入", value: formatMoney(sum.income), color: "#55efc4" },
      { label: "本月结余", value: formatMoney(sum.balance), color: sum.balance >= 0 ? "#81ecec" : "#ff7675" },
      {
        label: sum.overBudget ? "已超支" : "预算剩余",
        value: formatMoney(sum.remaining),
        color: sum.overBudget ? "#ff7675" : "#6f8cff",
      },
    ];
    for (const c of cards) {
      const card = document.createElement("div");
      card.style.cssText =
        "padding:8px 10px;border-radius:10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);display:flex;flex-direction:column;gap:2px";
      const lb = document.createElement("span");
      lb.textContent = c.label;
      lb.style.cssText = "font-size:11px;opacity:.7";
      const val = document.createElement("b");
      val.textContent = c.value;
      val.style.cssText = `font-size:15px;font-variant-numeric:tabular-nums;color:${c.color}`;
      card.append(lb, val);
      summaryEl.appendChild(card);
    }

    // 2. 预算进度条
    barBoxEl.textContent = "";
    const barMeta = document.createElement("div");
    barMeta.style.cssText = "display:flex;justify-content:space-between;font-size:11.5px;opacity:.82";
    const mLeft = document.createElement("span");
    mLeft.textContent = sum.overBudget
      ? `⚠️ 已超出本月预算（${sum.usedPct}%）`
      : `本月预算已使用 ${sum.usedPct}%（${formatMoney(sum.expense)} / ${formatMoney(sum.budget)}）`;
    barMeta.appendChild(mLeft);
    const track = document.createElement("div");
    track.style.cssText = "height:6px;border-radius:99px;background:rgba(255,255,255,0.1);overflow:hidden";
    const fill = document.createElement("div");
    const pctClamped = Math.min(100, sum.usedPct);
    const barBg = sum.overBudget
      ? "linear-gradient(90deg,#ff7675,#d63031)"
      : sum.usedPct >= 80
        ? "linear-gradient(90deg,#fdcb6e,#ff7675)"
        : "linear-gradient(90deg,#6f8cff,#55efc4)";
    fill.style.cssText = `height:100%;width:${pctClamped}%;background:${barBg};transition:width .25s ease`;
    track.appendChild(fill);
    barBoxEl.append(barMeta, track);

    // 3. 流水列表
    const rows = filteredItems();
    listEl.textContent = "";
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.textContent = "本月暂无符合条件的账单记录";
      empty.style.cssText = "padding:24px 10px;text-align:center;font-size:12px;opacity:.55";
      listEl.appendChild(empty);
    } else {
      for (const tx of rows) {
        const item = document.createElement("div");
        item.style.cssText =
          "display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:9px;background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.08)";
        const badge = document.createElement("span");
        badge.textContent = tx.category;
        badge.style.cssText =
          tx.kind === "income"
            ? "padding:2px 7px;border-radius:6px;font-size:11px;background:rgba(85,239,196,0.15);color:#55efc4;flex-shrink:0"
            : "padding:2px 7px;border-radius:6px;font-size:11px;background:rgba(111,140,255,0.16);color:#b9c8ff;flex-shrink:0";

        const mid = document.createElement("div");
        mid.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:1px";
        const note = document.createElement("span");
        note.textContent = tx.note || tx.category;
        note.style.cssText = "font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
        const dt = document.createElement("span");
        dt.textContent = tx.date;
        dt.style.cssText = "font-size:10.5px;opacity:.6";
        mid.append(note, dt);

        const amt = document.createElement("b");
        amt.textContent = `${tx.kind === "income" ? "+" : "-"}${formatMoney(tx.amount)}`;
        amt.style.cssText = `font-size:13px;font-variant-numeric:tabular-nums;color:${tx.kind === "income" ? "#55efc4" : "#ff9b9b"}`;

        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "×";
        del.title = "删除";
        del.style.cssText =
          "border:0;background:transparent;color:inherit;opacity:.55;cursor:pointer;font-size:14px;padding:0 4px";
        del.addEventListener("click", () => {
          deleteBudgetTx(store, tx.id);
          saveBudgetStore(store);
          render();
        });

        item.append(badge, mid, amt, del);
        listEl.appendChild(item);
      }
    }

    // 4. 分类占比
    catsEl.textContent = "";
    if (!sum.byCategory.length) {
      const empty = document.createElement("div");
      empty.textContent = "暂无支出数据";
      empty.style.cssText = "padding:24px 10px;text-align:center;font-size:12px;opacity:.55";
      catsEl.appendChild(empty);
    } else {
      for (const c of sum.byCategory) {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;flex-direction:column;gap:4px";
        const top = document.createElement("div");
        top.style.cssText = "display:flex;justify-content:space-between;font-size:11.5px";
        const name = document.createElement("span");
        name.textContent = `${c.category} (${c.pct}%)`;
        const val = document.createElement("b");
        val.textContent = formatMoney(c.total);
        top.append(name, val);

        const bar = document.createElement("div");
        bar.style.cssText = "height:5px;border-radius:99px;background:rgba(255,255,255,0.09);overflow:hidden";
        const inner = document.createElement("div");
        inner.style.cssText = `height:100%;width:${c.pct}%;background:var(--accent,#6f8cff);border-radius:99px`;
        bar.appendChild(inner);
        row.append(top, bar);
        catsEl.appendChild(row);
      }
    }
  };

  kindEl?.addEventListener("change", populateCats);
  monthEl?.addEventListener("change", () => {
    if (monthEl.value) {
      activeMonth = monthEl.value;
      render();
    }
  });
  budgetEl?.addEventListener("change", () => {
    store.monthlyBudget = Math.max(0, Number(budgetEl.value) || 0);
    saveBudgetStore(store);
    render();
    ctx.toast(`月度预算已设为 ${formatMoney(store.monthlyBudget)}`);
  });
  searchEl?.addEventListener("input", render);
  kindFilterEl?.addEventListener("change", render);

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const tx = addBudgetTx(store, {
      kind: (kindEl?.value as TxKind) || "expense",
      amount: Number(amtEl?.value || 0),
      category: catEl?.value || "其他",
      date: dateEl?.value || todayKey(),
      note: noteEl?.value || "",
    });
    if (!tx) {
      ctx.toast("请输入大于 0 的金额");
      return;
    }
    activeMonth = currentMonthKey(tx.date);
    if (monthEl) monthEl.value = activeMonth;
    if (amtEl) amtEl.value = "";
    if (noteEl) noteEl.value = "";
    saveBudgetStore(store);
    render();
    ctx.toast(`已记录${tx.kind === "income" ? "收入" : "支出"} ${formatMoney(tx.amount)}`);
  });

  csvBtn?.addEventListener("click", () => {
    const csv = exportBudgetCsv(filteredItems());
    downloadBlob(`guandao-budget-${activeMonth}.csv`, new Blob([csv], { type: "text/csv;charset=utf-8" }));
    ctx.toast(`已导出 ${activeMonth} 账单 CSV`);
  });

  jsonBtn?.addEventListener("click", () => {
    downloadBlob(
      `guandao-budget-${todayKey()}.json`,
      new Blob([JSON.stringify(store, null, 2)], { type: "application/json;charset=utf-8" }),
    );
    ctx.toast("已导出账单 JSON 备份");
  });

  importBtn?.addEventListener("click", () => fileEl?.click());
  fileEl?.addEventListener("change", async () => {
    const file = fileEl.files?.[0];
    fileEl.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<BudgetStore>;
      if (!parsed || !Array.isArray(parsed.items)) {
        ctx.toast("无效的账单 JSON 文件");
        return;
      }
      localStorage.setItem(BUDGET_KEY, JSON.stringify(parsed));
      store = loadBudgetStore();
      if (budgetEl) budgetEl.value = String(store.monthlyBudget);
      saveBudgetStore(store);
      render();
      ctx.toast(`已恢复 ${store.items.length} 条账单记录`);
    } catch {
      ctx.toast("解析账单备份失败");
    }
  });

  render();
}
