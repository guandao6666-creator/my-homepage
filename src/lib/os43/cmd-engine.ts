/**
 * Guandao OS 1.14 · 极光终端命令、Git 与 Docker 速查构造工坊（Aurora CLI, Git & Docker Studio）纯引擎
 *
 * 100% 离线确定性计算与解析：
 *   - chmod / umask 权限位矩阵 ↔ 八进制 (0755) ↔ 符号 (-rwxr-xr-x)
 *   - 高频复杂命令交互式构造器（tar / rsync / find / ffmpeg）+ 逐项中文参数拆解
 *   - Git 情景急救箱（10 大高频真实运维/协作难题，标注安全等级与回滚方式）
 *   - 基础设施配置模板生成器（Multi-stage Dockerfile / docker-compose / systemd / nginx）
 *   - 离线 Shell 危险命令体检器与管道阶段解释器
 */

export type ChmodBits = {
  special: { suid: boolean; sgid: boolean; sticky: boolean };
  owner: { r: boolean; w: boolean; x: boolean };
  group: { r: boolean; w: boolean; x: boolean };
  other: { r: boolean; w: boolean; x: boolean };
};

export function chmodToResult(bits: ChmodBits): {
  octal3: string;
  octal4: string;
  symbolic: string;
  umask: string;
  summary: string;
} {
  const tri = (t: { r: boolean; w: boolean; x: boolean }) =>
    (t.r ? 4 : 0) + (t.w ? 2 : 0) + (t.x ? 1 : 0);
  const sp = (bits.special.suid ? 4 : 0) + (bits.special.sgid ? 2 : 0) + (bits.special.sticky ? 1 : 0);
  const o = tri(bits.owner);
  const g = tri(bits.group);
  const ot = tri(bits.other);
  const octal3 = `${o}${g}${ot}`;
  const octal4 = `${sp}${o}${g}${ot}`;

  const symTri = (t: { r: boolean; w: boolean; x: boolean }, spFlag: boolean, spChar: string) => {
    const r = t.r ? "r" : "-";
    const w = t.w ? "w" : "-";
    let x = t.x ? "x" : "-";
    if (spFlag) x = t.x ? spChar.toLowerCase() : spChar.toUpperCase();
    return `${r}${w}${x}`;
  };
  const symbolic =
    "-" +
    symTri(bits.owner, bits.special.suid, "s") +
    symTri(bits.group, bits.special.sgid, "s") +
    symTri(bits.other, bits.special.sticky, "t");

  const umask = `0${7 - o}${7 - g}${7 - ot}`;
  const desc = (t: { r: boolean; w: boolean; x: boolean }) => {
    const a = [];
    if (t.r) a.push("读");
    if (t.w) a.push("写");
    if (t.x) a.push("执行");
    return a.length ? a.join("/") : "无权限";
  };
  const summary = `所有者(${desc(bits.owner)}) · 同组(${desc(bits.group)}) · 其他人(${desc(bits.other)})`;
  return { octal3, octal4, symbolic, umask, summary };
}

export function octalToChmod(raw: string): ChmodBits | null {
  const clean = String(raw || "").trim().replace(/^0o/i, "");
  if (!/^[0-7]{3,4}$/.test(clean)) return null;
  const padded = clean.length === 3 ? `0${clean}` : clean;
  const [sp, o, g, ot] = padded.split("").map((d) => Number(d));
  const dec = (n: number) => ({ r: Boolean(n & 4), w: Boolean(n & 2), x: Boolean(n & 1) });
  return {
    special: { suid: Boolean(sp & 4), sgid: Boolean(sp & 2), sticky: Boolean(sp & 1) },
    owner: dec(o),
    group: dec(g),
    other: dec(ot),
  };
}

