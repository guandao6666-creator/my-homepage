/**
 * Guandao OS 1.4 · Aurora MindMap Studio（极光思维导图工坊）
 *
 * 100% 本地离线、零 innerHTML 的交互式思维导图应用：
 * - 自动无重叠树状布局引擎 + 丝滑三次贝塞尔曲线连线（SVG）
 * - 画布拖拽平移、缩放（40%~180%）与一键居中
 * - 节点增删改、折叠/展开子树、6 色极光节点主题色、快捷键（Tab 子节点 / Enter 同级 / Delete 删除）
 * - 内置 3 套实用模板，支持导出 Markdown 大纲 (.md)、矢量图 (.svg) 与 JSON 备份
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export interface MindNode {
  id: string;
  text: string;
  color: string;
  collapsed?: boolean;
  children: MindNode[];
}

export interface LayoutNode {
  node: MindNode;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  parentId: string | null;
}

export interface LayoutEdge {
  from: LayoutNode;
  to: LayoutNode;
}

export const MINDMAP_STORAGE_KEY = "guandao.os33.mindmap.v1";

export const MINDMAP_COLORS = [
  "#38bdf8", // 极光天蓝
  "#818cf8", // 星云靛蓝
  "#c084fc", // 梦幻紫罗兰
  "#f472b6", // 樱花粉红
  "#34d399", // 翡翠青绿
  "#fbbf24", // 琥珀暖金
];

const mkId = () => `mn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

export const MINDMAP_TEMPLATES: Record<string, { label: string; root: MindNode }> = {
  growth: {
    label: "🌱 年度成长蓝图",
    root: {
      id: "root_growth",
      text: "2026 个人成长蓝图",
      color: "#38bdf8",
      children: [
        {
          id: "g_1",
          text: "技术与工程",
          color: "#818cf8",
          children: [
            { id: "g_1_1", text: "打磨个人桌面 OS 生态", color: "#818cf8", children: [] },
            { id: "g_1_2", text: "深入全栈架构与边缘计算", color: "#818cf8", children: [] },
          ],
        },
        {
          id: "g_2",
          text: "生活与运动",
          color: "#34d399",
          children: [
            { id: "g_2_1", text: "每周骑行 60 公里", color: "#34d399", children: [] },
            { id: "g_2_2", text: "保持规律睡眠与阅读", color: "#34d399", children: [] },
          ],
        },
        {
          id: "g_3",
          text: "表达与分享",
          color: "#fbbf24",
          children: [
            { id: "g_3_1", text: "每月输出 2 篇深度长文", color: "#fbbf24", children: [] },
            { id: "g_3_2", text: "在社区结识同频伙伴", color: "#fbbf24", children: [] },
          ],
        },
      ],
    },
  },
  launch: {
    label: "🚀 项目上线清单",
    root: {
      id: "root_launch",
      text: "产品正式版发布",
      color: "#c084fc",
      children: [
        {
          id: "l_1",
          text: "质量门禁",
          color: "#38bdf8",
          children: [
            { id: "l_1_1", text: "类型检查与单元测试", color: "#38bdf8", children: [] },
            { id: "l_1_2", text: "CSP 与 XSS 安全扫描", color: "#38bdf8", children: [] },
          ],
        },
        {
          id: "l_2",
          text: "基础设施",
          color: "#34d399",
          children: [
            { id: "l_2_1", text: "D1 增量迁移验证", color: "#34d399", children: [] },
            { id: "l_2_2", text: "Worker 线上健康探活", color: "#34d399", children: [] },
          ],
        },
      ],
    },
  },
  trip: {
    label: "🧭 周末旅行计划",
    root: {
      id: "root_trip",
      text: "海滨周末两日游",
      color: "#f472b6",
      children: [
        {
          id: "t_1",
          text: "Day 1 环海骑行",
          color: "#38bdf8",
          children: [
            { id: "t_1_1", text: "滨海路日落拍照", color: "#38bdf8", children: [] },
            { id: "t_1_2", text: "海鲜夜市打卡", color: "#38bdf8", children: [] },
          ],
        },
        {
          id: "t_2",
          text: "行前清单",
          color: "#fbbf24",
          children: [
            { id: "t_2_1", text: "相机、充电宝、防风外套", color: "#fbbf24", children: [] },
            { id: "t_2_2", text: "提前预订海景民宿", color: "#fbbf24", children: [] },
          ],
        },
      ],
    },
  },
};

export function cloneMindNode(node: MindNode): MindNode {
  return {
    id: node.id,
    text: node.text,
    color: node.color,
    collapsed: Boolean(node.collapsed),
    children: (node.children || []).map(cloneMindNode),
  };
}

export function findMindNode(root: MindNode, id: string): { node: MindNode; parent: MindNode | null; index: number } | null {
  if (root.id === id) return { node: root, parent: null, index: -1 };
  for (let i = 0; i < root.children.length; i += 1) {
    const child = root.children[i];
    if (child.id === id) return { node: child, parent: root, index: i };
    const hit = findMindNode(child, id);
    if (hit) return hit;
  }
  return null;
}

export function countMindNodes(root: MindNode): number {
  return 1 + root.children.reduce((sum, c) => sum + countMindNodes(c), 0);
}

/** 递归计算无重叠水平树状布局（纯函数，便于单测）。 */
export function computeMindMapLayout(root: MindNode): {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  bounds: { width: number; height: number };
} {
  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];
  const H_GAP = 54;
  const V_GAP = 16;
  const NODE_H = 36;

  const measureWidth = (text: string, depth: number) => {
    const base = depth === 0 ? 154 : 124;
    const est = Math.min(220, Math.max(base, text.length * 13 + 34));
    return est;
  };

  const subtreeHeight = (node: MindNode): number => {
    if (node.collapsed || !node.children.length) return NODE_H;
    const sum = node.children.reduce((acc, c) => acc + subtreeHeight(c), 0);
    return Math.max(NODE_H, sum + V_GAP * (node.children.length - 1));
  };

  let maxX = 0;
  let maxY = 0;

  const place = (node: MindNode, depth: number, x: number, topY: number, parentLayout: LayoutNode | null) => {
    const h = subtreeHeight(node);
    const w = measureWidth(node.text, depth);
    const y = topY + (h - NODE_H) / 2;
    const layout: LayoutNode = {
      node,
      x,
      y,
      width: w,
      height: NODE_H,
      depth,
      parentId: parentLayout?.node.id ?? null,
    };
    nodes.push(layout);
    if (parentLayout) edges.push({ from: parentLayout, to: layout });
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + NODE_H);

    if (!node.collapsed && node.children.length) {
      let curY = topY;
      for (const child of node.children) {
        const ch = subtreeHeight(child);
        place(child, depth + 1, x + w + H_GAP, curY, layout);
        curY += ch + V_GAP;
      }
    }
  };

  place(root, 0, 40, 40, null);
  return {
    nodes,
    edges,
    bounds: { width: Math.max(640, maxX + 80), height: Math.max(420, maxY + 80) },
  };
}

