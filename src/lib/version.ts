/**
 * Guandao OS · 单一版本来源（前端）
 *
 * 1.9 之前版本号散落在 6 个地方，社区清单甚至停在 1.6.0，
 * 导致声明 minimum 1.7/1.8 的社区内容在 1.8 系统上被判为「版本过低」而拒绝安装。
 *
 * 现在前端只从这里取版本号；worker 侧用 worker/api/version.js（JS 无法 import TS），
 * 两边由 scripts/check-version.mjs 在 CI 中强制一致。
 */

export const OS_VERSION = "2.0.1";

/** 短版本号（如 "2.0"），由 OS_VERSION 自动派生，禁止各处硬编码 */
export const OS_SHORT_VERSION = OS_VERSION.split(".").slice(0, 2).join(".");

/** 对外展示的版本代号 */
export const RELEASE_NAME = "Sirius Nova";

/** 中文版本名 */
export const RELEASE_NAME_ZH = "天狼星新星";

/** 数据导出格式版本（与备份 payload 中的 version 字段一致） */
export const EXPORT_FORMAT = `guandao-os/${OS_SHORT_VERSION}`;

/**
 * 构建信息。
 *
 * `__GUANDAO_BUILD_AT__` 与 `__GUANDAO_BUILD_ID__` 由 astro.config.mjs 的
 * vite.define 在构建时注入真实时间戳；本地开发或单测环境没有注入时
 * 显示「开发环境」，不会编造一个假的构建号。
 */
declare const __GUANDAO_BUILD_AT__: string | undefined;
declare const __GUANDAO_BUILD_ID__: string | undefined;

const injected = (read: () => unknown, fallback: string): string => {
  try {
    const value = read();
    return typeof value === "string" && value ? value : fallback;
  } catch {
    return fallback;
  }
};

export const BUILD_INFO = {
  build: `${OS_VERSION}+${injected(() => __GUANDAO_BUILD_ID__, "dev")}`,
  builtAt: injected(() => __GUANDAO_BUILD_AT__, "开发环境"),
  channel: "stable" as "stable" | "preview",
};