function shellQuote(arg: string): string {
  if (!arg) return "''";
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(arg)) return arg;
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function buildTarCommand(opts: {
  op: "create" | "extract" | "list";
  compression: "gzip" | "xz" | "zstd" | "none";
  archive: string;
  target: string;
  exclude?: string;
  verbose?: boolean;
}): { command: string; notes: string[] } {
  const flags: string[] = [];
  const notes: string[] = [];
  if (opts.op === "create") {
    flags.push("c");
    notes.push("-c: 创建新归档包");
  } else if (opts.op === "extract") {
    flags.push("x");
    notes.push("-x: 解压提取归档内容");
  } else {
    flags.push("t");
    notes.push("-t: 仅列出归档目录不解压");
  }

  if (opts.compression === "gzip") {
    flags.push("z");
    notes.push("-z: 使用 gzip (.tar.gz) 压缩/解压");
  } else if (opts.compression === "xz") {
    flags.push("J");
    notes.push("-J: 使用高压缩比 xz (.tar.xz)");
  }
  if (opts.verbose) {
    flags.push("v");
    notes.push("-v: 输出详细处理文件列表");
  }
  flags.push("f");
  notes.push("-f: 指定归档文件路径");

  const parts = ["tar"];
  if (opts.compression === "zstd") {
    parts.push("--zstd");
    notes.push("--zstd: 使用极速 Zstandard (.tar.zst) 压缩");
  }
  if (opts.op === "create" && opts.exclude?.trim()) {
    for (const ex of opts.exclude.split(/[\s,]+/).filter(Boolean)) {
      parts.push(`--exclude=${shellQuote(ex)}`);
    }
    notes.push("--exclude: 打包时排除指定目录或匹配模式");
  }
  parts.push(`-${flags.join("")}`, shellQuote(opts.archive || "backup.tar.gz"));
  if (opts.op === "create") {
    parts.push(shellQuote(opts.target || "./src"));
  } else if (opts.op === "extract" && opts.target?.trim()) {
    parts.push("-C", shellQuote(opts.target.trim()));
    notes.push("-C: 解压到指定目标目录");
  }
  return { command: parts.join(" "), notes };
}

export function buildRsyncCommand(opts: {
  source: string;
  dest: string;
  dryRun: boolean;
  deleteExtra: boolean;
  compress: boolean;
  bwLimitKbps?: number;
  exclude?: string;
}): { command: string; notes: string[] } {
  const parts = ["rsync", "-avh", "--progress"];
  const notes = [
    "-a: 归档模式（递归并保留权限/时间戳/软链）",
    "-v -h --progress: 人类可读体积与实时传输进度",
  ];
  if (opts.compress) {
    parts.push("-z");
    notes.push("-z: 传输过程中启用压缩以节省带宽");
  }
  if (opts.dryRun) {
    parts.push("--dry-run");
    notes.push("--dry-run: 演习预览模式，不真正写入或删除文件");
  }
  if (opts.deleteExtra) {
    parts.push("--delete");
    notes.push("⚠️ --delete: 删除目标端多余文件以保持严格镜像（建议先 --dry-run）");
  }
  if (opts.bwLimitKbps && opts.bwLimitKbps > 0) {
    parts.push(`--bwlimit=${Math.round(opts.bwLimitKbps)}`);
    notes.push(`--bwlimit: 限制带宽上限为 ${Math.round(opts.bwLimitKbps)} KB/s`);
  }
  if (opts.exclude?.trim()) {
    for (const ex of opts.exclude.split(/[\s,]+/).filter(Boolean)) {
      parts.push(`--exclude=${shellQuote(ex)}`);
    }
  }
  parts.push(shellQuote(opts.source || "./dist/"), shellQuote(opts.dest || "user@host:/var/www/app/"));
  return { command: parts.join(" "), notes };
}

