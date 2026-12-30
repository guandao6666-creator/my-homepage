/**
 * Guandao OS 1.9 · 启动入口
 *
 * 1.9 的变化：应用改成「按需加载」。
 *   - 打开桌面时只加载桌面外壳本身（窗口管理、主题、程序坞、组件、插件注册表）；
 *   - 用户第一次点开某个应用时才下载它的模块，之后复用浏览器缓存；
 *   - 模块下载失败不会拖垮桌面，窗口里会显示可重试的崩溃卡片。
 *
 * 仍然复用 1.0 的窗口系统，没有另起一套 DOM。
 */

import { escapeHtml, ls, todayKey, uid, type Ctx } from "./core";
import { createSystem } from "./system";
import { readInstall, META_BY_ID } from "./catalog";
import { initThemes } from "./themes";
import { bumpOpen } from "./appcenter";
import { registerNewWidgets } from "./widgetstore";
import { initWorkspaceShortcuts } from "./workspaces";
import { initDesktop, terminalCommand } from "./desktop";
import { readPrefs } from "./prefs";
import { initPlugins, isInstalled as isPluginInstalled } from "../plugins/registry";
import { startContinuity } from "../continuity/ui";

import { OS_VERSION } from "../version";
import { installOs20 } from "../os20/bridge";
import { initOs21Tiling } from "../os21/tiling";
import type { Kernel } from "../core/kernel";

/** 2.0 内核实例（延迟读取，避免与 os20/bridge 形成循环依赖） */
const getKernel = (): Kernel | null =>
  (window as unknown as { GOS20?: { kernel?: Kernel } }).GOS20?.kernel ?? null;

/** 版本号对外仍叫 VERSION，值来自 src/lib/version.ts 这个唯一来源 */
export const VERSION = OS_VERSION;

export type BootResult = { ctx: Ctx; sys: ReturnType<typeof createSystem>; version: string };

type LazyInit = (win: HTMLElement) => void | (() => void);

/**
 * 6.2：包一层「等样式就绪再渲染」。
 *
 * 应用模块把 CSS 作为 `?url` 资源导入，并导出 `stylesReady`（见 lib/ui/lazy-css）。
 * 这里等它完成再交给外壳渲染，避免先出无样式内容再闪一下。
 * 没有导出 `stylesReady` 的模块立即放行。
 */
const lazy = <M extends object, R>(importer: () => Promise<M>, map: (m: M) => R) => () =>
  importer().then(async (m) => {
    // 模块可能没有导出 stylesReady（没有专属样式的应用），此时立即放行
    await (m as unknown as { stylesReady?: Promise<void> }).stylesReady;
    return map(m);
  });

type Spec = {
  id: string;
  title: string;
  width: number;
  height: number;
  glyph: string;
  /** 同步应用直接提供渲染函数；懒加载应用只提供 load */
  render?: () => string;
  init?: LazyInit;
  /** 打开时才下载的模块 */
  load?: () => Promise<{ body: () => string; init?: LazyInit }>;
  optional?: boolean;
};

/** 懒加载窗口在模块到达前的占位内容 */
const PLACEHOLDER = `<div class="g19-loading"><div class="g19-loading-bar"></div><div class="g19-loading-bar is-short"></div><p class="g19-loading-text">正在加载应用…</p></div>`;

