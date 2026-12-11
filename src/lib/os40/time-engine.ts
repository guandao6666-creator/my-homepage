/**
 * Guandao OS 1.11 · 极光全球时区、跨国会议与时间戳引擎（Aurora World Time & Epoch Engine）
 *
 * 100% 纯 TypeScript 零依赖（基于标准 Intl.DateTimeFormat 与 BigInt）：
 *   - 14 座全球核心城市实时 IANA 夏令时解析与 24 小时工作时段热力矩阵
 *   - 自动寻找多时区「最佳公共黄金会议时段」+ 导出标准 RFC 5545 .ics 邀请与多时区 Markdown
 *   - Unix 秒/毫秒/微秒 / ISO 8601 / 批量日志时间戳双向转换
 *   - 64-bit BigInt Snowflake 雪花 ID 解码器（Twitter / Discord / 自定义纪元）
 *   - 工作日/节假日推算与里程碑截止日计算器
 */

export type WorldCity = {
  id: string;
  name: string;
  region: string;
  timeZone: string;
  flag: string;
};

export const WORLD_CITIES: WorldCity[] = [
  { id: "shanghai", name: "北京 / 上海", region: "中国", timeZone: "Asia/Shanghai", flag: "🇨🇳" },
  { id: "tokyo", name: "东京", region: "日本", timeZone: "Asia/Tokyo", flag: "🇯🇵" },
  { id: "singapore", name: "新加坡", region: "新加坡", timeZone: "Asia/Singapore", flag: "🇸🇬" },
  { id: "seoul", name: "首尔", region: "韩国", timeZone: "Asia/Seoul", flag: "🇰🇷" },
  { id: "sydney", name: "悉尼", region: "澳大利亚", timeZone: "Australia/Sydney", flag: "🇦🇺" },
  { id: "dubai", name: "迪拜", region: "阿联酋", timeZone: "Asia/Dubai", flag: "🇦🇪" },
  { id: "london", name: "伦敦", region: "英国", timeZone: "Europe/London", flag: "🇬🇧" },
  { id: "berlin", name: "柏林 / 巴黎", region: "欧洲", timeZone: "Europe/Berlin", flag: "🇪🇺" },
  { id: "newyork", name: "纽约", region: "美国东部", timeZone: "America/New_York", flag: "🇺🇸" },
  { id: "sanfrancisco", name: "旧金山", region: "美国西部", timeZone: "America/Los_Angeles", flag: "🇺🇸" },
  { id: "chicago", name: "芝加哥", region: "美国中部", timeZone: "America/Chicago", flag: "🇺🇸" },
  { id: "toronto", name: "多伦多", region: "加拿大", timeZone: "America/Toronto", flag: "🇨🇦" },
  { id: "saopaulo", name: "圣保罗", region: "巴西", timeZone: "America/Sao_Paulo", flag: "🇧🇷" },
  { id: "utc", name: "UTC 协调世界时", region: "标准", timeZone: "UTC", flag: "🌐" },
];

export type HourBand = "work" | "stretch" | "night";

export type CityLocalParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: string;
  formattedDate: string;
  formattedTime: string;
  band: HourBand;
};

export function classifyHourBand(hour: number): HourBand {
  if (hour >= 9 && hour < 18) return "work";
  if ((hour >= 7 && hour < 9) || (hour >= 18 && hour < 22)) return "stretch";
  return "night";
}

