/**
 * Guandao OS 1.7 · 离线流程图与时序图解析/布局/SVG 导出引擎（纯函数、零依赖）
 *
 * 支持两种高频工程图表语法（Mermaid 兼容子集）：
 * 1. `flowchart TD` / `flowchart LR`（或 `graph TD` / `graph LR`）：
 *    - 6 种节点形状：`[矩形]` `(圆角)` `{菱形判断}` `((起止圆))` `[(数据库)]` `[/输入输出/]`
 *    - 3 种连线样式：`-->` 实线、`-.->` 虚线、`==>` 加粗，支持 `|标签|`
 *    - `subgraph 标题 ... end` 分组框
 *    - 含环路检测的分层拓扑布局（重心法降交叉 + 回边曲线路由）
 * 2. `sequenceDiagram`：
 *    - `participant A as 名称`、`A->>B: 消息`、`B-->>A: 返回`、`Note right of A: 注释`
 */

import { escapeHtml } from "../html";

export type DiagramThemeId = "aurora" | "paper" | "blueprint" | "terminal";
export type FlowNodeShape = "rect" | "round" | "diamond" | "circle" | "cylinder" | "io";
export type FlowEdgeStyle = "solid" | "dashed" | "thick";

export interface FlowNode {
  id: string;
  label: string;
  shape: FlowNodeShape;
  group?: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  label: string;
  style: FlowEdgeStyle;
  isBackEdge?: boolean;
}

export interface FlowGroup {
  id: string;
  title: string;
  nodeIds: string[];
}

export interface SeqParticipant {
  id: string;
  label: string;
}

export interface SeqEvent {
  kind: "message" | "note";
  from: string;
  to: string;
  label: string;
  dashed?: boolean;
  notePos?: "left" | "right" | "over";
}

export type ParsedDiagram =
  | {
      kind: "flowchart";
      direction: "TD" | "LR";
      nodes: FlowNode[];
      edges: FlowEdge[];
      groups: FlowGroup[];
      warnings: string[];
    }
  | {
      kind: "sequence";
      participants: SeqParticipant[];
      events: SeqEvent[];
      warnings: string[];
    };

export interface PositionedNode extends FlowNode {
  x: number;
  y: number;
  w: number;
  h: number;
  rank: number;
}