export const initOs14 = (ctx: Ctx): BootResult => {
  const sys = createSystem(ctx);

  /* 桌面外壳必需、必须同步可用：主题、组件、工作空间、应用中心、桌面交互。
     其余应用全部改成 load()，第一次打开时才下载。 */
  const specs: Spec[] = [
    { id: "appcenter", title: "应用中心", width: 960, height: 660, glyph: "di-appcenter", load: lazy(() => import("./appcenter/app"), (m) => ({ body: m.renderAppCenter, init: (w) => m.initAppCenter(w, ctx, sys) })) },

    /* ---------- 2.0 平台应用 ---------- */
    {
      id: "systemcenter",
      title: "系统设置",
      width: 1080,
      height: 740,
      glyph: "di-gear",
      load: lazy(() => import("../os20/apps/systemcenter"), (m) => ({
          body: m.renderSystemCenter,
          init: (w) => m.initSystemCenter(w, ctx, sys),
        })),
    },
    {
      id: "market",
      title: "应用与资源市场",
      width: 1120,
      height: 760,
      glyph: "di-store",
      load: lazy(() => import("../os20/apps/market"), (m) => ({
          body: m.renderMarket,
          init: (w) => m.initMarket(w, ctx, sys),
        })),
    },
    {
      id: "updatecenter",
      title: "更新中心",
      width: 940,
      height: 700,
      glyph: "di-fresh",
      load: lazy(() => import("../os20/apps/updatecenter"), (m) => ({
          body: m.renderUpdateCenter,
          init: (w) => {
            const kernel = getKernel();
            if (kernel) m.initUpdateCenter(w, ctx, sys, kernel);
          },
        })),
    },
    { id: "themes", title: "主题中心", width: 940, height: 640, glyph: "di-themes", load: lazy(() => import("./themes/app"), (m) => ({ body: m.renderThemeApp, init: (w) => m.initThemeApp(w, ctx) })) },
    { id: "widgetstore", title: "组件中心", width: 920, height: 620, glyph: "di-widgets", load: lazy(() => import("./widgetstore-app"), (m) => ({ body: m.renderWidgetGallery, init: m.initWidgetGallery })) },
    { id: "workspaces", title: "工作空间", width: 900, height: 620, glyph: "di-space", load: lazy(() => import("./workspaces-app"), (m) => ({ body: m.renderWorkspaces, init: (w) => m.initWorkspaces(w, ctx) })) },
    { id: "focus", title: "Focus Studio", width: 540, height: 610, glyph: "di-tasks", load: lazy(() => import("../os21/focus"), (m) => ({ body: m.renderFocusStudio, init: (w) => m.initFocusStudio(w, ctx) })) },
    { id: "clock", title: "Clock Studio", width: 560, height: 560, glyph: "di-clock", load: lazy(() => import("../os22/clock"), (m) => ({ body: m.renderClockStudio, init: (w) => m.initClockStudio(w, ctx) })) },
    { id: "devtools", title: "Dev Studio", width: 680, height: 600, glyph: "di-code", load: lazy(() => import("../os23/devtools"), (m) => ({ body: m.renderDevStudio, init: (w) => m.initDevStudio(w, ctx) })) },
    { id: "habits", title: "Habit Tracker", width: 560, height: 580, glyph: "di-habit", load: lazy(() => import("../os23/habits"), (m) => ({ body: m.renderHabitTracker, init: (w) => m.initHabitTracker(w, ctx) })) },
    { id: "sketch", title: "Canvas Pad", width: 720, height: 560, glyph: "di-brush", load: lazy(() => import("../os23/sketch"), (m) => ({ body: m.renderCanvasPad, init: (w) => m.initCanvasPad(w, ctx) })) },
    { id: "converter", title: "Converter", width: 560, height: 560, glyph: "di-convert", load: lazy(() => import("../os23/converter"), (m) => ({ body: m.renderConverter, init: (w) => m.initConverter(w, ctx) })) },
    { id: "socialhub", title: "社交中心", width: 960, height: 640, glyph: "di-net", load: lazy(() => import("../os23/socialhub"), (m) => ({ body: m.renderSocialHub, init: (w) => m.initSocialHub(w, ctx), ready: m.stylesReady })) },
    { id: "difflab", title: "比对与正则工坊", width: 760, height: 620, glyph: "di-code", load: lazy(() => import("../os25/difflab"), (m) => ({ body: m.renderDiffLab, init: (w) => m.initDiffLab(w, ctx) })) },
    { id: "passgen", title: "密码与密钥工坊", width: 540, height: 580, glyph: "di-security", load: lazy(() => import("../os25/passgen"), (m) => ({ body: m.renderPasswordStudio, init: (w) => m.initPasswordStudio(w, ctx) })) },
    { id: "kanban", title: "看板工坊", width: 880, height: 620, glyph: "di-tasks", load: lazy(() => import("../os26/kanban"), (m) => ({ body: m.renderKanbanStudio, init: (w) => m.initKanbanStudio(w, ctx) })) },
    { id: "imglab", title: "像素与图片工坊", width: 840, height: 600, glyph: "di-viewer", load: lazy(() => import("../os26/imglab"), (m) => ({ body: m.renderImageStudio, init: (w) => m.initImageStudio(w, ctx) })) },
    { id: "budget", title: "记账与预算工坊", width: 860, height: 620, glyph: "di-data", load: lazy(() => import("../os27/budget"), (m) => ({ body: m.renderBudgetStudio, init: (w) => m.initBudgetStudio(w, ctx) })) },
    { id: "bookmarks", title: "快捷书签台", width: 800, height: 580, glyph: "di-browser", load: lazy(() => import("../os27/bookmarks"), (m) => ({ body: m.renderBookmarkDock, init: (w) => m.initBookmarkDock(w, ctx) })) },
    { id: "slides", title: "极简演示工坊", width: 920, height: 620, glyph: "di-note", load: lazy(() => import("../os27/slides"), (m) => ({ body: m.renderSlideStudio, init: (w) => m.initSlideStudio(w, ctx) })) },
    { id: "synth", title: "星光合成器", width: 780, height: 580, glyph: "di-music", load: lazy(() => import("../os31/synth"), (m) => ({ body: m.renderSynthStudio, init: (w) => m.initSynthStudio(w, ctx) })) },
    { id: "decision", title: "灵感决策轮盘", width: 700, height: 560, glyph: "di-play", load: lazy(() => import("../os31/decision"), (m) => ({ body: m.renderDecisionStudio, init: (w) => m.initDecisionStudio(w, ctx) })) },
    { id: "sandbox", title: "物理流沙沙盒", width: 760, height: 580, glyph: "di-brush", load: lazy(() => import("../os32/sandbox"), (m) => ({ body: m.renderSandboxStudio, init: (w) => m.initSandboxStudio(w, ctx) })) },
    { id: "breathe", title: "呼吸放松工坊", width: 580, height: 580, glyph: "di-spark", load: lazy(() => import("../os32/breathe"), (m) => ({ body: m.renderBreatheStudio, init: (w) => m.initBreatheStudio(w, ctx) })) },
    { id: "mindmap", title: "极光思维导图", width: 920, height: 640, glyph: "di-note", load: lazy(() => import("../os33/mindmap"), (m) => ({ body: m.renderMindMapStudio, init: (w) => m.initMindMapStudio(w, ctx) })) },
    { id: "cosmos", title: "宇宙引力沙盘", width: 820, height: 600, glyph: "di-spark", load: lazy(() => import("../os33/cosmos"), (m) => ({ body: m.renderCosmosStudio, init: (w) => m.initCosmosStudio(w, ctx) })) },
    { id: "arcade2048", title: "极光 2048", width: 480, height: 610, glyph: "di-play", load: lazy(() => import("../os33/arcade2048"), (m) => ({ body: m.renderArcade2048Studio, init: (w) => m.initArcade2048Studio(w, ctx) })) },
    { id: "charts", title: "极光数据图表工坊", width: 880, height: 590, glyph: "di-data", load: lazy(() => import("../os34/charts"), (m) => ({ body: m.renderChartsStudio, init: (w) => m.initChartsStudio(w, ctx) })) },
    { id: "lifelab", title: "康威生命游戏实验室", width: 780, height: 600, glyph: "di-spark", load: lazy(() => import("../os34/lifelab"), (m) => ({ body: m.renderLifeLabStudio, init: (w) => m.initLifeLabStudio(w, ctx) })) },
    { id: "minesweeper", title: "极光扫雷大师", width: 620, height: 590, glyph: "di-play", load: lazy(() => import("../os34/minesweeper"), (m) => ({ body: m.renderMinesweeperStudio, init: (w) => m.initMinesweeperStudio(w, ctx) })) },
    { id: "sheets", title: "极光公式表格工坊", width: 920, height: 620, glyph: "di-data", load: lazy(() => import("../os35/sheets"), (m) => ({ body: m.renderSheetsStudio, init: (w) => m.initSheetsStudio(w, ctx) })) },
    { id: "flashcards", title: "极光间隔记忆卡片", width: 860, height: 600, glyph: "di-reader", load: lazy(() => import("../os35/flashcards"), (m) => ({ body: m.renderFlashcardsStudio, init: (w) => m.initFlashcardsStudio(w, ctx) })) },
    { id: "qrtool", title: "离线二维码与文本工坊", width: 820, height: 590, glyph: "di-code", load: lazy(() => import("../os35/qrtool"), (m) => ({ body: m.renderQrTextStudio, init: (w) => m.initQrTextStudio(w, ctx) })) },
    { id: "finlab", title: "财务规划与科学计算工坊", width: 860, height: 610, glyph: "di-calc", load: lazy(() => import("../os35/finlab"), (m) => ({ body: m.renderFinLabStudio, init: (w) => m.initFinLabStudio(w, ctx) })) },
    { id: "resume", title: "极光简历与文档排版工坊", width: 1020, height: 660, glyph: "di-note", load: lazy(() => import("../os36/resume"), (m) => ({ body: m.renderResumeStudio, init: (w) => m.initResumeStudio(w, ctx) })) },
    { id: "colorlab", title: "极光色彩与设计令牌工坊", width: 900, height: 620, glyph: "di-themes", load: lazy(() => import("../os36/colorlab"), (m) => ({ body: m.renderColorLabStudio, init: (w) => m.initColorLabStudio(w, ctx) })) },
    { id: "diagram", title: "极光流程图与架构图工坊", width: 960, height: 640, glyph: "di-code", load: lazy(() => import("../os36/diagram"), (m) => ({ body: m.renderDiagramStudio, init: (w) => m.initDiagramStudio(w, ctx) })) },
    { id: "vaultbox", title: "本地加密与 2FA 保险箱", width: 840, height: 610, glyph: "di-security", load: lazy(() => import("../os36/vaultbox"), (m) => ({ body: m.renderVaultBoxStudio, init: (w) => m.initVaultBoxStudio(w, ctx) })) },
    { id: "datalab", title: "极光离线数据与统计工坊", width: 960, height: 640, glyph: "di-data", load: lazy(() => import("../os37/datalab"), (m) => ({ body: m.renderDataLabStudio, init: (w) => m.initDataLabStudio(w, ctx) })) },
    { id: "schemalab", title: "极光数据结构与 Cron/API 工坊", width: 940, height: 640, glyph: "di-code", load: lazy(() => import("../os37/schemalab"), (m) => ({ body: m.renderSchemaLabStudio, init: (w) => m.initSchemaLabStudio(w, ctx) })) },
    { id: "pdfstudio", title: "极光离线 PDF 与证件拼版工坊", width: 940, height: 640, glyph: "di-note", load: lazy(() => import("../os37/pdfstudio"), (m) => ({ body: m.renderPdfStudio, init: (w) => m.initPdfStudio(w, ctx) })) },
    { id: "timeline", title: "极光甘特图与里程碑排期工坊", width: 980, height: 640, glyph: "di-cal", load: lazy(() => import("../os37/timeline"), (m) => ({ body: m.renderTimelineStudio, init: (w) => m.initTimelineStudio(w, ctx) })) },
    { id: "audiolab", title: "极光离线音频剪辑与波形工坊", width: 920, height: 610, glyph: "di-music", load: lazy(() => import("../os38/audiolab"), (m) => ({ body: m.renderAudioLabStudio, init: (w) => m.initAudioLabStudio(w, ctx) })) },
    { id: "sqllab", title: "极光离线 SQL 与多表查询演练场", width: 980, height: 650, glyph: "di-data", load: lazy(() => import("../os38/sqllab"), (m) => ({ body: m.renderSqlLabStudio, init: (w) => m.initSqlLabStudio(w, ctx) })) },
    { id: "mathlab", title: "极光高等数学与函数绘图工坊", width: 960, height: 640, glyph: "di-calc", load: lazy(() => import("../os38/mathlab"), (m) => ({ body: m.renderMathLabStudio, init: (w) => m.initMathLabStudio(w, ctx) })) },
    { id: "hwtest", title: "极光外设与屏幕硬件检测台", width: 920, height: 620, glyph: "di-mon", load: lazy(() => import("../os38/hwtest"), (m) => ({ body: m.renderHwTestStudio, init: (w) => m.initHwTestStudio(w, ctx) })) },
    { id: "shotlab", title: "极光代码卡片、截图标注与长图工坊", width: 980, height: 650, glyph: "di-viewer", load: lazy(() => import("../os39/shotlab"), (m) => ({ body: m.renderShotLabStudio, init: (w) => m.initShotLabStudio(w, ctx) })) },
    { id: "netlab", title: "极光网络子网、IPv6 与安全头工坊", width: 960, height: 640, glyph: "di-net", load: lazy(() => import("../os39/netlab"), (m) => ({ body: m.renderNetLabStudio, init: (w) => m.initNetLabStudio(w, ctx) })) },
    { id: "typelab", title: "极光双语打字与代码盲打训练营", width: 920, height: 630, glyph: "di-code", load: lazy(() => import("../os39/typelab"), (m) => ({ body: m.renderTypeLabStudio, init: (w) => m.initTypeLabStudio(w, ctx) })) },
    { id: "ziplab", title: "极光离线 ZIP 归档与文件体检工坊", width: 940, height: 630, glyph: "di-files", load: lazy(() => import("../os39/ziplab"), (m) => ({ body: m.renderZipLabStudio, init: (w) => m.initZipLabStudio(w, ctx) })) },
    { id: "regexlab", title: "极光正则与日志解析实验室", width: 960, height: 650, glyph: "di-code", load: lazy(() => import("../os40/regexlab"), (m) => ({ body: m.renderRegexLabStudio, init: (w) => m.initRegexLabStudio(w, ctx) })) },
    { id: "csslab", title: "极光 CSS 布局与动效工坊", width: 960, height: 650, glyph: "di-theme", load: lazy(() => import("../os40/csslab"), (m) => ({ body: m.renderCssLabStudio, init: (w) => m.initCssLabStudio(w, ctx) })) },
    { id: "timelab", title: "极光全球时区与时间戳工坊", width: 960, height: 640, glyph: "di-clock", load: lazy(() => import("../os40/timelab"), (m) => ({ body: m.renderTimeLabStudio, init: (w) => m.initTimeLabStudio(w, ctx) })) },
    { id: "svglab", title: "极光矢量图形、徽章与 SVG 瘦身工坊", width: 940, height: 640, glyph: "di-viewer", load: lazy(() => import("../os40/svglab"), (m) => ({ body: m.renderSvgLabStudio, init: (w) => m.initSvgLabStudio(w, ctx) })) },
    { id: "invoicelab", title: "极光发票报价与收支账单工坊", width: 980, height: 650, glyph: "di-note", load: lazy(() => import("../os41/invoicelab"), (m) => ({ body: m.renderInvoiceLabStudio, init: (w) => m.initInvoiceLabStudio(w, ctx) })) },
    { id: "configlab", title: "极光配置与数据格式全能转换工坊", width: 960, height: 650, glyph: "di-code", load: lazy(() => import("../os41/configlab"), (m) => ({ body: m.renderConfigLabStudio, init: (w) => m.initConfigLabStudio(w, ctx) })) },
    { id: "geolab", title: "极光地理坐标、航线与日照工坊", width: 960, height: 650, glyph: "di-net", load: lazy(() => import("../os41/geolab"), (m) => ({ body: m.renderGeoLabStudio, init: (w) => m.initGeoLabStudio(w, ctx) })) },
    { id: "citelab", title: "极光文献引用、表格与排版清洗工坊", width: 960, height: 640, glyph: "di-note", load: lazy(() => import("../os41/citelab"), (m) => ({ body: m.renderCiteLabStudio, init: (w) => m.initCiteLabStudio(w, ctx) })) },
    { id: "apilab", title: "极光 API 调试与协议工坊", width: 980, height: 650, glyph: "di-net", load: lazy(() => import("../os42/apilab"), (m) => ({ body: m.renderApiLabStudio, init: (w) => m.initApiLabStudio(w, ctx) })) },
    { id: "fontlab", title: "极光字体排印与阅读舒适度工坊", width: 960, height: 650, glyph: "di-theme", load: lazy(() => import("../os42/fontlab"), (m) => ({ body: m.renderFontLabStudio, init: (w) => m.initFontLabStudio(w, ctx) })) },
    { id: "healthlab", title: "极光健康体能、配速与营养计算工坊", width: 960, height: 650, glyph: "di-clock", load: lazy(() => import("../os42/healthlab"), (m) => ({ body: m.renderHealthLabStudio, init: (w) => m.initHealthLabStudio(w, ctx) })) },
    { id: "okrlab", title: "极光理性决策、OKR 与复盘工坊", width: 980, height: 650, glyph: "di-note", load: lazy(() => import("../os42/okrlab"), (m) => ({ body: m.renderOkrLabStudio, init: (w) => m.initOkrLabStudio(w, ctx) })) },
    { id: "tripkit", title: "极光旅行清单、行程与行李筹备工坊", width: 980, height: 650, glyph: "di-cal", load: lazy(() => import("../os43/tripkit"), (m) => ({ body: m.renderTripKitStudio, init: (w) => m.initTripKitStudio(w, ctx) })) },
    { id: "cmdlab", title: "极光终端命令、Git 与 Docker 速查构造工坊", width: 980, height: 650, glyph: "di-term", load: lazy(() => import("../os43/cmdlab"), (m) => ({ body: m.renderCmdLabStudio, init: (w) => m.initCmdLabStudio(w, ctx) })) },
    { id: "promptlab", title: "极光 AI 提示词、Token 估算与上下文工程工坊", width: 980, height: 650, glyph: "di-spark", load: lazy(() => import("../os43/promptlab"), (m) => ({ body: m.renderPromptLabStudio, init: (w) => m.initPromptLabStudio(w, ctx) })) },
    { id: "cooklab", title: "极光智能食谱缩放、烘焙换算与备餐工坊", width: 960, height: 650, glyph: "di-calc", load: lazy(() => import("../os43/cooklab"), (m) => ({ body: m.renderCookLabStudio, init: (w) => m.initCookLabStudio(w, ctx) })) },
    { id: "subslab", title: "极光订阅账单、续费预警与数字资产台账", width: 980, height: 650, glyph: "di-data", load: lazy(() => import("../os44/subslab"), (m) => ({ body: m.renderSubsLabStudio, init: (w) => m.initSubsLabStudio(w, ctx) })) },
    { id: "musiclab", title: "极光乐理和弦、节拍器与吉他/钢琴指板工坊", width: 980, height: 660, glyph: "di-music", load: lazy(() => import("../os44/musiclab"), (m) => ({ body: m.renderMusicLabStudio, init: (w) => m.initMusicLabStudio(w, ctx) })) },
    { id: "statelab", title: "极光状态机、逻辑门与算法可视化实验室", width: 980, height: 660, glyph: "di-code", load: lazy(() => import("../os44/statelab"), (m) => ({ body: m.renderStateLabStudio, init: (w) => m.initStateLabStudio(w, ctx) })) },
    { id: "careerlab", title: "极光薪酬税后、期权估值与面试题库工坊", width: 980, height: 650, glyph: "di-calc", load: lazy(() => import("../os44/careerlab"), (m) => ({ body: m.renderCareerLabStudio, init: (w) => m.initCareerLabStudio(w, ctx) })) },
    { id: "photolab", title: "极光摄影曝光、景深光学与 EXIF 隐私清洗工坊", width: 960, height: 650, glyph: "di-viewer", load: lazy(() => import("../os44/photolab"), (m) => ({ body: m.renderPhotoLabStudio, init: (w) => m.initPhotoLabStudio(w, ctx) })) },
    { id: "homelab", title: "极光家居面积、装修预算与用电功率工坊", width: 960, height: 650, glyph: "di-tasks", load: lazy(() => import("../os44/homelab"), (m) => ({ body: m.renderHomeLabStudio, init: (w) => m.initHomeLabStudio(w, ctx) })) },

    {
      id: "perflab",
      title: "Performance Lab",
      width: 1000,
      height: 680,
      glyph: "di-mon",
      load: lazy(() => import("../quality/perflab"), (m) => ({ body: m.renderPerfLab, init: (w) => m.initPerfLab(w, ctx) })),
    },
    {
      id: "diagnostics",
      title: "System Diagnostics",
      width: 1040,
      height: 700,
      glyph: "di-security",
      load: lazy(() => import("../quality/diagnostics"), (m) => ({ body: m.renderDiagnostics, init: (w) => m.initDiagnostics(w, ctx) })),
    },
    {
      id: "control",
      title: "控制中心",
      width: 820,
      height: 600,
      glyph: "di-control",
      load: lazy(() => import("./control"), (m) => ({ body: m.renderControl, init: (w) => m.initControl(w, ctx, sys) })),
    },
    {
      id: "tasks",
      title: "任务与通知",
      width: 820,
      height: 600,
      glyph: "di-tasks",
      load: lazy(() => import("./tasks"), (m) => ({ body: m.renderTasks, init: (w) => m.initTasks(w, ctx) })),
    },
    {
      id: "playground",
      title: "游乐场",
      width: 900,
      height: 640,
      glyph: "di-play",
      load: lazy(() => import("./playground"), (m) => ({ body: m.renderPlayground, init: (w) => m.initPlayground(w, ctx) })),
    },
    {
      id: "datacenter",
      title: "数据中心",
      width: 880,
      height: 620,
      glyph: "di-data",
      load: lazy(() => import("./datacenter"), (m) => ({ body: m.renderDataCenter, init: (w) => m.initDataCenter(w, ctx) })),
    },
    {
      id: "notes",
      title: "Guandao Notes",
      width: 920,
      height: 600,
      glyph: "di-note",
      load: lazy(() => import("./apps/notes"), (m) => ({ body: m.renderNotes, init: (w) => m.initNotes(w, ctx) })),
    },
    {
      id: "calendar",
      title: "Guandao Calendar",
      width: 900,
      height: 620,
      glyph: "di-cal",
      load: lazy(() => import("./apps/calendar"), (m) => ({ body: m.renderCalendar, init: (w) => m.initCalendar(w, ctx) })),
    },
    {
      id: "files",
      title: "文件管理器",
      width: 900,
      height: 600,
      glyph: "di-files",
      load: lazy(() => import("./files"), (m) => ({ body: m.renderFiles, init: (w) => m.initFiles(w, ctx) })),
    },
    {
      id: "drive",
      title: "Guandao Cloud Drive",
      width: 1040,
      height: 680,
      glyph: "di-files",
      load: lazy(() => import("./drive"), (m) => ({ body: m.renderDrive, init: (w) => m.initDrive(w, ctx) })),
    },
    {
      id: "devices",
      title: "Guandao Devices",
      width: 1040,
      height: 680,
      glyph: "di-devices",
      load: lazy(() => import("./devices"), (m) => ({ body: m.renderDevices, init: (w) => m.initDevices(w, ctx) })),
    },
    {
      id: "backup",
      title: "Guandao Backup",
      width: 1060,
      height: 680,
      glyph: "di-backup",
      load: lazy(() => import("./backup"), (m) => ({ body: m.renderBackup, init: (w) => m.initBackup(w, ctx) })),
    },
    {
      id: "security",
      title: "Privacy & Security",
      width: 1080,
      height: 680,
      glyph: "di-security",
      load: lazy(() => import("./security"), (m) => ({ body: m.renderSecurity, init: (w) => m.initSecurity(w, ctx) })),
    },
    {
      id: "community",
      title: "Guandao Community",
      width: 1180,
      height: 740,
      glyph: "di-community",
      load: () => import("./community").then(async (m) => { await m.stylesReady; return { body: m.renderCommunity, init: (w) => m.initCommunity(w, ctx) }; }),
    },
    {
      id: "continuity",
      title: "接力中心",
      width: 1000,
      height: 690,
      glyph: "di-devices",
      load: lazy(() => import("../continuity/app"), (m) => ({ body: m.renderContinuity, init: (w) => m.initContinuity(w, ctx) })),
    },
    {
      id: "pm",
      title: "插件管理器",
      width: 980,
      height: 680,
      glyph: "di-widgets",
      load: lazy(() => import("../plugins/manager"), (m) => ({ body: m.renderPluginManager, init: (w) => m.initPluginManager(w, ctx) })),
    },
    {
      id: "pmarket",
      title: "插件市场",
      width: 1100,
      height: 720,
      glyph: "di-appcenter",
      load: lazy(() => import("../plugins/market"), (m) => ({ body: m.renderPluginMarket, init: (w) => m.initPluginMarket(w, ctx) })),
    },
    {
      id: "pdev",
      title: "开发者中心",
      width: 1080,
      height: 720,
      glyph: "di-themes",
      load: lazy(() => import("../plugins/developer"), (m) => ({ body: m.renderDeveloperCenter, init: (w) => m.initDeveloperCenter(w, ctx) })),
    },
    {
      id: "music",
      title: "Guandao Music",
      width: 720,
      height: 560,
      glyph: "di-music",
      load: lazy(() => import("./apps/music"), (m) => ({ body: m.renderMusic, init: (w) => m.initMusic(w, ctx) })),
    },
    {
      id: "gallery",
      title: "Guandao Gallery",
      width: 880,
      height: 600,
      glyph: "di-gallery",
      optional: true,
      load: lazy(() => import("./apps/gallery"), (m) => ({ body: m.renderGallery, init: (w) => m.initGallery(w, ctx) })),
    },
    {
      id: "reader",
      title: "Guandao Reader",
      width: 880,
      height: 620,
      glyph: "di-reader",
      optional: true,
      load: lazy(() => import("./apps/reader"), (m) => ({ body: m.renderReader, init: (w) => m.initReader(w, ctx) })),
    },
  ];

  for (const s of specs) {
    const spec = {
      id: s.id,
      title: s.title,
      width: s.width,
      height: s.height,
      glyph: s.glyph,
      body: s.render ?? (() => PLACEHOLDER),
      init: s.init,
      load: s.load,
    };
    sys.registerSpec(spec);
    // 直接注册：同名内置应用会被 1.9 的实现覆盖，旧 init 链不再执行
    ctx.registerApp(spec);
  }

  // 可选应用默认不装：真的从 APPS 里摘掉，不是只把按钮变灰
  const installState = readInstall();
  for (const s of specs) {
    if (!s.optional) continue;
    if (!installState.installed[s.id]) {
      delete ctx.APPS[s.id];
      delete ctx.APP_ICON[s.id];
    }
  }

  // 云端能力与系统工具不参与「安装 / 卸载」流程
  const ALWAYS_AVAILABLE = new Set([
    "drive",
    "devices",
    "backup",
    "security",
    "community",
    "pm",
    "pmarket",
    "pdev",
    "continuity",
    "perflab",
    "diagnostics",
    // 2.0~2.3 平台与效率应用：系统入口，不参与安装 / 卸载
    "systemcenter",
    "updatecenter",
    "market",
    "focus",
    "clock",
    "devtools",
    "habits",
    "sketch",
    "converter",
    "socialhub",
    "difflab",
    "passgen",
  ]);

  ctx.setDockFilter((id) => ALWAYS_AVAILABLE.has(id) || sys.isInstalled(id));
  ctx.setLaunchGuard((id) => {
    if (ALWAYS_AVAILABLE.has(id) || sys.isInstalled(id)) return false;
    // 插件应用由插件注册中心管理安装状态，不参与应用中心的安装流程
    if (id.startsWith("plugin:") && isPluginInstalled(id.slice("plugin:".length))) return false;
    ctx.toast("这个应用还没安装，去应用中心看看");
    ctx.openApp("appcenter");
    return true;
  });

  /* ---------------- 启动服务 ---------------- */
  initThemes(ctx);
  initPlugins(ctx);
  startContinuity(ctx);
  initWorkspaceShortcuts(ctx);
  initOs21Tiling(ctx);
  registerNewWidgets(ctx);
  initDesktop(ctx);

  // 1.9：自动备份不再阻塞开机。等浏览器空闲（或 4 秒后）再检查，
  // 避免首屏就要读 IndexedDB 并可能发起上传。
  const runAutoBackup = () => {
    void import("./datacenter")
      .then((m) => m.autoBackupOnBoot())
      .catch(() => undefined);
  };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof idle === "function") idle(runAutoBackup, { timeout: 4000 });
  else window.setTimeout(runAutoBackup, 4000);

  window.addEventListener("guandao:apps-change", () => {
    ctx.dock.render();
    document.querySelectorAll<HTMLElement>(".desk-icon[data-app]").forEach((node) => {
      const id = node.dataset.app ?? "";
      if (id && !sys.isInstalled(id)) node.remove();
    });
  });

  sys.restoreShortcuts();

  // 存储接近浏览器配额时提醒一次（每天最多一次）
  const storageWatch = () => {
    try {
      const used = ls.bytes();
      const limit = 4.2 * 1024 * 1024;
      if (used < limit) return;
      const key = "guandao.os14.storageWarn";
      const last = ls.str(key);
      // 用本地日做 key：UTC 日会让「每天一次」在本地 08:00 才翻页
      const today = todayKey();
      if (last === today) return;
      ls.setStr(key, today);
      ctx.pushNotif({
        icon: "▤",
        title: "本地存储快满了",
        body: `已用约 ${(used / 1024 / 1024).toFixed(1)} MB。可以到数据中心导出备份，再清理不需要的笔记或图片。`,
      });
    } catch {
      /* 忽略 */
    }
  };
  window.setTimeout(storageWatch, 9000);
  window.setInterval(storageWatch, 10 * 60 * 1000);

  const api = {
    version: VERSION,
    sys,
    ctx,
    /** 2.0 内核（启动完成后可用；失败时为 null） */
    core: () => getKernel(),
    isInstalled: sys.isInstalled,
    install: sys.install,
    uninstall: sys.uninstall,
    open: sys.open,
    /** 系统设置页：不受安装状态限制 */
    openDevices: () => ctx.openApp("devices"),
    openBackup: () => ctx.openApp("backup"),
    openSecurity: () => ctx.openApp("security"),
    openCommunity: () => ctx.openApp("community"),
    openPerfLab: () => ctx.openApp("perflab"),
    openDiagnostics: () => ctx.openApp("diagnostics"),
    terminal: terminalCommand,
    onOpen: bumpOpen,
    catalog: META_BY_ID,
    prefs: readPrefs,
  };
  (window as unknown as { GOS14?: typeof api }).GOS14 = api;

  /* ---------------- Guandao OS 2.0 · The Platform Era ----------------
     内核在 1.x 外壳之后启动：窗口系统、主题、组件都已经就绪，
     这样任何一个 Core 阶段失败都不会让桌面白屏。
     启动是异步的，`GOS20_READY` 可供 QA 与诊断等待。 */
  try {
    installOs20({ ctx, sys });
  } catch (error) {
    console.error("[Guandao OS 2.0] 内核启动失败", error);
  }

  return { ctx, sys, version: VERSION };
};

export { ls, escapeHtml, uid };