export function getCityLocalParts(date: Date, timeZone: string): CityLocalParts {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts = dtf.formatToParts(date);
  const pick = (t: string) => parts.find((p) => p.type === t)?.value || "00";
  const year = Number(pick("year"));
  const month = Number(pick("month"));
  const day = Number(pick("day"));
  const rawHour = Number(pick("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(pick("minute"));
  const second = Number(pick("second"));
  const weekday = pick("weekday");
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday,
    formattedDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    formattedTime: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    band: classifyHourBand(hour),
  };
}

export type MeetingSlotScore = {
  utcHour: number;
  utcMs: number;
  score: number;
  maxScore: number;
  allWork: boolean;
  noNight: boolean;
  cityHours: Array<{
    city: WorldCity;
    localHour: number;
    dayDelta: number;
    band: HourBand;
    label: string;
  }>;
};

export function computeMeetingMatrix(baseDateYmd: string, cityIds: string[]): MeetingSlotScore[] {
  const cities = cityIds
    .map((id) => WORLD_CITIES.find((c) => c.id === id))
    .filter((c): c is WorldCity => Boolean(c));
  if (cities.length === 0) return [];

  const [y, m, d] = baseDateYmd.split("-").map((x) => Number(x));
  const baseDayUtc = Date.UTC(y || 2026, (m || 1) - 1, d || 1, 0, 0, 0);
  const baseDayNum = Math.floor(baseDayUtc / 86_400_000);

  const slots: MeetingSlotScore[] = [];
  for (let h = 0; h < 24; h++) {
    const utcMs = baseDayUtc + h * 3_600_000;
    const dt = new Date(utcMs);
    let score = 0;
    let allWork = true;
    let noNight = true;
    const cityHours = cities.map((city) => {
      const p = getCityLocalParts(dt, city.timeZone);
      const localDayUtc = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0);
      const dayDelta = Math.round(localDayUtc / 86_400_000) - baseDayNum;
      if (p.band === "work") score += 2;
      else if (p.band === "stretch") {
        score += 1;
        allWork = false;
      } else {
        allWork = false;
        noNight = false;
      }
      const deltaTag = dayDelta > 0 ? "+1d" : dayDelta < 0 ? "-1d" : "";
      return {
        city,
        localHour: p.hour,
        dayDelta,
        band: p.band,
        label: `${String(p.hour).padStart(2, "0")}:00${deltaTag}`,
      };
    });
    slots.push({
      utcHour: h,
      utcMs,
      score,
      maxScore: cities.length * 2,
      allWork,
      noNight,
      cityHours,
    });
  }
  return slots;
}

export function buildMeetingInviteMarkdown(
  title: string,
  startUtcMs: number,
  durationMin: number,
  cityIds: string[],
): string {
  const cities = cityIds
    .map((id) => WORLD_CITIES.find((c) => c.id === id))
    .filter((c): c is WorldCity => Boolean(c));
  const start = new Date(startUtcMs);
  const end = new Date(startUtcMs + durationMin * 60_000);
  const lines = [
    `# 🌍 跨时区会议邀请：${title || "同步会议"}`,
    "",
    `- **会议时长**：${durationMin} 分钟`,
    `- **UTC 时间**：${start.toISOString().replace(".000Z", "Z")} ~ ${end.toISOString().slice(11, 16)}Z`,
    "",
    "| 城市 | 当地日期 | 会议时段 | 状态 |",
    "| :--- | :--- | :--- | :--- |",
  ];
  for (const c of cities) {
    const s = getCityLocalParts(start, c.timeZone);
    const e = getCityLocalParts(end, c.timeZone);
    const status = s.band === "work" ? "🟢 工作时段" : s.band === "stretch" ? "🟡 弹性时段" : "🌙 夜间";
    lines.push(`| ${c.flag} ${c.name} | ${s.formattedDate} (${s.weekday}) | ${s.formattedTime} - ${e.formattedTime} | ${status} |`);
  }
  lines.push("", "*由 Guandao OS「极光全球时区工坊」生成*");
  return lines.join("\n");
}

function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