export interface PositionedGroup {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PositionedEdge extends FlowEdge {
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  lx: number;
  ly: number;
}

export type DiagramLayout =
  | {
      kind: "flowchart";
      direction: "TD" | "LR";
      width: number;
      height: number;
      nodes: PositionedNode[];
      edges: PositionedEdge[];
      groups: PositionedGroup[];
      warnings: string[];
    }
  | {
      kind: "sequence";
      width: number;
      height: number;
      participants: Array<SeqParticipant & { x: number; y: number; w: number; h: number; lifelineEndY: number }>;
      events: Array<
        SeqEvent & {
          y: number;
          x1: number;
          x2: number;
          selfCall?: boolean;
          boxX?: number;
          boxW?: number;
        }
      >;
      warnings: string[];
    };

export interface DiagramTheme {
  id: DiagramThemeId;
  label: string;
  bg: string;
  grid: string;
  nodeFill: string;
  nodeStroke: string;
  nodeAccentFill: string;
  nodeText: string;
  edgeStroke: string;
  edgeLabelBg: string;
  edgeLabelText: string;
  groupFill: string;
  groupStroke: string;
  groupText: string;
}

export const DIAGRAM_THEMES: Record<DiagramThemeId, DiagramTheme> = {
  aurora: {
    id: "aurora",
    label: "极光暗夜",
    bg: "#0b1220",
    grid: "rgba(148,163,184,0.08)",
    nodeFill: "#16233a",
    nodeStroke: "#60a5fa",
    nodeAccentFill: "#1e3a5f",
    nodeText: "#f1f5f9",
    edgeStroke: "#93c5fd",
    edgeLabelBg: "#0f172a",
    edgeLabelText: "#e2e8f0",
    groupFill: "rgba(56,189,248,0.08)",
    groupStroke: "rgba(96,165,250,0.45)",
    groupText: "#7dd3fc",
  },
  paper: {
    id: "paper",
    label: "出版白纸",
    bg: "#ffffff",
    grid: "rgba(15,23,42,0.06)",
    nodeFill: "#f8fafc",
    nodeStroke: "#2563eb",
    nodeAccentFill: "#eff6ff",
    nodeText: "#0f172a",
    edgeStroke: "#334155",
    edgeLabelBg: "#ffffff",
    edgeLabelText: "#1e293b",
    groupFill: "rgba(37,99,235,0.04)",
    groupStroke: "rgba(37,99,235,0.35)",
    groupText: "#1d4ed8",
  },
  blueprint: {
    id: "blueprint",
    label: "工程蓝图",
    bg: "#0c2340",
    grid: "rgba(186,230,253,0.12)",
    nodeFill: "#12345c",
    nodeStroke: "#7dd3fc",
    nodeAccentFill: "#1a4a7a",
    nodeText: "#f0f9ff",
    edgeStroke: "#bae6fd",
    edgeLabelBg: "#0c2340",
    edgeLabelText: "#e0f2fe",
    groupFill: "rgba(125,211,252,0.08)",
    groupStroke: "rgba(186,230,253,0.5)",
    groupText: "#bae6fd",
  },
  terminal: {
    id: "terminal",
    label: "终端翠墨",
    bg: "#07130f",
    grid: "rgba(52,211,153,0.08)",
    nodeFill: "#0c241c",
    nodeStroke: "#34d399",
    nodeAccentFill: "#11362a",
    nodeText: "#ecfdf5",
    edgeStroke: "#6ee7b7",
    edgeLabelBg: "#07130f",
    edgeLabelText: "#a7f3d0",
    groupFill: "rgba(16,185,129,0.08)",
    groupStroke: "rgba(52,211,153,0.45)",
    groupText: "#6ee7b7",
  },
};

export const DIAGRAM_TEMPLATES: Record<"auth" | "arch" | "seq" | "incident" | "paper", { name: string; code: string }> = {
  auth: {
    name: "🔐 Web 登录鉴权流程",
    code: `flowchart TD
  S((用户访问)) --> C{是否已登录?}
  C -->|是| D[进入工作台]
  C -->|否| L[提交账号密码 / GitHub OAuth]
  L --> V{凭据与限流校验}
  V -->|失败| E[返回 401 与剩余次数]
  E -.->|重试| L
  V -->|通过| T[(写入 D1 会话表)]
  T ==> K[签发 HttpOnly Cookie]
  K --> D`,
  },
  arch: {
    name: "☁️ 边缘全栈架构图",
    code: `flowchart LR
  subgraph 客户端层
    U((浏览器 / PWA)) --> SW[Service Worker 缓存]
  end
  subgraph 边缘计算层
    SW ==> W[Cloudflare Worker]
    W --> RL[D1 固定窗口限流]
    W --> AUTH[会话与同源校验]
  end
  subgraph 存储层
    AUTH --> DB[(Cloudflare D1 SQLite)]
    AUTH -.-> R2[(Cloudflare R2 对象存储)]
  end`,
  },
  seq: {
    name: "🔄 API 时序交互图",
    code: `sequenceDiagram
  participant C as 客户端
  participant W as Edge Worker
  participant D as D1 数据库
  C->>W: POST /api/community/qa
  Note right of W: 校验同源、限流与登录态
  W->>D: INSERT community_qa_questions
  D-->>W: 返回新问题记录
  W-->>C: 201 Created (JSON)
  C->>W: GET /api/community/qa/stats
  W-->>C: 200 OK (实时计数)`,
  },
  incident: {
    name: "🩺 线上排障决策树",
    code: `flowchart TD
  A((收到告警)) --> B[/查看错误率与日志/]
  B --> C{是否刚发布新版本?}
  C -->|是| R[立即回滚至上一稳定版本]
  C -->|否| D{数据库延迟是否飙升?}
  D -->|是| Q[(排查慢查询与索引)]
  D -->|否| N[检查上游依赖与限流阈值]
  R --> V{指标恢复正常?}
  Q --> V
  N --> V
  V -->|是| OK((输出复盘文档))
  V -->|否| ESC[升级应急响应并抓包]
  ESC -.-> B`,
  },
  paper: {
    name: "🧪 科研实验管线",
    code: `flowchart LR
  D[(原始数据集)] --> P[清洗与特征工程]
  P --> T[多折交叉训练]
  T --> E{验证集指标提升?}
  E -->|否| H[调参 / 消融分析]
  H -.-> T
  E -->|是| B[测试集基准对比]
  B ==> W((论文图表与结论))`,
  },
};

function visualWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    w += /[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 13.2 : 7.6;
  }
  return w;
}

