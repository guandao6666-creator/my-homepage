/**
 * Guandao OS 1.8 · 甘特图与关键路径（CPM）排期引擎（零外部依赖）
 *
 * 核心能力：
 * - 关键路径法（Critical Path Method）：拓扑排序、环路检测、早开始/早完成/晚开始/晚完成/总浮动时间（Slack）
 * - 一键「智能顺排（Auto-Schedule）」：依据前置依赖自动顺延重叠任务
 * - 矢量 SVG 甘特图生成、标准 RFC 5545 `.ics` 日历文件导出、Markdown 排期表导出
 */

export interface TimelineTask {
  id: string;
  name: string;
  group: string;
  startDay: number; // 0-based offset from projectStartDate
  duration: number; // >= 1 day (0 for pure milestone treated as 1 display slot)
  progress: number; // 0..100
  color: string;
  dependsOn: string[];
  isMilestone?: boolean;
}

export interface ScheduledTask extends TimelineTask {
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  slack: number;
  isCritical: boolean;
}

export interface ScheduleResult {
  tasks: ScheduledTask[];
  totalDuration: number;
  criticalIds: string[];
  hasCycle: boolean;
  cycleIds: string[];
}

export function addDaysIso(baseIso: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIso.trim());
  const d = m
    ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    : new Date(Date.UTC(2026, 11, 10));
  d.setUTCDate(d.getUTCDate() + Math.round(days));
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