export function buildFfmpegCommand(opts: {
  preset: "compress_mp4" | "trim" | "to_gif" | "extract_audio" | "mute";
  input: string;
  output: string;
  start?: string;
  duration?: string;
  crf?: number;
  width?: number;
}): { command: string; notes: string[] } {
  const inp = shellQuote(opts.input || "input.mp4");
  const out = shellQuote(opts.output || "output.mp4");
  if (opts.preset === "compress_mp4") {
    const crf = Math.max(16, Math.min(35, Number(opts.crf) || 23));
    const scale = opts.width && opts.width > 0 ? `-vf "scale=${Math.round(opts.width)}:-2" ` : "";
    return {
      command: `ffmpeg -i ${inp} ${scale}-c:v libx264 -crf ${crf} -preset medium -movflags +faststart -c:a aac -b:a 128k ${out}`,
      notes: [
        `-crf ${crf}: 恒定画质因子（越小越清晰，20~26 兼顾体积与画质）`,
        "-movflags +faststart: 将 moov 原子前置，网页播放秒开",
        scale ? `等比缩放宽度到 ${opts.width}px，高度自动取偶数` : "保持原始分辨率",
      ],
    };
  }
  if (opts.preset === "trim") {
    const ss = shellQuote(opts.start || "00:00:05");
    const t = shellQuote(opts.duration || "00:00:30");
    return {
      command: `ffmpeg -ss ${ss} -i ${inp} -t ${t} -c copy ${out}`,
      notes: [
        "-ss 放在 -i 前实现关键帧极速定位",
        "-c copy: 无损流复制，不重新编码，秒级完成剪辑",
      ],
    };
  }
  if (opts.preset === "to_gif") {
    const w = opts.width && opts.width > 0 ? Math.round(opts.width) : 640;
    return {
      command: `ffmpeg -i ${inp} -vf "fps=12,scale=${w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse" ${shellQuote(opts.output || "clip.gif")}`,
      notes: [
        "双通调色板（palettegen/paletteuse）大幅消除 GIF 色彩断层",
        `fps=12 + Lanczos 锐利缩放至 ${w}px 宽`,
      ],
    };
  }
  if (opts.preset === "extract_audio") {
    return {
      command: `ffmpeg -i ${inp} -vn -c:a libmp3lame -q:a 2 ${shellQuote(opts.output || "audio.mp3")}`,
      notes: ["-vn: 剥离视频流", "-q:a 2: LAME VBR 高品质 MP3 (~190kbps)"],
    };
  }
  return {
    command: `ffmpeg -i ${inp} -c:v copy -an ${out}`,
    notes: ["-c:v copy: 视频轨零损直出", "-an: 移除全部音频轨"],
  };
}

export type GitRecipe = {
  id: string;
  category: "undo" | "branch" | "history" | "debug";
  title: string;
  risk: "safe" | "workspace" | "rewrite";
  commands: string[];
  explanation: string;
  undoTip: string;
};

