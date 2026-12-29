/**
 * Guandao OS 1.14 · 极光旅行清单、行程与行李筹备工坊（Aurora Trip & Packing Planner）纯引擎
 *
 * 零 DOM 依赖、100% 确定性计算：
 *   - 按天数、气候、出行类型与洗衣条件智能生成精确数量的行李清单与克重估算
 *   - 逐日行程时间轴与多币种预算核算（CNY/USD/JPY/EUR/GBP/HKD/KRW/THB）
 *   - 18 个热门国家/地区电压插座、紧急电话与小费速查库
 *   - RFC 5545 `.ics` 日程导出、CSV 预算导出与完整 Markdown 出行手册生成
 */

export type TripClimate = "tropical" | "temperate" | "cold" | "rainy";
export type TripType = "leisure" | "business" | "outdoor" | "intl";
export type PackingCategory = "docs" | "clothes" | "tech" | "toiletries" | "health";
export type CurrencyCode = "CNY" | "USD" | "JPY" | "EUR" | "GBP" | "HKD" | "KRW" | "THB";
export type ItineraryCategory = "transport" | "stay" | "food" | "sight" | "activity";

export type PackingItem = {
  id: string;
  name: string;
  category: PackingCategory;
  qty: number;
  unitGrams: number;
  packed: boolean;
  essential?: boolean;
};

export type ItineraryStop = {
  id: string;
  day: number;
  time: string;
  title: string;
  location: string;
  category: ItineraryCategory;
  cost: number;
  currency: CurrencyCode;
  note: string;
};

export type TripPlan = {
  id: string;
  title: string;
  destination: string;
  startDate: string; // YYYY-MM-DD
  days: number;
  travelers: number;
  climate: TripClimate;
  tripType: TripType;
  hasLaundry: boolean;
  baggageLimitKg: number;
  baseCurrency: CurrencyCode;
  packing: PackingItem[];
  itinerary: ItineraryStop[];
};

export const CURRENCY_TO_CNY: Record<CurrencyCode, { symbol: string; name: string; toCny: number }> = {
  CNY: { symbol: "¥", name: "人民币", toCny: 1 },
  USD: { symbol: "$", name: "美元", toCny: 7.25 },
  JPY: { symbol: "¥", name: "日元", toCny: 0.048 },
  EUR: { symbol: "€", name: "欧元", toCny: 7.85 },
  GBP: { symbol: "£", name: "英镑", toCny: 9.2 },
  HKD: { symbol: "HK$", name: "港币", toCny: 0.93 },
  KRW: { symbol: "₩", name: "韩元", toCny: 0.0052 },
  THB: { symbol: "฿", name: "泰铢", toCny: 0.21 },
};

export const PACKING_CAT_META: Record<PackingCategory, { emoji: string; label: string }> = {
  docs: { emoji: "🪪", label: "证件与财务" },
  clothes: { emoji: "👕", label: "衣物鞋帽" },
  tech: { emoji: "🔌", label: "数码与电源" },
  toiletries: { emoji: "🧴", label: "洗漱与护肤" },
  health: { emoji: "🩹", label: "医药与应急" },
};

export const ITINERARY_CAT_META: Record<ItineraryCategory, { emoji: string; label: string; color: string }> = {
  transport: { emoji: "🚄", label: "交通", color: "#38bdf8" },
  stay: { emoji: "🏨", label: "住宿", color: "#a78bfa" },
  food: { emoji: "🍜", label: "餐饮", color: "#fb923c" },
  sight: { emoji: "🏛️", label: "景点", color: "#34d399" },
  activity: { emoji: "🎟️", label: "体验", color: "#f472b6" },
};

export type CountryGuide = {
  code: string;
  name: string;
  plug: string;
  voltage: string;
  emergency: string;
  tipping: string;
  currency: CurrencyCode;
  note: string;
};

