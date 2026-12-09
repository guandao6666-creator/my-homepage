/**
 * Guandao OS 1.5 · 星河点歌台共享互动面板（桌面社交中心 + 移动端伴侣复用）
 *
 * 100% 纯 DOM API 构建，零 innerHTML / 零直接 URL 赋值：
 * - 按最热同频 / 最新推荐与 6 种音乐风格浏览社区共听歌单
 * - 内置 Web Audio 氛围和弦试听预览（按曲风合成对应和弦进行）
 * - 支持「🎧 同频共鸣」点亮、推荐新曲（可选 https 外链）与下架本人推荐
 */

import * as api from "../community/api";

export interface JukeboxViewOptions {
  loggedIn: boolean;
  compact?: boolean;
  onToast?: (msg: string) => void;
  onLoginRequired?: () => void;
}

const GENRES: Array<{ id: api.JukeboxGenreKey; emoji: string; label: string; chord: number[] }> = [
  { id: "lofi", emoji: "🌙", label: "Lo-Fi 氛围", chord: [261.63, 311.13, 392.0, 466.16] },
  { id: "indie", emoji: "🎸", label: "独立民谣", chord: [293.66, 369.99, 440.0, 587.33] },
  { id: "synth", emoji: "🎹", label: "电子合成", chord: [220.0, 261.63, 329.63, 493.88] },
  { id: "anime", emoji: "✨", label: "动漫原声", chord: [329.63, 415.3, 493.88, 659.25] },
  { id: "pop", emoji: "🎤", label: "华语流行", chord: [261.63, 329.63, 392.0, 523.25] },
  { id: "classic", emoji: "🎻", label: "纯音乐", chord: [246.94, 329.63, 392.0, 493.88] },
];