export const GIT_RESCUE_RECIPES: GitRecipe[] = [
  {
    id: "undo_commit_keep",
    category: "undo",
    title: "撤销最近一次 commit，但完整保留代码在暂存区",
    risk: "workspace",
    commands: ["git reset --soft HEAD~1"],
    explanation: "仅把 HEAD 指针回退一个提交，工作区与暂存区改动毫发无损，可继续修改后重新 commit。",
    undoTip: "若误退，执行 git reset --soft ORIG_HEAD 即可恢复原提交。",
  },
  {
    id: "move_main_to_branch",
    category: "branch",
    title: "不小心在 main 上提交了代码，想无损挪到新分支",
    risk: "workspace",
    commands: [
      "git branch feat/my-work",
      "git reset --hard origin/main",
      "git switch feat/my-work",
    ],
    explanation: "先在当前 HEAD 打出新分支留住提交，再把 main 重置回远端，最后切到新分支继续开发。",
    undoTip: "所有提交都在 feat/my-work 与 git reflog 里，零丢失风险。",
  },
  {
    id: "recover_deleted_branch",
    category: "undo",
    title: "找回误删的本地分支或 reset --hard 丢掉的提交",
    risk: "safe",
    commands: [
      "git reflog -n 20",
      "git checkout -b rescued-branch <目标SHA>",
    ],
    explanation: "Git 默认保留 30~90 天内的 HEAD 移动记录（reflog），找到目标哈希即可新建分支救回。",
    undoTip: "纯新建分支操作，不影响任何已有分支。",
  },
  {
    id: "amend_message",
    category: "history",
    title: "修改上一次 commit 信息或补漏一个小文件",
    risk: "rewrite",
    commands: [
      "git add <漏掉的文件>",
      'git commit --amend -m "fix: 补充正确的提交说明"',
    ],
    explanation: "合并进最新提交并生成新 SHA。仅限尚未 push 或个人分支使用。",
    undoTip: "若已推远端，需用更安全的 git push --force-with-lease。",
  },
  {
    id: "cherry_pick_one",
    category: "branch",
    title: "只把另一个分支的某一个修复提交挑到当前分支",
    risk: "workspace",
    commands: ["git cherry-pick -x <commit-sha>"],
    explanation: "精准复制单个提交的改动，-x 会在提交信息里记录来源哈希，便于审计追踪。",
    undoTip: "冲突时可用 git cherry-pick --abort 一键取消。",
  },
  {
    id: "clean_merged",
    category: "branch",
    title: "批量安全清理已合并进 main 的本地旧分支",
    risk: "safe",
    commands: [
      "git fetch --prune",
      "git branch --merged main | grep -vE '^\\*|main|master' | xargs -r git branch -d",
    ],
    explanation: "使用小写 -d 确保只删除已经完全合并的分支，未合并分支会被 Git 自动拒绝。",
    undoTip: "因为已合并进 main，随时可从对应 commit 重建。",
  },
  {
    id: "stash_untracked",
    category: "branch",
    title: "临时切分支处理紧急 Bug：连同新建未跟踪文件一起暂存",
    risk: "safe",
    commands: [
      'git stash push -u -m "wip: 正在开发的功能"',
      "git stash list",
      "git stash pop",
    ],
    explanation: "-u (--include-untracked) 会一并收纳新建但尚未 git add 的文件。",
    undoTip: "若担心 pop 冲突，可改用 git stash apply 保留 stash 备份。",
  },
  {
    id: "bisect_bug",
    category: "debug",
    title: "二分查找（git bisect）10 步从 1000 个提交里定位引入 Bug 的罪魁祸首",
    risk: "safe",
    commands: [
      "git bisect start",
      "git bisect bad HEAD",
      "git bisect good v1.0.0",
      "git bisect run npm test",
      "git bisect reset",
    ],
    explanation: "自动化对半切分历史提交并运行测试脚本，几分钟定位精确破坏提交。",
    undoTip: "随时执行 git bisect reset 即可回到原分支。",
  },
  {
    id: "worktree_parallel",
    category: "branch",
    title: "用 git worktree 同时检出两个分支，免去反复 stash 和重装依赖",
    risk: "safe",
    commands: [
      "git worktree add ../repo-hotfix main",
      "git worktree list",
      "git worktree remove ../repo-hotfix",
    ],
    explanation: "共享同一份 .git 仓库对象但在独立目录并行运行/构建不同分支。",
    undoTip: "用完直接 git worktree remove 清理目录。",
  },
  {
    id: "untrack_keep_local",
    category: "history",
    title: "把误提交的 .env / IDE 配置从 Git 追踪移除但保留本地文件",
    risk: "workspace",
    commands: [
      "git rm --cached .env",
      'echo ".env" >> .gitignore',
      'git commit -m "chore: stop tracking .env"',
    ],
    explanation: "--cached 只从索引删除而不删除磁盘文件；若密钥已泄露请立即轮换密钥！",
    undoTip: "git checkout HEAD~1 -- .env 可恢复追踪。",
  },
];