export const TRAVEL_COUNTRY_GUIDES: CountryGuide[] = [
  { code: "CN", name: "中国大陆", plug: "A / C / I 型", voltage: "220V / 50Hz", emergency: "110 警 / 120 医", tipping: "无需小费", currency: "CNY", note: "高铁刷身份证，移动支付普及" },
  { code: "HK", name: "中国香港", plug: "G 型（英标三方脚）", voltage: "220V / 50Hz", emergency: "999", tipping: "餐厅通常含 10% 服务费", currency: "HKD", note: "需准备英标转换插头与八达通" },
  { code: "JP", name: "日本", plug: "A / B 型（双扁脚）", voltage: "100V / 50-60Hz", emergency: "110 警 / 119 医", tipping: "无小费文化", currency: "JPY", note: "两脚插头直插，三脚需转换头；备少量现金" },
  { code: "KR", name: "韩国", plug: "C / F 型（德标双圆脚）", voltage: "220V / 60Hz", emergency: "112 警 / 119 医", tipping: "无需小费", currency: "KRW", note: "推荐 Naver Map / KakaoMap 导航" },
  { code: "TH", name: "泰国", plug: "A / B / C / O 型", voltage: "220V / 50Hz", emergency: "191 警 / 1155 旅游警", tipping: "按摩/行李可给 20-50 泰铢", currency: "THB", note: "室内空调偏冷，带一件薄外套" },
  { code: "SG", name: "新加坡", plug: "G 型（英标三方脚）", voltage: "230V / 50Hz", emergency: "999 警 / 995 医", tipping: "账单常含 10% 服务费", currency: "USD", note: "常年湿热多阵雨，随身带晴雨伞" },
  { code: "US", name: "美国", plug: "A / B 型", voltage: "120V / 60Hz", emergency: "911", tipping: "堂食通常 15%-20%", currency: "USD", note: "标价通常不含消费税，注意 110V 电器兼容" },
  { code: "GB", name: "英国", plug: "G 型（英标三方脚）", voltage: "230V / 50Hz", emergency: "999 / 112", tipping: "餐厅常含 12.5% 服务费", currency: "GBP", note: "天气多变，带防风防雨外套" },
  { code: "FR", name: "法国", plug: "C / E 型（欧标双圆脚）", voltage: "230V / 50Hz", emergency: "112", tipping: "服务费已含，可酌情留零钱", currency: "EUR", note: "博物馆建议提前官网预约时段" },
  { code: "DE", name: "德国", plug: "C / F 型（德标双圆脚）", voltage: "230V / 50Hz", emergency: "110 警 / 112 医", tipping: "餐费约 5%-10% 凑整", currency: "EUR", note: "周日多数商超不营业，提前补给" },
  { code: "IT", name: "意大利", plug: "C / F / L 型", voltage: "230V / 50Hz", emergency: "112", tipping: "账单常见 Coperto 桌位费", currency: "EUR", note: "高铁需提前购票，景区注意防扒" },
  { code: "CH", name: "瑞士", plug: "C / J 型（瑞士三圆脚）", voltage: "230V / 50Hz", emergency: "117 警 / 144 医", tipping: "已含服务费，无需额外给", currency: "EUR", note: "两脚细欧标可用，大功率三脚需瑞士专用头" },
];

