/**
 * Guandao OS 1.6 · 极光间隔记忆卡片（Aurora Flashcards — SM-2 间隔重复算法）
 *
 * 100% 纯 DOM + 零依赖 + 纯本地持久化：
 * - 标准 SM-2 记忆曲线调度算法（Again / Hard / Good / Easy 四档评分，精确预测下次复习间隔）
 * - 内置 3 套高价值实用初始卡组（共 30 张精选知识卡片：前端与算法面试 / Git & Linux 速查 / 科技职场英语）
 * - 沉浸式刷卡复习：Space 翻面、1/2/3/4 键盘快捷评分、可选提示展开、完成今日复习自动联动灵动岛
 * - 支持新建卡组、单卡增删改、批量极速导入（正面 | 背面 | 提示）、CSV/JSON 备份与未来 7 天复习负载柱状图
 */

import { ls, todayKey, uid, type Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";

export const FLASHCARDS_STORAGE_KEY = "guandao.os35.flashcards.v1";

export type ReviewRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  hint?: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueAt: number;
  createdAt: number;
}

export interface FlashcardDeck {
  id: string;
  name: string;
  emoji: string;
  cards: Flashcard[];
}

export interface FlashcardStore {
  v: 1;
  activeDeckId: string;
  reviewedToday: { day: string; count: number; correct: number };
  streakDays: number;
  lastStudyDay: string;
  decks: FlashcardDeck[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MIN_MS = 10 * 60 * 1000;

/* ============================================================
   标准 SM-2 间隔重复算法（纯函数，可单测）
   ============================================================ */

export function reviewCardSM2(card: Flashcard, rating: ReviewRating, now = Date.now()): Flashcard {
  const prevEf = Math.max(1.3, Number(card.easeFactor || 2.5));
  const prevInterval = Math.max(0, Number(card.intervalDays || 0));
  const prevReps = Math.max(0, Number(card.repetitions || 0));
  let ef = prevEf;
  let intervalDays = prevInterval;
  let repetitions = prevReps;
  let lapses = Number(card.lapses || 0);
  let dueAt = now;

  if (rating === 1) {
    // Again：重置复习次数，10 分钟后再次出现
    repetitions = 0;
    intervalDays = 0;
    lapses += 1;
    ef = Math.max(1.3, prevEf - 0.2);
    dueAt = now + TEN_MIN_MS;
  } else if (rating === 2) {
    // Hard：略微降低熟练度因子，缩短增量
    ef = Math.max(1.3, prevEf - 0.15);
    if (repetitions === 0) {
      intervalDays = 1;
    } else {
      intervalDays = Math.max(1, Math.round(Math.max(1, prevInterval) * 1.2));
    }
    repetitions = Math.max(1, repetitions);
    dueAt = now + intervalDays * DAY_MS;
  } else if (rating === 3) {
    // Good：标准 SM-2 推进
    repetitions += 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 6;
    else intervalDays = Math.max(1, Math.round(Math.max(1, prevInterval) * ef));
    dueAt = now + intervalDays * DAY_MS;
  } else {
    // Easy：提升熟练度因子，显著拉长间隔
    ef = Math.min(3.2, prevEf + 0.15);
    repetitions += 1;
    if (repetitions === 1) intervalDays = 4;
    else if (repetitions === 2) intervalDays = 10;
    else intervalDays = Math.max(2, Math.round(Math.max(1, prevInterval) * ef * 1.3));
    dueAt = now + intervalDays * DAY_MS;
  }

  return {
    ...card,
    easeFactor: Math.round(ef * 100) / 100,
    intervalDays,
    repetitions,
    lapses,
    dueAt,
  };
}

export function formatNextInterval(card: Flashcard, rating: ReviewRating): string {
  const next = reviewCardSM2(card, rating, 0);
  if (next.intervalDays === 0) return "10 分钟";
  if (next.intervalDays === 1) return "1 天";
  if (next.intervalDays < 30) return `${next.intervalDays} 天`;
  const months = Math.round((next.intervalDays / 30) * 10) / 10;
  return `${months} 个月`;
}

/** 批量解析「正面 | 背面 | 可选提示」或 TSV 行文本 */
export function parseBatchCards(text: string, now = Date.now()): Flashcard[] {
  const out: Flashcard[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.includes("\t") ? line.split("\t") : line.split("|");
    if (parts.length < 2) continue;
    const front = parts[0].trim();
    const back = parts[1].trim();
    const hint = parts[2]?.trim() || "";
    if (!front || !back) continue;
    out.push({
      id: uid(),
      front,
      back,
      hint,
      easeFactor: 2.5,
      intervalDays: 0,
      repetitions: 0,
      lapses: 0,
      dueAt: now,
      createdAt: now,
    });
  }
  return out;
}

export function cardsToTsv(cards: Flashcard[]): string {
  const esc = (s: string) => s.replace(/[\t\r\n]+/g, " ").trim();
  return cards.map((c) => `${esc(c.front)}\t${esc(c.back)}\t${esc(c.hint || "")}`).join("\n");
}

/* ============================================================
   3 套高价值实用初始卡组
   ============================================================ */

function mkCard(front: string, back: string, hint = ""): Flashcard {
  const now = Date.now();
  return {
    id: uid(),
    front,
    back,
    hint,
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    dueAt: now - 1000,
    createdAt: now,
  };
}

function defaultStore(): FlashcardStore {
  const techDeck: FlashcardDeck = {
    id: "deck-tech",
    name: "前端与算法高频题",
    emoji: "💻",
    cards: [
      mkCard("事件循环中 Microtask 与 Macrotask 的执行顺序？", "每执行完一个宏任务（script / setTimeout / I/O），都会清空当前所有微任务队列（Promise.then / queueMicrotask / MutationObserver），再进行渲染并取下一个宏任务。", "Promise vs setTimeout"),
      mkCard("浏览器强制重排（Reflow）的常见触发属性？", "读取 offsetWidth / clientHeight / scrollTop / getBoundingClientRect() / getComputedStyle() 等几何布局信息会触发同步重排，应避免在循环中读写交替。", "GPU 动画优先 transform + opacity"),
      mkCard("HTTP 缓存中 Cache-Control: no-cache 与 no-store 的区别？", "no-cache 允许本地存储副本，但每次使用前必须向源站协商验证（ETag / Last-Modified）；no-store 彻底禁止任何中间层或浏览器缓存。", "协商缓存 vs 禁止缓存"),
      mkCard("TCP 三次握手为什么不能简化为两次？", "防止已失效的旧 SYN 连接请求滞留网络后突然到达服务端，导致服务端单方面建立空连接并长期浪费资源。", "历史连接防呆"),
      mkCard("快速排序的平均与最坏时间复杂度及优化手段？", "平均 O(n log n)，最坏 O(n²)（有序输入选首元素作基准）。可通过三数取中、随机化枢轴与小数组切插入排序规避最坏情况。", "Pivot 选择"),
      mkCard("TypeScript 中 unknown 与 any 的核心区别？", "any 会关闭类型检查；unknown 是类型安全的顶层类型，在对其执行操作前必须先进行类型收窄（typeof / instanceof / 类型守卫）。", "类型安全"),
      mkCard("XSS 防护的三大核心原则？", "1) 优先纯 DOM textContent / 模板自动转义，禁用未清洗的 innerHTML；2) 严格校验 URL 协议只允许 https/http；3) 部署严格 CSP 禁止内联脚本与 eval。", "DOM + URL + CSP"),
      mkCard("HTTPS 握手为何同时采用非对称加密与对称加密？", "非对称加密（ECDHE/RSA）安全交换会话密钥与验证证书身份，随后的业务数据使用对称加密（AES-GCM/ChaCha20）获得极高吞吐与低延迟。", "密钥交换 + 数据传输"),
      mkCard("什么是尾递归与动态规划的状态压缩？", "状态压缩利用滚动数组只保留上一行/前两项状态，将二维 DP 空间复杂度从 O(n·m) 降至 O(m) 或 O(1)。", "空间换时间逆向优化"),
      mkCard("debounce（防抖）与 throttle（节流）分别适合什么场景？", "防抖在停止触发 N ms 后才执行（搜索联想、窗口 resize 结算）；节流保证每 N ms 最多执行一次（滚动加载、高频拖拽）。", "高频事件控制"),
    ],
  };

  const cliDeck: FlashcardDeck = {
    id: "deck-cli",
    name: "Git & Linux 速查",
    emoji: "⌨️",
    cards: [
      mkCard("Git：撤销最近一次 commit 但保留代码改动在工作区？", "git reset --soft HEAD~1（保留在暂存区）或 git reset --mixed HEAD~1（保留在工作区未暂存）。", "慎用 --hard"),
      mkCard("Git：把指定某一个 commit 精准搬运到当前分支？", "git cherry-pick <commit-hash>（可加 -n 只应用改动不自动提交）。", "单提交移植"),
      mkCard("Git：找回误删分支或 reset --hard 丢掉的提交？", "git reflog 查看 HEAD 历史操作记录，找到目标 hash 后 git checkout -b recover <hash>。", "时光机"),
      mkCard("Git：暂存当前未完成修改并附带说明备注？", "git stash push -m \"备注说明\"；恢复并删除栈顶用 git stash pop。", "临时切分支"),
      mkCard("Linux：实时追踪日志文件末尾并高亮关键词？", "tail -f app.log | grep --color=auto \"ERROR\"", "日志排障"),
      mkCard("Linux：快速查看当前目录各子文件夹磁盘占用排行？", "du -sh * | sort -hr | head -n 15", "磁盘告警排查"),
      mkCard("Linux：查找占用 8080 端口的进程 PID？", "lsof -i :8080 或 ss -tulpn | grep 8080", "端口冲突"),
      mkCard("Linux：批量查找所有 .ts 文件中包含 TODO 的行？", "rg \"TODO\" -g \"*.ts\" 或 grep -rn --include=\"*.ts\" \"TODO\" .", "代码检索"),
      mkCard("curl：调试 POST JSON 接口并同时打印响应头？", "curl -i -X POST https://api.example.com -H \"Content-Type: application/json\" -d '{\"ok\":true}'", "-i 显示响应头"),
      mkCard("SSH：免密登录远程服务器最快的公钥部署命令？", "ssh-copy-id -i ~/.ssh/id_ed25519.pub user@host", "Ed25519 密钥"),
    ],
  };

  const engDeck: FlashcardDeck = {
    id: "deck-eng",
    name: "科技职场高频英语",
    emoji: "🌍",
    cards: [
      mkCard("idempotent", "幂等的 — 同一操作执行一次或多次，系统最终状态保持一致（如 PUT / DELETE 请求）。", "API 设计"),
      mkCard("trade-off", "权衡 / 取舍 — 例：There is a classic trade-off between latency and throughput.", "架构评审"),
      mkCard("bottleneck", "瓶颈 — 限制整条流水线或系统吞吐上限的关键环节。", "性能优化"),
      mkCard("graceful degradation", "优雅降级 — 部分依赖不可用时，核心功能仍以简化形态平稳运行而不崩溃。", "高可用设计"),
      mkCard("mitigate", "缓解 / 降低风险 — 例：Rate limiting helps mitigate brute-force attacks.", "安全文档"),
      mkCard("deprecated", "已弃用 — 仍兼容但不再推荐，未来大版本将被移除。", "变更日志"),
      mkCard("sanity check", "基础合理性核查 — 快速确认核心逻辑或环境没有明显低级错误。", "上线前自检"),
      mkCard("bottleneck / regression", "regression：回归问题 — 新改动导致原本正常的功能重新出错。", "测试术语"),
      mkCard("single source of truth (SSOT)", "单一事实来源 — 关键配置或版本号只在一处定义，避免多处复制产生漂移。", "工程架构"),
      mkCard("deterministic", "确定性的 — 相同输入必然产生完全相同的输出，不依赖随机时间或竞态。", "可复现测试"),
    ],
  };

  return {
    v: 1,
    activeDeckId: techDeck.id,
    reviewedToday: { day: todayKey(), count: 0, correct: 0 },
    streakDays: 0,
    lastStudyDay: "",
    decks: [techDeck, cliDeck, engDeck],
  };
}

function loadStore(): FlashcardStore {
  const saved = ls.get<FlashcardStore | null>(FLASHCARDS_STORAGE_KEY, null);
  if (saved && saved.v === 1 && Array.isArray(saved.decks) && saved.decks.length > 0) {
    if (saved.reviewedToday?.day !== todayKey()) {
      saved.reviewedToday = { day: todayKey(), count: 0, correct: 0 };
    }
    return saved;
  }
  return defaultStore();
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

/* ============================================================
   桌面应用挂载（100% 纯 DOM）
   ============================================================ */

export function mountFlashcardsApp(root: HTMLElement, ctx: Ctx): () => void {
  root.replaceChildren();
  const store = loadStore();
  type Mode = "study" | "manage" | "stats";
  let mode: Mode = "study";
  let flipped = false;
  let hintOpen = false;
  let searchQuery = "";

  const save = () => ls.set(FLASHCARDS_STORAGE_KEY, store);
  const currentDeck = () => store.decks.find((d) => d.id === store.activeDeckId) || store.decks[0];

  const getDueCards = (deck: FlashcardDeck): Flashcard[] => {
    const now = Date.now();
    return deck.cards.filter((c) => c.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
  };

  const wrap = el("div", { class: "os35-flashcards" });
  wrap.style.cssText =
    "display:grid;grid-template-columns:220px 1fr;height:100%;background:linear-gradient(155deg,rgba(15,23,42,.94),rgba(30,27,75,.88));color:#f1f5f9;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;";

  // 左侧卡组栏
  const sidebar = el("aside");
  sidebar.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px;border-right:1px solid rgba(148,163,184,.2);background:rgba(2,6,23,.42);overflow:auto;";

  // 右侧主工作区
  const main = el("section");
  main.style.cssText = "display:flex;flex-direction:column;overflow:hidden;";

  const topBar = el("div");
  topBar.style.cssText =
    "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid rgba(148,163,184,.18);background:rgba(15,23,42,.5);";

  const content = el("div");
  content.style.cssText = "flex:1;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px;";

  main.append(topBar, content);
  wrap.append(sidebar, main);
  root.append(wrap);

  const btnStyle =
    "padding:5px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(255,255,255,.06);color:inherit;font-size:12px;cursor:pointer;";

  const renderSidebar = () => {
    sidebar.replaceChildren();
    const header = el("div");
    header.style.cssText = "display:flex;align-items:center;justify-content:space-between;";
    const hTitle = el("strong", undefined, "📇 记忆卡组");
    hTitle.style.cssText = "font-size:13.5px;";
    const addDeckBtn = el("button", { type: "button" }, "+ 新建");
    addDeckBtn.style.cssText =
      "padding:2px 8px;border-radius:8px;border:1px solid rgba(56,189,248,.4);background:rgba(56,189,248,.16);color:#7dd3fc;font-size:11px;cursor:pointer;";
    addDeckBtn.addEventListener("click", () => {
      const name = window.prompt("输入新卡组名称（如：考研政治 / Rust 语法）");
      if (!name || !name.trim()) return;
      const next: FlashcardDeck = { id: uid(), name: name.trim().slice(0, 28), emoji: "📘", cards: [] };
      store.decks.push(next);
      store.activeDeckId = next.id;
      mode = "manage";
      save();
      renderAll();
      ctx.toast(`已创建卡组「${next.name}」`);
    });
    header.append(hTitle, addDeckBtn);
    sidebar.append(header);

    // 今日概览
    const summary = el("div");
    summary.style.cssText =
      "padding:8px 10px;border-radius:12px;background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.22);font-size:11.5px;display:flex;flex-direction:column;gap:3px;";
    const acc =
      store.reviewedToday.count > 0
        ? Math.round((store.reviewedToday.correct / store.reviewedToday.count) * 100)
        : 100;
    summary.append(
      el("div", undefined, `今日复习：${store.reviewedToday.count} 张 · 正确率 ${acc}%`),
      el("div", undefined, `连续学习：${store.streakDays} 天 🔥`),
    );
    sidebar.append(summary);

    // 卡组列表
    const list = el("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:6px;flex:1;";
    for (const deck of store.decks) {
      const active = deck.id === store.activeDeckId;
      const dueCount = getDueCards(deck).length;
      const mastered = deck.cards.filter((c) => c.intervalDays >= 6).length;
      const item = el("button", { type: "button" });
      item.style.cssText = `text-align:left;padding:9px 10px;border-radius:12px;border:1px solid ${
        active ? "#38bdf8" : "rgba(148,163,184,.18)"
      };background:${active ? "rgba(56,189,248,.2)" : "rgba(255,255,255,.04)"};color:inherit;cursor:pointer;display:flex;flex-direction:column;gap:4px;`;
      const row1 = el("div");
      row1.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;";
      const nameEl = el("strong", undefined, `${deck.emoji} ${deck.name}`);
      nameEl.style.cssText = "font-size:12.5px;";
      const dueTag = el("span", undefined, dueCount > 0 ? `${dueCount} 待学` : "已清空");
      dueTag.style.cssText = `font-size:10.5px;padding:1px 6px;border-radius:999px;background:${
        dueCount > 0 ? "rgba(251,191,36,.22)" : "rgba(52,211,153,.2)"
      };color:${dueCount > 0 ? "#fde68a" : "#6ee7b7"};`;
      row1.append(nameEl, dueTag);
      const row2 = el("div", undefined, `共 ${deck.cards.length} 张 · 已掌握 ${mastered}`);
      row2.style.cssText = "font-size:11px;opacity:.75;";
      item.append(row1, row2);
      item.addEventListener("click", () => {
        store.activeDeckId = deck.id;
        flipped = false;
        hintOpen = false;
        save();
        renderAll();
      });
      list.append(item);
    }
    sidebar.append(list);
  };

  const renderTopBar = () => {
    const deck = currentDeck();
    topBar.replaceChildren();
    const title = el("div");
    title.style.cssText = "display:flex;align-items:center;gap:8px;";
    const strong = el("strong", undefined, `${deck.emoji} ${deck.name}`);
    strong.style.cssText = "font-size:14px;";
    const sub = el("span", undefined, `待复习 ${getDueCards(deck).length} / 共 ${deck.cards.length}`);
    sub.style.cssText = "font-size:11.5px;opacity:.8;";
    title.append(strong, sub);

    const tabs = el("div");
    tabs.style.cssText = "display:flex;gap:6px;";
    const modes: Array<{ id: Mode; label: string }> = [
      { id: "study", label: "🎯 沉浸复习" },
      { id: "manage", label: "✏️ 卡片管理" },
      { id: "stats", label: "📈 记忆曲线" },
    ];
    for (const m of modes) {
      const b = el("button", { type: "button" }, m.label);
      const active = mode === m.id;
      b.style.cssText = active
        ? "padding:5px 11px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:12px;font-weight:700;cursor:pointer;"
        : btnStyle;
      b.addEventListener("click", () => {
        mode = m.id;
        flipped = false;
        hintOpen = false;
        renderAll();
      });
      tabs.append(b);
    }
    topBar.append(title, tabs);
  };

  const applyRating = (card: Flashcard, rating: ReviewRating) => {
    const deck = currentDeck();
    const idx = deck.cards.findIndex((c) => c.id === card.id);
    if (idx < 0) return;
    deck.cards[idx] = reviewCardSM2(card, rating);

    const day = todayKey();
    if (store.reviewedToday.day !== day) {
      store.reviewedToday = { day, count: 0, correct: 0 };
    }
    store.reviewedToday.count += 1;
    if (rating >= 3) store.reviewedToday.correct += 1;
    if (store.lastStudyDay !== day) {
      store.streakDays += 1;
      store.lastStudyDay = day;
    }

    flipped = false;
    hintOpen = false;
    save();

    if (getDueCards(deck).length === 0) {
      ctx.toast(`🎉 已完成「${deck.name}」今日全部待复习卡片！`);
      window.dispatchEvent(
        new CustomEvent("guandao:island", {
          detail: { icon: "📇", title: "今日记忆卡组已清空", subtitle: `${deck.name} · 今日已学 ${store.reviewedToday.count} 张` },
        }),
      );
    }
    renderAll();
  };

  const renderStudyMode = () => {
    const deck = currentDeck();
    const due = getDueCards(deck);
    content.replaceChildren();

    if (!due.length) {
      const emptyCard = el("div");
      emptyCard.style.cssText =
        "margin:auto;max-width:420px;padding:28px 24px;border-radius:18px;background:rgba(15,23,42,.56);border:1px solid rgba(52,211,153,.35);text-align:center;display:flex;flex-direction:column;gap:12px;";
      const h = el("strong", undefined, "🎉 今日待复习卡片已全部完成！");
      h.style.cssText = "font-size:16px;color:#6ee7b7;";
      const p = el(
        "div",
        undefined,
        `SM-2 算法已为「${deck.name}」中的所有卡片安排好下次最佳记忆时机。你也可以强制提前温习或添加新卡片。`,
      );
      p.style.cssText = "font-size:12.5px;opacity:.85;line-height:1.6;";
      const row = el("div");
      row.style.cssText = "display:flex;justify-content:center;gap:8px;flex-wrap:wrap;";
      const extraBtn = el("button", { type: "button" }, "🔁 提前温习本组");
      extraBtn.style.cssText =
        "padding:7px 14px;border-radius:10px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:12.5px;font-weight:700;cursor:pointer;";
      extraBtn.addEventListener("click", () => {
        const now = Date.now();
        for (const c of deck.cards) c.dueAt = Math.min(c.dueAt, now - 1000);
        save();
        renderAll();
      });
      const addBtn = el("button", { type: "button" }, "➕ 添加新卡片");
      addBtn.style.cssText = btnStyle;
      addBtn.addEventListener("click", () => {
        mode = "manage";
        renderAll();
      });
      row.append(extraBtn, addBtn);
      emptyCard.append(h, p, row);
      content.append(emptyCard);
      return;
    }

    const card = due[0];
    const progress = el("div");
    progress.style.cssText = "display:flex;align-items:center;justify-content:space-between;font-size:12px;opacity:.82;";
    progress.append(
      el("span", undefined, `剩余待学：${due.length} 张 · 当前熟练因子 EF ${card.easeFactor.toFixed(2)}`),
      el("span", undefined, "快捷键：Space 翻面 · 1~4 评分"),
    );

    const flashBox = el("div");
    flashBox.style.cssText =
      "flex:1;min-height:240px;padding:24px 26px;border-radius:20px;background:linear-gradient(145deg,rgba(30,41,59,.78),rgba(15,23,42,.88));border:1px solid rgba(148,163,184,.28);display:flex;flex-direction:column;justify-content:center;gap:14px;cursor:pointer;box-shadow:0 14px 36px rgba(2,6,23,.35);";

    const sideTag = el("span", undefined, flipped ? "✨ 答案解析（背面）" : "❓ 提问（正面）");
    sideTag.style.cssText = `align-self:flex-start;font-size:11px;padding:3px 9px;border-radius:999px;background:${
      flipped ? "rgba(52,211,153,.2)" : "rgba(56,189,248,.2)"
    };color:${flipped ? "#6ee7b7" : "#7dd3fc"};`;

    const frontText = el("div", undefined, card.front);
    frontText.style.cssText = "font-size:18px;font-weight:700;line-height:1.55;white-space:pre-wrap;";
    flashBox.append(sideTag, frontText);

    if (!flipped && card.hint) {
      if (hintOpen) {
        const hintEl = el("div", undefined, `💡 提示：${card.hint}`);
        hintEl.style.cssText =
          "padding:8px 12px;border-radius:10px;background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.28);font-size:12.5px;color:#fde68a;";
        flashBox.append(hintEl);
      } else {
        const hintBtn = el("button", { type: "button" }, "💡 查看提示");
        hintBtn.style.cssText = "align-self:flex-start;" + btnStyle;
        hintBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          hintOpen = true;
          renderStudyMode();
        });
        flashBox.append(hintBtn);
      }
    }

    if (flipped) {
      const divider = el("div");
      divider.style.cssText = "height:1px;background:rgba(148,163,184,.24);";
      const backText = el("div", undefined, card.back);
      backText.style.cssText = "font-size:14.5px;line-height:1.7;color:#e2e8f0;white-space:pre-wrap;";
      flashBox.append(divider, backText);
    }

    flashBox.addEventListener("click", () => {
      if (!flipped) {
        flipped = true;
        renderStudyMode();
      }
    });

    const actions = el("div");
    actions.style.cssText = "display:flex;gap:8px;justify-content:center;flex-wrap:wrap;";
    if (!flipped) {
      const revealBtn = el("button", { type: "button" }, "👀 显示答案（Space）");
      revealBtn.style.cssText =
        "padding:10px 26px;border-radius:12px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:13.5px;font-weight:700;cursor:pointer;";
      revealBtn.addEventListener("click", () => {
        flipped = true;
        renderStudyMode();
      });
      actions.append(revealBtn);
    } else {
      const ratings: Array<{ r: ReviewRating; label: string; color: string }> = [
        { r: 1, label: "1 忘记", color: "rgba(248,113,113,.24)" },
        { r: 2, label: "2 困难", color: "rgba(251,191,36,.22)" },
        { r: 3, label: "3 良好", color: "rgba(56,189,248,.24)" },
        { r: 4, label: "4 轻松", color: "rgba(52,211,153,.24)" },
      ];
      for (const spec of ratings) {
        const b = el("button", { type: "button" });
        b.style.cssText = `flex:1;min-width:105px;padding:8px 10px;border-radius:12px;border:1px solid rgba(148,163,184,.26);background:${spec.color};color:#fff;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px;`;
        const l1 = el("strong", undefined, spec.label);
        l1.style.cssText = "font-size:13px;";
        const l2 = el("span", undefined, formatNextInterval(card, spec.r));
        l2.style.cssText = "font-size:11px;opacity:.85;";
        b.append(l1, l2);
        b.addEventListener("click", () => applyRating(card, spec.r));
        actions.append(b);
      }
    }

    content.append(progress, flashBox, actions);
  };

  const renderManageMode = () => {
    const deck = currentDeck();
    content.replaceChildren();

    const inputStyle =
      "padding:7px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.55);color:#f8fafc;font-size:12.5px;";

    // 添加单张卡片表单
    const form = el("div");
    form.style.cssText =
      "padding:12px;border-radius:14px;background:rgba(15,23,42,.5);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:8px;";
    const fTitle = el("strong", undefined, "➕ 添加记忆卡片（支持单条或批量「正面 | 背面 | 提示」）");
    fTitle.style.cssText = "font-size:12.5px;";

    const row = el("div");
    row.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
    const frontIn = el("input", { type: "text", placeholder: "正面（问题 / 单词 / 命令）" }) as HTMLInputElement;
    frontIn.style.cssText = inputStyle;
    const backIn = el("input", { type: "text", placeholder: "背面（答案 / 释义 / 用法）" }) as HTMLInputElement;
    backIn.style.cssText = inputStyle;
    row.append(frontIn, backIn);

    const row2 = el("div");
    row2.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
    const hintIn = el("input", { type: "text", placeholder: "可选提示语" }) as HTMLInputElement;
    hintIn.style.cssText = `${inputStyle}flex:1;`;
    const addBtn = el("button", { type: "button" }, "添加卡片");
    addBtn.style.cssText =
      "padding:7px 14px;border-radius:9px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#fff;font-size:12px;font-weight:700;cursor:pointer;";
    addBtn.addEventListener("click", () => {
      const f = frontIn.value.trim();
      const b = backIn.value.trim();
      if (!f || !b) {
        ctx.toast("请填写正面问题与背面答案");
        return;
      }
      deck.cards.unshift(mkCard(f, b, hintIn.value.trim()));
      save();
      frontIn.value = "";
      backIn.value = "";
      hintIn.value = "";
      renderAll();
      ctx.toast("已添加新卡片到当前卡组");
    });
    row2.append(hintIn, addBtn);

    const batchArea = el("textarea", {
      rows: "2",
      placeholder: "批量粘贴导入（每行一条）：正面 | 背面 | 可选提示",
    }) as HTMLTextAreaElement;
    batchArea.style.cssText = `${inputStyle}resize:vertical;font-family:inherit;`;

    const batchRow = el("div");
    batchRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
    const batchBtn = el("button", { type: "button" }, "⚡ 批量导入");
    batchBtn.style.cssText = btnStyle;
    batchBtn.addEventListener("click", () => {
      const parsed = parseBatchCards(batchArea.value);
      if (!parsed.length) {
        ctx.toast("未解析到有效卡片，请使用「正面 | 背面」格式");
        return;
      }
      deck.cards.unshift(...parsed);
      batchArea.value = "";
      save();
      renderAll();
      ctx.toast(`成功批量导入 ${parsed.length} 张记忆卡片`);
    });
    const exportTsvBtn = el("button", { type: "button" }, "📤 导出 Anki TSV");
    exportTsvBtn.style.cssText = btnStyle;
    exportTsvBtn.addEventListener("click", () => {
      const tsv = "\uFEFF" + cardsToTsv(deck.cards);
      downloadBlob(`${deck.name}-flashcards.tsv`, new Blob([tsv], { type: "text/tab-separated-values;charset=utf-8" }));
      ctx.toast("已导出 Anki 兼容 TSV 词库文件");
    });
    const exportJsonBtn = el("button", { type: "button" }, "💾 备份全部 JSON");
    exportJsonBtn.style.cssText = btnStyle;
    exportJsonBtn.addEventListener("click", () => {
      downloadBlob(
        "guandao-flashcards-backup.json",
        new Blob([JSON.stringify(store, null, 2)], { type: "application/json;charset=utf-8" }),
      );
      ctx.toast("已导出全部卡组与学习进度 JSON");
    });
    batchRow.append(batchBtn, exportTsvBtn, exportJsonBtn);
    form.append(fTitle, row, row2, batchArea, batchRow);

    // 搜索与列表
    const searchIn = el("input", { type: "search", placeholder: "搜索本卡组正背面内容…" }) as HTMLInputElement;
    searchIn.value = searchQuery;
    searchIn.style.cssText = inputStyle;
    searchIn.addEventListener("input", () => {
      searchQuery = searchIn.value.trim().toLowerCase();
      renderManageList();
    });

    const listBox = el("div");
    listBox.style.cssText = "display:flex;flex-direction:column;gap:7px;";

    const renderManageList = () => {
      listBox.replaceChildren();
      const filtered = deck.cards.filter(
        (c) => !searchQuery || c.front.toLowerCase().includes(searchQuery) || c.back.toLowerCase().includes(searchQuery),
      );
      if (!filtered.length) {
        listBox.append(el("div", undefined, "当前卡组暂无匹配卡片"));
        return;
      }
      for (const c of filtered) {
        const rowCard = el("div");
        rowCard.style.cssText =
          "padding:9px 11px;border-radius:11px;background:rgba(15,23,42,.46);border:1px solid rgba(148,163,184,.18);display:flex;align-items:flex-start;justify-content:space-between;gap:10px;";
        const left = el("div");
        left.style.cssText = "display:flex;flex-direction:column;gap:3px;min-width:0;";
        const f = el("strong", undefined, c.front);
        f.style.cssText = "font-size:12.5px;";
        const b = el("div", undefined, c.back);
        b.style.cssText = "font-size:12px;opacity:.82;";
        const meta = el(
          "div",
          undefined,
          `复习 ${c.repetitions} 次 · 间隔 ${c.intervalDays} 天 · EF ${c.easeFactor.toFixed(2)}`,
        );
        meta.style.cssText = "font-size:10.5px;opacity:.65;";
        left.append(f, b, meta);

        const delBtn = el("button", { type: "button" }, "删除");
        delBtn.style.cssText =
          "padding:3px 8px;border-radius:8px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.1);color:#fca5a5;font-size:11px;cursor:pointer;flex-shrink:0;";
        delBtn.addEventListener("click", () => {
          deck.cards = deck.cards.filter((x) => x.id !== c.id);
          save();
          renderAll();
        });
        rowCard.append(left, delBtn);
        listBox.append(rowCard);
      }
    };

    renderManageList();
    content.append(form, searchIn, listBox);
  };

  const renderStatsMode = () => {
    const deck = currentDeck();
    content.replaceChildren();
    const now = Date.now();

    const total = deck.cards.length;
    const dueNow = deck.cards.filter((c) => c.dueAt <= now).length;
    const learning = deck.cards.filter((c) => c.repetitions > 0 && c.intervalDays < 6).length;
    const mastered = deck.cards.filter((c) => c.intervalDays >= 6).length;

    const kpiRow = el("div");
    kpiRow.style.cssText = "display:grid;grid-template-columns:repeat(4,1fr);gap:8px;";
    const kpis = [
      { label: "总卡片数", value: String(total), color: "#38bdf8" },
      { label: "当前待复习", value: String(dueNow), color: "#fbbf24" },
      { label: "巩固学习中", value: String(learning), color: "#a855f7" },
      { label: "已熟练掌握", value: String(mastered), color: "#34d399" },
    ];
    for (const k of kpis) {
      const box = el("div");
      box.style.cssText =
        "padding:12px;border-radius:14px;background:rgba(15,23,42,.52);border:1px solid rgba(148,163,184,.2);text-align:center;";
      const val = el("div", undefined, k.value);
      val.style.cssText = `font-size:22px;font-weight:800;color:${k.color};`;
      const lbl = el("div", undefined, k.label);
      lbl.style.cssText = "font-size:11.5px;opacity:.78;margin-top:4px;";
      box.append(val, lbl);
      kpiRow.append(box);
    }

    // 未来 7 天复习负载柱状图
    const chartBox = el("div");
    chartBox.style.cssText =
      "padding:14px;border-radius:16px;background:rgba(15,23,42,.52);border:1px solid rgba(148,163,184,.2);display:flex;flex-direction:column;gap:10px;";
    const cTitle = el("strong", undefined, "📅 未来 7 天间隔复习负载预测");
    cTitle.style.cssText = "font-size:13px;";

    const counts: number[] = [];
    for (let d = 0; d < 7; d++) {
      const start = d === 0 ? 0 : now + d * DAY_MS;
      const end = now + (d + 1) * DAY_MS;
      counts.push(deck.cards.filter((c) => c.dueAt >= start && c.dueAt < end).length);
    }
    const maxCount = Math.max(1, ...counts);

    const bars = el("div");
    bars.style.cssText = "display:grid;grid-template-columns:repeat(7,1fr);gap:8px;align-items:end;height:140px;padding-top:12px;";
    const labels = ["今天", "+1天", "+2天", "+3天", "+4天", "+5天", "+6天"];
    counts.forEach((cnt, i) => {
      const col = el("div");
      col.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end;";
      const numEl = el("span", undefined, String(cnt));
      numEl.style.cssText = "font-size:11px;opacity:.85;";
      const bar = el("div");
      const pct = Math.max(6, Math.round((cnt / maxCount) * 100));
      bar.style.cssText = `width:70%;height:${pct}%;border-radius:8px 8px 4px 4px;background:linear-gradient(180deg,#38bdf8,#a855f7);`;
      const lbl = el("span", undefined, labels[i]);
      lbl.style.cssText = "font-size:11px;opacity:.75;";
      col.append(numEl, bar, lbl);
      bars.append(col);
    });
    chartBox.append(cTitle, bars);

    content.append(kpiRow, chartBox);
  };

  const renderAll = () => {
    renderSidebar();
    renderTopBar();
    if (mode === "study") renderStudyMode();
    else if (mode === "manage") renderManageMode();
    else renderStatsMode();
  };

  // 键盘快捷键（仅当窗口内交互且非输入框焦点时响应）
  const onKeyDown = (ev: KeyboardEvent) => {
    if (!root.isConnected || mode !== "study") return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const win = root.closest(".window");
    if (win && !win.classList.contains("is-active") && !win.contains(document.activeElement)) return;
    const due = getDueCards(currentDeck());
    if (!due.length) return;
    if (ev.code === "Space" && !flipped) {
      ev.preventDefault();
      flipped = true;
      renderStudyMode();
    } else if (flipped && ["1", "2", "3", "4"].includes(ev.key)) {
      ev.preventDefault();
      applyRating(due[0], Number(ev.key) as ReviewRating);
    }
  };
  window.addEventListener("keydown", onKeyDown);

  renderAll();
  return () => window.removeEventListener("keydown", onKeyDown);
}

export const renderFlashcardsStudio = () =>
  `<div class="os35-host" data-os35-flashcards style="height:100%;overflow:hidden;"></div>`;

export const initFlashcardsStudio = (win: HTMLElement, ctx: Ctx) => {
  const host = win.querySelector<HTMLElement>("[data-os35-flashcards]") || win;
  return mountFlashcardsApp(host, ctx);
};