function playGenreChord(genreId: api.JukeboxGenreKey): void {
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ac = new AudioCtor();
    const spec = GENRES.find((g) => g.id === genreId) || GENRES[0];
    const now = ac.currentTime;
    spec.chord.forEach((freq, i) => {
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = genreId === "synth" ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.0001, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.09, now + i * 0.08 + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 1.1);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 1.15);
    });
    window.setTimeout(() => void ac.close().catch(() => {}), 1600);
  } catch {
    // 忽略音频环境受限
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

export function mountJukeboxPanel(container: HTMLElement, opts: JukeboxViewOptions): void {
  container.replaceChildren();
  const toast = (m: string) => opts.onToast?.(m);

  type JukeMode = "hot" | "latest" | "add";
  let mode: JukeMode = "hot";
  let genreFilter: api.JukeboxGenreKey | "" = "";
  let addGenre: api.JukeboxGenreKey = "lofi";

  const wrap = el("div", { class: "gd-jukebox-panel" });
  wrap.style.cssText =
    "display:flex;flex-direction:column;gap:10px;padding:12px 14px;border-radius:16px;background:linear-gradient(145deg,rgba(52,211,153,.10),rgba(56,189,248,.10));border:1px solid rgba(148,163,184,.24);";

  const head = el("div");
  head.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
  const titleBox = el("div");
  titleBox.style.cssText = "display:flex;align-items:center;gap:8px;";
  const title = el("strong", undefined, "🎵 星河点歌台");
  title.style.cssText = "font-size:14px;";
  const badge = el("span", undefined, "歌单加载中…");
  badge.style.cssText =
    "font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(52,211,153,.18);opacity:.88;";
  titleBox.append(title, badge);

  const nav = el("div");
  nav.style.cssText = "display:inline-flex;gap:4px;flex-wrap:wrap;";
  const navSpecs: Array<{ id: JukeMode; label: string }> = [
    { id: "hot", label: "🔥 最热同频" },
    { id: "latest", label: "✨ 最新推荐" },
    { id: "add", label: "➕ 我要点歌" },
  ];
  const navBtns = new Map<JukeMode, HTMLButtonElement>();
  const styleNav = () => {
    for (const s of navSpecs) {
      const b = navBtns.get(s.id);
      if (!b) continue;
      const active = mode === s.id;
      b.style.cssText = active
        ? "padding:4px 10px;border-radius:9px;border:none;background:linear-gradient(135deg,#34d399,#38bdf8);color:#0f172a;font-size:11.5px;font-weight:700;cursor:pointer;"
        : "padding:4px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.25);background:rgba(255,255,255,.05);color:inherit;font-size:11.5px;cursor:pointer;";
    }
  };
  for (const s of navSpecs) {
    const b = el("button", { type: "button" }, s.label);
    b.addEventListener("click", () => switchMode(s.id));
    navBtns.set(s.id, b);
    nav.append(b);
  }
  head.append(titleBox, nav);

  const body = el("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:8px;";
  wrap.append(head, body);
  container.append(wrap);

  const refreshStats = async () => {
    try {
      const st = await api.getJukeboxStats();
      badge.textContent = `${st.totalTracks} 首推荐 · ${st.totalVibes} 次同频`;
    } catch {
      badge.textContent = "点歌台已就绪";
    }
  };

  const renderTrackCard = (item: api.JukeboxTrackItem): HTMLElement => {
    const card = el("div");
    card.style.cssText =
      "padding:10px 12px;border-radius:14px;background:rgba(15,23,42,.42);border:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:6px;";

    const top = el("div");
    top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;";
    const heading = el("strong", undefined, `${item.genreEmoji} ${item.title} — ${item.artist}`);
    heading.style.cssText = "font-size:13px;";
    const tag = el("span", undefined, `#${item.genreLabel}`);
    tag.style.cssText =
      "font-size:10.5px;padding:2px 7px;border-radius:999px;background:rgba(56,189,248,.14);opacity:.85;";
    top.append(heading, tag);
    card.append(top);

    if (item.note) {
      const note = el("div", undefined, `「${item.note}」`);
      note.style.cssText = "font-size:12.5px;opacity:.88;line-height:1.5;";
      card.append(note);
    }

    const foot = el("div");
    foot.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;opacity:.85;";
    const who = el("span", undefined, `推荐人：${item.author.displayName}`);
    const acts = el("div");
    acts.style.cssText = "display:inline-flex;gap:6px;flex-wrap:wrap;";

    const previewBtn = el("button", { type: "button" }, "🎹 氛围和弦");
    previewBtn.style.cssText =
      "padding:3px 9px;border-radius:999px;border:1px solid rgba(56,189,248,.35);background:rgba(56,189,248,.12);color:inherit;font-size:11px;cursor:pointer;";
    previewBtn.addEventListener("click", () => {
      playGenreChord(item.genre);
      toast(`正在试听「${item.title}」的 ${item.genreLabel} 氛围和弦`);
    });
    acts.append(previewBtn);

    if (item.linkUrl && item.linkUrl.startsWith("https://")) {
      const linkBtn = el("button", { type: "button" }, "🔗 去试听");
      linkBtn.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(52,211,153,.35);background:rgba(52,211,153,.12);color:inherit;font-size:11px;cursor:pointer;";
      linkBtn.addEventListener("click", () => {
        window.open(item.linkUrl, "_blank", "noopener,noreferrer");
      });
      acts.append(linkBtn);
    }

    const vibeBtn = el("button", { type: "button" }, `${item.vibedByMe ? "🎧" : "🤍"} 同频 ${item.vibeCount}`);
    vibeBtn.style.cssText =
      "padding:3px 9px;border-radius:999px;border:1px solid rgba(244,114,182,.35);background:rgba(244,114,182,.14);color:inherit;font-size:11px;cursor:pointer;";
    vibeBtn.addEventListener("click", async () => {
      if (!opts.loggedIn) {
        toast("登录后即可点亮同频共鸣");
        opts.onLoginRequired?.();
        return;
      }
      try {
        const res = await api.toggleJukeboxVibe(item.id);
        item.vibedByMe = res.vibedByMe;
        item.vibeCount = res.vibeCount;
        vibeBtn.textContent = `${item.vibedByMe ? "🎧" : "🤍"} 同频 ${item.vibeCount}`;
        void refreshStats();
      } catch (e) {
        toast((e as Error).message || "操作失败");
      }
    });
    acts.append(vibeBtn);

    if (item.isOwn) {
      const delBtn = el("button", { type: "button" }, "下架");
      delBtn.style.cssText =
        "padding:3px 9px;border-radius:999px;border:1px solid rgba(248,113,113,.35);background:rgba(248,113,113,.1);color:inherit;font-size:11px;cursor:pointer;";
      delBtn.addEventListener("click", async () => {
        try {
          await api.deleteJukeboxTrack(item.id);
          toast("已下架这首推荐曲目");
          void refreshStats();
          void renderList(mode === "latest" ? "latest" : "hot");
        } catch (e) {
          toast((e as Error).message || "下架失败");
        }
      });
      acts.append(delBtn);
    }

    foot.append(who, acts);
    card.append(foot);
    return card;
  };

  const renderList = async (sort: "hot" | "latest") => {
    body.replaceChildren();
    const filterRow = el("div");
    filterRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const allChip = el("button", { type: "button" }, "全部风格");
    allChip.style.cssText = `padding:3px 8px;border-radius:999px;border:1px solid ${genreFilter === "" ? "#34d399" : "rgba(148,163,184,.25)"};background:${genreFilter === "" ? "rgba(52,211,153,.2)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
    allChip.addEventListener("click", () => {
      genreFilter = "";
      void renderList(sort);
    });
    filterRow.append(allChip);
    for (const g of GENRES) {
      const active = genreFilter === g.id;
      const b = el("button", { type: "button" }, `${g.emoji} ${g.label}`);
      b.style.cssText = `padding:3px 8px;border-radius:999px;border:1px solid ${active ? "#34d399" : "rgba(148,163,184,.25)"};background:${active ? "rgba(52,211,153,.2)" : "transparent"};color:inherit;font-size:11px;cursor:pointer;`;
      b.addEventListener("click", () => {
        genreFilter = g.id;
        void renderList(sort);
      });
      filterRow.append(b);
    }
    const listBox = el("div", undefined, "正在读取星河歌单…");
    listBox.style.cssText = "display:flex;flex-direction:column;gap:8px;font-size:12px;";
    body.append(filterRow, listBox);

    try {
      const res = await api.listJukeboxTracks({ sort, genre: genreFilter });
      listBox.replaceChildren();
      if (!res.items.length) {
        const empty = el("div", undefined, "点歌台还空着，点击「我要点歌」分享你的单曲循环吧 🎵");
        empty.style.cssText = "padding:12px;text-align:center;opacity:.8;";
        listBox.append(empty);
        return;
      }
      for (const item of res.items) listBox.append(renderTrackCard(item));
    } catch {
      listBox.textContent = "加载歌单失败，请稍后重试";
    }
  };

  const renderAddForm = () => {
    body.replaceChildren();
    const form = el("form");
    form.style.cssText = "display:flex;flex-direction:column;gap:8px;";

    const genreRow = el("div");
    genreRow.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;";
    const renderGenres = () => {
      genreRow.replaceChildren();
      for (const g of GENRES) {
        const active = addGenre === g.id;
        const b = el("button", { type: "button" }, `${g.emoji} ${g.label}`);
        b.style.cssText = `padding:3px 9px;border-radius:999px;border:1px solid ${active ? "#34d399" : "rgba(148,163,184,.25)"};background:${active ? "rgba(52,211,153,.22)" : "transparent"};color:inherit;font-size:11.5px;cursor:pointer;`;
        b.addEventListener("click", () => {
          addGenre = g.id;
          renderGenres();
        });
        genreRow.append(b);
      }
    };
    renderGenres();

    const row1 = el("div");
    row1.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";
    const titleInp = el("input", { type: "text", maxlength: "60", placeholder: "歌曲名（必填）", required: "true" });
    const artistInp = el("input", { type: "text", maxlength: "50", placeholder: "歌手 / 乐队（必填）", required: "true" });
    const noteInp = el("input", { type: "text", maxlength: "180", placeholder: "一句话安利理由（选填）" });
    const linkInp = el("input", { type: "url", maxlength: "300", placeholder: "可选试听外链（仅支持 https://）" });
    for (const inp of [titleInp, artistInp, noteInp, linkInp]) {
      inp.style.cssText =
        "padding:7px 10px;border-radius:9px;border:1px solid rgba(148,163,184,.28);background:rgba(15,23,42,.55);color:inherit;font-size:12px;width:100%;box-sizing:border-box;";
    }
    row1.append(titleInp, artistInp);

    const submitBtn = el("button", { type: "submit" }, "🎵 投入星河歌单");
    submitBtn.style.cssText =
      "align-self:flex-end;padding:7px 16px;border-radius:10px;border:none;background:linear-gradient(135deg,#34d399,#38bdf8);color:#0f172a;font-size:12.5px;font-weight:700;cursor:pointer;";

    form.append(genreRow, row1, noteInp, linkInp, submitBtn);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!opts.loggedIn) {
        toast("登录后即可在星河点歌台推荐歌曲");
        opts.onLoginRequired?.();
        return;
      }
      submitBtn.disabled = true;
      try {
        await api.createJukeboxTrack({
          title: titleInp.value.trim(),
          artist: artistInp.value.trim(),
          genre: addGenre,
          note: noteInp.value.trim(),
          linkUrl: linkInp.value.trim(),
        });
        toast("🎵 推荐成功，已加入星河共听歌单！");
        window.dispatchEvent(
          new CustomEvent("guandao:island-toast", {
            detail: { title: "星河点歌台", body: `新推荐：${titleInp.value.trim()} — ${artistInp.value.trim()}`, accent: "#34d399" },
          }),
        );
        window.dispatchEvent(new CustomEvent("guandao:jukebox-updated"));
        void refreshStats();
        switchMode("latest");
      } catch (err) {
        toast((err as Error).message || "推荐失败");
      } finally {
        submitBtn.disabled = false;
      }
    });
    body.append(form);
  };

  const switchMode = (next: JukeMode) => {
    mode = next;
    styleNav();
    if (mode === "add") renderAddForm();
    else void renderList(mode);
  };

  void refreshStats();
  switchMode("hot");
}