export function buildMeetingInviteIcs(
  title: string,
  startUtcMs: number,
  durationMin: number,
  description: string,
): string {
  const start = new Date(startUtcMs);
  const end = new Date(startUtcMs + Math.max(5, durationMin) * 60_000);
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guandao OS//Aurora TimeLab//CN",
    "BEGIN:VEVENT",
    `UID:guandao-tz-${startUtcMs}@guandao.xin`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${esc(title || "跨时区同步会议")}`,
    `DESCRIPTION:${esc(description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export type ParsedTimestamp = {
  ok: boolean;
  error?: string;
  ms: number;
  seconds: number;
  isoUtc: string;
  rfc2822: string;
  shanghai: string;
  local: string;
  detectedUnit: string;
  relative: string;
};

export function formatRelativeTime(targetMs: number, nowMs = Date.now()): string {
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  const dir = diffSec >= 0 ? "后" : "前";
  if (abs < 5) return "刚刚";
  if (abs < 60) return `${abs} 秒${dir}`;
  if (abs < 3600) return `${Math.floor(abs / 60)} 分钟${dir}`;
  if (abs < 86400) return `${Math.floor(abs / 3600)} 小时${dir}`;
  if (abs < 86400 * 365) return `${Math.floor(abs / 86400)} 天${dir}`;
  return `${(abs / (86400 * 365)).toFixed(1)} 年${dir}`;
}

export function parseTimestampInput(raw: string, nowMs = Date.now()): ParsedTimestamp {
  const s = String(raw || "").trim();
  if (!s || s.toLowerCase() === "now") {
    return buildParsedTimestamp(nowMs, "当前时间", nowMs);
  }
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (!Number.isFinite(num)) {
      return { ok: false, error: "数字超出有效范围", ms: 0, seconds: 0, isoUtc: "", rfc2822: "", shanghai: "", local: "", detectedUnit: "", relative: "" };
    }
    const abs = Math.abs(num);
    let ms = num;
    let unit = "Unix 毫秒 (ms)";
    if (abs < 1e11) {
      ms = Math.round(num * 1000);
      unit = "Unix 秒 (s)";
    } else if (abs >= 1e14 && abs < 1e17) {
      ms = Math.round(num / 1000);
      unit = "Unix 微秒 (μs)";
    } else if (abs >= 1e17) {
      ms = Math.round(num / 1e6);
      unit = "Unix 纳秒 (ns)";
    }
    return buildParsedTimestamp(ms, unit, nowMs);
  }
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) {
    return {
      ok: false,
      error: "无法识别该时间格式（支持 Unix 秒/毫秒、ISO 8601、RFC 2822 或 now）",
      ms: 0,
      seconds: 0,
      isoUtc: "",
      rfc2822: "",
      shanghai: "",
      local: "",
      detectedUnit: "",
      relative: "",
    };
  }
  return buildParsedTimestamp(parsed, "日期字符串", nowMs);
}

function buildParsedTimestamp(ms: number, unit: string, nowMs: number): ParsedTimestamp {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) {
    return { ok: false, error: "日期超出有效范围", ms: 0, seconds: 0, isoUtc: "", rfc2822: "", shanghai: "", local: "", detectedUnit: "", relative: "" };
  }
  const sh = getCityLocalParts(d, "Asia/Shanghai");
  return {
    ok: true,
    ms,
    seconds: Math.floor(ms / 1000),
    isoUtc: d.toISOString(),
    rfc2822: d.toUTCString(),
    shanghai: `${sh.formattedDate} ${sh.formattedTime}:${String(sh.second).padStart(2, "0")} (+08:00)`,
    local: d.toLocaleString(),
    detectedUnit: unit,
    relative: formatRelativeTime(ms, nowMs),
  };
}

export type SnowflakeDecoded = {
  ok: boolean;
  error?: string;
  id: string;
  timestampMs: number;
  isoUtc: string;
  datacenterId: number;
  workerId: number;
  sequence: number;
};

export const SNOWFLAKE_EPOCHS = {
  twitter: { label: "Twitter / X (2010-11-04)", epochMs: 1288834974657n },
  discord: { label: "Discord (2015-01-01)", epochMs: 1420070400000n },
  unix: { label: "Unix Epoch (1970-01-01)", epochMs: 0n },
};