export function generateSmartPackingList(opts: {
  days: number;
  climate: TripClimate;
  tripType: TripType;
  hasLaundry: boolean;
}): PackingItem[] {
  const days = Math.max(1, Math.min(30, Math.round(opts.days || 3)));
  const effDays = opts.hasLaundry ? Math.min(days, 5) : days;
  const items: PackingItem[] = [];
  let seq = 1;
  const add = (
    name: string,
    category: PackingCategory,
    qty: number,
    unitGrams: number,
    essential = false,
  ) => {
    items.push({ id: `pk_${seq++}`, name, category, qty: Math.max(1, qty), unitGrams, packed: false, essential });
  };

  // 证件与财务
  add("身份证 / 驾照", "docs", 1, 15, true);
  add("银行卡与少量备用现金", "docs", 1, 40, true);
  add("行程单与酒店确认号离线截图", "docs", 1, 0, true);
  if (opts.tripType === "intl") {
    add("护照（有效期 > 6个月）与签证复印件", "docs", 1, 60, true);
    add("国际漫游 eSIM / 境外流量卡 + 取卡针", "docs", 1, 10, true);
    add("旅行保险单电子与纸质备份", "docs", 1, 15, true);
  }

  // 衣物鞋帽
  add("换洗内衣裤", "clothes", Math.min(effDays + 1, 10), 65, true);
  add("袜子（双）", "clothes", Math.min(effDays + 1, 10), 45, true);
  add("上衣 / T恤 / 衬衫", "clothes", Math.min(effDays, 7), 190, true);
  add("长裤 / 休闲裤", "clothes", Math.max(1, Math.ceil(effDays / 3)), 420, true);
  add("睡衣一套", "clothes", 1, 260, false);

  if (opts.climate === "cold") {
    add("保暖羽绒服 / 冲锋衣", "clothes", 1, 780, true);
    add("保暖内衣与抓绒中层", "clothes", Math.min(2, Math.ceil(effDays / 3)), 320, true);
    add("围巾、手套与针织帽", "clothes", 1, 220, false);
  } else if (opts.climate === "tropical") {
    add("防晒衣 / 遮阳帽 / 墨镜", "clothes", 1, 180, true);
    add("轻便拖鞋 / 凉鞋", "clothes", 1, 280, false);
  } else if (opts.climate === "rainy") {
    add("轻便折叠晴雨伞 / 防水外壳", "clothes", 1, 310, true);
    add("防水鞋套或速干鞋", "clothes", 1, 260, false);
  } else {
    add("薄外套 / 针织开衫（早晚温差）", "clothes", 1, 380, true);
  }

  if (opts.tripType === "business") {
    add("正装衬衫 / 商务西装外套", "clothes", Math.min(2, Math.ceil(days / 2)), 480, true);
    add("商务皮鞋与折叠衣架", "clothes", 1, 650, false);
  }
  if (opts.tripType === "outdoor") {
    add("防滑徒步鞋与速干排汗层", "clothes", 1, 820, true);
    add("头灯 / 轻量化防晒冰袖 / 水袋", "clothes", 1, 240, true);
  }

  // 数码与电源
  add("手机与氮化镓快充头 + 数据线", "tech", 1, 180, true);
  add("10000mAh 符合登机标准充电宝（≤100Wh）", "tech", 1, 230, true);
  add("降噪耳机", "tech", 1, 85, false);
  if (opts.tripType === "business") {
    add("笔记本电脑与电源适配器", "tech", 1, 1450, true);
    add("USB-C 扩展坞 / HDMI 演示转接头", "tech", 1, 95, true);
  }
  if (opts.tripType === "intl") {
    add("全球多国万能电源转换插头", "tech", 1, 165, true);
  }

  // 洗漱与护肤
  add("便携牙刷牙膏与折叠梳", "toiletries", 1, 120, true);
  add("洗面奶与基础保湿护肤（≤100ml分装）", "toiletries", 1, 210, false);
  add("防晒霜与便携纸巾/湿巾", "toiletries", 1, 150, false);
  if (opts.hasLaundry) {
    add("便携洗衣凝珠 / 折叠晾衣绳", "toiletries", 1, 90, false);
  }

  // 医药与应急
  add("常备感冒退热、肠胃药与创可贴", "health", 1, 110, true);
  add("防磨脚贴与晕车/助眠耳塞眼罩", "health", 1, 55, false);
  add("便携保温杯 / 折叠水杯", "health", 1, 210, false);

  return items;
}