export function generateInfraConfig(opts: {
  kind: "dockerfile_node" | "dockerfile_py" | "compose" | "systemd" | "nginx";
  appName: string;
  port: number;
  domain?: string;
  withPostgres?: boolean;
  withRedis?: boolean;
}): string {
  const name = (opts.appName || "guandao-app").replace(/[^a-zA-Z0-9_-]/g, "-");
  const port = Math.max(1, Math.min(65535, Math.round(opts.port || 3000)));
  const domain = (opts.domain || "app.example.com").trim();

  if (opts.kind === "dockerfile_node") {
    return [
      `# Multi-stage Node.js 22 Production Dockerfile (${name})`,
      "FROM node:22-alpine AS builder",
      "WORKDIR /app",
      "COPY package*.json ./",
      "RUN npm ci",
      "COPY . .",
      "RUN npm run build && npm prune --omit=dev",
      "",
      "FROM node:22-alpine AS runner",
      "WORKDIR /app",
      "ENV NODE_ENV=production",
      `ENV PORT=${port}`,
      "RUN addgroup -S app && adduser -S app -G app",
      "COPY --from=builder --chown=app:app /app/dist ./dist",
      "COPY --from=builder --chown=app:app /app/node_modules ./node_modules",
      "COPY --from=builder --chown=app:app /app/package.json ./",
      "USER app",
      `EXPOSE ${port}`,
      `HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${port}/health || exit 1`,
      'CMD ["node", "dist/index.js"]',
    ].join("\n");
  }

  if (opts.kind === "dockerfile_py") {
    return [
      `# Multi-stage Python 3.12 + uv Production Dockerfile (${name})`,
      "FROM python:3.12-slim AS builder",
      "WORKDIR /app",
      "COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv",
      "COPY pyproject.toml uv.lock* ./",
      "RUN uv sync --frozen --no-dev --no-install-project",
      "COPY . .",
      "",
      "FROM python:3.12-slim AS runner",
      "WORKDIR /app",
      "ENV PATH=\"/app/.venv/bin:$PATH\" PYTHONUNBUFFERED=1",
      "RUN useradd -m -u 10001 app",
      "COPY --from=builder --chown=app:app /app /app",
      "USER app",
      `EXPOSE ${port}`,
      `CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "${port}"]`,
    ].join("\n");
  }

  if (opts.kind === "compose") {
    const lines = [
      "services:",
      `  ${name}:`,
      "    build: .",
      "    restart: unless-stopped",
      "    ports:",
      `      - "127.0.0.1:${port}:${port}"`,
      "    env_file: .env",
    ];
    const deps: string[] = [];
    if (opts.withPostgres) deps.push("postgres");
    if (opts.withRedis) deps.push("redis");
    if (deps.length) {
      lines.push("    depends_on:");
      for (const d of deps) {
        lines.push(`      ${d}:`, "        condition: service_healthy");
      }
    }
    if (opts.withPostgres) {
      lines.push(
        "  postgres:",
        "    image: postgres:16-alpine",
        "    restart: unless-stopped",
        "    environment:",
        `      POSTGRES_DB: ${name.replace(/-/g, "_")}`,
        "      POSTGRES_USER: app",
        "      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}",
        "    volumes:",
        "      - pgdata:/var/lib/postgresql/data",
        "    healthcheck:",
        '      test: ["CMD-SHELL", "pg_isready -U app"]',
        "      interval: 10s",
        "      timeout: 5s",
        "      retries: 5",
      );
    }
    if (opts.withRedis) {
      lines.push(
        "  redis:",
        "    image: redis:7-alpine",
        "    restart: unless-stopped",
        '    command: ["redis-server", "--appendonly", "yes"]',
        "    volumes:",
        "      - redisdata:/data",
        "    healthcheck:",
        '      test: ["CMD", "redis-cli", "ping"]',
        "      interval: 10s",
        "      timeout: 3s",
        "      retries: 5",
      );
    }
    if (opts.withPostgres || opts.withRedis) {
      lines.push("volumes:");
      if (opts.withPostgres) lines.push("  pgdata:");
      if (opts.withRedis) lines.push("  redisdata:");
    }
    return lines.join("\n");
  }

  if (opts.kind === "systemd") {
    return [
      "[Unit]",
      `Description=${name} Web Service`,
      "After=network-online.target",
      "Wants=network-online.target",
      "",
      "[Service]",
      "Type=simple",
      `User=${name}`,
      `WorkingDirectory=/opt/${name}`,
      `EnvironmentFile=/opt/${name}/.env`,
      `ExecStart=/usr/bin/node /opt/${name}/dist/index.js`,
      "Restart=on-failure",
      "RestartSec=3s",
      "NoNewPrivileges=true",
      "PrivateTmp=true",
      "ProtectSystem=strict",
      `ReadWritePaths=/opt/${name}/data`,
      "",
      "[Install]",
      "WantedBy=multi-user.target",
    ].join("\n");
  }

  return [
    `# Nginx Reverse Proxy + WebSocket + Security Headers (${domain})`,
    "server {",
    "    listen 80;",
    `    server_name ${domain};`,
    "    return 301 https://$host$request_uri;",
    "}",
    "",
    "server {",
    "    listen 443 ssl http2;",
    `    server_name ${domain};`,
    "",
    `    ssl_certificate /etc/letsencrypt/live/${domain}/fullchain.pem;`,
    `    ssl_certificate_key /etc/letsencrypt/live/${domain}/privkey.pem;`,
    "    ssl_protocols TLSv1.2 TLSv1.3;",
    "",
    "    add_header Strict-Transport-Security \"max-age=31536000; includeSubDomains\" always;",
    "    add_header X-Content-Type-Options \"nosniff\" always;",
    "    add_header X-Frame-Options \"DENY\" always;",
    "",
    "    gzip on;",
    "    gzip_types text/plain text/css application/json application/javascript image/svg+xml;",
    "",
    "    location / {",
    `        proxy_pass http://127.0.0.1:${port};`,
    "        proxy_http_version 1.1;",
    "        proxy_set_header Host $host;",
    "        proxy_set_header X-Real-IP $remote_addr;",
    "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "        proxy_set_header X-Forwarded-Proto $scheme;",
    "        proxy_set_header Upgrade $http_upgrade;",
    "        proxy_set_header Connection \"upgrade\";",
    "    }",
    "}",
  ].join("\n");
}