function parseNodeToken(raw: string): { id: string; label?: string; shape?: FlowNodeShape } | null {
  const s = raw.trim();
  if (!s) return null;

  const patterns: Array<{ re: RegExp; shape: FlowNodeShape }> = [
    { re: /^([A-Za-z0-9_]+)\s*\(\((.+)\)\)$/, shape: "circle" },
    { re: /^([A-Za-z0-9_]+)\s*\[\((.+)\)\]$/, shape: "cylinder" },
    { re: /^([A-Za-z0-9_]+)\s*\[\/(.+)\/\]$/, shape: "io" },
    { re: /^([A-Za-z0-9_]+)\s*\{(.+)\}$/, shape: "diamond" },
    { re: /^([A-Za-z0-9_]+)\s*\((.+)\)$/, shape: "round" },
    { re: /^([A-Za-z0-9_]+)\s*\[(.+)\]$/, shape: "rect" },
  ];
  for (const p of patterns) {
    const m = p.re.exec(s);
    if (m) {
      return { id: m[1], label: m[2].trim().replace(/^["']|["']$/g, ""), shape: p.shape };
    }
  }
  const bare = /^([A-Za-z0-9_]+)$/.exec(s);
  if (bare) return { id: bare[1] };
  return null;
}

export function parseDiagram(source: string): ParsedDiagram {
  const rawLines = String(source || "").replace(/\r\n/g, "\n").split("\n");
  const firstCode = rawLines.map((l) => l.trim()).find((l) => l && !l.startsWith("%%")) || "";

  if (/^sequenceDiagram\b/i.test(firstCode)) {
    return parseSequenceDiagram(rawLines);
  }
  return parseFlowchart(rawLines);
}

function parseFlowchart(rawLines: string[]): Extract<ParsedDiagram, { kind: "flowchart" }> {
  let direction: "TD" | "LR" = "TD";
  const nodeMap = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const groups: FlowGroup[] = [];
  const warnings: string[] = [];
  let activeGroup: FlowGroup | null = null;

  const ensureNode = (tok: { id: string; label?: string; shape?: FlowNodeShape }) => {
    const existing = nodeMap.get(tok.id);
    if (existing) {
      if (tok.label) existing.label = tok.label;
      if (tok.shape) existing.shape = tok.shape;
      if (activeGroup && !existing.group) {
        existing.group = activeGroup.id;
        if (!activeGroup.nodeIds.includes(existing.id)) activeGroup.nodeIds.push(existing.id);
      }
      return existing;
    }
    const created: FlowNode = {
      id: tok.id,
      label: tok.label || tok.id,
      shape: tok.shape || "rect",
      group: activeGroup?.id,
    };
    nodeMap.set(tok.id, created);
    if (activeGroup && !activeGroup.nodeIds.includes(created.id)) {
      activeGroup.nodeIds.push(created.id);
    }
    return created;
  };

  const ARROW_RE = /(-->|-.->|==>)(?:\s*\|([^|]*)\|)?/;

  rawLines.forEach((raw, idx) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;

    const headMatch = /^(?:flowchart|graph)\s+(TD|TB|LR|RL)\b/i.exec(line);
    if (headMatch) {
      const dir = headMatch[1].toUpperCase();
      direction = dir === "LR" || dir === "RL" ? "LR" : "TD";
      return;
    }

    const sgMatch = /^subgraph\s+(.+)$/i.exec(line);
    if (sgMatch) {
      activeGroup = {
        id: `grp-${groups.length + 1}`,
        title: sgMatch[1].trim().replace(/^["']|["']$/g, ""),
        nodeIds: [],
      };
      groups.push(activeGroup);
      return;
    }

    if (/^end$/i.test(line)) {
      activeGroup = null;
      return;
    }

    if (ARROW_RE.test(line)) {
      // 支持链式 A --> B -->|是| C
      let rest = line;
      let prevNode: FlowNode | null = null;
      while (rest) {
        const m = ARROW_RE.exec(rest);
        if (!m) {
          const lastTok = parseNodeToken(rest);
          if (!lastTok) warnings.push(`第 ${idx + 1} 行右侧节点语法无法识别：${rest}`);
          else ensureNode(lastTok);
          break;
        }
        const leftStr = rest.slice(0, m.index).trim();
        const arrowStr = m[1];
        const edgeLabel = (m[2] || "").trim();
        const after = rest.slice(m.index + m[0].length).trim();

        const leftTok = leftStr ? parseNodeToken(leftStr) : null;
        const fromNode = leftTok ? ensureNode(leftTok) : prevNode;
        if (!fromNode) {
          warnings.push(`第 ${idx + 1} 行缺少起点节点：${line}`);
          break;
        }

        const nextArrow = ARROW_RE.exec(after);
        const rightStr = nextArrow ? after.slice(0, nextArrow.index).trim() : after;
        const rightTok = parseNodeToken(rightStr);
        if (!rightTok) {
          warnings.push(`第 ${idx + 1} 行终点节点语法无法识别：${rightStr}`);
          break;
        }
        const toNode = ensureNode(rightTok);
        const style: FlowEdgeStyle = arrowStr === "-.->" ? "dashed" : arrowStr === "==>" ? "thick" : "solid";
        edges.push({ from: fromNode.id, to: toNode.id, label: edgeLabel, style });
        prevNode = toNode;
        rest = nextArrow ? after.slice(nextArrow.index).trim() : "";
      }
      return;
    }

    const singleTok = parseNodeToken(line);
    if (singleTok) {
      ensureNode(singleTok);
    } else {
      warnings.push(`第 ${idx + 1} 行未识别：${line}`);
    }
  });

  return {
    kind: "flowchart",
    direction,
    nodes: Array.from(nodeMap.values()),
    edges,
    groups: groups.filter((g) => g.nodeIds.length > 0),
    warnings,
  };
}

function parseSequenceDiagram(rawLines: string[]): Extract<ParsedDiagram, { kind: "sequence" }> {
  const partMap = new Map<string, SeqParticipant>();
  const events: SeqEvent[] = [];
  const warnings: string[] = [];

  const ensurePart = (id: string, label?: string) => {
    const existing = partMap.get(id);
    if (existing) {
      if (label) existing.label = label;
      return existing;
    }
    const created: SeqParticipant = { id, label: label || id };
    partMap.set(id, created);
    return created;
  };

  rawLines.forEach((raw, idx) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^sequenceDiagram\b/i.test(line)) return;

    const pMatch = /^participant\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (pMatch) {
      ensurePart(pMatch[1], pMatch[2]?.trim());
      return;
    }

    const nMatch = /^Note\s+(right of|left of|over)\s+([A-Za-z0-9_]+)(?:\s*,\s*([A-Za-z0-9_]+))?\s*:\s*(.+)$/i.exec(line);
    if (nMatch) {
      const posRaw = nMatch[1].toLowerCase();
      const from = nMatch[2];
      const to = nMatch[3] || from;
      ensurePart(from);
      ensurePart(to);
      events.push({
        kind: "note",
        from,
        to,
        label: nMatch[4].trim(),
        notePos: posRaw.startsWith("left") ? "left" : posRaw.startsWith("over") ? "over" : "right",
      });
      return;
    }

    const mMatch = /^([A-Za-z0-9_]+)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(line);
    if (mMatch) {
      const from = mMatch[1];
      const arrow = mMatch[2];
      const to = mMatch[3];
      ensurePart(from);
      ensurePart(to);
      events.push({
        kind: "message",
        from,
        to,
        label: mMatch[4].trim(),
        dashed: arrow.startsWith("--"),
      });
      return;
    }

    warnings.push(`第 ${idx + 1} 行未识别：${line}`);
  });

  return {
    kind: "sequence",
    participants: Array.from(partMap.values()),
    events,
    warnings,
  };
}

/* ============================================================
   自动布局引擎
   ============================================================ */

export function layoutDiagram(parsed: ParsedDiagram): DiagramLayout {
  if (parsed.kind === "sequence") return layoutSequence(parsed);
  return layoutFlowchart(parsed);
}

function layoutFlowchart(parsed: Extract<ParsedDiagram, { kind: "flowchart" }>): Extract<DiagramLayout, { kind: "flowchart" }> {
  const { nodes, edges, groups, direction, warnings } = parsed;
  if (!nodes.length) {
    return { kind: "flowchart", direction, width: 420, height: 220, nodes: [], edges: [], groups: [], warnings };
  }

  // 1. DFS 标记回边（安全破环）
  const adj = new Map<string, FlowEdge[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) adj.get(e.from)?.push(e);

  const state = new Map<string, 0 | 1 | 2>();
  const backEdges = new Set<FlowEdge>();
  const dfs = (u: string) => {
    state.set(u, 1);
    for (const e of adj.get(u) || []) {
      const st = state.get(e.to) || 0;
      if (st === 1 || e.to === u) {
        backEdges.add(e);
      } else if (st === 0) {
        dfs(e.to);
      }
    }
    state.set(u, 2);
  };
  for (const n of nodes) {
    if ((state.get(n.id) || 0) === 0) dfs(n.id);
  }

  // 2. 无环子图最长路径分层
  const rank = new Map<string, number>();
  for (const n of nodes) rank.set(n.id, 0);
  const dagEdges = edges.filter((e) => !backEdges.has(e));
  for (let iter = 0; iter < nodes.length; iter++) {
    let changed = false;
    for (const e of dagEdges) {
      const next = (rank.get(e.from) || 0) + 1;
      if (next > (rank.get(e.to) || 0)) {
        rank.set(e.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const maxRank = Math.max(0, ...Array.from(rank.values()));
  const layers: FlowNode[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of nodes) {
    layers[rank.get(n.id) || 0].push(n);
  }

  // 3. 重心法层内排序减少边交叉
  const incoming = new Map<string, string[]>();
  for (const e of dagEdges) {
    const arr = incoming.get(e.to) || [];
    arr.push(e.from);
    incoming.set(e.to, arr);
  }
  const orderIndex = new Map<string, number>();
  layers[0].forEach((n, i) => orderIndex.set(n.id, i));
  for (let r = 1; r <= maxRank; r++) {
    layers[r].sort((a, b) => {
      const pa = incoming.get(a.id) || [];
      const pb = incoming.get(b.id) || [];
      const ba = pa.length ? pa.reduce((s, p) => s + (orderIndex.get(p) ?? 0), 0) / pa.length : 0;
      const bb = pb.length ? pb.reduce((s, p) => s + (orderIndex.get(p) ?? 0), 0) / pb.length : 0;
      return ba - bb;
    });
    layers[r].forEach((n, i) => orderIndex.set(n.id, i));
  }

  // 4. 节点尺寸计算
  const sizeMap = new Map<string, { w: number; h: number }>();
  for (const n of nodes) {
    const tw = visualWidth(n.label);
    if (n.shape === "diamond") {
      sizeMap.set(n.id, { w: Math.max(120, Math.round(tw + 52)), h: 66 });
    } else if (n.shape === "circle") {
      const d = Math.max(58, Math.min(118, Math.round(tw + 26)));
      sizeMap.set(n.id, { w: d, h: d });
    } else if (n.shape === "cylinder") {
      sizeMap.set(n.id, { w: Math.max(116, Math.round(tw + 36)), h: 56 });
    } else {
      sizeMap.set(n.id, { w: Math.max(108, Math.round(tw + 34)), h: 46 });
    }
  }

  const PAD = 56;
  const GAP_CROSS = 42;
  const GAP_MAIN = 74;
  const posMap = new Map<string, PositionedNode>();

  if (direction === "TD") {
    const layerWidths = layers.map(
      (layer) => layer.reduce((s, n) => s + (sizeMap.get(n.id)?.w || 110), 0) + Math.max(0, layer.length - 1) * GAP_CROSS,
    );
    const maxW = Math.max(360, ...layerWidths);
    let cursorY = PAD;
    layers.forEach((layer, r) => {
      const rowH = Math.max(46, ...layer.map((n) => sizeMap.get(n.id)?.h || 46));
      let cursorX = PAD + (maxW - layerWidths[r]) / 2;
      for (const n of layer) {
        const sz = sizeMap.get(n.id)!;
        posMap.set(n.id, {
          ...n,
          x: Math.round(cursorX),
          y: Math.round(cursorY + (rowH - sz.h) / 2),
          w: sz.w,
          h: sz.h,
          rank: r,
        });
        cursorX += sz.w + GAP_CROSS;
      }
      cursorY += rowH + GAP_MAIN;
    });
  } else {
    const layerHeights = layers.map(
      (layer) => layer.reduce((s, n) => s + (sizeMap.get(n.id)?.h || 46), 0) + Math.max(0, layer.length - 1) * GAP_CROSS,
    );
    const maxH = Math.max(240, ...layerHeights);
    let cursorX = PAD;
    layers.forEach((layer, r) => {
      const colW = Math.max(110, ...layer.map((n) => sizeMap.get(n.id)?.w || 110));
      let cursorY = PAD + (maxH - layerHeights[r]) / 2;
      for (const n of layer) {
        const sz = sizeMap.get(n.id)!;
        posMap.set(n.id, {
          ...n,
          x: Math.round(cursorX + (colW - sz.w) / 2),
          y: Math.round(cursorY),
          w: sz.w,
          h: sz.h,
          rank: r,
        });
        cursorY += sz.h + GAP_CROSS;
      }
      cursorX += colW + GAP_MAIN + 16;
    });
  }

  const positionedNodes = Array.from(posMap.values());

  // 5. 分组包围盒
  const positionedGroups: PositionedGroup[] = [];
  for (const g of groups) {
    const members = g.nodeIds.map((id) => posMap.get(id)).filter((v): v is PositionedNode => Boolean(v));
    if (!members.length) continue;
    const minX = Math.min(...members.map((m) => m.x)) - 20;
    const minY = Math.min(...members.map((m) => m.y)) - 34;
    const maxX = Math.max(...members.map((m) => m.x + m.w)) + 20;
    const maxY = Math.max(...members.map((m) => m.y + m.h)) + 18;
    positionedGroups.push({ id: g.id, title: g.title, x: minX, y: minY, w: maxX - minX, h: maxY - minY });
  }

  // 6. 边路由（二次贝塞尔曲线，回边绕外侧弧线）
  let backIdx = 0;
  const positionedEdges: PositionedEdge[] = [];
  for (const e of edges) {
    const a = posMap.get(e.from);
    const b = posMap.get(e.to);
    if (!a || !b) continue;
    const isBack = backEdges.has(e);
    if (direction === "TD") {
      if (isBack) {
        const offset = 54 + backIdx * 26;
        backIdx += 1;
        const x1 = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const x2 = b.x + b.w;
        const y2 = b.y + b.h / 2;
        const cx = Math.max(x1, x2) + offset;
        const cy = (y1 + y2) / 2;
        positionedEdges.push({ ...e, isBackEdge: true, x1, y1, cx, cy, x2, y2, lx: cx - 10, ly: cy });
      } else {
        const x1 = a.x + a.w / 2;
        const y1 = a.y + a.h;
        const x2 = b.x + b.w / 2;
        const y2 = b.y;
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        positionedEdges.push({ ...e, isBackEdge: false, x1, y1, cx, cy, x2, y2, lx: cx, ly: cy });
      }
    } else if (isBack) {
      const offset = 48 + backIdx * 24;
      backIdx += 1;
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y + b.h;
      const cx = (x1 + x2) / 2;
      const cy = Math.max(y1, y2) + offset;
      positionedEdges.push({ ...e, isBackEdge: true, x1, y1, cx, cy, x2, y2, lx: cx, ly: cy - 8 });
    } else {
      const x1 = a.x + a.w;
      const y1 = a.y + a.h / 2;
      const x2 = b.x;
      const y2 = b.y + b.h / 2;
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      positionedEdges.push({ ...e, isBackEdge: false, x1, y1, cx, cy, x2, y2, lx: cx, ly: cy });
    }
  }

  const maxX = Math.max(
    420,
    ...positionedNodes.map((n) => n.x + n.w),
    ...positionedGroups.map((g) => g.x + g.w),
    ...positionedEdges.map((e) => Math.max(e.x1, e.x2, e.cx) + 24),
  );
  const maxY = Math.max(
    260,
    ...positionedNodes.map((n) => n.y + n.h),
    ...positionedGroups.map((g) => g.y + g.h),
    ...positionedEdges.map((e) => Math.max(e.y1, e.y2, e.cy) + 24),
  );

  return {
    kind: "flowchart",
    direction,
    width: Math.round(maxX + PAD),
    height: Math.round(maxY + PAD),
    nodes: positionedNodes,
    edges: positionedEdges,
    groups: positionedGroups,
    warnings,
  };
}

function layoutSequence(parsed: Extract<ParsedDiagram, { kind: "sequence" }>): Extract<DiagramLayout, { kind: "sequence" }> {
  const PAD = 48;
  const COL_GAP = 185;
  const ROW_STEP = 52;
  const TOP_H = 44;

  const pMap = new Map<string, { x: number; y: number; w: number; h: number }>();
  const positionedParts = parsed.participants.map((p, idx) => {
    const w = Math.max(104, Math.round(visualWidth(p.label) + 32));
    const cx = PAD + 60 + idx * COL_GAP;
    const item = {
      ...p,
      x: Math.round(cx - w / 2),
      y: PAD,
      w,
      h: TOP_H,
      lifelineEndY: PAD + TOP_H + Math.max(1, parsed.events.length) * ROW_STEP + 38,
    };
    pMap.set(p.id, { x: cx, y: PAD, w, h: TOP_H });
    return item;
  });

  let curY = PAD + TOP_H + 38;
  const positionedEvents: Extract<DiagramLayout, { kind: "sequence" }>["events"] = parsed.events.map((ev) => {
    const f = pMap.get(ev.from)?.x ?? PAD + 60;
    const t = pMap.get(ev.to)?.x ?? f;
    const y = curY;
    curY += ROW_STEP;
    if (ev.kind === "note") {
      const boxW = Math.max(140, Math.round(visualWidth(ev.label) + 26));
      const boxX =
        ev.notePos === "left"
          ? f - boxW - 14
          : ev.notePos === "over"
            ? (f + t) / 2 - boxW / 2
            : f + 14;
      return { ...ev, y, x1: f, x2: t, boxX: Math.round(boxX), boxW };
    }
    return { ...ev, y, x1: f, x2: t, selfCall: ev.from === ev.to };
  });

  const maxX = Math.max(
    460,
    ...positionedParts.map((p) => p.x + p.w + PAD),
    ...positionedEvents.map((e) => (e.boxX !== undefined && e.boxW ? e.boxX + e.boxW + PAD : Math.max(e.x1, e.x2) + 80)),
  );
  const height = Math.round(curY + 46);

  return {
    kind: "sequence",
    width: Math.round(maxX),
    height,
    participants: positionedParts,
    events: positionedEvents,
    warnings: parsed.warnings,
  };
}

/* ============================================================
   纯矢量 SVG 导出
   ============================================================ */

export function diagramToSvg(layout: DiagramLayout, themeId: DiagramThemeId = "aurora"): string {
  const th = DIAGRAM_THEMES[themeId] || DIAGRAM_THEMES.aurora;
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">`,
    `<defs>`,
    `<marker id="gd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">`,
    `<path d="M 0 1 L 10 5 L 0 9 z" fill="${th.edgeStroke}" />`,
    `</marker>`,
    `</defs>`,
    `<rect width="100%" height="100%" fill="${th.bg}" />`,
    `<g font-family='-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif' font-size="13">`,
  ];

  if (layout.kind === "flowchart") {
    for (const g of layout.groups) {
      parts.push(
        `<rect x="${g.x}" y="${g.y}" width="${g.w}" height="${g.h}" rx="12" fill="${th.groupFill}" stroke="${th.groupStroke}" stroke-dasharray="6 4" stroke-width="1.4" />`,
        `<text x="${g.x + 12}" y="${g.y + 20}" fill="${th.groupText}" font-size="12" font-weight="600">${escapeHtml(g.title)}</text>`,
      );
    }

    for (const e of layout.edges) {
      const dash = e.style === "dashed" ? ` stroke-dasharray="6 4"` : "";
      const sw = e.style === "thick" ? 2.8 : 1.7;
      parts.push(
        `<path d="M ${e.x1} ${e.y1} Q ${e.cx} ${e.cy} ${e.x2} ${e.y2}" fill="none" stroke="${th.edgeStroke}" stroke-width="${sw}"${dash} marker-end="url(#gd-arrow)" />`,
      );
      if (e.label) {
        const lw = Math.round(visualWidth(e.label) + 14);
        parts.push(
          `<rect x="${e.lx - lw / 2}" y="${e.ly - 11}" width="${lw}" height="22" rx="6" fill="${th.edgeLabelBg}" stroke="${th.edgeStroke}" stroke-opacity="0.35" />`,
          `<text x="${e.lx}" y="${e.ly + 4}" text-anchor="middle" fill="${th.edgeLabelText}" font-size="11.5">${escapeHtml(e.label)}</text>`,
        );
      }
    }

    for (const n of layout.nodes) {
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2;
      if (n.shape === "diamond") {
        const pts = `${cx},${n.y} ${n.x + n.w},${cy} ${cx},${n.y + n.h} ${n.x},${cy}`;
        parts.push(`<polygon points="${pts}" fill="${th.nodeAccentFill}" stroke="${th.nodeStroke}" stroke-width="1.8" />`);
      } else if (n.shape === "circle") {
        const r = Math.min(n.w, n.h) / 2;
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${th.nodeAccentFill}" stroke="${th.nodeStroke}" stroke-width="2" />`);
      } else if (n.shape === "cylinder") {
        const ry = 8;
        parts.push(
          `<path d="M ${n.x} ${n.y + ry} A ${n.w / 2} ${ry} 0 0 1 ${n.x + n.w} ${n.y + ry} L ${n.x + n.w} ${n.y + n.h - ry} A ${n.w / 2} ${ry} 0 0 1 ${n.x} ${n.y + n.h - ry} Z" fill="${th.nodeFill}" stroke="${th.nodeStroke}" stroke-width="1.8" />`,
          `<ellipse cx="${cx}" cy="${n.y + ry}" rx="${n.w / 2}" ry="${ry}" fill="${th.nodeAccentFill}" stroke="${th.nodeStroke}" stroke-width="1.6" />`,
        );
      } else if (n.shape === "io") {
        const skew = 14;
        const pts = `${n.x + skew},${n.y} ${n.x + n.w},${n.y} ${n.x + n.w - skew},${n.y + n.h} ${n.x},${n.y + n.h}`;
        parts.push(`<polygon points="${pts}" fill="${th.nodeFill}" stroke="${th.nodeStroke}" stroke-width="1.8" />`);
      } else {
        const rx = n.shape === "round" ? 22 : 10;
        parts.push(`<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${rx}" fill="${th.nodeFill}" stroke="${th.nodeStroke}" stroke-width="1.8" />`);
      }
      parts.push(
        `<text x="${cx}" y="${cy + 4.5}" text-anchor="middle" fill="${th.nodeText}" font-weight="500">${escapeHtml(n.label)}</text>`,
      );
    }
  } else {
    for (const p of layout.participants) {
      const cx = p.x + p.w / 2;
      parts.push(
        `<line x1="${cx}" y1="${p.y + p.h}" x2="${cx}" y2="${p.lifelineEndY}" stroke="${th.nodeStroke}" stroke-opacity="0.45" stroke-dasharray="5 5" stroke-width="1.5" />`,
        `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="10" fill="${th.nodeAccentFill}" stroke="${th.nodeStroke}" stroke-width="1.8" />`,
        `<text x="${cx}" y="${p.y + p.h / 2 + 4.5}" text-anchor="middle" fill="${th.nodeText}" font-weight="600">${escapeHtml(p.label)}</text>`,
      );
    }
    for (const ev of layout.events) {
      if (ev.kind === "note" && ev.boxX !== undefined && ev.boxW !== undefined) {
        parts.push(
          `<rect x="${ev.boxX}" y="${ev.y - 16}" width="${ev.boxW}" height="32" rx="8" fill="${th.groupFill}" stroke="${th.groupStroke}" stroke-width="1.3" />`,
          `<text x="${ev.boxX + ev.boxW / 2}" y="${ev.y + 4}" text-anchor="middle" fill="${th.groupText}" font-size="11.5">${escapeHtml(ev.label)}</text>`,
        );
      } else if (ev.selfCall) {
        const d = `M ${ev.x1} ${ev.y - 8} L ${ev.x1 + 42} ${ev.y - 8} L ${ev.x1 + 42} ${ev.y + 12} L ${ev.x1} ${ev.y + 12}`;
        parts.push(
          `<path d="${d}" fill="none" stroke="${th.edgeStroke}" stroke-width="1.7" marker-end="url(#gd-arrow)" />`,
          `<text x="${ev.x1 + 48}" y="${ev.y + 5}" fill="${th.edgeLabelText}" font-size="12">${escapeHtml(ev.label)}</text>`,
        );
      } else {
        const dash = ev.dashed ? ` stroke-dasharray="6 4"` : "";
        parts.push(
          `<line x1="${ev.x1}" y1="${ev.y}" x2="${ev.x2}" y2="${ev.y}" stroke="${th.edgeStroke}" stroke-width="1.8"${dash} marker-end="url(#gd-arrow)" />`,
          `<text x="${(ev.x1 + ev.x2) / 2}" y="${ev.y - 8}" text-anchor="middle" fill="${th.edgeLabelText}" font-size="12">${escapeHtml(ev.label)}</text>`,
        );
      }
    }
  }

  parts.push(`</g></svg>`);
  return parts.join("");
}