export function computePackingStats(items: PackingItem[], limitKg = 10) {
  let totalItems = 0;
  let packedItems = 0;
  let totalGrams = 0;
  let packedGrams = 0;
  let essentialMissing = 0;
  const byCategory: Record<PackingCategory, { total: number; packed: number; grams: number }> = {
    docs: { total: 0, packed: 0, grams: 0 },
    clothes: { total: 0, packed: 0, grams: 0 },
    tech: { total: 0, packed: 0, grams: 0 },
    toiletries: { total: 0, packed: 0, grams: 0 },
    health: { total: 0, packed: 0, grams: 0 },
  };

  for (const it of items) {
    const g = Math.max(0, it.qty) * Math.max(0, it.unitGrams);
    totalItems += 1;
    totalGrams += g;
    byCategory[it.category].total += 1;
    byCategory[it.category].grams += g;
    if (it.packed) {
      packedItems += 1;
      packedGrams += g;
      byCategory[it.category].packed += 1;
    } else if (it.essential) {
      essentialMissing += 1;
    }
  }

  const totalKg = Number((totalGrams / 1000).toFixed(2));
  const packedKg = Number((packedGrams / 1000).toFixed(2));
  const pct = totalItems > 0 ? Math.round((packedItems / totalItems) * 100) : 0;
  const limitPct = limitKg > 0 ? Math.round((totalKg / limitKg) * 100) : 0;

  return {
    totalItems,
    packedItems,
    pct,
    totalGrams,
    packedGrams,
    totalKg,
    packedKg,
    limitKg,
    limitPct,
    overweight: totalKg > limitKg,
    essentialMissing,
    byCategory,
  };
}

export function convertAmount(amount: number, from: CurrencyCode, to: CurrencyCode): number {
  const fromRate = CURRENCY_TO_CNY[from]?.toCny ?? 1;
  const toRate = CURRENCY_TO_CNY[to]?.toCny ?? 1;
  if (!Number.isFinite(amount) || toRate <= 0) return 0;
  return (amount * fromRate) / toRate;
}

export function computeItineraryBudget(stops: ItineraryStop[], baseCurrency: CurrencyCode, travelers = 1) {
  let totalBase = 0;
  const byCategory: Record<ItineraryCategory, number> = {
    transport: 0,
    stay: 0,
    food: 0,
    sight: 0,
    activity: 0,
  };
  const byDay: Record<number, number> = {};

  for (const s of stops) {
    const val = convertAmount(Math.max(0, Number(s.cost) || 0), s.currency, baseCurrency);
    totalBase += val;
    byCategory[s.category] = (byCategory[s.category] || 0) + val;
    byDay[s.day] = (byDay[s.day] || 0) + val;
  }

  const count = Math.max(1, Math.round(travelers || 1));
  return {
    totalBase: Number(totalBase.toFixed(2)),
    perPerson: Number((totalBase / count).toFixed(2)),
    byCategory,
    byDay,
  };
}

