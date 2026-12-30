/**
 * Guandao OS 2.0.1 · 社区桌面装备与工作流陈列馆（Community Desk Setups & Gear Lab）共享纯 DOM 视图
 *
 * 桌面社交中心与手机伴侣（/m/）共用，零 innerHTML / 零 URL Sink：
 *   - 5 大场景（桌搭主力 / EDC 随身 / Homelab / 书房学习 / 移动办公）+ 5 种风格筛选
 *   - 结构化装备清单编辑器（分项添加/删除装备、自动核算总预算）
 *   - 一键「✨ 灵感收藏」、装备交流问答、一键将完整装备采购单整理为 Markdown 存入 Guandao Notes
 */

import * as api from "../community/api";
import { saveMarkdownToNotes } from "../os35/notes-bridge";

export type SetupsPanelOptions = {
  loggedIn: boolean;
  compact?: boolean;
  allowSaveToNotes?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
};

const CATEGORIES: Array<{ key: api.SetupCategoryKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "✨", label: "全部" },
  { key: "desk", emoji: "🖥️", label: "桌搭主力" },
  { key: "edc", emoji: "🎒", label: "EDC 随身" },
  { key: "homelab", emoji: "🛰️", label: "Homelab" },
  { key: "study", emoji: "📚", label: "书房学习" },
  { key: "mobile", emoji: "💻", label: "移动办公" },
];

const STYLES: Array<{ key: api.SetupStyleKey | "all"; emoji: string; label: string }> = [
  { key: "all", emoji: "🎨", label: "全部风格" },
  { key: "minimal", emoji: "🤍", label: "极简留白" },
  { key: "cyber", emoji: "🌌", label: "赛博极光" },
  { key: "warm", emoji: "🪵", label: "暖木治愈" },
  { key: "portable", emoji: "⚡", label: "轻装便携" },
  { key: "pro", emoji: "🛠️", label: "硬核生产力" },
];