/** 关键路径法（CPM）计算 */
export function computeSchedule(tasks: TimelineTask[]): ScheduleResult {
  const byId = new Map<string, TimelineTask>();
  for (const t of tasks) byId.set(t.id, t);

  const inDeg = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const t of tasks) {
    inDeg.set(t.id, 0);
    children.set(t.id, []);
  }
  for (const t of tasks) {
    for (const dep of t.dependsOn) {
      if (!byId.has(dep) || dep === t.id) continue;
      inDeg.set(t.id, (inDeg.get(t.id) || 0) + 1);
      children.get(dep)!.push(t.id);
    }
  }

  // Kahn's topological sort
  const queue: string[] = [];
  for (const [id, deg] of inDeg.entries()) {
    if (deg === 0) queue.push(id);
  }
  const topo: string[] = [];
  while (queue.length) {
    const cur = queue.shift()!;
    topo.push(cur);
    for (const nxt of children.get(cur) || []) {
      const nextDeg = (inDeg.get(nxt) || 1) - 1;
      inDeg.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  const hasCycle = topo.length !== tasks.length;
  const topoSet = new Set(topo);
  const cycleIds = hasCycle ? tasks.filter((t) => !topoSet.has(t.id)).map((t) => t.id) : [];

  const es = new Map<string, number>();
  const ef = new Map<string, number>();

  // Forward pass
  for (const id of topo) {
    const t = byId.get(id)!;
    const dur = t.isMilestone ? 0 : Math.max(1, Math.round(t.duration));
    let earliest = Math.max(0, Math.round(t.startDay));
    for (const dep of t.dependsOn) {
      if (ef.has(dep)) earliest = Math.max(earliest, ef.get(dep)!);
    }
    es.set(id, earliest);
    ef.set(id, earliest + dur);
  }
  // Fallback for cyclic nodes
  for (const id of cycleIds) {
    const t = byId.get(id)!;
    const s = Math.max(0, Math.round(t.startDay));
    const dur = t.isMilestone ? 0 : Math.max(1, Math.round(t.duration));
    es.set(id, s);
    ef.set(id, s + dur);
  }

  let totalDuration = 0;
  for (const finish of ef.values()) totalDuration = Math.max(totalDuration, finish);

  // Backward pass
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  for (let i = topo.length - 1; i >= 0; i--) {
    const id = topo[i];
    const t = byId.get(id)!;
    const dur = t.isMilestone ? 0 : Math.max(1, Math.round(t.duration));
    const succs = (children.get(id) || []).filter((c) => ls.has(c));
    const latestFinish = succs.length
      ? Math.min(...succs.map((c) => ls.get(c)!))
      : totalDuration;
    lf.set(id, latestFinish);
    ls.set(id, latestFinish - dur);
  }

  const scheduled: ScheduledTask[] = tasks.map((t) => {
    const earlyStart = es.get(t.id) ?? Math.max(0, t.startDay);
    const earlyFinish = ef.get(t.id) ?? earlyStart + Math.max(1, t.duration);
    const lateStart = ls.get(t.id) ?? earlyStart;
    const lateFinish = lf.get(t.id) ?? earlyFinish;
    const slack = Math.max(0, lateStart - earlyStart);
    const isCritical = !hasCycle && totalDuration > 0 && slack === 0;
    return {
      ...t,
      earlyStart,
      earlyFinish,
      lateStart,
      lateFinish,
      slack,
      isCritical,
    };
  });

  return {
    tasks: scheduled,
    totalDuration,
    criticalIds: scheduled.filter((t) => t.isCritical).map((t) => t.id),
    hasCycle,
    cycleIds,
  };
}

/** 依据依赖关系一键顺排任务开始时间 */
export function autoScheduleTasks(tasks: TimelineTask[]): TimelineTask[] {
  const res = computeSchedule(tasks);
  if (res.hasCycle) return tasks;
  const map = new Map(res.tasks.map((t) => [t.id, t.earlyStart]));
  return tasks.map((t) => ({ ...t, startDay: map.get(t.id) ?? t.startDay }));
}

function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 生成独立矢量 SVG 甘特图 */
export function exportGanttSvg(
  projectName: string,
  startDateIso: string,
  schedule: ScheduleResult,
): string {
  const leftW = 210;
  const dayW = 28;
  const rowH = 34;
  const headerH = 54;
  const days = Math.max(14, schedule.totalDuration + 3);
  const W = leftW + days * dayW + 30;
  const H = headerH + Math.max(1, schedule.tasks.length) * rowH + 24;

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<rect width="100%" height="100%" fill="#0f172a"/>`,
    `<text x="16" y="24" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="14" font-weight="700">${escXml(projectName)} · 关键路径甘特图（共 ${schedule.totalDuration} 天）</text>`,
  ];

  // Grid & Date headers
  for (let d = 0; d < days; d++) {
    const x = leftW + d * dayW;
    lines.push(
      `<line x1="${x}" y1="${headerH - 12}" x2="${x}" y2="${H - 10}" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>`,
    );
    if (d % 2 === 0) {
      const label = addDaysIso(startDateIso, d).slice(5);
      lines.push(
        `<text x="${x + 2}" y="${headerH - 16}" fill="#94a3b8" font-family="ui-monospace,monospace" font-size="9.5">${label}</text>`,
      );
    }
  }

  const rowMap = new Map<string, { y: number; x1: number; x2: number }>();
  schedule.tasks.forEach((t, idx) => {
    const y = headerH + idx * rowH;
    const x1 = leftW + t.earlyStart * dayW;
    const w = t.isMilestone ? 14 : Math.max(dayW * 0.7, Math.max(1, t.duration) * dayW);
    rowMap.set(t.id, { y: y + rowH / 2, x1, x2: x1 + w });

    if (idx % 2 === 1) {
      lines.push(
        `<rect x="0" y="${y}" width="${W}" height="${rowH}" fill="rgba(255,255,255,0.025)"/>`,
      );
    }
    lines.push(
      `<text x="16" y="${y + 21}" fill="${t.isCritical ? "#fda4af" : "#e2e8f0"}" font-family="system-ui,sans-serif" font-size="12">${escXml(t.name.slice(0, 18))}</text>`,
    );

    if (t.isMilestone) {
      const cx = x1 + 7;
      const cy = y + rowH / 2;
      lines.push(
        `<polygon points="${cx},${cy - 8} ${cx + 8},${cy} ${cx},${cy + 8} ${cx - 8},${cy}" fill="#f59e0b" stroke="#fef3c7" stroke-width="1.5"/>`,
      );
    } else {
      const barY = y + 7;
      const barH = rowH - 14;
      const stroke = t.isCritical ? "#fb7185" : "rgba(255,255,255,0.22)";
      lines.push(
        `<rect x="${x1}" y="${barY}" width="${w}" height="${barH}" rx="6" fill="${escXml(t.color)}" fill-opacity="0.35" stroke="${stroke}" stroke-width="${t.isCritical ? 2 : 1}"/>`,
      );
      const pw = Math.round((w * Math.max(0, Math.min(100, t.progress))) / 100);
      if (pw > 0) {
        lines.push(
          `<rect x="${x1}" y="${barY}" width="${pw}" height="${barH}" rx="6" fill="${escXml(t.color)}" fill-opacity="0.88"/>`,
        );
      }
      lines.push(
        `<text x="${x1 + w + 6}" y="${y + 21}" fill="#cbd5e1" font-family="ui-monospace,monospace" font-size="10">${t.progress}%${t.isCritical ? " ★" : ""}</text>`,
      );
    }
  });

  // Dependency connectors
  for (const t of schedule.tasks) {
    const to = rowMap.get(t.id);
    if (!to) continue;
    for (const depId of t.dependsOn) {
      const from = rowMap.get(depId);
      if (!from) continue;
      const midX = from.x2 + 8;
      lines.push(
        `<path d="M ${from.x2} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${to.x1} ${to.y}" fill="none" stroke="${t.isCritical ? "#fb7185" : "#64748b"}" stroke-width="1.3" stroke-dasharray="3 2"/>`,
      );
    }
  }

  lines.push("</svg>");
  return lines.join("\n");
}

