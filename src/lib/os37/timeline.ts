/**
 * Guandao OS 1.8 · 极光甘特图与里程碑排期工坊（Aurora Gantt & Timeline Studio）
 *
 * 100% 纯 DOM API + HiDPI Canvas 2D 构建，零外部依赖、零 HTML/URL 安全汇：
 * - 真实关键路径法（CPM）：自动计算每项任务的早/晚起止、总浮动天数（Slack）、环路检测与关键路径高亮
 * - 一键「⚡ 智能顺排」自动依据前置依赖消除工期冲突
 * - 3 套开箱模板（产品版本上线 / 毕业论文考研冲刺 / 长途旅行筹备），本地持久化
 * - 一键导出矢量 `.svg`、高清 `.png`、标准日历 `.ics`、`.json` 备份与 Markdown 排期表存 Notes
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  addDaysIso,
  autoScheduleTasks,
  computeSchedule,
  exportGanttSvg,
  exportScheduleIcs,
  exportScheduleMarkdown,
  TIMELINE_TEMPLATES,
  type ScheduleResult,
  type TimelineTask,
} from "./timeline-engine";

const STORAGE_KEY = "guandao.os37.timeline.v1";

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

interface TimelineState {
  projectName: string;
  startDateIso: string;
  tasks: TimelineTask[];
}

function loadState(): TimelineState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TimelineState>;
      if (parsed && Array.isArray(parsed.tasks) && parsed.tasks.length) {
        return {
          projectName: String(parsed.projectName || "我的项目排期"),
          startDateIso: String(parsed.startDateIso || "2026-12-10"),
          tasks: parsed.tasks,
        };
      }
    }
  } catch {
    // fallback to template
  }
  const tpl = TIMELINE_TEMPLATES[0];
  return {
    projectName: tpl.projectName,
    startDateIso: new Date().toISOString().slice(0, 10),
    tasks: tpl.tasks.map((t) => ({ ...t, dependsOn: [...t.dependsOn] })),
  };
}

function saveState(st: TimelineState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
  } catch {
    // ignore quota error
  }
}

export function renderTimelineStudio(): string {
  return `<div data-timeline-root style="height:100%;display:flex;flex-direction:column;"></div>`;
}

export function initTimelineStudio(win: HTMLElement, ctx: Ctx): void {
  const root = win.querySelector<HTMLElement>("[data-timeline-root]");
  if (!root) return;
  root.replaceChildren();

  const toast = (m: string) => ctx.toast(m);
  const state = loadState();
  let selectedId = state.tasks[0]?.id || "";
  let dayWidth = 30;

  const shell = h("div");
  shell.style.cssText =
    "display:flex;flex-direction:column;height:100%;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;font-size:12.5px;";

  const btnCss =
    "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  const inputCss =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.32);color:inherit;font:inherit;font-size:12px;";

  // Top bar
  const topBar = h("div");
  topBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between;";

  const leftTools = h("div");
  leftTools.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;";
  const nameInput = h("input", { type: "text", value: state.projectName, placeholder: "项目名称" });
  nameInput.style.cssText = `${inputCss}width:170px;font-weight:600;`;
  nameInput.addEventListener("input", () => {
    state.projectName = nameInput.value || "未命名排期";
    saveState(state);
    render();
  });

  const dateInput = h("input", { type: "date", value: state.startDateIso });
  dateInput.style.cssText = inputCss;
  dateInput.addEventListener("change", () => {
    if (dateInput.value) {
      state.startDateIso = dateInput.value;
      saveState(state);
      render();
    }
  });

  const tplSel = h("select");
  tplSel.style.cssText = inputCss;
  tplSel.append(h("option", { value: "" }, "切换模板…"));
  for (const tpl of TIMELINE_TEMPLATES) tplSel.append(h("option", { value: tpl.id }, tpl.label));
  tplSel.addEventListener("change", () => {
    const found = TIMELINE_TEMPLATES.find((t) => t.id === tplSel.value);
    if (!found) return;
    state.projectName = found.projectName;
    state.tasks = found.tasks.map((t) => ({ ...t, dependsOn: [...t.dependsOn] }));
    nameInput.value = state.projectName;
    selectedId = state.tasks[0]?.id || "";
    saveState(state);
    toast(`已载入模板：${found.label}`);
    tplSel.value = "";
    render();
  });

  const autoBtn = h("button", { type: "button" }, "⚡ 智能顺排");
  autoBtn.style.cssText =
    "padding:5px 10px;border-radius:8px;border:1px solid rgba(245,158,11,.45);background:rgba(245,158,11,.2);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  autoBtn.addEventListener("click", () => {
    state.tasks = autoScheduleTasks(state.tasks);
    saveState(state);
    toast("已按依赖关系重新顺排开始日期");
    render();
  });

  const addBtn = h("button", { type: "button" }, "＋ 新增任务");
  addBtn.style.cssText = btnCss;
  addBtn.addEventListener("click", () => {
    const sched = computeSchedule(state.tasks);
    const id = `t${Date.now().toString(36).slice(-4)}`;
    state.tasks.push({
      id,
      name: `新任务 ${state.tasks.length + 1}`,
      group: "研发",
      startDay: Math.max(0, sched.totalDuration - 2),
      duration: 3,
      progress: 0,
      color: "#38bdf8",
      dependsOn: [],
    });
    selectedId = id;
    saveState(state);
    render();
  });

  leftTools.append(nameInput, dateInput, tplSel, autoBtn, addBtn);

  const rightTools = h("div");
  rightTools.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;align-items:center;";
  const zoomBtn = h("button", { type: "button" }, "🔍 缩放");
  zoomBtn.style.cssText = btnCss;
  zoomBtn.addEventListener("click", () => {
    dayWidth = dayWidth === 30 ? 20 : dayWidth === 20 ? 42 : 30;
    render();
  });

  const svgBtn = h("button", { type: "button" }, "⬇ SVG");
  svgBtn.style.cssText = btnCss;
  svgBtn.addEventListener("click", () => {
    const sched = computeSchedule(state.tasks);
    const svg = exportGanttSvg(state.projectName, state.startDateIso, sched);
    downloadBlob(`timeline-${Date.now()}.svg`, new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    toast("已导出矢量甘特图 SVG");
  });

  const icsBtn = h("button", { type: "button" }, "📅 导出 .ics");
  icsBtn.style.cssText = btnCss;
  icsBtn.addEventListener("click", () => {
    const sched = computeSchedule(state.tasks);
    const ics = exportScheduleIcs(state.projectName, state.startDateIso, sched);
    downloadBlob(`timeline-${Date.now()}.ics`, new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    toast("已导出标准日历 .ics 文件（可直接导入系统日历）");
  });

  const notesBtn = h("button", { type: "button" }, "📝 存 Notes");
  notesBtn.style.cssText =
    "padding:5px 9px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:inherit;font:inherit;font-size:12px;cursor:pointer;";
  notesBtn.addEventListener("click", () => {
    const sched = computeSchedule(state.tasks);
    saveMarkdownToNotes({
      title: `项目排期：${state.projectName}`,
      body: exportScheduleMarkdown(state.projectName, state.startDateIso, sched),
      tags: ["甘特图", "项目排期"],
    });
    toast("排期表已保存到 Guandao Notes");
  });

  rightTools.append(zoomBtn, svgBtn, icsBtn, notesBtn);
  topBar.append(leftTools, rightTools);

  const statBar = h("div");
  statBar.style.cssText =
    "display:flex;gap:14px;flex-wrap:wrap;padding:6px 10px;border-radius:10px;background:rgba(15,23,42,.24);border:1px solid rgba(148,163,184,.2);font-size:11.5px;";

  const split = h("div");
  split.style.cssText = "display:grid;grid-template-columns:1fr 270px;gap:10px;flex:1;min-height:0;";

  const canvasWrap = h("div");
  canvasWrap.style.cssText =
    "overflow:auto;border-radius:12px;border:1px solid rgba(148,163,184,.22);background:#0f172a;position:relative;";
  const canvas = h("canvas");
  canvas.style.cssText = "display:block;cursor:pointer;";
  canvasWrap.append(canvas);

  const inspector = h("div");
  inspector.style.cssText =
    "overflow:auto;padding:10px 12px;border-radius:12px;background:rgba(15,23,42,.26);border:1px solid rgba(148,163,184,.22);display:flex;flex-direction:column;gap:8px;";

  split.append(canvasWrap, inspector);
  shell.append(topBar, statBar, split);
  root.append(shell);

  let lastSchedule: ScheduleResult = computeSchedule(state.tasks);

  function drawCanvas(sched: ScheduleResult) {
    const leftW = 190;
    const rowH = 36;
    const headerH = 44;
    const days = Math.max(16, sched.totalDuration + 4);
    const W = leftW + days * dayWidth + 40;
    const H = Math.max(260, headerH + sched.tasks.length * rowH + 24);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;

    const g = canvas.getContext("2d");
    if (!g) return;
    g.scale(dpr, dpr);
    g.fillStyle = "#0f172a";
    g.fillRect(0, 0, W, H);

    // Header
    g.fillStyle = "#1e293b";
    g.fillRect(0, 0, W, headerH);
    g.fillStyle = "#94a3b8";
    g.font = "600 11.5px system-ui";
    g.fillText("任务与关键路径 (★)", 12, 26);

    for (let d = 0; d < days; d++) {
      const x = leftW + d * dayWidth;
      g.strokeStyle = "rgba(148,163,184,0.14)";
      g.beginPath();
      g.moveTo(x, headerH);
      g.lineTo(x, H);
      g.stroke();
      if (dayWidth >= 28 || d % 2 === 0) {
        g.fillStyle = "#94a3b8";
        g.font = "10px ui-monospace,monospace";
        g.fillText(addDaysIso(state.startDateIso, d).slice(5), x + 3, 27);
      }
    }

    const posMap = new Map<string, { y: number; x1: number; x2: number }>();
    sched.tasks.forEach((t, idx) => {
      const y = headerH + idx * rowH;
      const isSel = t.id === selectedId;
      if (isSel) {
        g.fillStyle = "rgba(56,189,248,0.14)";
        g.fillRect(0, y, W, rowH);
      } else if (idx % 2 === 1) {
        g.fillStyle = "rgba(255,255,255,0.025)";
        g.fillRect(0, y, W, rowH);
      }

      g.fillStyle = t.isCritical ? "#fda4af" : "#e2e8f0";
      g.font = `${isSel ? "700" : "500"} 12px system-ui`;
      g.fillText(`${t.isCritical ? "★ " : ""}${t.name.slice(0, 14)}`, 12, y + 22);

      const x1 = leftW + t.earlyStart * dayWidth;
      const w = t.isMilestone ? 14 : Math.max(dayWidth * 0.7, Math.max(1, t.duration) * dayWidth);
      posMap.set(t.id, { y: y + rowH / 2, x1, x2: x1 + w });

      if (t.isMilestone) {
        const cx = x1 + 7;
        const cy = y + rowH / 2;
        g.fillStyle = "#f59e0b";
        g.beginPath();
        g.moveTo(cx, cy - 8);
        g.lineTo(cx + 8, cy);
        g.lineTo(cx, cy + 8);
        g.lineTo(cx - 8, cy);
        g.closePath();
        g.fill();
      } else {
        const by = y + 7;
        const bh = rowH - 14;
        g.fillStyle = `${t.color}55`;
        g.fillRect(x1, by, w, bh);
        g.fillStyle = t.color;
        g.fillRect(x1, by, (w * Math.max(0, Math.min(100, t.progress))) / 100, bh);
        g.strokeStyle = t.isCritical ? "#fb7185" : "rgba(255,255,255,0.28)";
        g.lineWidth = t.isCritical ? 2 : 1;
        g.strokeRect(x1, by, w, bh);
        g.lineWidth = 1;
        g.fillStyle = "#cbd5e1";
        g.font = "10.5px ui-monospace,monospace";
        g.fillText(`${t.progress}%`, x1 + w + 6, y + 22);
      }
    });

    // Dependency lines
    for (const t of sched.tasks) {
      const to = posMap.get(t.id);
      if (!to) continue;
      for (const dep of t.dependsOn) {
        const from = posMap.get(dep);
        if (!from) continue;
        g.strokeStyle = t.isCritical ? "#fb7185" : "#64748b";
        g.lineWidth = 1.3;
        g.setLineDash([4, 3]);
        g.beginPath();
        g.moveTo(from.x2, from.y);
        g.lineTo(from.x2 + 8, from.y);
        g.lineTo(from.x2 + 8, to.y);
        g.lineTo(to.x1, to.y);
        g.stroke();
        g.setLineDash([]);
      }
    }
  }

  canvas.addEventListener("click", (e) => {
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const idx = Math.floor((y - 44) / 36);
    if (idx >= 0 && idx < lastSchedule.tasks.length) {
      selectedId = lastSchedule.tasks[idx].id;
      render();
    }
  });

  function renderInspector(sched: ScheduleResult) {
    inspector.replaceChildren();
    const task = state.tasks.find((t) => t.id === selectedId) || state.tasks[0];
    if (!task) {
      inspector.append(h("div", undefined, "点击「＋ 新增任务」开始排期。"));
      return;
    }
    selectedId = task.id;
    const st = sched.tasks.find((x) => x.id === task.id);

    const head = h("div");
    head.style.cssText = "display:flex;justify-content:space-between;align-items:center;";
    head.append(h("strong", undefined, "✏️ 任务属性"));
    const delBtn = h("button", { type: "button" }, "删除");
    delBtn.style.cssText =
      "padding:3px 8px;border-radius:7px;border:1px solid rgba(248,113,113,.4);background:rgba(248,113,113,.15);color:inherit;font-size:11px;cursor:pointer;";
    delBtn.addEventListener("click", () => {
      state.tasks = state.tasks
        .filter((x) => x.id !== task.id)
        .map((x) => ({ ...x, dependsOn: x.dependsOn.filter((d) => d !== task.id) }));
      selectedId = state.tasks[0]?.id || "";
      saveState(state);
      render();
    });
    head.append(delBtn);

    const mkField = (label: string, el: HTMLElement) => {
      const box = h("div");
      box.style.cssText = "display:flex;flex-direction:column;gap:3px;";
      const lb = h("span", undefined, label);
      lb.style.cssText = "font-size:11px;opacity:.78;";
      box.append(lb, el);
      return box;
    };

    const tName = h("input", { type: "text", value: task.name });
    tName.style.cssText = inputCss;
    tName.addEventListener("input", () => {
      task.name = tName.value || "未命名任务";
      saveState(state);
      drawCanvas(computeSchedule(state.tasks));
    });

    const tGroup = h("input", { type: "text", value: task.group });
    tGroup.style.cssText = inputCss;
    tGroup.addEventListener("input", () => {
      task.group = tGroup.value;
      saveState(state);
    });

    const numGrid = h("div");
    numGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;";
    const tStart = h("input", { type: "number", min: "0", max: "365", value: String(task.startDay) });
    tStart.style.cssText = inputCss;
    tStart.addEventListener("change", () => {
      task.startDay = Math.max(0, Number(tStart.value) || 0);
      saveState(state);
      render();
    });
    const tDur = h("input", { type: "number", min: "1", max: "180", value: String(task.duration) });
    tDur.style.cssText = inputCss;
    tDur.addEventListener("change", () => {
      task.duration = Math.max(1, Number(tDur.value) || 1);
      saveState(state);
      render();
    });
    numGrid.append(mkField("起始天偏移", tStart), mkField("工期 (天)", tDur));

    const progRange = h("input", { type: "range", min: "0", max: "100", value: String(task.progress) });
    const progLabel = h("span", undefined, `完成进度：${task.progress}%`);
    progLabel.style.cssText = "font-size:11px;opacity:.82;";
    progRange.addEventListener("input", () => {
      task.progress = Number(progRange.value);
      progLabel.textContent = `完成进度：${task.progress}%`;
      saveState(state);
      drawCanvas(computeSchedule(state.tasks));
    });

    const msRow = h("label");
    msRow.style.cssText = "display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;";
    const msCb = h("input", { type: "checkbox" });
    msCb.checked = Boolean(task.isMilestone);
    msCb.addEventListener("change", () => {
      task.isMilestone = msCb.checked;
      saveState(state);
      render();
    });
    msRow.append(msCb, h("span", undefined, "设为里程碑节点 ◆"));

    // Dependencies checklist
    const depBox = h("div");
    depBox.style.cssText = "display:flex;flex-direction:column;gap:4px;";
    const depTitle = h("span", undefined, "前置依赖（完成后再开始）：");
    depTitle.style.cssText = "font-size:11px;opacity:.78;";
    depBox.append(depTitle);
    for (const other of state.tasks) {
      if (other.id === task.id) continue;
      const row = h("label");
      row.style.cssText = "display:flex;align-items:center;gap:5px;font-size:11.5px;cursor:pointer;";
      const cb = h("input", { type: "checkbox" });
      cb.checked = task.dependsOn.includes(other.id);
      cb.addEventListener("change", () => {
        if (cb.checked) {
          if (!task.dependsOn.includes(other.id)) task.dependsOn.push(other.id);
        } else {
          task.dependsOn = task.dependsOn.filter((d) => d !== other.id);
        }
        saveState(state);
        render();
      });
      row.append(cb, h("span", undefined, other.name));
      depBox.append(row);
    }

    const cpmInfo = h(
      "div",
      undefined,
      st
        ? `CPM 分析：${addDaysIso(state.startDateIso, st.earlyStart)} → ${addDaysIso(state.startDateIso, st.earlyFinish)} · ${st.isCritical ? "★ 关键路径（不可延期）" : `可浮动 ${st.slack} 天`}`
        : "",
    );
    cpmInfo.style.cssText =
      "padding:7px 9px;border-radius:8px;background:rgba(244,63,94,.14);border:1px solid rgba(244,63,94,.3);font-size:11px;line-height:1.5;";

    inspector.append(
      head,
      mkField("任务名称", tName),
      mkField("分组阶段", tGroup),
      numGrid,
      progLabel,
      progRange,
      msRow,
      cpmInfo,
      depBox,
    );
  }

  function render() {
    lastSchedule = computeSchedule(state.tasks);
    const avgProg = state.tasks.length
      ? Math.round(state.tasks.reduce((a, t) => a + t.progress, 0) / state.tasks.length)
      : 0;
    statBar.replaceChildren(
      h("span", undefined, `总工期：${lastSchedule.totalDuration} 天`),
      h("span", undefined, `预计完成：${addDaysIso(state.startDateIso, lastSchedule.totalDuration)}`),
      h("span", undefined, `关键路径：${lastSchedule.criticalIds.length} 项`),
      h("span", undefined, `整体进度：${avgProg}%`),
      ...(lastSchedule.hasCycle ? [h("strong", undefined, "⚠️ 检测到循环依赖，请检查前置关系")] : []),
    );
    drawCanvas(lastSchedule);
    renderInspector(lastSchedule);
  }

  render();
}