const NOTE_KINDS: Array<{ key: api.SetupNoteKindKey; emoji: string; label: string }> = [
  { key: "question", emoji: "❓", label: "求同款/提问" },
  { key: "praise", emoji: "✨", label: "点赞夸夸" },
  { key: "tip", emoji: "💡", label: "升级建议" },
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { cls?: string; text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (opts?.cls) node.className = opts.cls;
  if (opts?.text !== undefined) node.textContent = opts.text;
  if (opts?.css) node.style.cssText = opts.css;
  return node;
}

function fmtMoney(symbol: string, amount: number): string {
  return `${symbol}${Math.round(amount || 0).toLocaleString("zh-CN")}`;
}

function fmtTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function openSafeHttps(url: string, toast: (m: string) => void): void {
  if (!url || !url.startsWith("https://")) {
    toast("仅支持打开安全的 https:// 链接");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function buildSetupMarkdown(setup: api.CommunitySetupItem, notes: api.SetupNoteItem[]): string {
  const lines: string[] = [
    `# ${setup.categoryEmoji} ${setup.title}`,
    "",
    `- **场景**：${setup.categoryLabel} · **风格**：${setup.styleEmoji} ${setup.styleLabel}`,
    `- **总预算**：${fmtMoney(setup.currencySymbol, setup.totalBudget)}（共 ${setup.gear.length} 件装备）`,
    `- **作者**：${setup.author.displayName} · 灵感收藏 ${setup.inspireCount} · 交流 ${setup.noteCount}`,
  ];
  if (setup.tags.length) lines.push(`- **标签**：${setup.tags.map((t) => `#${t}`).join(" ")}`);
  lines.push("", "## 搭建思路", "", setup.summary, "", "## 装备明细表", "", "| 类别 | 装备型号 | 评分 | 参考价 | 备注 |", "| --- | --- | :---: | ---: | --- |");
  for (const g of setup.gear) {
    const nameCell = g.link ? `[${g.name}](${g.link})` : g.name;
    lines.push(`| ${g.slot} | ${nameCell} | ${"★".repeat(g.rating)} | ${fmtMoney(setup.currencySymbol, g.price)} | ${g.note || "-"} |`);
  }
  if (notes.length) {
    lines.push("", "## 社区装备交流", "");
    for (const n of notes) {
      lines.push(`- **${n.kindEmoji} ${n.kindLabel} · ${n.author.displayName}**（${fmtTime(n.createdAt)}）：${n.body}`);
    }
  }
  return lines.join("\n");
}

export function mountSetupsPanel(host: HTMLElement, options: SetupsPanelOptions): void {
  const toast = options.onToast || (() => {});
  const compact = Boolean(options.compact);

  let expanded = false;
  let catFilter: api.SetupCategoryKey | "all" = "all";
  let styleFilter: api.SetupStyleKey | "all" = "all";
  let sortMode: "recent" | "top" | "budget" = "recent";
  let mineOnly = false;
  let searchQ = "";
  let loading = false;
  let busy = false;
  let showComposer = false;

  let stats: api.SetupStats | null = null;
  let items: api.CommunitySetupItem[] = [];
  let selectedId: string | null = null;
  let detailSetup: api.CommunitySetupItem | null = null;
  let detailNotes: api.SetupNoteItem[] = [];

  let draftGear: api.SetupGearItem[] = [
    { slot: "主力机", name: "", price: 0, rating: 5, note: "", link: "" },
    { slot: "显示器", name: "", price: 0, rating: 5, note: "", link: "" },
    { slot: "键盘/外设", name: "", price: 0, rating: 5, note: "", link: "" },
  ];

  const chipCss = (active: boolean) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.75)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.05)"};` +
    "color:inherit;border-radius:999px;padding:3px 9px;font-size:11.5px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  async function refreshStats(): Promise<void> {
    try {
      stats = await api.getSetupStats();
    } catch {
      /* ignore */
    }
    render();
  }

  async function loadList(): Promise<void> {
    loading = true;
    render();
    try {
      const res = await api.getSetups({
        category: catFilter,
        style: styleFilter,
        sort: sortMode,
        q: searchQ || undefined,
        mine: mineOnly,
      });
      items = res.items || [];
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载桌面装备清单失败");
    } finally {
      loading = false;
      render();
    }
  }

  async function openDetail(id: string): Promise<void> {
    selectedId = id;
    busy = true;
    render();
    try {
      const res = await api.getSetupDetail(id);
      detailSetup = res.setup;
      detailNotes = res.notes || [];
    } catch (err) {
      toast(err instanceof Error ? err.message : "加载装备详情失败");
      selectedId = null;
    } finally {
      busy = false;
      render();
    }
  }

  function render(): void {
    host.replaceChildren();
    const card = el("section", {
      css:
        "border-radius:14px;border:1px solid rgba(56,189,248,0.28);" +
        "background:linear-gradient(135deg,rgba(14,165,233,0.11),rgba(99,102,241,0.08));" +
        `padding:${compact ? "11px 12px" : "13px 16px"};color:inherit;`,
    });

    const head = el("div", {
      css: "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;",
    });
    const headLeft = el("div", { css: "display:flex;flex-direction:column;gap:3px;min-width:0;" });
    headLeft.appendChild(
      el("div", {
        text: "🖥️ 社区桌面装备与工作流陈列馆 · Desk Setups & Gear Lab",
        css: "font-weight:700;font-size:13.5px;display:flex;align-items:center;gap:6px;",
      }),
    );
    const subText = stats
      ? `已收录 ${stats.totalSetups} 套桌搭 · ${stats.totalGear} 件装备 · ${stats.totalInspires} 次灵感收藏` +
        (stats.topSetup ? ` · 人气：${stats.topSetup.categoryEmoji} ${stats.topSetup.title}` : "")
      : "晒出你的主力桌搭、EDC 随身包或 Homelab，自动核算总预算并一键导出采购清单";
    headLeft.appendChild(el("div", { text: subText, css: "font-size:11.5px;opacity:0.78;line-height:1.45;" }));

    const headRight = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const toggleBtn = el("button", {
      text: expanded ? "收起陈列馆" : "逛逛装备馆",
      css: chipCss(expanded),
    });
    toggleBtn.type = "button";
    toggleBtn.addEventListener("click", () => {
      expanded = !expanded;
      if (expanded && items.length === 0) void loadList();
      else render();
    });
    headRight.appendChild(toggleBtn);

    if (expanded) {
      const addBtn = el("button", {
        text: showComposer ? "取消晒装备" : "+ 晒出我的装备",
        css: chipCss(showComposer),
      });
      addBtn.type = "button";
      addBtn.addEventListener("click", () => {
        if (!options.loggedIn) {
          options.onLoginRequired?.();
          toast("请先登录后再晒出装备清单");
          return;
        }
        showComposer = !showComposer;
        selectedId = null;
        render();
      });
      headRight.appendChild(addBtn);
    }

    head.appendChild(headLeft);
    head.appendChild(headRight);
    card.appendChild(head);

    if (!expanded) {
      host.appendChild(card);
      return;
    }

    if (showComposer) {
      card.appendChild(buildComposer());
    }

    if (selectedId && detailSetup) {
      card.appendChild(buildDetailView(detailSetup, detailNotes));
      host.appendChild(card);
      return;
    }

    // Filters
    const filterBar = el("div", { css: "margin-top:10px;display:flex;flex-direction:column;gap:6px;" });
    const catRow = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;align-items:center;" });
    for (const c of CATEGORIES) {
      const b = el("button", { text: `${c.emoji} ${c.label}`, css: chipCss(catFilter === c.key) });
      b.type = "button";
      b.addEventListener("click", () => {
        catFilter = c.key;
        void loadList();
      });
      catRow.appendChild(b);
    }
    filterBar.appendChild(catRow);

    const subRow = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    const styleSel = el("select", { css: inputCss });
    for (const s of STYLES) {
      const o = el("option", { text: `${s.emoji} ${s.label}` });
      o.value = s.key;
      o.selected = styleFilter === s.key;
      styleSel.appendChild(o);
    }
    styleSel.addEventListener("change", () => {
      styleFilter = styleSel.value as api.SetupStyleKey | "all";
      void loadList();
    });

    const sortSel = el("select", { css: inputCss });
    for (const [val, lbl] of [
      ["recent", "最新发布"],
      ["top", "最多灵感"],
      ["budget", "预算最高"],
    ] as const) {
      const o = el("option", { text: lbl });
      o.value = val;
      o.selected = sortMode === val;
      sortSel.appendChild(o);
    }
    sortSel.addEventListener("change", () => {
      sortMode = sortSel.value as "recent" | "top" | "budget";
      void loadList();
    });

    const qInput = el("input", { css: `${inputCss}flex:1;min-width:130px;` });
    qInput.type = "search";
    qInput.placeholder = "搜索桌搭标题、型号或标签…";
    qInput.value = searchQ;
    qInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        searchQ = qInput.value.trim();
        void loadList();
      }
    });

    const searchBtn = el("button", { text: "搜索", css: chipCss(false) });
    searchBtn.type = "button";
    searchBtn.addEventListener("click", () => {
      searchQ = qInput.value.trim();
      void loadList();
    });

    subRow.append(styleSel, sortSel, qInput, searchBtn);
    if (options.loggedIn) {
      const mineBtn = el("button", { text: mineOnly ? "★ 仅看我的" : "☆ 我的/收藏", css: chipCss(mineOnly) });
      mineBtn.type = "button";
      mineBtn.addEventListener("click", () => {
        mineOnly = !mineOnly;
        void loadList();
      });
      subRow.appendChild(mineBtn);
    }
    filterBar.appendChild(subRow);
    card.appendChild(filterBar);

    const listWrap = el("div", {
      css: `margin-top:10px;display:grid;grid-template-columns:${compact ? "1fr" : "repeat(auto-fill,minmax(270px,1fr))"};gap:9px;`,
    });

    if (loading) {
      listWrap.appendChild(el("div", { text: "正在加载装备陈列馆…", css: "font-size:12px;opacity:0.75;padding:12px 0;" }));
    } else if (items.length === 0) {
      listWrap.appendChild(
        el("div", {
          text: "暂无匹配的装备清单，点击右上角「+ 晒出我的装备」成为首位分享者！",
          css: "font-size:12px;opacity:0.75;padding:12px 0;grid-column:1/-1;",
        }),
      );
    } else {
      for (const item of items) {
        const box = el("article", {
          css:
            "border:1px solid rgba(255,255,255,0.12);border-radius:11px;padding:10px 11px;" +
            "background:rgba(15,23,42,0.42);display:flex;flex-direction:column;gap:6px;",
        });
        const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11px;opacity:0.86;" });
        top.appendChild(el("span", { text: `${item.categoryEmoji} ${item.categoryLabel} · ${item.styleEmoji} ${item.styleLabel}` }));
        top.appendChild(
          el("span", {
            text: fmtMoney(item.currencySymbol, item.totalBudget),
            css: "font-weight:700;color:#38bdf8;",
          }),
        );
        box.appendChild(top);

        const titleBtn = el("button", {
          text: item.title,
          css: "text-align:left;background:none;border:0;color:inherit;font-weight:700;font-size:13px;padding:0;cursor:pointer;",
        });
        titleBtn.type = "button";
        titleBtn.addEventListener("click", () => void openDetail(item.id));
        box.appendChild(titleBtn);

        box.appendChild(
          el("div", {
            text: item.summary.length > 90 ? `${item.summary.slice(0, 90)}…` : item.summary,
            css: "font-size:11.5px;opacity:0.8;line-height:1.45;",
          }),
        );

        const previewGear = item.gear.slice(0, 3).map((g) => `${g.slot}: ${g.name}`).join(" · ");
        if (previewGear) {
          box.appendChild(
            el("div", {
              text: `🔧 ${previewGear}${item.gear.length > 3 ? ` 等 ${item.gear.length} 件` : ""}`,
              css: "font-size:11px;opacity:0.72;background:rgba(255,255,255,0.04);padding:4px 7px;border-radius:7px;",
            }),
          );
        }

        const foot = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:auto;padding-top:4px;font-size:11px;" });
        foot.appendChild(el("span", { text: `${item.author.displayName} · ${item.gearCount} 件装备`, css: "opacity:0.72;" }));
        const acts = el("div", { css: "display:flex;gap:5px;" });

        const inspBtn = el("button", {
          text: `${item.inspired ? "✨" : "☆"} ${item.inspireCount}`,
          css: chipCss(item.inspired),
        });
        inspBtn.type = "button";
        inspBtn.addEventListener("click", async () => {
          if (!options.loggedIn) {
            options.onLoginRequired?.();
            return;
          }
          try {
            const res = await api.toggleSetupInspire(item.id);
            item.inspired = res.inspired;
            item.inspireCount = res.inspireCount;
            render();
            void refreshStats();
          } catch (err) {
            toast(err instanceof Error ? err.message : "操作失败");
          }
        });
        acts.appendChild(inspBtn);

        const detBtn = el("button", { text: `清单 (${item.noteCount})`, css: chipCss(false) });
        detBtn.type = "button";
        detBtn.addEventListener("click", () => void openDetail(item.id));
        acts.appendChild(detBtn);
        foot.appendChild(acts);
        box.appendChild(foot);
        listWrap.appendChild(box);
      }
    }

    card.appendChild(listWrap);
    host.appendChild(card);
  }

  function buildComposer(): HTMLElement {
    const form = el("div", {
      css: "margin-top:10px;border:1px solid rgba(56,189,248,0.3);border-radius:11px;padding:11px;background:rgba(15,23,42,0.55);display:flex;flex-direction:column;gap:8px;",
    });
    form.appendChild(el("div", { text: "🖥️ 发布新的桌面装备与工作流清单", css: "font-weight:700;font-size:12.5px;" }));

    const row1 = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:7px;" });
    const catSel = el("select", { css: inputCss });
    for (const c of CATEGORIES.filter((x) => x.key !== "all")) {
      const o = el("option", { text: `${c.emoji} ${c.label}` });
      o.value = c.key;
      catSel.appendChild(o);
    }
    const styleSel = el("select", { css: inputCss });
    for (const s of STYLES.filter((x) => x.key !== "all")) {
      const o = el("option", { text: `${s.emoji} ${s.label}` });
      o.value = s.key;
      styleSel.appendChild(o);
    }
    const curSel = el("select", { css: inputCss });
    for (const cur of ["CNY", "USD", "EUR", "JPY", "HKD"] as const) {
      const o = el("option", { text: `币种：${cur}` });
      o.value = cur;
      curSel.appendChild(o);
    }
    row1.append(catSel, styleSel, curSel);
    form.appendChild(row1);

    const titleIn = el("input", { css: `${inputCss}width:100%;` });
    titleIn.placeholder = "标题（如：2027 极简双屏开发桌搭 · 零理线方案）";
    titleIn.maxLength = 80;
    const sumIn = el("textarea", { css: `${inputCss}width:100%;min-height:54px;resize:vertical;` });
    sumIn.placeholder = "介绍你的工作流理念、灯光/理线心得或最值得推荐的单品…";
    sumIn.maxLength = 800;
    const tagsIn = el("input", { css: `${inputCss}width:100%;` });
    tagsIn.placeholder = "标签（逗号分隔，如：双屏, 机械键盘, Mac, 升降桌）";
    form.append(titleIn, sumIn, tagsIn);

    const gearHead = el("div", { css: "display:flex;justify-content:space-between;align-items:center;" });
    const totalLabel = el("span", { css: "font-size:11.5px;color:#38bdf8;font-weight:600;" });
    const updateTotal = () => {
      const sum = draftGear.reduce((acc, g) => acc + (Number(g.price) || 0), 0);
      totalLabel.textContent = `装备明细（${draftGear.length} 件 · 预估总价 ${sum.toLocaleString("zh-CN")}）`;
    };
    updateTotal();
    const addGearBtn = el("button", { text: "+ 添加一件装备", css: chipCss(false) });
    addGearBtn.type = "button";
    addGearBtn.addEventListener("click", () => {
      if (draftGear.length >= 16) {
        toast("单套清单最多添加 16 件装备");
        return;
      }
      draftGear.push({ slot: "配件", name: "", price: 0, rating: 5, note: "", link: "" });
      renderGearRows();
      updateTotal();
    });
    gearHead.append(totalLabel, addGearBtn);
    form.appendChild(gearHead);

    const gearList = el("div", { css: "display:flex;flex-direction:column;gap:6px;" });
    const renderGearRows = () => {
      gearList.replaceChildren();
      draftGear.forEach((g, idx) => {
        const gr = el("div", { css: "display:grid;grid-template-columns:86px 1fr 84px 68px 28px;gap:5px;align-items:center;" });
        const slotIn = el("input", { css: inputCss });
        slotIn.placeholder = "类别";
        slotIn.value = g.slot;
        slotIn.addEventListener("input", () => {
          g.slot = slotIn.value;
        });

        const nameIn = el("input", { css: inputCss });
        nameIn.placeholder = "装备品牌与型号（必填）";
        nameIn.value = g.name;
        nameIn.addEventListener("input", () => {
          g.name = nameIn.value;
        });

        const priceIn = el("input", { css: inputCss });
        priceIn.type = "number";
        priceIn.min = "0";
        priceIn.placeholder = "价格";
        priceIn.value = g.price ? String(g.price) : "";
        priceIn.addEventListener("input", () => {
          g.price = Math.max(0, Math.round(Number(priceIn.value) || 0));
          updateTotal();
        });

        const rateSel = el("select", { css: inputCss });
        for (const r of [5, 4, 3, 2, 1]) {
          const o = el("option", { text: `${r}★` });
          o.value = String(r);
          o.selected = g.rating === r;
          rateSel.appendChild(o);
        }
        rateSel.addEventListener("change", () => {
          g.rating = Number(rateSel.value) || 5;
        });

        const rmBtn = el("button", { text: "×", css: "border:0;background:rgba(248,113,113,0.16);color:#fca5a5;border-radius:6px;height:28px;cursor:pointer;" });
        rmBtn.type = "button";
        rmBtn.addEventListener("click", () => {
          if (draftGear.length <= 1) return;
          draftGear.splice(idx, 1);
          renderGearRows();
          updateTotal();
        });

        gr.append(slotIn, nameIn, priceIn, rateSel, rmBtn);
        gearList.appendChild(gr);
      });
    };
    renderGearRows();
    form.appendChild(gearList);

    const submitRow = el("div", { css: "display:flex;justify-content:flex-end;gap:8px;margin-top:4px;" });
    const submitBtn = el("button", { text: busy ? "发布中…" : "发布装备清单", css: chipCss(true) });
    submitBtn.type = "button";
    submitBtn.disabled = busy;
    submitBtn.addEventListener("click", async () => {
      const validGear = draftGear.filter((g) => g.name.trim().length > 0);
      if (validGear.length === 0) {
        toast("请至少填写 1 件装备型号");
        return;
      }
      busy = true;
      render();
      try {
        await api.createSetup({
          category: catSel.value as api.SetupCategoryKey,
          styleTag: styleSel.value as api.SetupStyleKey,
          currency: curSel.value as api.SetupCurrencyKey,
          title: titleIn.value.trim(),
          summary: sumIn.value.trim(),
          tags: tagsIn.value.trim(),
          gear: validGear,
        });
        toast("桌面装备清单已发布！");
        showComposer = false;
        draftGear = [
          { slot: "主力机", name: "", price: 0, rating: 5, note: "", link: "" },
          { slot: "显示器", name: "", price: 0, rating: 5, note: "", link: "" },
        ];
        await Promise.all([loadList(), refreshStats()]);
      } catch (err) {
        toast(err instanceof Error ? err.message : "发布失败");
      } finally {
        busy = false;
        render();
      }
    });
    submitRow.appendChild(submitBtn);
    form.appendChild(submitRow);
    return form;
  }

  function buildDetailView(setup: api.CommunitySetupItem, notes: api.SetupNoteItem[]): HTMLElement {
    const wrap = el("div", {
      css: "margin-top:10px;border:1px solid rgba(56,189,248,0.28);border-radius:12px;padding:12px;background:rgba(15,23,42,0.55);display:flex;flex-direction:column;gap:10px;",
    });

    const bar = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;" });
    const backBtn = el("button", { text: "← 返回列表", css: chipCss(false) });
    backBtn.type = "button";
    backBtn.addEventListener("click", () => {
      selectedId = null;
      detailSetup = null;
      render();
    });
    bar.appendChild(backBtn);

    const actions = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const inspBtn = el("button", {
      text: `${setup.inspired ? "✨ 已收藏灵感" : "☆ 收藏灵感"} (${setup.inspireCount})`,
      css: chipCss(setup.inspired),
    });
    inspBtn.type = "button";
    inspBtn.addEventListener("click", async () => {
      if (!options.loggedIn) {
        options.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleSetupInspire(setup.id);
        setup.inspired = res.inspired;
        setup.inspireCount = res.inspireCount;
        render();
        void refreshStats();
      } catch (err) {
        toast(err instanceof Error ? err.message : "操作失败");
      }
    });
    actions.appendChild(inspBtn);

    if (options.allowSaveToNotes !== false) {
      const saveBtn = el("button", { text: "📝 存采购清单至 Notes", css: chipCss(false) });
      saveBtn.type = "button";
      saveBtn.addEventListener("click", () => {
        saveMarkdownToNotes({
          title: `装备清单 · ${setup.title}`,
          body: buildSetupMarkdown(setup, notes),
          tags: ["桌面装备", setup.categoryLabel, ...setup.tags.slice(0, 3)],
          folder: "社区精选",
        });
        toast("已将装备明细整理为 Markdown 存入 Guandao Notes");
      });
      actions.appendChild(saveBtn);
    }

    if (setup.canManage) {
      const delBtn = el("button", { text: "删除", css: "border:1px solid rgba(248,113,113,0.45);background:rgba(248,113,113,0.14);color:#fca5a5;border-radius:999px;padding:3px 9px;font-size:11.5px;cursor:pointer;" });
      delBtn.type = "button";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteSetup(setup.id);
          toast("已删除装备清单");
          selectedId = null;
          detailSetup = null;
          await Promise.all([loadList(), refreshStats()]);
        } catch (err) {
          toast(err instanceof Error ? err.message : "删除失败");
        }
      });
      actions.appendChild(delBtn);
    }
    bar.appendChild(actions);
    wrap.appendChild(bar);

    wrap.appendChild(el("h3", { text: `${setup.categoryEmoji} ${setup.title}`, css: "margin:0;font-size:15px;" }));
    wrap.appendChild(
      el("div", {
        text: `${setup.author.displayName} · ${setup.styleEmoji} ${setup.styleLabel} · 总预算 ${fmtMoney(setup.currencySymbol, setup.totalBudget)} · ${fmtTime(setup.createdAt)}`,
        css: "font-size:11.5px;opacity:0.78;",
      }),
    );
    wrap.appendChild(el("p", { text: setup.summary, css: "margin:0;font-size:12.5px;line-height:1.6;white-space:pre-wrap;" }));

    // Gear table
    const gearBox = el("div", { css: "display:flex;flex-direction:column;gap:5px;border-top:1px solid rgba(255,255,255,0.1);padding-top:8px;" });
    gearBox.appendChild(el("div", { text: `🔧 装备明细（共 ${setup.gear.length} 件）`, css: "font-weight:700;font-size:12.5px;" }));
    for (const g of setup.gear) {
      const row = el("div", {
        css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.04);font-size:12px;",
      });
      const left = el("div", { css: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" });
      left.appendChild(el("span", { text: g.slot, css: "font-size:11px;padding:1px 6px;border-radius:5px;background:rgba(56,189,248,0.18);color:#7dd3fc;" }));
      left.appendChild(el("strong", { text: g.name }));
      if (g.note) left.appendChild(el("span", { text: `— ${g.note}`, css: "opacity:0.75;font-size:11.5px;" }));
      const right = el("div", { css: "display:flex;align-items:center;gap:8px;font-size:11.5px;" });
      right.appendChild(el("span", { text: "★".repeat(Math.max(1, Math.min(5, g.rating || 5))), css: "color:#fbbf24;" }));
      right.appendChild(el("span", { text: fmtMoney(setup.currencySymbol, g.price), css: "font-weight:600;" }));
      if (g.link) {
        const linkBtn = el("button", { text: "外链↗", css: chipCss(false) });
        linkBtn.type = "button";
        linkBtn.addEventListener("click", () => openSafeHttps(g.link, toast));
        right.appendChild(linkBtn);
      }
      row.append(left, right);
      gearBox.appendChild(row);
    }
    wrap.appendChild(gearBox);

    // Notes section
    const notesBox = el("div", { css: "border-top:1px solid rgba(255,255,255,0.1);padding-top:8px;display:flex;flex-direction:column;gap:7px;" });
    notesBox.appendChild(el("div", { text: `💬 装备交流（${notes.length}）`, css: "font-weight:700;font-size:12.5px;" }));

    for (const n of notes) {
      const nc = el("div", { css: "padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.04);font-size:12px;" });
      const nh = el("div", { css: "display:flex;justify-content:space-between;align-items:center;font-size:11px;opacity:0.78;margin-bottom:3px;" });
      nh.appendChild(el("span", { text: `${n.kindEmoji} ${n.kindLabel} · ${n.author.displayName} · ${fmtTime(n.createdAt)}` }));
      if (n.canDelete) {
        const rm = el("button", { text: "删除", css: "background:none;border:0;color:#fca5a5;cursor:pointer;font-size:11px;" });
        rm.type = "button";
        rm.addEventListener("click", async () => {
          try {
            await api.deleteSetupNote(n.id);
            await openDetail(setup.id);
          } catch (err) {
            toast(err instanceof Error ? err.message : "删除失败");
          }
        });
        nh.appendChild(rm);
      }
      nc.append(nh, el("div", { text: n.body, css: "line-height:1.5;white-space:pre-wrap;" }));
      notesBox.appendChild(nc);
    }

    if (options.loggedIn) {
      const nForm = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;" });
      const kindSel = el("select", { css: inputCss });
      for (const k of NOTE_KINDS) {
        const o = el("option", { text: `${k.emoji} ${k.label}` });
        o.value = k.key;
        kindSel.appendChild(o);
      }
      const nInput = el("input", { css: `${inputCss}flex:1;min-width:160px;` });
      nInput.placeholder = "问问同款型号、使用感受或给出搭配建议…";
      nInput.maxLength = 600;
      const sendBtn = el("button", { text: "发送", css: chipCss(true) });
      sendBtn.type = "button";
      sendBtn.addEventListener("click", async () => {
        const text = nInput.value.trim();
        if (text.length < 2) {
          toast("请至少输入 2 个字");
          return;
        }
        try {
          await api.createSetupNote(setup.id, { kind: kindSel.value as api.SetupNoteKindKey, body: text });
          toast("留言已发送");
          await openDetail(setup.id);
          void refreshStats();
        } catch (err) {
          toast(err instanceof Error ? err.message : "发送失败");
        }
      });
      nForm.append(kindSel, nInput, sendBtn);
      notesBox.appendChild(nForm);
    }

    wrap.appendChild(notesBox);
    return wrap;
  }

  render();
  void refreshStats();
}