export function decodeSnowflakeId(rawId: string, epochMs: bigint = SNOWFLAKE_EPOCHS.twitter.epochMs): SnowflakeDecoded {
  const clean = String(rawId || "").trim();
  if (!/^\d{1,20}$/.test(clean)) {
    return {
      ok: false,
      error: "请输入有效的正整数 64 位雪花 ID",
      id: clean,
      timestampMs: 0,
      isoUtc: "",
      datacenterId: 0,
      workerId: 0,
      sequence: 0,
    };
  }
  try {
    const id = BigInt(clean);
    const tsOffset = id >> 22n;
    const timestampMs = Number(tsOffset + epochMs);
    const datacenterId = Number((id >> 17n) & 31n);
    const workerId = Number((id >> 12n) & 31n);
    const sequence = Number(id & 4095n);
    const dt = new Date(timestampMs);
    if (Number.isNaN(dt.getTime())) {
      throw new Error("时间溢出");
    }
    return {
      ok: true,
      id: clean,
      timestampMs,
      isoUtc: dt.toISOString(),
      datacenterId,
      workerId,
      sequence,
    };
  } catch {
    return {
      ok: false,
      error: "无法解析该雪花 ID",
      id: clean,
      timestampMs: 0,
      isoUtc: "",
      datacenterId: 0,
      workerId: 0,
      sequence: 0,
    };
  }
}

export type BusinessDaysResult = {
  ok: boolean;
  error?: string;
  calendarDays: number;
  businessDays: number;
  weekendDays: number;
  holidayExcluded: number;
  workingHours: number;
};

function parseYmdUtc(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || "").trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(ms) ? null : ms;
}

function fmtYmdUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function calculateBusinessDays(
  startYmd: string,
  endYmd: string,
  holidaysYmd: string[] = [],
): BusinessDaysResult {
  const s = parseYmdUtc(startYmd);
  const e = parseYmdUtc(endYmd);
  if (s === null || e === null) {
    return { ok: false, error: "请输入有效的 YYYY-MM-DD 日期", calendarDays: 0, businessDays: 0, weekendDays: 0, holidayExcluded: 0, workingHours: 0 };
  }
  const lo = Math.min(s, e);
  const hi = Math.max(s, e);
  const spanDays = Math.round((hi - lo) / 86_400_000);
  if (spanDays > 36500) {
    return { ok: false, error: "跨度不能超过 100 年", calendarDays: 0, businessDays: 0, weekendDays: 0, holidayExcluded: 0, workingHours: 0 };
  }
  const holSet = new Set(holidaysYmd.map((h) => h.trim()).filter(Boolean));
  let businessDays = 0;
  let weekendDays = 0;
  let holidayExcluded = 0;

  for (let cur = lo; cur <= hi; cur += 86_400_000) {
    const dow = new Date(cur).getUTCDay();
    if (dow === 0 || dow === 6) {
      weekendDays++;
    } else if (holSet.has(fmtYmdUtc(cur))) {
      holidayExcluded++;
    } else {
      businessDays++;
    }
  }
  return {
    ok: true,
    calendarDays: spanDays + 1,
    businessDays,
    weekendDays,
    holidayExcluded,
    workingHours: businessDays * 8,
  };
}

export function addBusinessDays(startYmd: string, delta: number, holidaysYmd: string[] = []): string | null {
  const s = parseYmdUtc(startYmd);
  if (s === null) return null;
  const holSet = new Set(holidaysYmd.map((h) => h.trim()).filter(Boolean));
  const step = delta >= 0 ? 86_400_000 : -86_400_000;
  let remaining = Math.min(3650, Math.abs(Math.trunc(delta)));
  let cur = s;
  while (remaining > 0) {
    cur += step;
    const dow = new Date(cur).getUTCDay();
    if (dow !== 0 && dow !== 6 && !holSet.has(fmtYmdUtc(cur))) {
      remaining--;
    }
  }
  return fmtYmdUtc(cur);
}
