/**
 * Guandao OS 1.11 · 极光全球时区、跨国会议与时间戳工坊（Aurora World Time & Epoch Lab）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：跨时区会议黄金时段热力矩阵（支持 14 座全球城市、自动高亮最佳重合时段、导出 .ics 日历邀请与 Notes）
 *   - Tab 2：Unix 时间戳 / ISO 8601 / 批量日志转换 + 64-bit Snowflake 雪花 ID 解码器
 *   - Tab 3：工作日与里程碑推算器（支持自定义节假日排除与 +N 个工作日倒推）
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  addBusinessDays,
  buildMeetingInviteIcs,
  buildMeetingInviteMarkdown,
  calculateBusinessDays,
  computeMeetingMatrix,
  decodeSnowflakeId,
  parseTimestampInput,
  SNOWFLAKE_EPOCHS,
  WORLD_CITIES,
  type HourBand,
} from "./time-engine";

export const renderTimeLabStudio = (): string =>
  `<div data-timelab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

const BAND_BG: Record<HourBand, string> = {
  work: "rgba(52,211,153,0.28)",
  stretch: "rgba(251,191,36,0.24)",
  night: "rgba(15,23,42,0.58)",
};

export function initTimeLabStudio(win: HTMLElement, ctx: Ctx): () => void {
  const rootEl = win.querySelector<HTMLElement>("[data-timelab-root]");
  if (!rootEl) return () => {};
  const root: HTMLElement = rootEl;

  const today = new Date().toISOString().slice(0, 10);
  let activeTab: "meeting" | "epoch" | "workdays" = "meeting";
  let selectedCities: string[] = ["shanghai", "tokyo", "london", "newyork"];
  let meetingDate = today;
  let selectedUtcHour = 13; // 21:00 Beijing / 13:00 London / 08:00 NY
  let meetingTitle = "全球团队双周同步会";
  let meetingDuration = 45;

  let tsInput = String(Math.floor(Date.now() / 1000));
  let batchInput = "1733904000\n1765440000000\n2026-12-11T08:30:00Z";
  let snowflakeInput = "1866666666666666000";
  let snowflakeEpochKey: keyof typeof SNOWFLAKE_EPOCHS = "twitter";

  let startYmd = today;
  let endYmd = addBusinessDays(today, 20) || today;
  let holidaysRaw = "2027-01-01";
  let addDaysN = 15;

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      ctx.toast(`已复制${label}`);
    } catch {
      ctx.toast("复制失败，请手动复制");
    }
  };

  const render = () => {
    root.replaceChildren();
    root.style.cssText =
      "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px 14px;box-sizing:border-box;overflow:hidden;font-size:12.5px;color:inherit;";

    const top = el("div", { css: "display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;flex-shrink:0;" });
    const tabs = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    const tabList: Array<{ id: typeof activeTab; label: string }> = [
      { id: "meeting", label: "🌍 跨时区会议矩阵" },
      { id: "epoch", label: "⏱️ 时间戳与雪花 ID" },
      { id: "workdays", label: "📅 工作日与截止推算" },
    ];
    for (const t of tabList) {
      const on = activeTab === t.id;
      const b = el("button", {
        text: t.label,
        css: `padding:6px 11px;border-radius:9px;border:1px solid ${on ? "#38bdf8" : "rgba(148,163,184,0.25)"};background:${on ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.34)"};color:inherit;font-weight:${on ? "700" : "500"};cursor:pointer;font-size:12px;`,
      });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = t.id;
        render();
      });
      tabs.appendChild(b);
    }
    top.appendChild(tabs);
    root.appendChild(top);

    const body = el("div", { css: "flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:10px;" });
    root.appendChild(body);

    if (activeTab === "meeting") {
      // City selector pills
      const cityBar = el("div", { css: "display:flex;gap:5px;flex-wrap:wrap;align-items:center;" });
      for (const c of WORLD_CITIES) {
        const active = selectedCities.includes(c.id);
        const btn = el("button", {
          text: `${c.flag} ${c.name}`,
          css: `padding:4px 8px;border-radius:999px;border:1px solid ${active ? "#38bdf8" : "rgba(148,163,184,0.22)"};background:${active ? "rgba(56,189,248,0.2)" : "rgba(15,23,42,0.28)"};color:inherit;cursor:pointer;font-size:11.5px;`,
        });
        btn.type = "button";
        btn.addEventListener("click", () => {
          if (active) {
            if (selectedCities.length <= 1) {
              ctx.toast("至少保留 1 座城市");
              return;
            }
            selectedCities = selectedCities.filter((id) => id !== c.id);
          } else {
            selectedCities = [...selectedCities, c.id];
          }
          render();
        });
        cityBar.appendChild(btn);
      }

      const matrix = computeMeetingMatrix(meetingDate, selectedCities);
      const bestScore = Math.max(...matrix.map((s) => s.score), 0);
      const goldenSlots = matrix.filter((s) => s.score === bestScore && bestScore > 0);
      const currentSlot = matrix[selectedUtcHour] || matrix[0];

      // Meeting meta bar
      const metaRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;align-items:center;" });
      const dateInp = el("input", {
        css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;font-size:12px;",
      });
      dateInp.type = "date";
      dateInp.value = meetingDate;
      dateInp.addEventListener("change", () => {
        if (dateInp.value) {
          meetingDate = dateInp.value;
          render();
        }
      });

      const titleInp = el("input", {
        css: "flex:1 1 180px;padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.5);color:inherit;font-size:12px;",
      });
      titleInp.value = meetingTitle;
      titleInp.placeholder = "会议主题";
      titleInp.addEventListener("input", () => (meetingTitle = titleInp.value));

      const durSel = el("select", {
        css: "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:12px;",
      });
      for (const mins of [30, 45, 60, 90]) {
        const o = el("option", { text: `${mins} 分钟` });
        o.value = String(mins);
        o.selected = mins === meetingDuration;
        durSel.appendChild(o);
      }
      durSel.addEventListener("change", () => (meetingDuration = Number(durSel.value) || 45));

      const bestBtn = el("button", {
        text: `✨ 定位最佳时段 (UTC ${String(goldenSlots[0]?.utcHour ?? 13).padStart(2, "0")}:00)`,
        css: "padding:5px 10px;border-radius:8px;border:0;background:linear-gradient(135deg,#34d399,#38bdf8);color:#0f172a;font-weight:700;cursor:pointer;font-size:11.5px;",
      });
      bestBtn.type = "button";
      bestBtn.addEventListener("click", () => {
        if (goldenSlots[0]) {
          selectedUtcHour = goldenSlots[0].utcHour;
          render();
        }
      });
      metaRow.append(dateInp, titleInp, durSel, bestBtn);

      // 24h Matrix table
      const matrixWrap = el("div", {
        css: "overflow:auto;border-radius:12px;border:1px solid rgba(148,163,184,0.22);background:rgba(15,23,42,0.42);padding:8px;",
      });
      const table = el("table", { css: "width:100%;border-collapse:separate;border-spacing:2px;font-size:11px;text-align:center;" });
      const thead = el("thead");
      const htr = el("tr");
      htr.appendChild(el("th", { text: "城市 \\ UTC", css: "text-align:left;padding:4px 6px;min-width:110px;" }));
      for (let h = 0; h < 24; h++) {
        const isSel = h === selectedUtcHour;
        const isGold = matrix[h]?.score === bestScore && bestScore > 0;
        const th = el("th", {
          text: String(h).padStart(2, "0"),
          css: `padding:4px 3px;border-radius:5px;cursor:pointer;background:${isSel ? "#38bdf8" : isGold ? "rgba(52,211,153,0.25)" : "transparent"};color:${isSel ? "#0f172a" : "inherit"};font-weight:700;`,
        });
        th.title = `点击选择 UTC ${String(h).padStart(2, "0")}:00`;
        th.addEventListener("click", () => {
          selectedUtcHour = h;
          render();
        });
        htr.appendChild(th);
      }
      thead.appendChild(htr);

      const tbody = el("tbody");
      selectedCities.forEach((cid, cIdx) => {
        const city = WORLD_CITIES.find((c) => c.id === cid);
        if (!city) return;
        const tr = el("tr");
        tr.appendChild(
          el("td", {
            text: `${city.flag} ${city.name}`,
            css: "text-align:left;padding:4px 6px;font-weight:600;white-space:nowrap;",
          }),
        );
        for (let h = 0; h < 24; h++) {
          const cellData = matrix[h]?.cityHours[cIdx];
          const isSel = h === selectedUtcHour;
          const td = el("td", {
            text: cellData ? String(cellData.localHour).padStart(2, "0") : "--",
            css: `padding:5px 2px;border-radius:5px;cursor:pointer;background:${cellData ? BAND_BG[cellData.band] : "transparent"};outline:${isSel ? "2px solid #38bdf8" : "none"};font-family:monospace;`,
          });
          td.title = cellData ? `${city.name} ${cellData.label}` : "";
          td.addEventListener("click", () => {
            selectedUtcHour = h;
            render();
          });
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      });
      table.append(thead, tbody);
      matrixWrap.appendChild(table);

      const legend = el("div", {
        text: "图例：🟢 绿色 = 黄金工作时段 (09-18) · 🟡 黄色 = 弹性时段 (07-09 / 18-22) · 🌙 深色 = 夜间休息 · 点击任意列即可锁定会议时段",
        css: "font-size:11px;opacity:.75;",
      });

      // Selected slot summary & export actions
      const summary = el("div", {
        css: "padding:10px 12px;border-radius:12px;background:rgba(15,23,42,0.44);border:1px solid rgba(56,189,248,0.28);display:flex;flex-direction:column;gap:8px;",
      });
      if (currentSlot) {
        const head = el("div", { css: "display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;" });
        head.appendChild(
          el("strong", {
            text: `已选时段：UTC ${String(currentSlot.utcHour).padStart(2, "0")}:00（匹配度 ${currentSlot.score}/${currentSlot.maxScore}）`,
          }),
        );
        const btns = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
        const cpMd = el("button", {
          text: "📋 复制多时区邀请",
          css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
        });
        cpMd.type = "button";
        cpMd.addEventListener("click", () => {
          copyText(buildMeetingInviteMarkdown(meetingTitle, currentSlot.utcMs, meetingDuration, selectedCities), "多时区会议邀请");
        });

        const dlIcs = el("button", {
          text: "📅 导出 .ics 日历",
          css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(52,211,153,0.35);background:rgba(52,211,153,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
        });
        dlIcs.type = "button";
        dlIcs.addEventListener("click", () => {
          const md = buildMeetingInviteMarkdown(meetingTitle, currentSlot.utcMs, meetingDuration, selectedCities);
          const ics = buildMeetingInviteIcs(meetingTitle, currentSlot.utcMs, meetingDuration, md);
          downloadBlob("meeting-invite.ics", new Blob([ics], { type: "text/calendar;charset=utf-8" }));
          ctx.toast("已导出 RFC 5545 标准日历邀请 (.ics)");
        });

        const toNotes = el("button", {
          text: "📝 存 Notes",
          css: "padding:5px 10px;border-radius:8px;border:1px solid rgba(167,139,250,0.35);background:rgba(167,139,250,0.16);color:inherit;cursor:pointer;font-size:11.5px;",
        });
        toNotes.type = "button";
        toNotes.addEventListener("click", () => {
          const md = buildMeetingInviteMarkdown(meetingTitle, currentSlot.utcMs, meetingDuration, selectedCities);
          saveMarkdownToNotes({ title: `会议排期 - ${meetingTitle || "跨时区同步"}`, body: md, tags: ["全球时区", "会议安排"] });
          ctx.toast("已存入 Guandao Notes");
        });

        btns.append(cpMd, dlIcs, toNotes);
        head.appendChild(btns);

        const gridCards = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:6px;" });
        for (const ch of currentSlot.cityHours) {
          const cCard = el("div", {
            css: `padding:7px 9px;border-radius:9px;background:${BAND_BG[ch.band]};border:1px solid rgba(148,163,184,0.2);`,
          });
          cCard.append(
            el("div", { text: `${ch.city.flag} ${ch.city.name}`, css: "font-size:11.5px;opacity:.85;" }),
            el("div", { text: ch.label, css: "font-family:monospace;font-weight:800;font-size:14px;margin-top:2px;" }),
          );
          gridCards.appendChild(cCard);
        }
        summary.append(head, gridCards);
      }

      body.append(cityBar, metaRow, matrixWrap, legend, summary);
      return;
    }

    if (activeTab === "epoch") {
      // Single Timestamp Converter
      const card1 = el("div", {
        css: "padding:12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:8px;",
      });
      card1.appendChild(el("strong", { text: "⏱️ Unix 时间戳 / ISO 8601 双向转换" }));
      const row = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
      const inp = el("input", {
        css: "flex:1 1 220px;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;font-family:monospace;font-size:12.5px;",
      });
      inp.value = tsInput;
      inp.placeholder = "输入秒/毫秒/ISO 日期 或 now";

      const nowBtn = el("button", {
        text: "取当前时间",
        css: "padding:6px 10px;border-radius:8px;border:1px solid rgba(56,189,248,0.35);background:rgba(56,189,248,0.16);color:inherit;cursor:pointer;font-size:12px;",
      });
      nowBtn.type = "button";
      nowBtn.addEventListener("click", () => {
        tsInput = String(Math.floor(Date.now() / 1000));
        render();
      });
      row.append(inp, nowBtn);

      const resBox = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px;" });
      const paintParsed = () => {
        resBox.replaceChildren();
        const p = parseTimestampInput(tsInput);
        if (!p.ok) {
          resBox.appendChild(el("div", { text: `⚠️ ${p.error}`, css: "color:#fca5a5;" }));
          return;
        }
        const pairs: Array<[string, string]> = [
          ["自动识别格式", `${p.detectedUnit} (${p.relative})`],
          ["Unix 秒 (s)", String(p.seconds)],
          ["Unix 毫秒 (ms)", String(p.ms)],
          ["北京时间 (+08:00)", p.shanghai],
          ["ISO 8601 (UTC)", p.isoUtc],
          ["RFC 2822", p.rfc2822],
        ];
        for (const [k, v] of pairs) {
          const item = el("button", {
            css: "text-align:left;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.18);background:rgba(15,23,42,0.48);color:inherit;cursor:pointer;",
          });
          item.type = "button";
          item.title = "点击复制";
          item.append(
            el("div", { text: k, css: "font-size:11px;opacity:.7;" }),
            el("div", { text: v, css: "font-family:monospace;font-weight:700;font-size:12px;margin-top:2px;word-break:break-all;" }),
          );
          item.addEventListener("click", () => copyText(v, k));
          resBox.appendChild(item);
        }
      };
      inp.addEventListener("input", () => {
        tsInput = inp.value;
        paintParsed();
      });
      paintParsed();
      card1.append(row, resBox);

      // 64-bit Snowflake ID Decoder
      const card2 = el("div", {
        css: "padding:12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(167,139,250,0.28);display:flex;flex-direction:column;gap:8px;",
      });
      card2.appendChild(el("strong", { text: "❄️ 64-bit Snowflake 雪花 ID 解码器（BigInt 位运算）" }));
      const sfRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
      const sfInp = el("input", {
        css: "flex:1 1 200px;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;font-family:monospace;font-size:12.5px;",
      });
      sfInp.value = snowflakeInput;
      const sfSel = el("select", {
        css: "padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.75);color:inherit;font-size:12px;",
      });
      for (const [k, v] of Object.entries(SNOWFLAKE_EPOCHS)) {
        const o = el("option", { text: v.label });
        o.value = k;
        o.selected = k === snowflakeEpochKey;
        sfSel.appendChild(o);
      }
      sfRow.append(sfInp, sfSel);

      const sfOut = el("div", { css: "font-family:monospace;font-size:12px;line-height:1.6;" });
      const paintSf = () => {
        const d = decodeSnowflakeId(snowflakeInput, SNOWFLAKE_EPOCHS[snowflakeEpochKey].epochMs);
        sfOut.textContent = d.ok
          ? `生成时间 (UTC): ${d.isoUtc}  |  毫秒戳: ${d.timestampMs}  |  机房 Datacenter: ${d.datacenterId}  |  节点 Worker: ${d.workerId}  |  序列 Sequence: ${d.sequence}`
          : `⚠️ ${d.error}`;
      };
      sfInp.addEventListener("input", () => {
        snowflakeInput = sfInp.value;
        paintSf();
      });
      sfSel.addEventListener("change", () => {
        snowflakeEpochKey = sfSel.value as keyof typeof SNOWFLAKE_EPOCHS;
        paintSf();
      });
      paintSf();
      card2.append(sfRow, sfOut);

      // Batch Converter
      const card3 = el("div", {
        css: "padding:12px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.2);display:flex;flex-direction:column;gap:8px;",
      });
      card3.appendChild(el("strong", { text: "📦 批量时间戳转换（每行一个）" }));
      const bGrid = el("div", { css: "display:grid;grid-template-columns:1fr 1.4fr;gap:8px;" });
      const bArea = el("textarea", {
        css: "min-height:84px;padding:8px;border-radius:8px;border:1px solid rgba(148,163,184,0.25);background:rgba(15,23,42,0.5);color:inherit;font-family:monospace;font-size:12px;",
      });
      bArea.value = batchInput;
      const bOut = el("pre", {
        css: "margin:0;padding:8px;border-radius:8px;border:1px solid rgba(148,163,184,0.2);background:rgba(15,23,42,0.45);font-family:monospace;font-size:11.5px;white-space:pre-wrap;overflow:auto;",
      });
      const paintBatch = () => {
        const lines = batchInput.split(/\r?\n/).filter((l) => l.trim());
        bOut.textContent = lines
          .map((l) => {
            const p = parseTimestampInput(l);
            return p.ok ? `${l.trim()}  =>  ${p.shanghai}` : `${l.trim()}  =>  [无效]`;
          })
          .join("\n");
      };
      bArea.addEventListener("input", () => {
        batchInput = bArea.value;
        paintBatch();
      });
      paintBatch();
      bGrid.append(bArea, bOut);
      card3.appendChild(bGrid);

      body.append(card1, card2, card3);
      return;
    }

    // activeTab === "workdays"
    const wCard = el("div", {
      css: "padding:14px;border-radius:12px;background:rgba(15,23,42,0.42);border:1px solid rgba(148,163,184,0.22);display:flex;flex-direction:column;gap:12px;",
    });
    wCard.appendChild(el("strong", { text: "📅 工作日区间统计与排期截止日推算" }));
    const row1 = el("div", { css: "display:flex;gap:10px;flex-wrap:wrap;align-items:center;" });
    const mkDate = (label: string, val: string, onChange: (v: string) => void) => {
      const l = el("label", { css: "display:flex;align-items:center;gap:6px;" });
      l.appendChild(el("span", { text: label }));
      const i = el("input", {
        css: "padding:6px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;",
      });
      i.type = "date";
      i.value = val;
      i.addEventListener("change", () => {
        if (i.value) {
          onChange(i.value);
          render();
        }
      });
      l.appendChild(i);
      return l;
    };
    row1.append(
      mkDate("开始日期", startYmd, (v) => (startYmd = v)),
      mkDate("结束日期", endYmd, (v) => (endYmd = v)),
    );

    const holRow = el("div", { css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;" });
    holRow.appendChild(el("span", { text: "排除节假日（逗号分隔 YYYY-MM-DD）：" }));
    const holInp = el("input", {
      css: "flex:1 1 200px;padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;font-family:monospace;font-size:12px;",
    });
    holInp.value = holidaysRaw;
    holInp.addEventListener("change", () => {
      holidaysRaw = holInp.value;
      render();
    });
    holRow.appendChild(holInp);

    const holList = holidaysRaw
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const stat = calculateBusinessDays(startYmd, endYmd, holList);
    const statGrid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;" });
    if (stat.ok) {
      for (const [k, v, col] of [
        ["自然日总数", `${stat.calendarDays} 天`, "#94a3b8"],
        ["有效工作日", `${stat.businessDays} 天`, "#34d399"],
        ["标准工时 (8h)", `${stat.workingHours} 小时`, "#38bdf8"],
        ["周末天数", `${stat.weekendDays} 天`, "#a78bfa"],
        ["已排除节假日", `${stat.holidayExcluded} 天`, "#fbbf24"],
      ] as Array<[string, string, string]>) {
        const box = el("div", {
          css: "padding:10px;border-radius:10px;background:rgba(15,23,42,0.48);border:1px solid rgba(148,163,184,0.18);",
        });
        box.append(
          el("div", { text: k, css: "font-size:11.5px;opacity:.75;" }),
          el("div", { text: v, css: `font-size:18px;font-weight:800;color:${col};margin-top:3px;` }),
        );
        statGrid.appendChild(box);
      }
    }

    // Add N business days
    const addRow = el("div", {
      css: "display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px;border-radius:10px;background:rgba(56,189,248,0.10);border:1px solid rgba(56,189,248,0.28);",
    });
    addRow.appendChild(el("span", { text: `从 ${startYmd} 起推算` }));
    const nInp = el("input", {
      css: "width:70px;padding:5px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.28);background:rgba(15,23,42,0.55);color:inherit;text-align:center;",
    });
    nInp.type = "number";
    nInp.value = String(addDaysN);
    nInp.addEventListener("input", () => {
      addDaysN = Number(nInp.value) || 0;
      const target = addBusinessDays(startYmd, addDaysN, holList);
      resSpan.textContent = target ? `个工作日 → 目标日期：${target}` : "无效日期";
    });
    const targetDate = addBusinessDays(startYmd, addDaysN, holList);
    const resSpan = el("strong", {
      text: targetDate ? `个工作日 → 目标日期：${targetDate}` : "无效日期",
      css: "color:#7dd3fc;",
    });
    addRow.append(nInp, resSpan);

    wCard.append(row1, holRow, statGrid, addRow);
    body.appendChild(wCard);
  };

  render();
  return () => {
    root.replaceChildren();
  };
}