/** 导出标准 RFC 5545 iCalendar (.ics) 文件 */
export function exportScheduleIcs(
  projectName: string,
  startDateIso: string,
  schedule: ScheduleResult,
): string {
  const escIcs = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const fmtDate = (iso: string) => iso.replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guandao OS//Timeline Studio 1.8//ZH",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escIcs(projectName)}`,
  ];

  for (const t of schedule.tasks) {
    const start = fmtDate(addDaysIso(startDateIso, t.earlyStart));
    const end = fmtDate(addDaysIso(startDateIso, t.earlyStart + Math.max(1, t.duration)));
    lines.push(
      "BEGIN:VEVENT",
      `UID:${t.id}@timeline.guandao.xin`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${escIcs(`${t.isMilestone ? "[里程碑] " : ""}${t.name}`)}`,
      `DESCRIPTION:${escIcs(`分组：${t.group} | 进度：${t.progress}% | ${t.isCritical ? "关键路径" : `浮动 ${t.slack} 天`}`)}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function exportScheduleMarkdown(
  projectName: string,
  startDateIso: string,
  schedule: ScheduleResult,
): string {
  const lines = [
    `# 🗓️ 项目排期表：${projectName}`,
    "",
    `- 起始日期：${startDateIso}`,
    `- 预计总工期：${schedule.totalDuration} 天（预计完成：${addDaysIso(startDateIso, schedule.totalDuration)}）`,
    `- 关键路径任务数：${schedule.criticalIds.length}`,
    "",
    "| 任务名称 | 分组 | 开始日期 | 结束日期 | 工期 | 进度 | 浮动天数 | 关键路径 |",
    "| --- | --- | --- | --- | ---: | ---: | ---: | :---: |",
  ];
  for (const t of schedule.tasks) {
    lines.push(
      `| ${t.name} | ${t.group} | ${addDaysIso(startDateIso, t.earlyStart)} | ${addDaysIso(startDateIso, t.earlyFinish)} | ${t.isMilestone ? "里程碑" : `${t.duration}天`} | ${t.progress}% | ${t.slack}天 | ${t.isCritical ? "★ 是" : "—"} |`,
    );
  }
  return lines.join("\n");
}

export const TIMELINE_TEMPLATES: Array<{
  id: string;
  label: string;
  projectName: string;
  tasks: TimelineTask[];
}> = [
  {
    id: "launch",
    label: "🚀 产品版本 3 周上线",
    projectName: "产品 2.0 正式上线排期",
    tasks: [
      { id: "t1", name: "需求评审与技术架构", group: "规划", startDay: 0, duration: 3, progress: 100, color: "#38bdf8", dependsOn: [] },
      { id: "t2", name: "UI 交互与视觉定稿", group: "设计", startDay: 2, duration: 4, progress: 85, color: "#a855f7", dependsOn: ["t1"] },
      { id: "t3", name: "后端 API 与数据库迁移", group: "研发", startDay: 3, duration: 6, progress: 70, color: "#10b981", dependsOn: ["t1"] },
      { id: "t4", name: "前端核心功能开发", group: "研发", startDay: 6, duration: 6, progress: 45, color: "#3b82f6", dependsOn: ["t2"] },
      { id: "t5", name: "全链路联调与 E2E 测试", group: "质量", startDay: 12, duration: 4, progress: 10, color: "#f59e0b", dependsOn: ["t3", "t4"] },
      { id: "t6", name: "灰度发布与正式上线", group: "发布", startDay: 16, duration: 1, progress: 0, color: "#f43f5e", dependsOn: ["t5"], isMilestone: true },
    ],
  },
  {
    id: "thesis",
    label: "🎓 毕业论文 / 考研冲刺",
    projectName: "毕业论文与答辩冲刺计划",
    tasks: [
      { id: "g1", name: "文献综述与开题定稿", group: "前期", startDay: 0, duration: 5, progress: 100, color: "#38bdf8", dependsOn: [] },
      { id: "g2", name: "实验数据采集与清洗", group: "实验", startDay: 5, duration: 7, progress: 60, color: "#10b981", dependsOn: ["g1"] },
      { id: "g3", name: "模型训练与消融对比", group: "实验", startDay: 12, duration: 6, progress: 25, color: "#8b5cf6", dependsOn: ["g2"] },
      { id: "g4", name: "正文撰写与图表排版", group: "写作", startDay: 14, duration: 8, progress: 15, color: "#3b82f6", dependsOn: ["g2"] },
      { id: "g5", name: "查重降重与导师终审", group: "定稿", startDay: 22, duration: 4, progress: 0, color: "#f59e0b", dependsOn: ["g3", "g4"] },
      { id: "g6", name: "答辩 PPT 演练与正式答辩", group: "答辩", startDay: 26, duration: 1, progress: 0, color: "#f43f5e", dependsOn: ["g5"], isMilestone: true },
    ],
  },
  {
    id: "trip",
    label: "✈️ 假期长途旅行筹备",
    projectName: "跨城旅行筹备清单",
    tasks: [
      { id: "p1", name: "确定目的地与预算上限", group: "规划", startDay: 0, duration: 2, progress: 100, color: "#38bdf8", dependsOn: [] },
      { id: "p2", name: "预订往返机票与酒店", group: "预订", startDay: 2, duration: 3, progress: 80, color: "#10b981", dependsOn: ["p1"] },
      { id: "p3", name: "整理景点路线与美食地图", group: "攻略", startDay: 3, duration: 4, progress: 50, color: "#a855f7", dependsOn: ["p1"] },
      { id: "p4", name: "办理保险与门票预约", group: "预订", startDay: 5, duration: 3, progress: 20, color: "#f59e0b", dependsOn: ["p2"] },
      { id: "p5", name: "行李清单打包检查", group: "出发", startDay: 8, duration: 2, progress: 0, color: "#3b82f6", dependsOn: ["p3", "p4"] },
      { id: "p6", name: "出发启程", group: "出发", startDay: 10, duration: 1, progress: 0, color: "#f43f5e", dependsOn: ["p5"], isMilestone: true },
    ],
  },
];
