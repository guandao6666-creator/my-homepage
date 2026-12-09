/**
 * Guandao OS 1.3 · 星云像素画板共享组件（桌面社交中心 + 手机伴侣复用）
 *
 * 100% 纯 DOM API + Canvas 2D 构建，零 innerHTML：
 * - 展示 24×16 全社区共创像素壁画
 * - 16 色精选调色板选色，点击格子即刻落笔涂色（联动灵动岛）
 * - 悬停/点击显示格子作者信息、Top 5 贡献画师榜、手动刷新与 PNG 纪念图导出
 */

import * as api from "../community/api";
import { downloadBlob } from "../os14/apps/notes-io";

export interface PixelWallViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const DEFAULT_PALETTE = [
  "#0f172a", "#f8fafc", "#38bdf8", "#818cf8",
  "#c084fc", "#f472b6", "#fb7185", "#ef4444",
  "#fb923c", "#fbbf24", "#fde047", "#4ade80",
  "#2dd4bf", "#06b6d4", "#94a3b8", "#a16207",
];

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

export function mountPixelWallPanel(container: HTMLElement, opts: PixelWallViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  let width = 24;
  let height = 16;
  let palette = [...DEFAULT_PALETTE];
  let selectedColor = "#38bdf8";
  let painting = false;
  const cellMap = new Map<string, api.PixelCellItem>();

  const wrap = el("div", { class: "gd-pixel-wall" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(192,132,252,.10),rgba(56,189,248,.10));border:1px solid rgba(148,163,184,.22);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "🎨 星云像素画板");
  title.style.cssText = "font-size:14px;";
  const badge = el("span", undefined, "共创加载中…");
  badge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(192,132,252,.16);opacity:.88;";
  titleBox.append(title, badge);

  const headBtns = el("div");
  headBtns.style.cssText = "display:inline-flex;gap:6px;";
  const refreshBtn = el("button", { type: "button" }, "🔄 刷新");
  const exportBtn = el("button", { type: "button" }, "导出 PNG");
  for (const b of [refreshBtn, exportBtn]) {
    b.style.cssText =
      "padding:4px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.26);background:rgba(255,255,255,.06);color:inherit;font-size:11.5px;cursor:pointer;";
  }
  headBtns.append(refreshBtn, exportBtn);
  head.append(titleBox, headBtns);

  // Canvas 区域
  const cellPx = opts.compact ? 14 : 18;
  const canvas = el("canvas", {
    width: String(width * cellPx),
    height: String(height * cellPx),
  });
  canvas.style.cssText =
    "width:100%;max-width:460px;aspect-ratio:3/2;border-radius:12px;border:1px solid rgba(148,163,184,.28);background:#0f172a;cursor:crosshair;image-rendering:pixelated;align-self:center;display:block;";
  const c2d = canvas.getContext("2d");

  const drawCanvas = () => {
    if (!c2d) return;
    c2d.fillStyle = "#0f172a";
    c2d.fillRect(0, 0, canvas.width, canvas.height);

    // 柔和网格底线
    c2d.strokeStyle = "rgba(148,163,184,0.12)";
    c2d.lineWidth = 1;
    for (let x = 0; x <= width; x += 1) {
      c2d.beginPath();
      c2d.moveTo(x * cellPx, 0);
      c2d.lineTo(x * cellPx, height * cellPx);
      c2d.stroke();
    }
    for (let y = 0; y <= height; y += 1) {
      c2d.beginPath();
      c2d.moveTo(0, y * cellPx);
      c2d.lineTo(width * cellPx, y * cellPx);
      c2d.stroke();
    }

    for (const cell of cellMap.values()) {
      c2d.fillStyle = cell.color;
      c2d.fillRect(cell.x * cellPx + 1, cell.y * cellPx + 1, cellPx - 2, cellPx - 2);
    }
  };

  // 16 色调色板
  const paletteRow = el("div");
  paletteRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;justify-content:center;";
  const renderPalette = () => {
    paletteRow.replaceChildren();
    for (const hex of palette) {
      const swatch = el("button", { type: "button", "aria-label": `选择颜色 ${hex}` });
      const active = selectedColor.toLowerCase() === hex.toLowerCase();
      swatch.style.cssText = `width:22px;height:22px;border-radius:7px;background:${hex};border:2px solid ${active ? "#ffffff" : "rgba(255,255,255,.22)"};box-shadow:${active ? "0 0 0 2px #38bdf8" : "none"};cursor:pointer;padding:0;`;
      swatch.addEventListener("click", () => {
        selectedColor = hex;
        renderPalette();
      });
      paletteRow.append(swatch);
    }
  };
  renderPalette();

  const infoLine = el(
    "div",
    undefined,
    opts.loggedIn ? "点击画布任意像素格子即可落笔共创 ✨" : "登录后点击画布即可参与全社区像素共创",
  );
  infoLine.style.cssText = "font-size:11.5px;opacity:.8;text-align:center;";

  const contribRow = el("div");
  contribRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;font-size:11px;opacity:.82;";

  const loadWall = async () => {
    try {
      const res = await api.getPixelWall();
      width = res.width || 24;
      height = res.height || 16;
      if (res.palette?.length) palette = res.palette;
      cellMap.clear();
      for (const c of res.cells || []) {
        cellMap.set(`${c.x},${c.y}`, c);
      }
      badge.textContent = `已点亮 ${res.totalPainted} / ${width * height} 格`;
      contribRow.replaceChildren();
      if (res.contributors?.length) {
        contribRow.append(el("span", undefined, "🏆 画师榜："));
        for (const c of res.contributors) {
          const pill = el("span", undefined, `${c.displayName} (${c.pixels})`);
          pill.style.cssText =
            "padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.07);";
          contribRow.append(pill);
        }
      }
      renderPalette();
      drawCanvas();
    } catch {
      badge.textContent = "画板暂不可用";
    }
  };

  canvas.addEventListener("click", async (e) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(width - 1, Math.floor(((e.clientX - rect.left) / rect.width) * width)));
    const y = Math.max(0, Math.min(height - 1, Math.floor(((e.clientY - rect.top) / rect.height) * height)));

    if (!opts.loggedIn) {
      const existing = cellMap.get(`${x},${y}`);
      infoLine.textContent = existing
        ? `(${x}, ${y}) 由 ${existing.authorName} 绘制 · 登录后可落笔`
        : `(${x}, ${y}) 尚未涂色 · 登录后即可落笔`;
      toast("登录后即可在星云像素画板落笔");
      opts.onLoginRequired?.();
      return;
    }
    if (painting) return;
    painting = true;
    try {
      const res = await api.paintPixelCell({ x, y, color: selectedColor });
      cellMap.set(`${x},${y}`, res.cell);
      badge.textContent = `已点亮 ${cellMap.size} / ${width * height} 格`;
      infoLine.textContent = `已点亮 (${x}, ${y}) · ${selectedColor}`;
      drawCanvas();
      window.dispatchEvent(
        new CustomEvent("guandao:island-toast", {
          detail: { title: "星云像素画板", body: `已在 (${x}, ${y}) 点亮像素 ✨`, accent: selectedColor },
        }),
      );
      window.dispatchEvent(new CustomEvent("guandao:pixel-wall-updated"));
    } catch (err) {
      toast((err as Error).message || "落笔失败");
    } finally {
      painting = false;
    }
  });

  refreshBtn.addEventListener("click", () => {
    void loadWall();
    toast("已刷新星云像素画板");
  });

  exportBtn.addEventListener("click", () => {
    canvas.toBlob((blob) => {
      if (blob) {
        downloadBlob("guandao-nebula-pixel-wall.png", blob);
        toast("已保存星云像素壁画 PNG");
      }
    });
  });

  wrap.append(head, canvas, paletteRow, infoLine, contribRow);
  container.append(wrap);
  drawCanvas();
  void loadWall();
}