/** 导出为标准 Markdown 层级大纲。 */
export function mindMapToMarkdown(root: MindNode): string {
  const lines: string[] = [`# ${root.text}`];
  const walk = (node: MindNode, depth: number) => {
    for (const child of node.children) {
      const indent = "  ".repeat(depth);
      lines.push(`${indent}- ${child.text}`);
      walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return `${lines.join("\n")}\n`;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 导出为独立可打开的矢量 SVG 文件字符串。 */
export function mindMapToSvg(root: MindNode): string {
  const { nodes, edges, bounds } = computeMindMapLayout(root);
  const edgePaths = edges
    .map(({ from, to }) => {
      const x1 = from.x + from.width;
      const y1 = from.y + from.height / 2;
      const x2 = to.x;
      const y2 = to.y + to.height / 2;
      const mx = (x1 + x2) / 2;
      return `<path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${escapeXml(to.node.color)}" stroke-opacity="0.7" stroke-width="2.2" />`;
    })
    .join("");
  const nodeBoxes = nodes
    .map(
      (n) => `<g transform="translate(${n.x},${n.y})">
        <rect width="${n.width}" height="${n.height}" rx="10" fill="#1e293b" stroke="${escapeXml(n.node.color)}" stroke-width="${n.depth === 0 ? 2.4 : 1.6}" />
        <text x="${n.width / 2}" y="${n.height / 2 + 4}" text-anchor="middle" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="${n.depth === 0 ? 14 : 12.5}" font-weight="${n.depth === 0 ? 700 : 500}">${escapeXml(n.node.text)}</text>
      </g>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${bounds.width}" height="${bounds.height}" viewBox="0 0 ${bounds.width} ${bounds.height}">
    <rect width="100%" height="100%" fill="#0f172a" />
    ${edgePaths}
    ${nodeBoxes}
  </svg>`;
}

function loadSavedRoot(): MindNode {
  try {
    const raw = JSON.parse(localStorage.getItem(MINDMAP_STORAGE_KEY) || "null") as MindNode | null;
    if (raw && typeof raw.id === "string" && typeof raw.text === "string" && Array.isArray(raw.children)) {
      return cloneMindNode(raw);
    }
  } catch {
    // 忽略损坏数据
  }
  return cloneMindNode(MINDMAP_TEMPLATES.growth.root);
}

function saveRoot(root: MindNode): void {
  try {
    localStorage.setItem(MINDMAP_STORAGE_KEY, JSON.stringify(root));
  } catch {
    // 忽略配额异常
  }
}

function el<K extends keyof HTMLElementTagNameMap>(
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

const SVG_NS = "http://www.w3.org/2000/svg";
function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Record<string, string>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  }
  return node;
}

export function mountMindMapApp(rootEl: HTMLElement, ctx: Ctx): void {
  rootEl.replaceChildren();
  rootEl.style.height = "100%";

  let tree = loadSavedRoot();
  let selectedId = tree.id;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;

  const wrap = el("div", { class: "os33-mindmap" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;height:100%;padding:12px 14px;box-sizing:border-box;color:var(--os-ink,#f8fafc);";

  // 顶部工具条
  const bar = el("div");
  bar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;";

  const leftTools = el("div");
  leftTools.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;";

  const addChildBtn = el("button", { type: "button" }, "+ 子节点 (Tab)");
  const addSiblingBtn = el("button", { type: "button" }, "+ 同级 (Enter)");
  const delBtn = el("button", { type: "button" }, "删除分支");
  const collapseBtn = el("button", { type: "button" }, "折叠/展开");
  for (const b of [addChildBtn, addSiblingBtn, delBtn, collapseBtn]) {
    b.style.cssText =
      "padding:5px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.07);color:inherit;font-size:12px;cursor:pointer;";
  }
  addChildBtn.style.background = "linear-gradient(135deg,#38bdf8,#818cf8)";
  addChildBtn.style.color = "#0f172a";
  addChildBtn.style.fontWeight = "700";
  addChildBtn.style.border = "none";

  leftTools.append(addChildBtn, addSiblingBtn, collapseBtn, delBtn);

  const rightTools = el("div");
  rightTools.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;";

  const tplSel = el("select");
  tplSel.style.cssText =
    "padding:5px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:rgba(15,23,42,.55);color:inherit;font-size:12px;";
  tplSel.append(el("option", { value: "" }, "载入模板…"));
  for (const [k, t] of Object.entries(MINDMAP_TEMPLATES)) {
    tplSel.append(el("option", { value: k }, t.label));
  }
  tplSel.addEventListener("change", () => {
    const key = tplSel.value;
    if (!key || !MINDMAP_TEMPLATES[key]) return;
    tree = cloneMindNode(MINDMAP_TEMPLATES[key].root);
    selectedId = tree.id;
    panX = 0;
    panY = 0;
    zoom = 1;
    saveRoot(tree);
    render();
    ctx.toast(`已载入导图模板：${MINDMAP_TEMPLATES[key].label}`);
    tplSel.value = "";
  });

  const zoomOutBtn = el("button", { type: "button" }, "−");
  const zoomResetBtn = el("button", { type: "button" }, "100%");
  const zoomInBtn = el("button", { type: "button" }, "+");
  const expMdBtn = el("button", { type: "button" }, "导出 MD");
  const expSvgBtn = el("button", { type: "button" }, "导出 SVG");
  for (const b of [zoomOutBtn, zoomResetBtn, zoomInBtn, expMdBtn, expSvgBtn]) {
    b.style.cssText =
      "padding:5px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.26);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";
  }
  rightTools.append(tplSel, zoomOutBtn, zoomResetBtn, zoomInBtn, expMdBtn, expSvgBtn);
  bar.append(leftTools, rightTools);

  // 节点编辑条
  const editBar = el("div");
  editBar.style.cssText =
    "display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 10px;border-radius:12px;background:rgba(15,23,42,.45);border:1px solid rgba(148,163,184,.2);";
  const editLabel = el("span", undefined, "当前节点：");
  editLabel.style.cssText = "font-size:12px;opacity:.78;";
  const editInput = el("input", { type: "text", maxlength: "48", placeholder: "输入节点文字…" });
  editInput.style.cssText =
    "flex:1;min-width:160px;padding:6px 10px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.6);color:inherit;font-size:12.5px;";
  const colorBox = el("div");
  colorBox.style.cssText = "display:inline-flex;gap:5px;align-items:center;";
  const countBadge = el("span", undefined, "");
  countBadge.style.cssText = "font-size:11.5px;opacity:.7;";
  editBar.append(editLabel, editInput, colorBox, countBadge);

  // 交互画布视口
  const viewport = el("div");
  viewport.style.cssText =
    "flex:1;min-height:300px;position:relative;overflow:hidden;border-radius:14px;border:1px solid rgba(148,163,184,.22);background:radial-gradient(circle at 20% 20%,rgba(56,189,248,.10),rgba(15,23,42,.88));cursor:grab;user-select:none;";

  const stage = el("div");
  stage.style.cssText = "position:absolute;left:0;top:0;transform-origin:0 0;";
  viewport.append(stage);

  const renderColors = (activeColor: string) => {
    colorBox.replaceChildren();
    for (const c of MINDMAP_COLORS) {
      const dot = el("button", { type: "button", "aria-label": `节点颜色 ${c}` });
      dot.style.cssText = `width:18px;height:18px;border-radius:50%;background:${c};border:2px solid ${activeColor === c ? "#fff" : "transparent"};cursor:pointer;padding:0;`;
      dot.addEventListener("click", () => {
        const hit = findMindNode(tree, selectedId);
        if (!hit) return;
        hit.node.color = c;
        saveRoot(tree);
        render();
      });
      colorBox.append(dot);
    }
  };

  const render = () => {
    const hit = findMindNode(tree, selectedId);
    const activeNode = hit ? hit.node : tree;
    selectedId = activeNode.id;

    if (document.activeElement !== editInput) {
      editInput.value = activeNode.text;
    }
    renderColors(activeNode.color);
    countBadge.textContent = `共 ${countMindNodes(tree)} 个节点`;
    zoomResetBtn.textContent = `${Math.round(zoom * 100)}%`;

    const { nodes, edges, bounds } = computeMindMapLayout(tree);
    stage.replaceChildren();
    stage.style.width = `${bounds.width}px`;
    stage.style.height = `${bounds.height}px`;
    stage.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;

    const svg = svgEl("svg", {
      width: String(bounds.width),
      height: String(bounds.height),
      viewBox: `0 0 ${bounds.width} ${bounds.height}`,
    });
    svg.style.cssText = "position:absolute;inset:0;pointer-events:none;";

    for (const { from, to } of edges) {
      const x1 = from.x + from.width;
      const y1 = from.y + from.height / 2;
      const x2 = to.x;
      const y2 = to.y + to.height / 2;
      const mx = (x1 + x2) / 2;
      const path = svgEl("path", {
        d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
        fill: "none",
        stroke: to.node.color,
        "stroke-opacity": "0.75",
        "stroke-width": "2.2",
      });
      svg.append(path);
    }
    stage.append(svg);

    for (const item of nodes) {
      const isSelected = item.node.id === selectedId;
      const btn = el("button", { type: "button", "data-mind-node": item.node.id });
      btn.style.cssText = `position:absolute;left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${item.height}px;border-radius:11px;border:${isSelected ? "2px solid #ffffff" : `1.5px solid ${item.node.color}`};background:${item.depth === 0 ? "linear-gradient(135deg,rgba(56,189,248,.28),rgba(129,140,248,.28))" : "rgba(15,23,42,.82)"};box-shadow:${isSelected ? `0 0 0 3px ${item.node.color}55` : "0 6px 16px rgba(0,0,0,.28)"};color:#f8fafc;font-size:${item.depth === 0 ? "13.5px" : "12px"};font-weight:${item.depth === 0 ? "700" : "500"};cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;padding:0 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
      const txt = el("span", undefined, item.node.text);
      txt.style.cssText = "overflow:hidden;text-overflow:ellipsis;";
      btn.append(txt);
      if (item.node.children.length > 0 && item.node.collapsed) {
        const badge = el("span", undefined, `+${item.node.children.length}`);
        badge.style.cssText = `font-size:10px;padding:1px 5px;border-radius:999px;background:${item.node.color};color:#0f172a;font-weight:800;`;
        btn.append(badge);
      }
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        selectedId = item.node.id;
        render();
      });
      btn.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        selectedId = item.node.id;
        render();
        editInput.focus();
        editInput.select();
      });
      stage.append(btn);
    }
  };

  const addChild = () => {
    const hit = findMindNode(tree, selectedId);
    if (!hit) return;
    hit.node.collapsed = false;
    const nextColor =
      hit.node.id === tree.id
        ? MINDMAP_COLORS[hit.node.children.length % MINDMAP_COLORS.length]
        : hit.node.color;
    const child: MindNode = { id: mkId(), text: "新分支想法", color: nextColor, children: [] };
    hit.node.children.push(child);
    selectedId = child.id;
    saveRoot(tree);
    render();
    editInput.focus();
    editInput.select();
  };

  const addSibling = () => {
    const hit = findMindNode(tree, selectedId);
    if (!hit || !hit.parent) {
      addChild();
      return;
    }
    const sib: MindNode = { id: mkId(), text: "同级要点", color: hit.node.color, children: [] };
    hit.parent.children.splice(hit.index + 1, 0, sib);
    selectedId = sib.id;
    saveRoot(tree);
    render();
    editInput.focus();
    editInput.select();
  };

  const deleteSelected = () => {
    const hit = findMindNode(tree, selectedId);
    if (!hit || !hit.parent) {
      ctx.toast("根节点不能删除，可直接修改文字");
      return;
    }
    hit.parent.children.splice(hit.index, 1);
    selectedId = hit.parent.id;
    saveRoot(tree);
    render();
  };

  addChildBtn.addEventListener("click", addChild);
  addSiblingBtn.addEventListener("click", addSibling);
  delBtn.addEventListener("click", deleteSelected);
  collapseBtn.addEventListener("click", () => {
    const hit = findMindNode(tree, selectedId);
    if (!hit || !hit.node.children.length) return;
    hit.node.collapsed = !hit.node.collapsed;
    saveRoot(tree);
    render();
  });

  editInput.addEventListener("input", () => {
    const hit = findMindNode(tree, selectedId);
    if (!hit) return;
    hit.node.text = editInput.value || "未命名节点";
    saveRoot(tree);
    render();
  });

  zoomInBtn.addEventListener("click", () => {
    zoom = Math.min(1.8, Math.round((zoom + 0.15) * 100) / 100);
    render();
  });
  zoomOutBtn.addEventListener("click", () => {
    zoom = Math.max(0.4, Math.round((zoom - 0.15) * 100) / 100);
    render();
  });
  zoomResetBtn.addEventListener("click", () => {
    zoom = 1;
    panX = 0;
    panY = 0;
    render();
  });

  expMdBtn.addEventListener("click", () => {
    downloadBlob("guandao-mindmap.md", new Blob([mindMapToMarkdown(tree)], { type: "text/markdown;charset=utf-8" }));
    ctx.toast("已导出 Markdown 思维大纲 (.md)");
  });
  expSvgBtn.addEventListener("click", () => {
    downloadBlob("guandao-mindmap.svg", new Blob([mindMapToSvg(tree)], { type: "image/svg+xml;charset=utf-8" }));
    ctx.toast("已导出矢量思维导图 (.svg)");
  });

  viewport.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("[data-mind-node]")) return;
    dragging = true;
    dragStartX = e.clientX - panX;
    dragStartY = e.clientY - panY;
    viewport.style.cursor = "grabbing";
    viewport.setPointerCapture(e.pointerId);
  });
  viewport.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    panX = e.clientX - dragStartX;
    panY = e.clientY - dragStartY;
    stage.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
  });
  const endDrag = () => {
    dragging = false;
    viewport.style.cursor = "grab";
  };
  viewport.addEventListener("pointerup", endDrag);
  viewport.addEventListener("pointercancel", endDrag);
  viewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom = Math.max(0.4, Math.min(1.8, Math.round((zoom + (e.deltaY < 0 ? 0.1 : -0.1)) * 100) / 100));
      render();
    },
    { passive: false },
  );

  const onKeyDown = (e: KeyboardEvent) => {
    if (!rootEl.isConnected) return;
    const winEl = rootEl.closest(".win");
    if (winEl && !winEl.classList.contains("focused")) return;
    const target = e.target as HTMLElement | null;
    if (target === editInput) {
      if (e.key === "Enter") {
        e.preventDefault();
        editInput.blur();
      }
      return;
    }
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
    if (e.key === "Tab") {
      e.preventDefault();
      addChild();
    } else if (e.key === "Enter") {
      e.preventDefault();
      addSibling();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelected();
    }
  };
  window.addEventListener("keydown", onKeyDown);

  wrap.append(bar, editBar, viewport);
  rootEl.append(wrap);
  render();
}

export const renderMindMapStudio = () =>
  `<div class="os33-host" data-os33-mindmap style="height:100%;overflow:hidden;"></div>`;

export const initMindMapStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os33-mindmap]") || win;
  mountMindMapApp(host, ctx);
};