export type ShellRiskFinding = {
  level: "critical" | "warn" | "info";
  rule: string;
  detail: string;
};

export function auditShellCommand(raw: string): {
  stages: string[];
  findings: ShellRiskFinding[];
  riskScore: number;
} {
  const cmd = String(raw || "").trim();
  if (!cmd) return { stages: [], findings: [], riskScore: 0 };

  // 按未引号包裹的管道符切分阶段
  const stages = cmd
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const findings: ShellRiskFinding[] = [];
  const rules: Array<{ re: RegExp; level: ShellRiskFinding["level"]; rule: string; detail: string }> = [
    {
      re: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+(\/|\*|~|\$HOME)\b|\brm\s+-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*\s+(\/|\*|~|\$HOME)\b/,
      level: "critical",
      rule: "破坏性递归强制删除",
      detail: "检测到对根目录、通配符或主目录执行 rm -rf，极易造成不可逆数据灾难，请先用 ls 确认路径。",
    },
    {
      re: /\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(sh|bash|zsh)\b/,
      level: "critical",
      rule: "远程脚本直接管道执行 (curl | sh)",
      detail: "直接将未审计的远程网络响应送入 Shell 执行存在供应链与中间人劫持风险，请先下载到本地审查再运行。",
    },
    {
      re: /\bchmod\s+(-R\s+)?0?777\b/,
      level: "warn",
      rule: "过度宽松权限 chmod 777",
      detail: "赋予所有本地用户可写与可执行权限会破坏最小权限原则，目录建议 755、文件建议 644、密钥建议 600。",
    },
    {
      re: /\bdd\b.*\bof=\/dev\/(sd|nvme|disk|hd)/,
      level: "critical",
      rule: "底层块设备直写 (dd of=/dev/...)",
      detail: "向原始磁盘设备写入会立即覆写分区表与数据，务必二次核对 lsblk 设备号。",
    },
    {
      re: /\bgit\s+push\b.*(--force\b|-f\b)/,
      level: "warn",
      rule: "Git 强制推送 (--force)",
      detail: "可能覆盖协作者的新提交；建议改用 --force-with-lease 防止静默覆盖他人工作。",
    },
    {
      re: /\bsudo\b/,
      level: "info",
      rule: "包含提权执行 (sudo)",
      detail: "将以 root 权限运行，请确认目标路径与环境变量无误。",
    },
    {
      re: />\s*\/etc\/|>\s*\/dev\/null\s+2>&1/,
      level: "info",
      rule: "包含输出重定向",
      detail: "注意单大于号 `>` 会截断清空目标文件，追加应使用 `>>`。",
    },
  ];

  for (const r of rules) {
    if (r.re.test(cmd)) {
      findings.push({ level: r.level, rule: r.rule, detail: r.detail });
    }
  }

  let score = 0;
  for (const f of findings) {
    score += f.level === "critical" ? 50 : f.level === "warn" ? 25 : 10;
  }
  return { stages, findings, riskScore: Math.min(100, score) };
}