/** 2.0 的更新历史（真实发布记录，供更新中心展示；不抓取伪造数据） */
export const RELEASES: Array<{ version: string; name: string; date: string; notes: string[] }> = [
  {
    version: "2.0.1",
    name: "Sirius Nova",
    date: "2026-12-30",
    notes: [
      "Guandao OS 2.0.1（v2.01 · Sirius Nova / 天狼星新星）重大里程碑大更新：一次性新增 2 大全栈社区互动广场、6 大旗舰离线专业应用、2 枚实时桌面小组件与 6 条 Spotlight 直达命令",
      "全新社区广场 #1「🖥️ 社区桌面装备与工作流陈列馆（Community Desk Setups & Gear Lab）」：支持按桌搭主力 / EDC 随身 / Homelab / 书房学习 / 移动办公 5 大场景与 5 种风格分享结构化装备清单（分项型号/评分/安全 https 外链并自动核算总预算），内置灵感收藏（setup_inspired）、装备交流问答（setup_note）及一键导出 Markdown 采购单存 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新社区广场 #2「🤝 社区微任务与技能互换广场（Community Skill Swap & Micro-Bounties）」：支持发起微任务求助 / 1v1 技能互换 / 周末共创招募，提供耗时等级、可提供的技能回馈、一键帮顶加油（bounty_cheered）、应征自荐（bounty_claimed）与发起者确认结对/完结流转（bounty_accepted），一键沉淀协作备忘录存 Notes，桌面与手机端同步上线",
      "全新旗舰应用 #1「💳 极光订阅账单、续费预警与数字资产台账（Aurora Subscription & Asset Ledger）」：6 币种汇率归一化、周/月/季/年/买断周期折算、未来 12 个月续费现金流 HiDPI 柱状图与 30 天扣款雷达、低频吃灰浪费体检，一键导出含提前 3 天 VALARM 提醒的标准 `.ics` 续费日历、CSV 账单与 Notes 审计报告",
      "全新旗舰应用 #2「🎼 极光乐理和弦、节拍器与吉他/钢琴指板工坊（Aurora Music Theory & Metronome Lab）」：2 八度可弹交互钢琴 + 6 弦 12 品吉他指板实时 Web Audio 发声、9 大音阶与 12 种和弦转位、6 套经典和弦进行五度圈 12 调一键移调循环播放、纯前端零依赖导出标准 SMF 二进制 `.mid` MIDI 文件，集成 40–220 BPM 精准节拍器与 Tap Tempo",
      "全新旗舰应用 #3「🧬 极光状态机、逻辑门与算法可视化实验室（Aurora FSM, Logic & Algorithm Lab）」：DFA/FSM 状态机步进仿真、不可达与死锁体检、HiDPI 状态图绘制与一键导出 TypeScript Reducer + Mermaid `stateDiagram-v2`；CSP 安全布尔逻辑真值表、SOP/POS 范式与双式等价验证；可手绘障碍墙的 A* / Dijkstra / BFS 网格寻路对比",
      "全新旗舰应用 #4「💼 极光薪酬税后、期权估值与面试题库工坊（Aurora Compensation & Interview Lab）」：100% 本地保护隐私，精确计算中国综合所得个税与五险一金并自动对比年终奖「单独计税 vs 合并计税」及临界盲区预警；支持多 Offer（含 4 年 RSU、工时与通勤）真实时薪横评、自由职业定价反推与 STAR/系统设计高频面试演练台",
      "全新旗舰应用 #5「📷 极光摄影曝光、景深光学与 EXIF 隐私清洗工坊（Aurora Photo Optics & EXIF Studio）」：6 画幅景深/超焦距/视角与 HiDPI 光路图、EV100 与 ND8~ND32000 长曝光及星空 500/NPF 法则；内置纯二进制 JPEG EXIF/GPS 解析器，一键无损剥离 APP1/APP13/COM 元数据段（零重编码画质零损耗）保护发图隐私",
      "全新旗舰应用 #6「🏠 极光家居面积、装修预算与用电功率工坊（Aurora Home, Renovation & Power Lab）」：全屋家电同时开启峰值电流与 10A/16A/20A/32A 空开过载预警 + 中国居民三档阶梯电费模拟；多房间净面积/乳胶漆/瓷砖预算与 BOM CSV 导出；桌椅人体工学高度、房间照度 LED 瓦数与显示器 PPI/视距测算",
      "全新实时桌面小组件「桌面装备馆（setuppulse）」与「技能互换台（bountypulse）」；Spotlight 新增 > subs / > music / > state / > career / > photo / > home 六大直达命令",
    ],
  },
  {
    version: "1.14.0",
    name: "Rigel Suite",
    date: "2026-12-29",
    notes: [
      "全新社区文化共读平台「📖 社区共读与书影音评（Community Book & Media Club）」：支持按书籍 / 影视 / 公开课 / 播客 / 游戏 5 大媒介分享在读/已看完/想看清单，提供 1~5 星评分、同好共鸣推荐（club_endorse）、带进度百分比与防剧透折叠保护的书评/金句摘录（club_note）以及一键整理书摘存入 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰生活出行应用「🧳 极光旅行清单、行程与行李筹备工坊（Aurora Trip & Packing Planner）」：根据天数、气候、场景（休闲/出差/跨境/户外）与洗衣条件智能测算衣物、证件、数码与应急清单，提供登机/托运限重预警条、多币种逐日行程时间轴与人均预算占比条、12 国/地区插头电压与急救速查，一键导出标准 `.ics` 日程、CSV 预算与完整 Markdown 出行手册存 Notes",
      "全新旗舰开发者运维应用「🧰 极光终端命令、Git 与 Docker 速查构造工坊（Aurora CLI, Git & Docker Studio）」：内置 chmod / umask 权限位矩阵、tar / rsync / ffmpeg 交互式安全命令构造器与中文参数拆解、10 大高频 Git 情景急救箱（标注风险等级与回滚方式）、生产级多阶段 Dockerfile / docker-compose / systemd / Nginx 配置模板生成器及离线 Shell 高危命令安全体检器",
      "全新旗舰 AI 效率应用「✨ 极光 AI 提示词、Token 估算与上下文工程工坊（Aurora Prompt & Token Studio）」：100% 本地离线保护隐私，提供中英文与代码差异化 Token 估算及 6 档主流模型单次/月度费用对比、参数化 `{{变量}}` 提示词模板工坊（6 套实战模板 + messages JSON 导出）、7 维提示词工程质量体检评分，以及 Markdown/段落/定长滑窗 RAG 文本切片实验室与 HiDPI Token 分布柱状图",
      "全新旗舰厨房生活应用「🍳 极光智能食谱缩放、烘焙换算与备餐工坊（Aurora Kitchen, Baking & Meal Prep Lab）」：自动计算烘焙百分比（水合率 / 含盐率 / 酵母比）并支持按份数或圆形/方形烤盘几何面积精确缩放；内置 16 种厨房食材专属密度实现美标杯/汤匙/盎司↔克重换算与上下火/风炉/°F 温控换算；独创多菜同步出锅倒排时间轴（HiDPI 甘特图）与多食谱合并去重买菜清单存 Notes",
      "全新桌面小组件「书影音共读（bookpulse）」实时展示社区书影音收录数、在读动态与热门推荐；Spotlight 新增 > trip / > cmd / > prompt / > cook 直达命令",
    ],
  },
  {
    version: "1.13.0",
    name: "Deneb Deck",
    date: "2026-12-24",
    notes: [
      "全新社区协作日程平台「📅 社区活动与共创日程（Community Events & Meetup Hub）」：支持按技术工作坊 / 共学自习 / 社区聚会 / 分享与 AMA / 共创黑客松 5 大分类及线上/线下/混合模式发起公开活动，内置名额上限校验的「✅ 确认参加 / ⭐ 感兴趣」RSVP 报名与成员列表、组织者置顶公告与活动讨论、站内互动通知（event_rsvp / event_comment）、严格 https:// 会议链接，以及一键导出标准 RFC 5545 `.ics` 日历日程与 Markdown 简报存 Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰开发者应用「🔌 极光 API 调试与协议工坊（Aurora API & HTTP Workbench）」：支持实时 fetch() HTTP 调试（精确耗时、字节数、响应头与 JSON 美化）、本地多接口集合持久化与导入导出、一键生成 cURL / Fetch / Python / HTTPie 与 Markdown 接口文档；内置离线 HTTP 协议安全头体检（Cache-Control 指令拆解、Set-Cookie 安全审计、Basic/JWT 离线解码、CORS 冲突检测）以及确定性种子驱动离线 REST Mock 数据生成器（JSON / NDJSON / SQL INSERT）",
      "全新旗舰设计排印应用「🔤 极光字体排印与阅读舒适度工坊（Aurora Typography & Font Lab）」：内置 8 套经典模块化字阶比例与线性响应式流体 clamp() 公式生成器（直出 CSS Variables 与 Tailwind v4 @theme）；配备中英文混排阅读人体工学舒适度评分实验室；集成纯前端二进制 .ttf/.otf/.woff 字体表解析与 FontFace 实时瀑布预览以及 Unicode 码位/UTF-8/隐形与同形混淆字符安全体检",
      "全新旗舰生活运动应用「🏃 极光健康体能、配速与营养计算工坊（Aurora Fitness, Pace & Nutrition Lab）」：100% 本地离线保护隐私，涵盖跑步配速换算、Riegel 公式全马/半马/10K/5K 完赛预测、负分段柱状图与 Karvonen 5 级训练心率区间；集成 Mifflin-St Jeor BMR/TDEE 与三大营养素环形图、1RM 力量估算与 IPF 国际色标奥林匹克杠铃配重画布、90 分钟睡眠周期与运动饮水规划",
      "全新旗舰战略效率应用「🧭 极光理性决策、OKR 与复盘工坊（Aurora Decision Matrix & OKR Studio）」：内置加权多准则理性决策矩阵（MCDA，支持成本项反向计分、Offer/租房/架构选型 3 套实战模板、权重 ±35% 敏感性翻转预警与 HiDPI 堆叠贡献图）、季度 OKR 关键结果追踪（兼容递增与递减指标、总进度圆环）及 SWOT 四象限/KPT 结构化复盘板，一键导出 CSV 与 Markdown 备忘录存入 Guandao Notes",
      "全新桌面小组件「活动日程（eventpulse）」实时展示社区活动总数、即将开始预告与报名人数；Spotlight 新增 > api / > font / > health / > okr 直达命令",
      "重大线上后端修复：新增 creator_profiles 只读聚合视图（0036_creator_profiles_view.sql）并修正心愿墙/作品展厅/活动日程的匿名访客屏蔽表（community_blocks）与鉴权校验，一次性恢复全部社区互动模块线上 200 正常响应",
    ],
  },
  {
    version: "1.12.0",
    name: "Altair Studio",
    date: "2026-12-11",
    notes: [
      "全新社区创作者成果平台「🚀 社区作品展厅与更新日志（Community Showcase & Ship Log）」：支持按 Web 应用 / 实用工具 / 设计创意 / 内容专栏 / 硬件 DIY 5 大分类展示项目、附加技术栈标签与严格 https:// 体验/源码链接，内置作者版本更新日志（Ship Log）时间线、一键「🌟 推荐」点赞及 4 类结构化评测反馈并触发站内通知（showcase_applauded / showcase_feedback），支持一键整理作品卡片存至 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰商务财务应用「🧾 极光发票报价与收支账单工坊（Aurora Invoice & Quote Studio）」：支持 6 大币种（CNY/USD/EUR/GBP/JPY/HKD）分位整数精确核算杜绝浮点误差，内置标准人民币财务大写转换、分项与整单折扣及多税率分组汇总、3 套实战商业模板、仿真 A4 纸张实时预览与本地多单据账本管理，一键导出独立可打印 A4 HTML、明细 CSV、JSON 备份与 Notes 汇总",
      "全新旗舰开发与运维应用「🔀 极光配置与数据格式全能转换工坊（Aurora Config & Format Studio）」：纯前端零依赖手写解析与序列化引擎，实现 JSON/JSONC ↔ YAML ↔ TOML ↔ .env ↔ XML ↔ QueryString 六格式毫秒级离线互转与键名排序；集成 JSONPath / 递归下降路径提取与可搜索扁平键值表、跨格式语义结构化 Diff 以及离线敏感密钥体检（AWS/GitHub/API Key/JWT/数据库明文密码）与一键脱敏",
      "全新旗舰地理与户外摄影应用「🧭 极光地理坐标、航线与日照工坊（Aurora Geo & Route Workbench）」：支持 WGS-84 ↔ GCJ-02（高德/腾讯）↔ BD-09（百度）迭代反演高精度互转、DMS 度分秒与 Geohash 编解码及批量转换导出 CSV；内置 20 座全球城市大圆测距、多交通耗时估算与 HiDPI 全球航线图；支持离线导入 GPX/GeoJSON 解析爬升/坡度并绘制双视图；集成 NOAA 天文算法精准推算全球日出日落、黄金时刻与蓝调时刻",
      "全新旗舰学术与写作应用「📚 极光文献引用、表格与排版清洗工坊（Aurora Citation & Prose Studio）」：离线解析 BibTeX 并一键输出 GB/T 7714-2015 / APA 7th / IEEE / MLA 9th / Chicago 五大标准引文及 .bib/.ris 文件；可视化表格编辑器支持粘贴导入 CSV/MD 并输出 CJK 宽字符精准对齐的 GFM Markdown、LaTeX booktabs 与 Unicode 终端框线表；内置保护代码块与 URL 的盘古之白中英文排版、标点规范、零宽隐形字符清除与阅读时长高频词分析",
      "全新桌面小组件「作品展厅（showcasepulse）」实时展示社区作品总数、已发布/更新动态与最热作品；Spotlight 新增 > invoice / > config / > geo / > cite 直达命令",
    ],
  },
  {
    version: "1.11.0",
    name: "Vega Foundry",
    date: "2026-12-11",
    notes: [
      "全新社区产品共创看板「💡 灵感与心愿墙（Community Wishlist & Build Board）」：支持按 OS 新功能 / 实用工具 / 创意玩法 / 体验优化 / 独立项目 5 大分类发起公开心愿，提供一键「▲ 想要」热度投票、4 阶段推进流转（征集中 / 已排期 / 开发中 / 已上线）、按「方案建议 / 使用场景 / 加油支持」分类的结构化讨论并触发站内通知（wish_upvoted / wish_commented / wish_status），支持将心愿与社区反馈一键整理为 Markdown 需求提案（RFC/PRD）存入 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰开发与运维应用「🔎 极光正则与日志解析实验室（Aurora Regex & Log Lab）」：实时匹配彩色高亮与编号/命名捕获组提取、嵌套量词 ReDoS 安全预警与纯手写逐项中文 AST 语义拆解；支持替换模板与 JSON 提取，内置 Nginx/Apache、Key=Value、邮箱、URL 与 IPv4 频次结构化日志解析表及 CSV 导出，集成正反例单元测试断言套件",
      "全新旗舰前端与视觉设计应用「📐 极光 CSS 布局与动效工坊（Aurora CSS Layout & Motion Studio）」：交互式 CSS Grid Bento 网格可视化生成器（内置 3 套模板，直出标准 CSS 与 Tailwind v4 代码）、Flexbox 弹性布局游乐场、多层 Box-Shadow 与 Apple 液态玻璃参数实验室，以及 HiDPI Canvas 拖拽式三次贝塞尔曲线编辑器（支持过冲回弹与实时竞速对比播放）",
      "全新旗舰跨时区与工程时间应用「🌍 极光全球时区与时间戳工坊（Aurora World Time & Epoch Lab）」：基于标准 IANA 夏令时打造 14 座全球核心城市 24 小时工作热力矩阵，一键定位最佳公共会议时段并导出标准 RFC 5545 .ics 日历邀请与多时区 Markdown 纪要；集成 Unix 秒/毫秒/微秒/ISO 双向及批量转换、64-bit BigInt Snowflake 雪花 ID 解码器与节假日排除工作日排期推算",
      "全新旗舰矢量资产应用「✨ 极光矢量图形、徽章与 SVG 瘦身工坊（Aurora SVG & Asset Foundry）」：100% 离线零依赖生成 Shields 风格开源 README/博客矢量徽章、种子驱动多层极光波浪分隔线与平滑有机 Blob 矢量图；内置纯前端 SVG 代码瘦身优化器（剥离编辑器元数据/注释/多余小数位，精确统计压缩率并转 React/Astro JSX）以及多尺寸 Favicon / App Icon 图标包（SVG + 512/180px PNG）",
      "全新桌面小组件「灵感心愿墙（wishpulse）」实时展示社区心愿数、开发中/已上线进度与最热需求；Spotlight 新增 > regex / > css / > tz / > svg 直达命令",
    ],
  },
  {
    version: "1.10.0",
    name: "Polaris Atelier",
    date: "2026-12-11",
    notes: [
      "全新社区理性讨论广场「⚖️ 观点辩论场（Community Debates）」：支持按编程技术 / 职场成长 / 学习方法 / 产品设计 / 生活方式 5 大分类发起正反议题（自定义正方与反方立场标签）、实时正反支持率对战条、一键立场投票（可改投或撤回）、按立场分栏发表结构化论点与「👍 认同」点赞并触发站内通知（debate_argued / debate_endorsed），支持将正反观点汇总为 Markdown 决策笔记一键存入 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰视觉出图应用「📸 极光代码卡片、截图标注与长图工坊（Aurora Shot & Code Card Studio）」：100% 本地 Canvas 离线运行，支持 TS/Python/Rust/SQL/CSS/Bash 多语言词法高亮代码海报（6 套极光主题、高亮行/Diff +/- 标记与 2x Retina PNG 导出/复制）；内置截图标注与隐私打码（支持 Ctrl+V 粘贴截图、编号步骤、箭头、高亮框、荧光笔、文字及不可逆真实像素块马赛克打码）；支持 2~12 张本地图片一键竖向长图、横向拼接与 2×2/3×3 宫格拼图",
      "全新旗舰网络工程应用「🌐 极光网络子网、IPv6 与安全头工坊（Aurora Net & CIDR Workbench）」：精确计算 IPv4 CIDR / 掩码（含 /31 点对点与 /32 主机路由）、32 位二进制网络/主机位分段高亮、IP 归属检测、等分子网切分与 VLSM 变长子网自动规划（支持 CSV 与 Markdown 存 Notes）；内置 128-bit BigInt IPv6 RFC 5952 最短压缩与展开计算、URL/UTM 追踪链接构造器、35+ 常用 TCP/UDP 端口速查与 Content-Security-Policy (CSP) 安全头评分审计",
      "全新旗舰效率训练应用「⌨️ 极光双语打字与代码盲打训练营（Aurora Typing & Code Speed Lab）」：涵盖英文盲打、TS/Python/Rust 代码符号高频特训、IME 拼音组词安全的中文测速与自定义文本 4 大模式，提供逐字正误高亮、实时 WPM/CPM 仪表与 HiDPI 速度趋势曲线、易错弱键热力分析、个人最佳（PB）持久化与灵动岛破纪录庆祝，支持一键存训练报告至 Notes",
      "全新旗舰系统与归档应用「📦 极光离线 ZIP 归档与文件体检工坊（Aurora Archive & File Inspector）」：纯前端零依赖 PKZIP 二进制编解码器，支持离线透视任意 .zip/.docx/.xlsx/.jar 目录与压缩率、在线预览文本/Hex 并经 IEEE 802.3 CRC-32 校验单文件提取，以及多文件离线构建 DEFLATE 压缩 .zip；内置 20+ 种 Magic Bytes 真实文件格式识别、分页 16 字节 Hex+ASCII 查看器及 UTF-8 BOM / CRLF / LF / 行尾空格一键清洗",
      "全新桌面小组件「观点辩论场（debatepulse）」实时展示辩题数、论点数与热门正反交锋比分；Spotlight 新增 > shot / > net / > type / > zip 直达命令",
    ],
  },
  {
    version: "1.9.0",
    name: "Equinox Forge",
    date: "2026-12-10",
    notes: [
      "全新社区协作内容广场「📚 宝藏清单广场（Community Curated Collections）」：支持按编程技术 / 效率工具 / 学习路线 / 书影音游 / 城市生活 5 大分类创建结构化资源合集、开放社区成员共同补充条目（严格校验安全 https 外链）、个人本地勾选进度追踪、一键收藏与互动通知（collection_starred / collection_contributed），并可将整份清单导出为 Markdown 待办清单存入 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰媒体工具「🎙️ 极光离线音频剪辑与波形工坊（Aurora Audio & Waveform Studio）」：100% 本地离线解码 MP3/WAV/M4A/OGG 或麦克风实时录音，HiDPI 波形交互框选 A/B 剪辑区间，支持保留选区裁剪、淡入淡出包络、峰值响度归一化（-1 dBFS）、音量增减、倒放、倍速试听、Peak/RMS/削波诊断，内置纯前端 16-bit PCM WAV 二进制编码器直出下载",
      "全新旗舰数据库与查询工具「🗄️ 极光离线 SQL 与多表查询演练场（Aurora SQL Query Workbench）」：纯 TypeScript 零 eval 关系型 SQL 解析执行引擎，完整支持 INNER/LEFT JOIN、WHERE、GROUP BY、HAVING、ORDER BY、LIMIT、标量/聚合函数与 CREATE/INSERT/UPDATE/DELETE，支持导入任意本地 CSV/TSV/JSON 文件直接建表写 SQL 查询，内置 EXPLAIN 执行计划与结果导出 CSV/Notes",
      "全新旗舰理工数学应用「📐 极光高等数学与函数绘图工坊（Aurora Math & Plotter Lab）」：CSP 安全数学解析器 + HiDPI 多函数 2D 交互式坐标系（拖拽平移 / 滚轮缩放 / 悬停读数 / 导出 PNG），内置 4 阶数值求导叠加、复化辛普森定积分阴影计算与自动寻根、矩阵线性代数实验室（行列式 / 逆矩阵 / 转置 / 秩与 RREF / 矩阵乘法 / Ax=b 线性方程组求解）以及正态/二项/泊松概率分布计算器",
      "全新高频装机验机工具「🖥️ 极光外设与屏幕硬件检测台（Aurora Hardware & Peripheral Lab）」：87 键可视化全键无冲（NKRO）测试、鼠标实时回报率（Hz）与 <80ms 微动异常双击故障诊断、显示器实测刷新率（Hz）/ 掉帧图与全屏纯色坏点/256 灰阶检测、纯 Web Audio 左右声道独立测试与 20Hz~18kHz 频率发生器，一键生成硬件体检报告存 Notes",
      "全新桌面小组件「宝藏清单广场（listpulse）」实时展示社区清单数、宝藏条目数与热门合集；Spotlight 新增 > audio / > sql / > math / > hw 直达命令",
    ],
  },
  {
    version: "1.8.0",
    name: "Solstice Atlas",
    date: "2026-12-10",
    notes: [
      "全新社区协作玩法「🎯 目标共学室（Community Goal Sprints）」：支持按学习考证 / 编程造物 / 运动健康 / 深度阅读 / 效率养成 5 大分类立下可量化公开目标（自定义目标次数与单位），社区成员可一键「🤝 一起共学」、提交具体进展打卡日志、点亮「🔥 加油助威」并触发站内通知（sprint_joined / sprint_checkin / sprint_cheered），支持将完整打卡日记一键沉淀至 Guandao Notes，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰数据分析应用「🔬 极光离线数据与统计工坊（Aurora Data & Stats Lab）」：100% 本地离线零上传，支持拖放或粘贴 CSV / TSV / JSON 自动解析、多条件筛选排序与一键去重、自动字段画像（均值 / 中位数 / 标准差 / 四分位 / 偏度 / IQR 异常值）、HiDPI 直方图 + XY 最小二乘线性回归（y=ax+b, r, R²）、Pearson 相关性热力图与分组聚合透视，一键导出 CSV/JSON/PNG 及 Markdown 统计报告存 Notes",
      "全新旗舰全栈开发应用「⚙️ 极光数据结构与 Cron/API 工坊（Aurora Schema & Cron Studio）」：粘贴 JSON 一键推断生成 TypeScript / Zod / JSON Schema / Go Struct / Python Dataclass / SQL DDL 六大目标代码（自动识别 UUID / Email / URL / ISO 日期与可选字段）；内置 5 段标准 Cron 中文语义解释与多时区未来 10 次触发仿真；支持 cURL 命令一键转 fetch / Python requests / Go net/http 与 HTTP 状态码速查",
      "全新旗舰办公与隐私工具「📑 极光离线 PDF 与证件拼版工坊（Aurora PDF & Print Composer）」：纯前端零依赖 PDF 1.4 二进制编译器（标准 xref 与 /DCTDecode 图像流），支持多图合卷转 PDF（排序 / 90° 旋转 / A4/Letter/自适应 / 页码 / 黑白扫描滤镜）及专设「证件正反面安全水印 A4 拼版」模式（防盗用斜向水印可调浓度、黑白复印效果、一键导出 A4 标准 PDF / 高清 PNG，隐私证件绝不离开本机）",
      "全新旗舰项目管理应用「🗓️ 极光甘特图与里程碑排期工坊（Aurora Gantt & Timeline Studio）」：内置真实关键路径法（CPM）调度引擎，自动计算早/晚起止与浮动天数、检测循环依赖并高亮关键路径，支持一键「⚡ 智能顺排」、3 套实战模板，直出矢量 SVG、标准 RFC 5545 日历 .ics 与 Notes 排期表",
      "全新桌面小组件「目标共学室（sprintpulse）」实时展示进行中/已达成目标数与热门共学进度；Spotlight 新增 > data / > schema / > pdf / > gantt 直达命令",
    ],
  },
  {
    version: "1.7.0",
    name: "Meridian Craft",
    date: "2026-12-10",
    notes: [
      "全新社区知识协作「💬 互助答疑台（Community Q&A Desk）」：支持按编程开发 / 学习考证 / 设计创作 / 系统玩法 / 生活效率 5 大分类发起结构化提问、撰写回答、提问者一键「✓ 采纳最佳答案」与回答「▲ 有帮助」投票，自动触发站内通知（qa_answered / qa_accepted），并支持一键将完整问答存入 Guandao Notes 收集箱，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰办公应用「📄 极光简历与文档排版工坊（Aurora Resume & Doc Studio）」：实时 A4 纸张排版预览 + 现代双栏 / 经典学术 / 极简留白 / 极客开发 4 套出版版式 + 3 套精选内容模板，内置 ATS 与 STAR 量化成果自检评分引擎，支持 @media print 纯净 A4 PDF 打印、导出独立 HTML、JSON 备份恢复及一键存 Notes",
      "全新旗舰设计开发应用「🎨 极光色彩与设计令牌工坊（Aurora Color & Design Token Studio）」：精确实现 sRGB ↔ OKLCH 感知色彩空间转换与 50~950 均匀色阶生成，内置 WCAG 2.1 + APCA 无障碍对比度校验、一键 OKLCH 亮度修复 AA/AAA 前景色、4 种色觉障碍视觉模拟、配色和谐与渐变毛玻璃 CSS 实验室，一键导出 CSS Variables / Tailwind v4 @theme / W3C DTCG JSON",
      "全新旗舰工程图表应用「🧩 极光流程图与架构图工坊（Aurora Diagram Studio）」：纯前端零依赖 Mermaid 子集解析与自动分层拓扑布局引擎，支持 flowchart TD/LR（6 种节点形状、subgraph 分组、环路回边路由）与 sequenceDiagram 时序图，交互式 HiDPI 画布拖拽平移与滚轮缩放，4 套配色主题并直出纯矢量 SVG 与 2x 高清 PNG",
      "全新高频安全工具「🔐 本地加密与 2FA 保险箱（Aurora Crypto & 2FA Vault）」：100% 离线 WebCrypto，集成 RFC 6238 TOTP 动态口令验证器（支持 Base32 与 otpauth:// 导入、每秒倒计时）、AES-256-GCM + PBKDF2 (210,000 次迭代) 便携密文加解密、本地文件拖放 SHA-256/384/512 校验和比对，以及 JWT 离线解析与 HS256/384/512 签名验证",
      "全新桌面小组件「互助答疑台（qapulse）」实时显示待解答/已解决数与最新提问；Spotlight 新增 > resume / > color / > diagram / > totp 直达命令",
    ],
  },
  {
    version: "1.6.0",
    name: "Prism Workbench",
    date: "2026-12-10",
    notes: [
      "全新社区实用共享库「🧰 实用百宝箱（Community Vault）」：支持分享与检索 AI 提示词 / 代码片段 / 效率技巧 / 宝藏工具 / 学习干货 / 生活妙招 6 大类高频知识卡片，支持一键复制正文、一键存入 Guandao Notes 收集箱、实用点赞通知与个人云端收藏，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰生产力应用「📊 极光公式表格工坊（Aurora Sheet Studio）」：内置 CSP 安全递归下降公式引擎（支持 A1/区域引用、SUM/AVG/MIN/MAX/COUNT/ROUND/IF、循环引用与除零保护）、多工作表与列排序、3 套实用模板（项目工时成本 / 成绩 GPA / 合租 AA 分摊），支持 UTF-8 BOM CSV 双向导入导出与 Markdown 表格一键存 Notes",
      "全新旗舰学习应用「📇 极光间隔记忆卡片（Aurora Flashcards）」：基于标准 SM-2 间隔重复算法打造，内置前端算法高频题 / Git & Linux 速查 / 科技职场英语 3 套共 30 张精选卡组，支持 Space 翻面与 1~4 键盘速刷、清空卡组灵动岛联动、批量导入、Anki TSV 导出与未来 7 天复习曲线预测",
      "全新高频离线工具「⚡ 离线二维码与文本工坊（QR & Text Studio）」：纯前端 ISO/IEC 18004 二维码编码器（支持 UTF-8 中文、Wi-Fi 一键连网、vCard 电子名片与快捷邮件，导出 SVG / 2x PNG，隐私数据绝不上传）+ 实用文本清洗台（盘古中英文加空格、行去重排序、5 种代码命名互转与 URL/邮箱/数字智能提取）",
      "全新生活与工程计算台「💰 财务规划与科学计算工坊（Finance & SciCalc）」：等额本息 vs 等额本金房贷对比与 CSV 明细、复利与定投 Canvas 增长曲线（含通胀折现）、支持变量赋值与三角/对数函数的 CSP 安全科学表达式计算器、年度个税参考估算与多人 AA 最小转账次数结算器",
      "全新桌面小组件「实用百宝箱（vaultpulse）」实时展示社区干货总数与热榜精选；Spotlight 新增 > sheets / > flashcards / > qr / > fin 直达命令",
    ],
  },
  {
    version: "1.5.0",
    name: "Solstice Horizon",
    date: "2026-12-09",
    notes: [
      "全新社区音乐共创「🎵 星河点歌台（Community Jukebox）」：支持按 6 种曲风分享心头好歌与安利语（严格校验 https 安全外链）、点亮「🎧 同频共鸣」、内置纯 Web Audio 曲风氛围和弦试听，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰生产力应用「📊 极光数据图表工坊（Aurora Chart Studio）」：支持柱状图 / 折线面积图 / 环形占比图 / 能力雷达图 4 种视图、4 套极光配色与 4 套开箱模板，高分屏实时预览并支持一键导出独立 SVG、2x 高清 PNG 与 CSV 表格",
      "全新旗舰数学视觉应用「🧬 康威生命游戏实验室（Conway's Life Lab）」：B3/S23 细胞自动机 + 极光年龄渐变着色，内置 Gosper 滑翔机枪、Pulsar 脉冲星、Kok's 星系、飞船舰队与随机星云汤 5 套经典预设，支持手绘、单步推进与 PNG 导出",
      "全新旗舰经典益智应用「💣 极光扫雷大师（Aurora Minesweeper Pro）」：初级 9×9 / 中级 12×12 / 专家 16×12 三档难度，首击安全保护、洪水填充、右键与触控插旗、数字和弦快开与最佳通关秒数纪录，通关实时联动灵动岛",
      "全新桌面小组件「星河点歌台（jukepulse）」：桌面上实时展示共听歌单数与同频榜首曲目；Spotlight 新增 > charts / > life / > mine 直达命令",
    ],
  },
  {
    version: "1.4.0",
    name: "Aurora Cosmos",
    date: "2026-12-09",
    notes: [
      "全新社区时空互动「🌌 时光胶囊（Time Capsule Vault）」：支持给未来的自己或社区封存定时解封信件（10 分钟 ~ 5 年，支持公开/私密与 5 种心情），未到解封时间由服务端严格锁止正文、展示实时倒计时与期待值，解封后自动开放正文并支持送出祝福，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新旗舰生产力应用「🧠 极光思维导图（Aurora MindMap Studio）」：自动无重叠树状布局与平滑 SVG 贝塞尔连线、画布拖拽平移/缩放、Tab/Enter 快捷建枝、子树折叠与 6 色极光节点主题，内置 3 套模板并支持导出高清 SVG 矢量图与 Markdown 大纲",
      "全新旗舰物理娱乐应用「🌌 宇宙引力沙盘（Gravity Cosmos）」：60fps 真实 N-Body 万有引力物理引擎，支持拖拽弹射造星、质量与动量守恒碰撞合并、流光星轨，内置太阳系 / 浪漫双星 / 经典三体 8 字轨 / 星系碰撞 4 套天文预设与高清星空 PNG 截图",
      "全新旗舰益智应用「🧩 极光 2048（Aurora 2048）」：支持 4×4 经典与 5×5 进阶双棋盘、键盘/WASD/触屏滑动全支持、最多 5 步悔棋与历史最高分持久化，达成 512/1024/2048 自动联动灵动岛庆祝",
      "全新桌面小组件「时光胶囊（capsulepulse）」：实时展示解封/封印胶囊数量与最近一枚倒计时；Spotlight 新增 > mindmap / > cosmos / > 2048 直达命令",
    ],
  },
  {
    version: "1.3.0",
    name: "Nebula Arcade",
    date: "2026-12-09",
    notes: [
      "全新社区共创玩法「🎨 星云像素画板（Community Pixel Wall）」：24×16 全社区共享实时像素壁画，16 色星云调色板自由落笔、贡献画师 Top 5 榜单与高清 PNG 纪念图导出，桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新解压趣味应用「🫧 物理流沙沙盒（Zen Sand）」：60fps 纯 Canvas 2D 细胞自动机粒子物理引擎，支持星沙、流水、岩石、植物（遇水生长）与火焰（点燃枝叶）实时交互，内置「星光瀑布」演示场景与 PNG 保存",
      "全新疗愈实用应用「⏱️ 呼吸放松与白噪音工坊（Breathe & Ambience）」：4 套科学呼吸节律光环（箱式专注 / 4-7-8 助眠 / 5-5 平衡 / 活力唤醒）+ 4 轨纯 Web Audio 本地实时合成环境白噪音混音台（细雨 / 海浪 / 微风 / 深空嗡鸣）",
      "全新桌面小组件「星云像素墙（pixelpulse）」：桌面上直接实时缩略渲染全社区共创像素壁画；Spotlight 新增 > sandbox / > breathe 直达命令",
    ],
  },
  {
    version: "1.2.0",
    name: "Starlight Studio",
    date: "2026-12-09",
    notes: [
      "全新社区趣味互动「🍾 星光漂流瓶（Drift Bottle）」：支持按许愿/心事/灵感/提问/祝福五大主题匿名或实名投入星海、随机捞瓶、点亮星光与温暖回信（自动推送站内互动通知），桌面社交中心与手机伴侣（/m/）双端同步上线",
      "全新内置创意应用「🎹 星光合成器（Starlight Synth）」：零依赖纯 Web Audio 实时合成器与 4 轨 8 步电子鼓机，内置 13 键鼠标/键盘（A~K）演奏钢琴、4 种音色、3 套节奏预设、实时波形画布与 JSON 节拍导出，播放联动灵动岛提示",
      "全新内置趣味实用应用「🎲 灵感决策轮盘（Decision Wheel & Dice）」：平滑物理减速彩色大转盘（支持自定义选项与 4 套高频生活/工作模板），内置 D4~D100 多面骰子与星光硬币正反面统计",
      "全新桌面小组件「星海漂流瓶（driftpulse）」：实时展示星海漂流瓶总数、累计回信与精选预览，点击一键直达星海；Spotlight 新增 > synth / > decision 直达命令",
    ],
  },
  {
    version: "1.1.0",
    name: "Social Spark",
    date: "2026-12-09",
    notes: [
      "全新「每日星火打卡」与连续签到（Streak）：支持 6 种今日心情状态与一句话动态，展示今日社区打卡星火墙，打卡实时联动灵动岛反馈",
      "动态表情表态（Emoji Reactions）：每条动态支持 ❤️ / 🔥 / 😂 / 👏 / ✨ / 🤯 六种快捷表情回应，零刷新局部实时更新并推送互动通知",
      "动态互动投票（Polls）：发布动态时可选附带 2~4 个投票选项，支持实时查看票数、百分比进度条与一键改投",
      "趣味「👋 拍一拍」互动：在动态卡片与发现好友中一键拍一拍好友，随机发送趣味招呼并内置 1 小时冷却防刷与屏蔽保护",
      "全新「社交星火」桌面小组件（socialpulse）与移动端伴侣（/m/）社区同步升级，手机端同样支持每日心情打卡、表情表态与互动投票",
    ],
  },
  {
    version: "1.0.0",
    name: "Lumina 1.0",
    date: "2026-12-09",
    notes: [
      "Guandao OS 正式版 1.0（Lumina 1.0）正式上线：集齐液态光学玻璃桌面、交互式灵动岛（桌面 + 手机双端）、极光分层点击与开窗动效、5 套低开销原生动态壁纸、30+ 完整内置应用与移动端伴侣",
      "完整生产力与创作生态：Guandao Notes（GFM Markdown / 分栏同步滚动 / .md/.html/.txt/PDF/ZIP/JSON 导入导出）、看板工坊、像素与图片工坊、记账与预算工坊、快捷书签台、极简演示工坊、比对与正则工坊、密码与密钥工坊、禅定模式与 Spotlight 全局命令",
      "账号、社交与云端基础设施就绪：支持 GitHub OAuth 与邮箱密码双方式登录、改密自动吊销其他活跃会话、纯邮箱账号密码二次验证注销、社交广场/私信/通知、D1 瞬态重试与自动备份、R2 私有文件存储与 PWA 离线外壳",
      "全栈深度审计与生产加固：统一重置正式版 SemVer 1.0.0 与应用/插件兼容基线，修复 17 项前后端与 Service Worker 核心缺陷并通过全量静态检查、单测、安全自测、CSP 校验与 Playwright 端到端验证",
    ],
  },
  {
    version: "3.0.0",
    name: "Lumina Core",
    date: "2026-12-09",
    notes: [
      "Guandao OS 3.0 全栈代码深度审计与内核加固（Lumina Core / 曜光内核）：全面排查前后端、Service Worker、多端交互与测试基线，集中修复 17 项核心缺陷",
      "账号与权限安全加固：修复邮箱登录绕过待注销状态（deletion_state）、管理员关闭成员登录时误拦截版主及 D1 异常降级放行；修改密码后自动吊销其他活跃会话；支持纯邮箱账号通过密码二次验证完成注销并在安全中心正确展示认证状态",
      "后端可靠性与边界修复：修复插件拒审新版本误将已上架插件整包下架、修复限流规则中 backup-restore 吞掉 restore/preview 与重复 pairing-claim 定义、修复 R2 HEAD 请求流泄漏与 HEAD 静态路由漏写安全响应头、修复社交回复通知漏查双向屏蔽",
      "Service Worker 缓存安全修复：严禁缓存重定向后的 HTML（彻底杜绝移动端 / → /m/ 缓存污染）、为 CACHE_URLS 补齐同源与 /api 绕过校验、精确匹配当前缓存桶名称",
      "桌面与移动端交互精修：修复 Launchpad 拖拽排序占位符自匹配、修复窗口关闭 235ms 动画期间的重开竞态与懒加载监听器泄漏、消除灵动岛播放音乐时 4Hz 无效重排与均衡器闪烁、修复移动端灵动岛层级遮挡弹窗并在设置页补齐动态壁纸/动效开关、修复主题中心预览保存/记账 0 元预算/图片逆时针旋转方向与晨雾粒子回绕",
    ],
  },
  {
    version: "2.9.0",
    name: "Aurora Motion",
    date: "2026-12-08",
    notes: [
      "全新 ColorOS 17 风格「极光点击动效引擎」（Aurora Motion）：全局按钮、Dock 图标、桌面图标、小组件与手机伴侣卡片全面接入按压跟手缩放、3D 指尖微倾与抬手物理超调回弹，支持并行随时打断，高频连点丝滑不卡顿",
      "指尖极光水光涟漪（Luminous Tap Ring & Bloom）：从精确点击坐标发射柔和的高光扩散环与中心水光光晕，自动适配深浅主题并在并发点击时自动管控节点上限",
      "并行图标到窗口弹簧跃迁（Parallel Icon-to-Window Morph）：打开应用时自动捕捉触发源坐标（Dock / 桌面图标 / 指尖点击点）以非线性弹簧曲线平滑展开，关闭时优雅回缩至 Dock，拖动标题栏瞬间立即打断入场动画",
      "全新超低开销原生「动态壁纸引擎」（Live Wallpaper，Alt+L / Spotlight > livewall）：内置极光流云、液态光球、星尘微粒、霓虹海浪、禅意晨雾 5 套动态壁纸与静态模式，流体预设采用离屏低分画布 + GPU 双线性柔焦渲染，自动响应深浅主题、切后台暂停与窗口拖拽让位",
      "三档动效偏好（极光标准 / 极光增强 / 精简动效）：支持 Spotlight（> motion）与快捷键 Alt+M 一键切换并由灵动岛实时反馈，自动尊重系统 prefers-reduced-motion 无障碍偏好",
    ],
  },
  {
    version: "2.8.0",
    name: "Liquid Glass",
    date: "2026-12-07",
    notes: [
      "全新交互式「灵动岛」（Dynamic Island，Alt+I）：悬浮于桌面顶栏中央，内置弹簧阻尼多态形变状态机，实时联动音乐播放（旋转迷你封面与 4 柱动态音频律动波形）、番茄专注倒计时、即时系统通知弹出与禅定状态指示",
      "灵动岛快捷控制中枢：点击灵动岛或按 Alt+I 展开高透液态玻璃面板，集成音乐迷你播控（切歌/播放暂停/直达播放器）、番茄专注快捷入口，以及深浅外观、换壁纸、禅定模式、Spotlight 全局搜索四格磁贴",
      "Apple Liquid Glass 液态光学玻璃质感升级：引入斜向镜面折射层（--os-glass-sheen）、四边菲涅尔镜面高光（Fresnel Specular Rim）与高饱和通透背景模糊（28px / 190%），全面重构顶栏、下拉菜单、Dock 胶囊底座、Spotlight、窗口与桌面小组件的光学层次（同时支持深色与浅色主题）",
      "连续曲率圆角与微交互精修：统一桌面窗口、卡片与立体交通灯按钮的内高光层次，修复 Focus Studio 底栏硬编码旧版本号",
    ],
  },
  {
    version: "2.7.0",
    name: "Prism Pulse",
    date: "2026-12-07",
    notes: [
      "全新内置应用「记账与预算工坊」（Budget Studio）：纯本地个人收支记账、按月切换统计、月度预算超支预警进度条、支出分类占比可视化，支持 CSV 表格导出与 JSON 完整备份恢复",
      "全新内置应用「快捷书签台」（Bookmark Dock）：自定义分组标签、关键词即时过滤、置顶常用站点与访问频次统计，严格校验 http/https 安全协议并支持 JSON 迁移备份",
      "全新内置应用「极简演示工坊」（Slide Deck Studio）：用 Markdown + --- 创作 16:9 幻灯片，内置 4 套视觉主题与技术分享/周报模板，支持全屏键盘翻页放映及导出双击即播的独立离线 HTML 演示文稿",
      "全新「本月账单」桌面小组件（budgetpulse）：实时展示本月支出、预算使用率与结余，点击直达记账工坊；Spotlight 新增 > budget / > slides / > bookmarks 直达命令",
      "6 项系统缺陷修复：修复「今日概览」小组件 UTC 跨日导致 00:00~08:00 数据归零、修复「看板进度」小组件不随操作实时刷新、修复 Spotlight 切换深浅主题刷新后回退、支持 Esc 快捷退出禅定模式、修复图片工坊示例图版本号与看板导出文件名的本地日期偏差",
    ],
  },
  {
    version: "2.6.0",
    name: "Craft Atelier",
    date: "2026-12-01",
    notes: [
      "全新内置应用「看板工坊」（Kanban Studio）：多看板项目管理、待开始/进行中/已完成三列拖拽与一键流转、优先级/标签/关键词过滤，支持完整 JSON 备份导出与导入",
      "全新内置应用「像素与图片工坊」（Image Studio）：100% 浏览器本地 Canvas 离线处理，支持 WebP/PNG/JPEG 格式转换与压缩率对比、等比缩放、旋转翻转、6 套色彩滤镜、圆角裁切与渐变展示边框",
      "桌面禅定模式（Zen Mode，Alt+Z）：一键隐藏桌面图标、小组件与 Dock 进入沉浸工作态，支持菜单栏、Spotlight（> zen）与底部胶囊快捷开关",
      "全新「看板进度」桌面小组件：实时展示当前看板完成率与状态计数，点击直达看板工坊",
      "Guandao Notes 全面升级：支持完整 GFM Markdown（表格、代码高亮、交互式任务清单回写）与桌面分栏同步滚动、单篇导出（.md / 独立 .html / .txt / 打印 PDF）、全量 .zip / .json 备份与拖拽导入，手机伴侣同步支持编辑/预览切换与 .md 导出",
      "UI 质感与多端一致性精修：全局极细暗色透明滚动条、统一毛玻璃与壁纸暗角层次、单一数据源版本号、手机伴侣实时时钟与精简 5 Tab 信息架构",
    ],
  },
  {
    version: "2.5.0",
    name: "Prism Desk",
    date: "2026-11-29",
    notes: [
      "全新内置应用「比对与正则工坊」（Diff & Regex Lab）：基于 LCS 算法实现带行号的行级代码/文本 Diff 高亮与 Unified Diff 一键复制，内置支持捕获组、实时替换与 8 套高频预设的正则表达式实验室",
      "全新内置应用「密码与密钥工坊」（Password Studio）：基于无偏 CSPRNG（crypto.getRandomValues）生成高强度密码、易记词组与 API Key/JWT/Hex/UUID 开发者密钥，配实时信息熵评估，历史仅存内存绝不落盘",
      "Spotlight 2.5 全局命令引擎：Ctrl/⌘+K 现支持系统命令直达（切换深浅主题、网格/层叠整理窗口、最小化/关闭全部窗口、剪贴板历史、快捷键一览及新工坊应用）",
      "全新「今日概览」桌面小组件：一卡汇总今日剩余待办、习惯打卡进度与番茄专注时长，点击各项一键直达对应应用",
    ],
  },
  {
    version: "2.4.0",
    name: "Social Pulse",
    date: "2026-11-28",
    notes: [
      "全新独立桌面应用「社交中心」（Guandao Social）：直驻桌面与 Dock，集成动态广场（话题/关注流/热门排序/点赞/回复/@提及）、1v1 站内私信、发现好友与互动通知",
      "桌面与 Dock 实时社交未读角标：登录后自动同步未读私信与互动通知总数，无需打开窗口即可一目了然",
      "邮箱注册与双方式登录安全升级：支持邮箱 + 密码直接注册/登录（PBKDF2-SHA256），账号中心新增修改/设置登录密码，GitHub 账号也可补充邮箱登录密码",
      "移动端伴侣（/m/）新增社区动态标签页与邮箱登录/注册面板，多端社交体验一致",
      "系统稳定性全面加固：后端接入 D1 瞬态错误指数退避重试、API 默认 no-store 防误缓存、细粒度社交与鉴权限流；前端全线客户端（含云盘与移动端）迁入带超时、幂等重试与熔断器的统一网络层，系统诊断中心新增社交服务与熔断器状态探测",
      "桌面小组件（Widgets）重构为双列自右向左自适应流式排版，解决卡片重叠、右侧裁切与底部溢出，明确窗口高于小组件的层级分层",
      "博客全面构建升级：迁移 Astro 7 Markdown 配置消除弃用警告、修复中文文章 RSS/Canonical 编码与东八区日期显示、清理失效链接",
    ],
  },
  {
    version: "2.3.0",
    name: "Studio Horizon",
    date: "2026-11-28",
    notes: [
      "全新内置应用 Dev Studio（开发者工具箱）：JSON 格式化/排序/压缩与校验、Base64/URL 双向编解码、时间戳互转、SHA-256 摘要与 UUID 批量生成",
      "全新内置应用 Habit Tracker（习惯打卡）：每日打卡、连续天数 Streak 计算与近 28 天热力格矩阵",
      "全新内置应用 Canvas Pad（灵感画板）：高分屏平滑手绘、多画笔粗细/调色板/橡皮擦、15 步撤销重做与 PNG 导出",
      "全新内置应用 Converter（换算工坊）：长度/重量/温度/存储容量双向换算，以及 HEX/RGB/HSL 色彩互转与 WCAG 对比度检测",
      "窗口置顶（Alt+P）与四角 1/4 屏象限贴靠（Alt+Shift+方向键）：置顶窗口独立层级并显示徽标",
      "剪贴板与快捷片段面板（Alt+V）：自动记录桌面内复制文本（忽略密码框），支持常用片段收藏置顶与一键清空",
      "Spotlight 2.3 升级：支持算式即时求值与回车复制，并可穿透检索本地笔记与待办任务一键直达",
      "Guandao Notes 2.3 升级：新增「分屏」实时 Markdown 对照预览、字数/行数/预计阅读时长统计与一键复制全文",
      "Focus Studio 2.3 升级：支持 1~120 分钟自定义时长，新增白噪音/窗外细雨/篝火低频三种本地合成声景与音量调节",
      "终端 2.3 升级与多项缺陷修复：终端新增 calc 与 open <应用ID>；修复生产严格 CSP 下计算器 new Function 求值报错、窗口分屏类名错配、任务搜索打断中文输入法组词、2.0 应用清单漏登及个性化设置旧版本号残留等 8 项问题",
    ],
  },
  {
    version: "2.2.0",
    name: "Chrono Flow",
    date: "2026-11-27",
    notes: [
      "全新内置应用 Clock Studio（时光）：多时区世界时钟与本地时差、带分圈记录的精确秒表、自定义倒数日（预置 2027 元旦 / 春节）",
      "窗口智能整理：Alt+G 网格平铺全部可见窗口、Alt+Shift+G 层叠排列，「窗口」菜单同步新增入口",
      "Focus Studio 升级：近 7 天专注柱状图；计时中浏览器标签页标题实时显示剩余时间，切到别的标签页也能看到进度",
      "快捷键一览面板新增「智能整理」分组",
    ],
  },
  {
    version: "2.1.0",
    name: "Fluid Workspace",
    date: "2026-11-27",
    notes: [
      "窗口分屏贴靠与快捷键 2.1：Alt+←/→/↑/↓/W 快速分屏、居中、最大化与关闭，Shift+? 唤起快捷键一览",
      "全新内置应用 Focus Studio（番茄专注）：SVG 环形进度、25/5/15 分钟预设、本地合成白噪音与每日专注统计",
      "性能架构升级：个性化设置 2.0、组件中心与工作空间 UI 全面改为按需懒加载，入口 JS 降至 401 KB",
      "桌面内置应用升级：文章窗口支持实时搜索与标签筛选、计算器支持逐字退格/精度修正/历史复用、终端新增 find/blog/uptime",
      "社区稳定性升级：修复 P1-8 并发竞态与详情页「← 返回」保留搜索/分类上下文",
      "博客体验升级：全站 ⌘K 命令面板、文章字号切换与 [/] 切篇、作品/归档/装备/标签页实时筛选与排序",
    ],
  },
  {
    version: "2.0.11",
    name: "Loose Ends",
    date: "2026-11-23",
    notes: [
      "备份合并恢复先按哈希跳过再写 R2：重复内容不再产生看不见的孤儿对象，同一次备份里的重复文件也只落一份",
      "插件安装上限把「数一遍再插入」改成条件插入抢名额：并发安装不再能把 40 个上限撑破",
      "窗口关闭只通知一次：Shell 回调与 close() 返回值双通道不再重复触发清理与 saveLayout",
      "窄视口恢复布局时把叠在一起的窗口错开位置，不再全部压在屏幕右下角",
      "同步增量拉取新增 (updated_at, entity_id) 游标（nextCursor）：同毫秒写入的多条变更分页不再被跳过",
    ],
  },
  {
    version: "2.0.10",
    name: "Cleanup",
    date: "2026-11-22",
    notes: [
      "删除失败的文件（pending_delete）会在云盘列表时自动重试清理：R2 删除成功才删行，失败留给下次，不再永久泄漏对象与行",
      "系统设置的数值滑杆用键盘（方向键 / Home / End）调整后立即落盘：关窗重开不再回到旧值",
    ],
  },
  {
    version: "2.0.9",
    name: "Range Proof",
    date: "2026-11-22",
    notes: [
      "文件读取按字节区间解析 Range：起点越过文件末尾统一回 416 与 `Content-Range: bytes */总长`，不再把整包当 206",
      "文件的 content/download 支持 HEAD：只返回元数据、body 为空，探测大小不必先下载整包",
      "插件 /net 代理边读边截断（256 KiB 上限）：超大响应不再整包进内存，超限后主动取消上游读取避免挂连接",
      "被版主下架（hidden）的作品不能由作者重新发布：恢复只能走审核「恢复」，重发也不能抹掉审核记录",
      "评论举报按目标批量结算：隐藏一条评论会同时关闭它全部 open/reviewing 举报，不再留下悬挂工单",
      "重开系统设置/市场时侧栏高亮跟随当前分类，不再出现「高亮在 A、内容是 B」",
      "wrangler 升级到 4.166.0：修复本机 workerd 启动时 `miniflare-email-store` 拒绝访问，本地 E2E 不再被环境卡住",
    ],
  },
  {
    version: "2.0.8",
    name: "Trust Gate",
    date: "2026-11-22",
    notes: [
      "插件更新与回退同样校验签名信任：撤销密钥、invalid 签名、非原开发者的密钥都不能再装/更新/回退",
      "通知音量可以设成 0（静音）：设置面板显示 0、实际也按 0，不再被 `|| 45` 打回默认",
      "引导收尾只写用户真正点过的选项：不再关掉程序坞自动隐藏、不把 Cloud 模式改成 local",
      "设备命名框里按 Esc 不再跳过引导，连点也不会重复收尾",
      "更新中心检查失败后清掉旧版本号：「应用更新」不会停留在可点却无效的状态",
      "插件市场搜索过滤后详情栏随选中状态重绘，不会出现旧内容配空按钮",
    ],
  },
  {
    version: "2.0.7",
    name: "Review Integrity",
    date: "2026-11-22",
    notes: [
      "审核「通过」只接受待审核/未通过，「恢复」只接受已隐藏：作者撤回的草稿不能再被审核员替他发布",
      "作者删除作品时结算关联举报：否则 open 举报会一直挂着，后续举报处理还可能把软删作品改回 hidden",
      "账号注销的重验票据改为检查通过后才消费：被 409 挡住时不必重走 GitHub OAuth",
      "审核卡按状态给按钮（通过/恢复），draft 无按钮，与服务端策略一致",
      "新增 2 个单测文件 11 条用例，并对三条修复各做了一次负向对照",
    ],
  },
  {
    version: "2.0.6",
    name: "Shell Proof",
    date: "2026-11-22",
    notes: [
      "社区壁纸标题转义：自定义名字来自别人的作品标题，直接拼进设置页 title/alt/文本就是存储型 HTML 注入",
      "1.x 升级布局快照不再写 0×0 viewport：旧写法会让比例计算放大 1440 倍、窗口被夹到右下",
      "「清空本机数据」真正清空 IndexedDB 壁纸库：原来删的是一个不存在的伪键，且刷新没等清理完成",
      "网格图标拖拽按图标中心选落点：原来用左上角阈值判定，第一个图标恒命中，顺序永远插到最前",
      "强调色「自动」可以恢复：只有显式给色才关闭壁纸主色联动，改材质/圆角不再误关",
      "市场封面不再拼 style 的 url()：preview 来自作者可控清单，HTML 转义救不了 CSS 上下文，改输出 <img> 并由 safeUrl/escapeAttr 双重把关",
      "评论「加载更多」记住作品身份：切到别的作品后旧请求回来直接丢弃，不再把 A 的评论写进 B",
      "发布权限接口要求管理员对等：审核员不再能封禁/解封，也不能改同级审核员或自己",
      "笔记与任务读取补字段归一化：旧本地数据缺 tags/body 或优先级枚举外时不再 TypeError/取 undefined",
      "通知分页不再把本页条数当总数；错误面板「重试」按视图分派；幻灯片计时器随灯箱关闭",
      "新增 4 个纯函数模块与 19 条单测、2 条真实浏览器 E2E（注入 + 清空），并跑了负向对照",
      "第二轮审计增补：7 个单测文件 29 条用例、1 条真实 Worker E2E（发布权限），全量 E2E 198 passed",
    ],
  },
  {
    version: "2.0.5",
    name: "Param Budget",
    date: "2026-11-21",
    notes: [
      "通知「标记已读」按 40 条分块：一条 UPDATE 绑定 now + user_id + N 个 id，N=99 就撞 D1 100 参数上限",
      "插件市场 trending 的近 30 天下载聚合按块查询：候选最多 200 行，候选数 ≥99 时旧实现直接 500",
      "新增 worker/api/sql.js 统一 chunkIds / placeholdersFor，深目录删除与同步分块也改用它，避免三份实现漂移",
      "新增假 D1 强校验绑定参数上限的单测：退回单条 IN 立刻失败（负向对照已跑）",
    ],
  },
  {
    version: "2.0.4",
    name: "Quiet Repairs",
    date: "2026-11-21",
    notes: [
      "同步 applyChange 改为条件写：并发 push 不再各自算同一个 revision 后互相覆盖（丢失更新）",
      "抽奖与「存储告警每天一次」改用本地日，UTC 日在东八区会让本地 00:00–08:00 仍算昨天",
      "≥99 个节点的目录树递归删除/永久删除改为分块执行，不再撞 D1 100 参数上限而 500",
      "新增并发冲突、本地日边界单测，并给深目录删除补真实 Worker E2E（120 层 → 409 → 递归 → 清空）",
      "设备配对领取把状态转换当唯一闸门：两个并发轮询只会签发一枚 Session",
      "失败的备份按前缀清理 R2 半成品，避免 size_bytes 为 NULL 的孤儿对象悄悄累积",
      "同步 push 与文件上传的配额检查改成「写语句内条件子查询 / 先占位再复核」，并发不再能突破 5000 实体、2000 墓碑与 5 GiB 上限",
    ],
  },
  {
    version: "2.0.3",
    name: "Silent Ballot",
    date: "2026-11-21",
    notes: [
      "修复 /sb 同源代理误删 Authorization：Supabase 只看到匿名请求，登录用户写入全部被 RLS 拒绝",
      "议会投票、树洞发帖、社交名片共用这条身份链，代理现在只剥离本站 Cookie，保留 Bearer token",
      "新增真实 Worker + 真实 Supabase 的代理回归用例：带 JWT 报 PGRST301，不带报 42501",
    ],
  },
  {
    version: "2.0.2",
    name: "Hard Evidence",
    date: "2026-11-21",
    notes: [
      "社区审核链补上真实浏览器证据：拒绝、重新提交、通过、隐藏、恢复、撤回都能在界面上走完",
      "审核接口的权限与未知动作分支加了真实 Worker 断言（403 / 400 / 404）",
      "sandbox-origin 用例改为按 iframe name 等待导航，消除 CI 偶发「iframe 未出现」",
      "撤掉「页面级插件安装未入 Playwright」的过期结论（该链路已有实跑用例）",
    ],
  },
  {
    version: "2.0.1",
    name: "Steady Clicks",
    date: "2026-11-20",
    notes: [
      "修复社区搜索结果页点作品卡片打不开详情（分页代理误吞点击）",
      "分页只认带数字 data-page 的按钮，外壳写入的 data-page=\"desktop\" 不再参与判定",
      "详情页增加视图目标校验：旧请求返回后不会覆盖已经打开的新视图",
      "社区 App 重复挂载时先卸载旧实例，一次点击不再触发两套监听",
      "新增社区「搜索 → 点卡片 → 详情」端到端回归用例",
    ],
  },
  {
    version: "2.0.0",
    name: "The Platform Era",
    date: "2026-11-05",
    notes: [
      "统一内核 Guandao Core：启动流程、生命周期、事件总线、错误隔离",
      "应用注册中心与统一 Manifest：应用状态不再靠 UI 伪装",
      "统一权限服务：默认拒绝、逐项授权、审计日志",
      "统一 Window Manager：贴靠 / 分屏 / 工作空间快照与跨设备重算",
      "系统设置（System Center）整合八类设置，改动真实生效",
      "首次启动七步引导：Local / Cloud 模式、个性化、设备、应用与工作空间",
      "更新中心：版本、构建信息、兼容性检查与数据保护检查",
      "应用与资源市场：应用 / 插件 / 主题 / 组件 / 壁纸 / 工作空间的统一入口",
      "1.x 数据迁移：先备份、再迁移、幂等可重试、旧键完全保留",
    ],
  },
  {
    version: "1.9.0",
    name: "Polish Before the Next Era",
    date: "2026-11-04",
    notes: ["按需加载应用", "错误边界与资源回收", "诊断中心与性能实验室", "质量门禁 CI"],
  },
  {
    version: "1.8.0",
    name: "Seamless Experience",
    date: "2026-11-04",
    notes: ["自适应外壳（桌面 / 平板 / 手机）", "PWA 与离线页", "接力与配对"],
  },
];