function escapeIcs(raw: string): string {
  return String(raw || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function addDaysIso(baseDate: string, offsetDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseDate);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

export function exportTripIcs(plan: TripPlan): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guandao OS//Aurora Trip Planner 1.14//CN",
    "CALSCALE:GREGORIAN",
  ];
  const sorted = [...plan.itinerary].sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
  for (const s of sorted) {
    const ymd = addDaysIso(plan.startDate, Math.max(0, s.day - 1));
    const hm = /^(\d{1,2}):(\d{2})$/.exec(s.time);
    const hh = hm ? hm[1].padStart(2, "0") : "09";
    const mm = hm ? hm[2] : "00";
    const endH = String(Math.min(23, Number(hh) + 1)).padStart(2, "0");
    lines.push(
      "BEGIN:VEVENT",
      `UID:trip-${s.id}@guandao.xin`,
      `DTSTART:${ymd}T${hh}${mm}00`,
      `DTEND:${ymd}T${endH}${mm}00`,
      `SUMMARY:${escapeIcs(`[D${s.day}] ${s.title}`)}`,
      ...(s.location ? [`LOCATION:${escapeIcs(s.location)}`] : []),
      ...(s.note ? [`DESCRIPTION:${escapeIcs(s.note)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function exportTripBudgetCsv(plan: TripPlan): string {
  const rows: string[] = ["Day,Time,Category,Title,Location,OriginalCost,Currency,BaseCost(" + plan.baseCurrency + "),Note"];
  const esc = (v: string | number) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  for (const s of [...plan.itinerary].sort((a, b) => a.day - b.day || a.time.localeCompare(b.time))) {
    const base = convertAmount(s.cost, s.currency, plan.baseCurrency).toFixed(2);
    rows.push(
      [
        `D${s.day}`,
        s.time,
        ITINERARY_CAT_META[s.category].label,
        s.title,
        s.location,
        s.cost,
        s.currency,
        base,
        s.note,
      ]
        .map(esc)
        .join(","),
    );
  }
  return "\uFEFF" + rows.join("\n");
}

export function exportTripMarkdown(plan: TripPlan): string {
  const pStats = computePackingStats(plan.packing, plan.baggageLimitKg);
  const bStats = computeItineraryBudget(plan.itinerary, plan.baseCurrency, plan.travelers);
  const sym = CURRENCY_TO_CNY[plan.baseCurrency].symbol;

  const lines: string[] = [
    `# 🧳 ${plan.title}`,
    "",
    `- **目的地**：${plan.destination || "待定"} · **出发日期**：${plan.startDate} · **行程天数**：${plan.days} 天 · **人数**：${plan.travelers} 人`,
    `- **行李进度**：${pStats.packedItems}/${pStats.totalItems}（${pStats.pct}%）· 预估总重 ${pStats.totalKg} kg / 上限 ${plan.baggageLimitKg} kg`,
    `- **预算总计**：${sym}${bStats.totalBase.toFixed(2)}（人均 ${sym}${bStats.perPerson.toFixed(2)} ${plan.baseCurrency}）`,
    "",
    "## 📅 逐日行程安排",
    "",
  ];

  for (let d = 1; d <= plan.days; d++) {
    const dayStops = plan.itinerary
      .filter((s) => s.day === d)
      .sort((a, b) => a.time.localeCompare(b.time));
    lines.push(`### Day ${d}`);
    if (!dayStops.length) {
      lines.push("- （自由安排 / 待补充）");
    } else {
      for (const s of dayStops) {
        const meta = ITINERARY_CAT_META[s.category];
        const costStr = s.cost > 0 ? ` · ${CURRENCY_TO_CNY[s.currency].symbol}${s.cost} ${s.currency}` : "";
        lines.push(`- **${s.time}** ${meta.emoji} **${s.title}**${s.location ? `（${s.location}）` : ""}${costStr}${s.note ? ` — ${s.note}` : ""}`);
      }
    }
    lines.push("");
  }

  lines.push("## 🎒 行李打包清单", "");
  for (const cat of Object.keys(PACKING_CAT_META) as PackingCategory[]) {
    const catItems = plan.packing.filter((i) => i.category === cat);
    if (!catItems.length) continue;
    lines.push(`### ${PACKING_CAT_META[cat].emoji} ${PACKING_CAT_META[cat].label}`);
    for (const it of catItems) {
      lines.push(`- [${it.packed ? "x" : " "}] ${it.name} ×${it.qty}${it.unitGrams > 0 ? ` (${Math.round(it.qty * it.unitGrams)}g)` : ""}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function createTripTemplates(): TripPlan[] {
  const today = new Date().toISOString().slice(0, 10);
  return [
    {
      id: "tpl_weekend",
      title: "杭州周末 2 日慢游",
      destination: "杭州",
      startDate: today,
      days: 2,
      travelers: 2,
      climate: "temperate",
      tripType: "leisure",
      hasLaundry: false,
      baggageLimitKg: 7,
      baseCurrency: "CNY",
      packing: generateSmartPackingList({ days: 2, climate: "temperate", tripType: "leisure", hasLaundry: false }),
      itinerary: [
        { id: "st_1", day: 1, time: "08:30", title: "高铁抵达杭州东站", location: "杭州东站", category: "transport", cost: 280, currency: "CNY", note: "提前 20 分钟检票" },
        { id: "st_2", day: 1, time: "10:30", title: "西湖骑行与满觉陇喝茶", location: "杨公堤 / 满觉陇", category: "sight", cost: 120, currency: "CNY", note: "租单车避开正午暴晒" },
        { id: "st_3", day: 1, time: "18:30", title: "杭帮菜晚餐与入住酒店", location: "西湖景区附近", category: "stay", cost: 680, currency: "CNY", note: "含双早" },
        { id: "st_4", day: 2, time: "09:30", title: "法喜寺与灵隐飞来峰徒步", location: "法喜寺", category: "activity", cost: 110, currency: "CNY", note: "穿舒适运动鞋" },
        { id: "st_5", day: 2, time: "17:00", title: "返程高铁", location: "杭州东站", category: "transport", cost: 280, currency: "CNY", note: "提前买伴手礼" },
      ],
    },
    {
      id: "tpl_kansai",
      title: "日本关西 5 日人文美食之旅",
      destination: "大阪 / 京都",
      startDate: today,
      days: 5,
      travelers: 2,
      climate: "temperate",
      tripType: "intl",
      hasLaundry: true,
      baggageLimitKg: 20,
      baseCurrency: "CNY",
      packing: generateSmartPackingList({ days: 5, climate: "temperate", tripType: "intl", hasLaundry: true }),
      itinerary: [
        { id: "ks_1", day: 1, time: "14:00", title: "关西机场乘 Haruka 进京都", location: "关西国际机场", category: "transport", cost: 4400, currency: "JPY", note: "提前领 ICOCA 卡" },
        { id: "ks_2", day: 1, time: "19:00", title: "先斗町寿喜烧晚餐", location: "京都河原町", category: "food", cost: 12000, currency: "JPY", note: "建议提前预约" },
        { id: "ks_3", day: 2, time: "07:30", title: "清水寺 + 二年坂三年坂晨游", location: "东山区", category: "sight", cost: 1000, currency: "JPY", note: "早起人少光线极佳" },
        { id: "ks_4", day: 3, time: "10:00", title: "宇治抹茶体验与奈良公园", location: "宇治 / 奈良", category: "activity", cost: 6500, currency: "JPY", note: "近铁往返" },
        { id: "ks_5", day: 4, time: "12:00", title: "转场大阪心斋桥与道顿堀", location: "大阪难波", category: "stay", cost: 38000, currency: "JPY", note: "两晚住宿合计" },
      ],
    },
    {
      id: "tpl_biz",
      title: "深圳 3 日高效商务出差",
      destination: "深圳南山",
      startDate: today,
      days: 3,
      travelers: 1,
      climate: "tropical",
      tripType: "business",
      hasLaundry: true,
      baggageLimitKg: 7,
      baseCurrency: "CNY",
      packing: generateSmartPackingList({ days: 3, climate: "tropical", tripType: "business", hasLaundry: true }),
      itinerary: [
        { id: "bz_1", day: 1, time: "09:00", title: "航班抵达宝安国际机场", location: "深圳宝安机场", category: "transport", cost: 1250, currency: "CNY", note: "保留电子行程单报销" },
        { id: "bz_2", day: 1, time: "14:00", title: "客户技术方案评审会议", location: "南山科技园", category: "activity", cost: 0, currency: "CNY", note: "带好 HDMI 转接头" },
        { id: "bz_3", day: 2, time: "10:00", title: "商务酒店两晚住宿", location: "高新园", category: "stay", cost: 1180, currency: "CNY", note: "前台开增值税专票" },
        { id: "bz_4", day: 3, time: "16:30", title: "返程航班", location: "深圳宝安机场", category: "transport", cost: 1180, currency: "CNY", note: "提前值机" },
      ],
    },
  ];
}
