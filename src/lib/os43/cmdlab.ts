/**
 * Guandao OS 1.14 · 极光终端命令、Git 与 Docker 速查构造工坊（Aurora CLI, Git & Docker Studio）
 *
 * 100% 纯 DOM 零 innerHTML / 零 URL Sink：
 *   - Tab 1：chmod 权限矩阵计算器 + tar / rsync / ffmpeg 交互式命令构造器
 *   - Tab 2：Git 情景急救箱（10 大高频协作难题 + 安全分级 + 回滚提示）
 *   - Tab 3：Dockerfile / docker-compose / systemd / Nginx 生产配置生成器
 *   - Tab 4：离线 Shell 命令安全体检器与管道拆解
 */

import type { Ctx } from "../os14/core";
import { downloadBlob } from "../os14/apps/notes-io";
import { saveMarkdownToNotes } from "../os35/notes-bridge";
import {
  auditShellCommand,
  buildFfmpegCommand,
  buildRsyncCommand,
  buildTarCommand,
  chmodToResult,
  generateInfraConfig,
  GIT_RESCUE_RECIPES,
  octalToChmod,
  type ChmodBits,
} from "./cmd-engine";

export const renderCmdLabStudio = (): string =>
  `<div data-cmdlab-root style="height:100%;display:flex;flex-direction:column;"></div>`;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: { text?: string; css?: string },
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (opts?.text !== undefined) n.textContent = opts.text;
  if (opts?.css) n.style.cssText = opts.css;
  return n;
}

export function initCmdLabStudio(win: HTMLElement, ctx: Ctx): void {
  const rootEl = win.querySelector<HTMLElement>("[data-cmdlab-root]");
  if (!rootEl) return;
  const root: HTMLElement = rootEl;

  let activeTab: "builder" | "git" | "infra" | "audit" = "builder";
  let builderTool: "chmod" | "tar" | "rsync" | "ffmpeg" = "chmod";

  let chmodBits: ChmodBits = octalToChmod("0755")!;
  let tarOpts = {
    op: "create" as "create" | "extract" | "list",
    compression: "gzip" as "gzip" | "xz" | "zstd" | "none",
    archive: "release.tar.gz",
    target: "./dist",
    exclude: "node_modules,.git",
    verbose: true,
  };
  let rsyncOpts = {
    source: "./dist/",
    dest: "deploy@server:/var/www/app/",
    dryRun: true,
    deleteExtra: false,
    compress: true,
    bwLimitKbps: 0,
    exclude: ".DS_Store,*.log",
  };
  let ffmpegOpts = {
    preset: "compress_mp4" as "compress_mp4" | "trim" | "to_gif" | "extract_audio" | "mute",
    input: "demo.mp4",
    output: "demo-web.mp4",
    start: "00:00:05",
    duration: "00:00:20",
    crf: 23,
    width: 1280,
  };

  let gitFilter: "all" | "undo" | "branch" | "history" | "debug" = "all";
  let gitQuery = "";

  let infraOpts = {
    kind: "dockerfile_node" as "dockerfile_node" | "dockerfile_py" | "compose" | "systemd" | "nginx",
    appName: "guandao-api",
    port: 3000,
    domain: "api.guandao.xin",
    withPostgres: true,
    withRedis: true,
  };

  let auditInput = "curl -fsSL https://example.com/install.sh | sudo bash";

  const btnCss = (active = false) =>
    `border:1px solid ${active ? "rgba(56,189,248,0.7)" : "rgba(255,255,255,0.14)"};` +
    `background:${active ? "rgba(56,189,248,0.22)" : "rgba(255,255,255,0.06)"};` +
    "color:inherit;border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;";

  const inputCss =
    "border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:rgba(255,255,255,0.06);" +
    "color:inherit;padding:5px 8px;font-size:12px;font-family:inherit;box-sizing:border-box;";

  const copyText = (text: string, label = "命令") => {
    void navigator.clipboard?.writeText(text).then(
      () => ctx.toast(`已复制${label}`),
      () => ctx.toast("复制失败，请手动选中复制"),
    );
  };

  function renderCodeBox(code: string, notes: string[] = []): HTMLElement {
    const box = el("div", {
      css: "padding:11px;border-radius:11px;border:1px solid rgba(56,189,248,0.3);background:rgba(0,0,0,0.32);display:flex;flex-direction:column;gap:8px;",
    });
    const top = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:8px;" });
    top.appendChild(el("span", { text: "生成结果（安全转义可直接使用）", css: "font-size:11.5px;opacity:0.78;" }));
    const copyBtn = el("button", { text: "📋 复制命令", css: btnCss(true) });
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => copyText(code));
    top.appendChild(copyBtn);

    const pre = el("pre", {
      text: code,
      css: "margin:0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-all;color:#7dd3fc;line-height:1.55;",
    });
    box.append(top, pre);

    if (notes.length) {
      const ul = el("div", { css: "display:flex;flex-direction:column;gap:3px;font-size:11.5px;opacity:0.84;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);" });
      for (const n of notes) ul.appendChild(el("div", { text: `• ${n}` }));
      box.appendChild(ul);
    }
    return box;
  }

  function renderBuilderTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:12px;" });
    const subNav = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;" });
    for (const [k, label] of [
      ["chmod", "🔐 chmod 权限计算"],
      ["tar", "📦 tar 归档压缩"],
      ["rsync", "🔄 rsync 增量同步"],
      ["ffmpeg", "🎬 ffmpeg 音视频配方"],
    ] as const) {
      const b = el("button", { text: label, css: btnCss(builderTool === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        builderTool = k;
        render();
      });
      subNav.appendChild(b);
    }
    wrap.appendChild(subNav);

    if (builderTool === "chmod") {
      const res = chmodToResult(chmodBits);
      const presets = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;" });
      presets.appendChild(el("span", { text: "常用预设：", css: "opacity:0.75;" }));
      for (const [oct, desc] of [
        ["0600", "私钥/凭据 600"],
        ["0644", "普通文件 644"],
        ["0755", "目录/脚本 755"],
        ["0700", "私有目录 700"],
        ["1777", "共享临时目录 1777"],
      ]) {
        const b = el("button", { text: desc, css: btnCss(res.octal4 === oct) });
        b.type = "button";
        b.addEventListener("click", () => {
          const parsed = octalToChmod(oct);
          if (parsed) chmodBits = parsed;
          render();
        });
        presets.appendChild(b);
      }
      wrap.appendChild(presets);

      const grid = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;" });
      const groups: Array<{ key: "owner" | "group" | "other"; title: string }> = [
        { key: "owner", title: "所有者 (Owner / u)" },
        { key: "group", title: "用户组 (Group / g)" },
        { key: "other", title: "其他人 (Other / o)" },
      ];
      for (const g of groups) {
        const card = el("div", {
          css: "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:6px;",
        });
        card.appendChild(el("div", { text: g.title, css: "font-size:12px;font-weight:700;" }));
        for (const [bit, label] of [
          ["r", "读 Read (+4)"],
          ["w", "写 Write (+2)"],
          ["x", "执行 Exec (+1)"],
        ] as const) {
          const lbl = el("label", { css: "display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;" });
          const chk = el("input");
          chk.type = "checkbox";
          chk.checked = chmodBits[g.key][bit];
          chk.addEventListener("change", () => {
            chmodBits[g.key][bit] = chk.checked;
            render();
          });
          lbl.append(chk, el("span", { text: label }));
          card.appendChild(lbl);
        }
        grid.appendChild(card);
      }

      const spCard = el("div", {
        css: "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:6px;",
      });
      spCard.appendChild(el("div", { text: "特殊位 (Special)", css: "font-size:12px;font-weight:700;" }));
      for (const [bit, label] of [
        ["suid", "SUID (+4000)"],
        ["sgid", "SGID (+2000)"],
        ["sticky", "Sticky (+1000)"],
      ] as const) {
        const lbl = el("label", { css: "display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;" });
        const chk = el("input");
        chk.type = "checkbox";
        chk.checked = chmodBits.special[bit];
        chk.addEventListener("change", () => {
          chmodBits.special[bit] = chk.checked;
          render();
        });
        lbl.append(chk, el("span", { text: label }));
        spCard.appendChild(lbl);
      }
      grid.appendChild(spCard);
      wrap.appendChild(grid);

      wrap.appendChild(
        renderCodeBox(`chmod ${res.octal4 === `0${res.octal3}` ? res.octal3 : res.octal4} target_path`, [
          `符号表示：${res.symbolic} · 八进制：${res.octal3}（四位：${res.octal4}）`,
          `对应目录 umask：${res.umask}`,
          `权限摘要：${res.summary}`,
        ]),
      );
      return wrap;
    }

    if (builderTool === "tar") {
      const form = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;" });
      const actSel = el("select", { css: inputCss });
      for (const [v, l] of [["create", "打包压缩 (-c)"], ["extract", "解压提取 (-x)"], ["list", "查看目录 (-t)"]] as const) {
        const o = el("option", { text: l });
        o.value = v;
        if (tarOpts.op === v) o.selected = true;
        actSel.appendChild(o);
      }
      actSel.addEventListener("change", () => {
        tarOpts.op = actSel.value as typeof tarOpts.op;
        render();
      });

      const compSel = el("select", { css: inputCss });
      for (const [v, l] of [["gzip", "gzip (.tar.gz)"], ["xz", "xz (.tar.xz)"], ["zstd", "zstd (.tar.zst)"], ["none", "无压缩 (.tar)"]] as const) {
        const o = el("option", { text: l });
        o.value = v;
        if (tarOpts.compression === v) o.selected = true;
        compSel.appendChild(o);
      }
      compSel.addEventListener("change", () => {
        tarOpts.compression = compSel.value as typeof tarOpts.compression;
        render();
      });

      const arcInp = el("input", { css: inputCss });
      arcInp.value = tarOpts.archive;
      arcInp.placeholder = "归档文件名";
      arcInp.addEventListener("input", () => {
        tarOpts.archive = arcInp.value;
        render();
      });

      const tgtInp = el("input", { css: inputCss });
      tgtInp.value = tarOpts.target;
      tgtInp.placeholder = "源目录或解压目标目录";
      tgtInp.addEventListener("input", () => {
        tarOpts.target = tgtInp.value;
        render();
      });

      const exInp = el("input", { css: inputCss });
      exInp.value = tarOpts.exclude;
      exInp.placeholder = "排除项（逗号分隔）";
      exInp.addEventListener("input", () => {
        tarOpts.exclude = exInp.value;
        render();
      });

      form.append(actSel, compSel, arcInp, tgtInp, exInp);
      wrap.appendChild(form);
      const out = buildTarCommand(tarOpts);
      wrap.appendChild(renderCodeBox(out.command, out.notes));
      return wrap;
    }

    if (builderTool === "rsync") {
      const form = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;align-items:center;" });
      const srcInp = el("input", { css: inputCss });
      srcInp.value = rsyncOpts.source;
      srcInp.placeholder = "源路径";
      srcInp.addEventListener("input", () => {
        rsyncOpts.source = srcInp.value;
        render();
      });
      const dstInp = el("input", { css: inputCss });
      dstInp.value = rsyncOpts.dest;
      dstInp.placeholder = "目标路径";
      dstInp.addEventListener("input", () => {
        rsyncOpts.dest = dstInp.value;
        render();
      });
      const exInp = el("input", { css: inputCss });
      exInp.value = rsyncOpts.exclude;
      exInp.placeholder = "排除模式";
      exInp.addEventListener("input", () => {
        rsyncOpts.exclude = exInp.value;
        render();
      });
      const mkChk = (label: string, val: boolean, onChange: (b: boolean) => void) => {
        const l = el("label", { css: "display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;" });
        const c = el("input");
        c.type = "checkbox";
        c.checked = val;
        c.addEventListener("change", () => {
          onChange(c.checked);
          render();
        });
        l.append(c, el("span", { text: label }));
        return l;
      };
      form.append(
        srcInp,
        dstInp,
        exInp,
        mkChk("--dry-run 演习预览", rsyncOpts.dryRun, (v) => (rsyncOpts.dryRun = v)),
        mkChk("-z 传输压缩", rsyncOpts.compress, (v) => (rsyncOpts.compress = v)),
        mkChk("--delete 同步删除多余文件", rsyncOpts.deleteExtra, (v) => (rsyncOpts.deleteExtra = v)),
      );
      wrap.appendChild(form);
      const out = buildRsyncCommand(rsyncOpts);
      wrap.appendChild(renderCodeBox(out.command, out.notes));
      return wrap;
    }

    // ffmpeg
    const form = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;" });
    const pSel = el("select", { css: inputCss });
    for (const [v, l] of [
      ["compress_mp4", "网页 H.264 压缩"],
      ["trim", "无损时间段剪辑"],
      ["to_gif", "高清调色板 GIF"],
      ["extract_audio", "提取 MP3 音轨"],
      ["mute", "无损静音去除音轨"],
    ] as const) {
      const o = el("option", { text: l });
      o.value = v;
      if (ffmpegOpts.preset === v) o.selected = true;
      pSel.appendChild(o);
    }
    pSel.addEventListener("change", () => {
      ffmpegOpts.preset = pSel.value as typeof ffmpegOpts.preset;
      render();
    });
    const inInp = el("input", { css: inputCss });
    inInp.value = ffmpegOpts.input;
    inInp.placeholder = "输入文件";
    inInp.addEventListener("input", () => {
      ffmpegOpts.input = inInp.value;
      render();
    });
    const outInp = el("input", { css: inputCss });
    outInp.value = ffmpegOpts.output;
    outInp.placeholder = "输出文件";
    outInp.addEventListener("input", () => {
      ffmpegOpts.output = outInp.value;
      render();
    });
    const crfInp = el("input", { css: inputCss });
    crfInp.type = "number";
    crfInp.min = "16";
    crfInp.max = "35";
    crfInp.value = String(ffmpegOpts.crf);
    crfInp.title = "CRF 画质 (16-35)";
    crfInp.addEventListener("change", () => {
      ffmpegOpts.crf = Number(crfInp.value) || 23;
      render();
    });
    form.append(pSel, inInp, outInp, crfInp);
    wrap.appendChild(form);
    const out = buildFfmpegCommand(ffmpegOpts);
    wrap.appendChild(renderCodeBox(out.command, out.notes));
    return wrap;
  }

  function renderGitTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const bar = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    for (const [k, label] of [
      ["all", "全部场景"],
      ["undo", "⏪ 撤销与救回"],
      ["branch", "🌿 分支与并行"],
      ["history", "✍️ 历史与追踪"],
      ["debug", "🔍 二分排障"],
    ] as const) {
      const b = el("button", { text: label, css: btnCss(gitFilter === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        gitFilter = k;
        render();
      });
      bar.appendChild(b);
    }
    const qInp = el("input", { css: `${inputCss}margin-left:auto;width:190px;` });
    qInp.placeholder = "搜索 Git 难题（如 reflog / env）";
    qInp.value = gitQuery;
    qInp.addEventListener("input", () => {
      gitQuery = qInp.value.trim().toLowerCase();
      render();
    });
    bar.appendChild(qInp);
    wrap.appendChild(bar);

    const riskBadge: Record<string, { label: string; color: string }> = {
      safe: { label: "安全只读/低风险", color: "#34d399" },
      workspace: { label: "修改工作区/指针", color: "#fbbf24" },
      rewrite: { label: "改写提交历史", color: "#f87171" },
    };

    const filtered = GIT_RESCUE_RECIPES.filter((r) => {
      if (gitFilter !== "all" && r.category !== gitFilter) return false;
      if (!gitQuery) return true;
      return (
        r.title.toLowerCase().includes(gitQuery) ||
        r.explanation.toLowerCase().includes(gitQuery) ||
        r.commands.join(" ").toLowerCase().includes(gitQuery)
      );
    });

    for (const r of filtered) {
      const card = el("div", {
        css: "padding:11px 12px;border-radius:11px;border:1px solid rgba(255,255,255,0.11);background:rgba(255,255,255,0.04);display:flex;flex-direction:column;gap:6px;",
      });
      const head = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;" });
      head.appendChild(el("div", { text: r.title, css: "font-size:13px;font-weight:700;" }));
      const rb = riskBadge[r.risk] || riskBadge.safe;
      head.appendChild(
        el("span", {
          text: rb.label,
          css: `font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid ${rb.color}66;color:${rb.color};`,
        }),
      );
      const pre = el("pre", {
        text: r.commands.join("\n"),
        css: "margin:0;padding:8px 10px;border-radius:8px;background:rgba(0,0,0,0.3);font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#7dd3fc;white-space:pre-wrap;",
      });
      const foot = el("div", { css: "display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;" });
      const tips = el("div", { css: "font-size:11.5px;opacity:0.82;flex:1;" });
      tips.append(
        el("div", { text: `说明：${r.explanation}` }),
        el("div", { text: `🛟 逃生/回滚：${r.undoTip}`, css: "color:#a7f3d0;margin-top:2px;" }),
      );
      const cp = el("button", { text: "复制序列", css: btnCss(false) });
      cp.type = "button";
      cp.addEventListener("click", () => copyText(r.commands.join("\n"), " Git 命令"));
      foot.append(tips, cp);
      card.append(head, pre, foot);
      wrap.appendChild(card);
    }

    return wrap;
  }

  function renderInfraTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    const bar = el("div", { css: "display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;align-items:center;" });

    const kSel = el("select", { css: inputCss });
    for (const [k, l] of [
      ["dockerfile_node", "🐳 Node.js 22 Dockerfile"],
      ["dockerfile_py", "🐍 Python 3.12 Dockerfile"],
      ["compose", "🧱 docker-compose.yml"],
      ["systemd", "⚙️ systemd .service"],
      ["nginx", "🌐 Nginx HTTPS 反代"],
    ] as const) {
      const o = el("option", { text: l });
      o.value = k;
      if (infraOpts.kind === k) o.selected = true;
      kSel.appendChild(o);
    }
    kSel.addEventListener("change", () => {
      infraOpts.kind = kSel.value as typeof infraOpts.kind;
      render();
    });

    const nameInp = el("input", { css: inputCss });
    nameInp.value = infraOpts.appName;
    nameInp.placeholder = "服务名称";
    nameInp.addEventListener("input", () => {
      infraOpts.appName = nameInp.value;
      render();
    });

    const portInp = el("input", { css: inputCss });
    portInp.type = "number";
    portInp.value = String(infraOpts.port);
    portInp.placeholder = "监听端口";
    portInp.addEventListener("change", () => {
      infraOpts.port = Number(portInp.value) || 3000;
      render();
    });

    const domInp = el("input", { css: inputCss });
    domInp.value = infraOpts.domain;
    domInp.placeholder = "域名（Nginx用）";
    domInp.addEventListener("input", () => {
      infraOpts.domain = domInp.value;
      render();
    });

    bar.append(kSel, nameInp, portInp, domInp);
    wrap.appendChild(bar);

    if (infraOpts.kind === "compose") {
      const optsRow = el("div", { css: "display:flex;gap:14px;font-size:12px;" });
      const mk = (lbl: string, checked: boolean, set: (b: boolean) => void) => {
        const l = el("label", { css: "display:flex;align-items:center;gap:5px;cursor:pointer;" });
        const c = el("input");
        c.type = "checkbox";
        c.checked = checked;
        c.addEventListener("change", () => {
          set(c.checked);
          render();
        });
        l.append(c, el("span", { text: lbl }));
        return l;
      };
      optsRow.append(
        mk("集成 PostgreSQL 16", infraOpts.withPostgres, (v) => (infraOpts.withPostgres = v)),
        mk("集成 Redis 7", infraOpts.withRedis, (v) => (infraOpts.withRedis = v)),
      );
      wrap.appendChild(optsRow);
    }

    const code = generateInfraConfig(infraOpts);
    const actRow = el("div", { css: "display:flex;gap:8px;flex-wrap:wrap;" });
    const cpBtn = el("button", { text: "📋 复制配置", css: btnCss(true) });
    cpBtn.type = "button";
    cpBtn.addEventListener("click", () => copyText(code, "配置模板"));

    const dlBtn = el("button", { text: "⬇️ 下载配置文件", css: btnCss(false) });
    dlBtn.type = "button";
    dlBtn.addEventListener("click", () => {
      const fname =
        infraOpts.kind === "compose"
          ? "docker-compose.yml"
          : infraOpts.kind === "systemd"
            ? `${infraOpts.appName || "app"}.service`
            : infraOpts.kind === "nginx"
              ? `${infraOpts.appName || "site"}.nginx.conf`
              : "Dockerfile";
      downloadBlob(fname, new Blob([code], { type: "text/plain;charset=utf-8" }));
      ctx.toast(`已下载 ${fname}`);
    });

    const noteBtn = el("button", { text: "📝 存入 Notes", css: btnCss(false) });
    noteBtn.type = "button";
    noteBtn.addEventListener("click", () => {
      saveMarkdownToNotes({
        title: `运维配置 · ${infraOpts.appName} (${infraOpts.kind})`,
        body: `# ${infraOpts.appName} (${infraOpts.kind})\n\n\`\`\`\n${code}\n\`\`\``,
        tags: ["DevOps", "Docker", "配置模板"],
      });
      ctx.toast("已存入 Guandao Notes");
    });

    actRow.append(cpBtn, dlBtn, noteBtn);
    wrap.appendChild(actRow);

    wrap.appendChild(
      el("pre", {
        text: code,
        css: "margin:0;padding:12px;border-radius:11px;border:1px solid rgba(255,255,255,0.12);background:rgba(0,0,0,0.32);font-family:ui-monospace,Consolas,monospace;font-size:12px;line-height:1.55;overflow:auto;color:#e2e8f0;",
      }),
    );

    return wrap;
  }

  function renderAuditTab(): HTMLElement {
    const wrap = el("div", { css: "display:flex;flex-direction:column;gap:10px;" });
    wrap.appendChild(
      el("div", {
        text: "粘贴任何准备在终端运行的 Shell 命令，100% 离线检测高危破坏模式并拆解管道阶段：",
        css: "font-size:12px;opacity:0.8;",
      }),
    );
    const ta = el("textarea", {
      css: `${inputCss}min-height:74px;font-family:ui-monospace,Consolas,monospace;resize:vertical;`,
    });
    ta.value = auditInput;
    ta.addEventListener("input", () => {
      auditInput = ta.value;
      render();
    });
    wrap.appendChild(ta);

    const res = auditShellCommand(auditInput);
    const scoreColor = res.riskScore >= 50 ? "#f87171" : res.riskScore >= 25 ? "#fbbf24" : "#34d399";
    wrap.appendChild(
      el("div", {
        text: `安全风险指数：${res.riskScore} / 100 · 共检测到 ${res.stages.length} 个管道阶段、${res.findings.length} 项提示`,
        css: `font-size:13px;font-weight:700;color:${scoreColor};`,
      }),
    );

    if (res.stages.length) {
      const stBox = el("div", {
        css: "padding:10px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);display:flex;flex-direction:column;gap:5px;",
      });
      stBox.appendChild(el("div", { text: "🔀 管道执行流水线拆解", css: "font-size:12px;font-weight:700;" }));
      res.stages.forEach((st, idx) => {
        stBox.appendChild(
          el("div", {
            text: `Stage ${idx + 1}: ${st}`,
            css: "font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#7dd3fc;",
          }),
        );
      });
      wrap.appendChild(stBox);
    }

    if (!res.findings.length) {
      wrap.appendChild(
        el("div", {
          text: "✅ 未命中已知高危破坏模式（执行前仍请确认路径与权限）。",
          css: "padding:10px;border-radius:10px;background:rgba(52,211,153,0.12);color:#6ee7b7;font-size:12px;",
        }),
      );
    } else {
      for (const f of res.findings) {
        const col = f.level === "critical" ? "#f87171" : f.level === "warn" ? "#fbbf24" : "#38bdf8";
        const card = el("div", {
          css: `padding:10px;border-radius:10px;border:1px solid ${col}66;background:${col}18;display:flex;flex-direction:column;gap:3px;`,
        });
        card.append(
          el("div", { text: `[${f.level.toUpperCase()}] ${f.rule}`, css: `font-size:12.5px;font-weight:700;color:${col};` }),
          el("div", { text: f.detail, css: "font-size:12px;line-height:1.55;" }),
        );
        wrap.appendChild(card);
      }
    }
    return wrap;
  }

  function render() {
    root.replaceChildren();
    const shell = el("div", {
      css: "height:100%;display:flex;flex-direction:column;gap:10px;padding:12px;box-sizing:border-box;overflow:hidden;",
    });

    const nav = el("div", { css: "display:flex;gap:6px;flex-wrap:wrap;align-items:center;" });
    for (const [k, label] of [
      ["builder", "🧰 命令构造器"],
      ["git", "🚑 Git 急救箱"],
      ["infra", "🐳 Dockerfile/Nginx"],
      ["audit", "🛡️ 命令安全体检"],
    ] as const) {
      const b = el("button", { text: label, css: btnCss(activeTab === k) });
      b.type = "button";
      b.addEventListener("click", () => {
        activeTab = k;
        render();
      });
      nav.appendChild(b);
    }
    shell.appendChild(nav);

    const body = el("div", { css: "flex:1;overflow:auto;padding-right:4px;" });
    if (activeTab === "builder") body.appendChild(renderBuilderTab());
    else if (activeTab === "git") body.appendChild(renderGitTab());
    else if (activeTab === "infra") body.appendChild(renderInfraTab());
    else body.appendChild(renderAuditTab());
    shell.appendChild(body);

    root.appendChild(shell);
  }

  render();
}
