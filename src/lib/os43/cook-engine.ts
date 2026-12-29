/**
 * Guandao OS 1.14 · 极光智能食谱缩放、烘焙换算与备餐工坊（Aurora Kitchen, Baking & Meal Prep Lab）纯引擎
 *
 * 100% 离线零依赖：
 *   - 烘焙百分比（Baker's %）精确计算水合率/含盐率/酵母比，支持按份数或按烤盘几何面积（圆形/方形）等比缩放
 *   - 16 种常见中西方厨房食材真实密度体积↔克重双向换算 + 烤箱 °C / °F / 风炉 (-20°C) 换算
 *   - 多菜同步出锅倒排时间轴算法（按目标开饭时间反推每道菜备菜、下锅与静置精确时刻）
 *   - 多食谱一键合并去重买菜清单（按食材品类分组）与 Markdown 存 Notes
 */

export type IngredientCategory = "produce" | "protein" | "dairy" | "pantry" | "baking";

export type RecipeIngredient = {
  name: string;
  amount: number;
  unit: string;
  category: IngredientCategory;
  role?: "flour" | "liquid" | "salt" | "yeast" | "other";
};

export type KitchenRecipe = {
  id: string;
  name: string;
  servings: number;
  isBaking: boolean;
  prepMin: number;
  cookMin: number;
  restMin: number;
  ingredients: RecipeIngredient[];
};

export const INGREDIENT_CAT_META: Record<IngredientCategory, { emoji: string; label: string }> = {
  produce: { emoji: "🥬", label: "蔬果菌菇" },
  protein: { emoji: "🥩", label: "肉蛋海鲜" },
  dairy: { emoji: "🧈", label: "乳品油脂" },
  baking: { emoji: "🌾", label: "面粉烘焙" },
  pantry: { emoji: "🧂", label: "粮油调料" },
};

export const BUILTIN_RECIPES: KitchenRecipe[] = [
  {
    id: "sourdough",
    name: "经典乡村欧包（高水合酸种）",
    servings: 1,
    isBaking: true,
    prepMin: 30,
    cookMin: 42,
    restMin: 45,
    ingredients: [
      { name: "高筋面包粉 T65", amount: 400, unit: "g", category: "baking", role: "flour" },
      { name: "全麦面粉", amount: 100, unit: "g", category: "baking", role: "flour" },
      { name: "常温饮用水", amount: 365, unit: "g", category: "pantry", role: "liquid" },
      { name: "天然鲁邦种 / 酵头", amount: 100, unit: "g", category: "baking", role: "yeast" },
      { name: "海盐", amount: 10, unit: "g", category: "pantry", role: "salt" },
    ],
  },
  {
    id: "neapolitan_pizza",
    name: "意式那不勒斯披萨面团",
    servings: 2,
    isBaking: true,
    prepMin: 20,
    cookMin: 12,
    restMin: 10,
    ingredients: [
      { name: "00 号披萨面粉", amount: 300, unit: "g", category: "baking", role: "flour" },
      { name: "冷水", amount: 195, unit: "g", category: "pantry", role: "liquid" },
      { name: "即发干酵母", amount: 2, unit: "g", category: "baking", role: "yeast" },
      { name: "细海盐", amount: 8, unit: "g", category: "pantry", role: "salt" },
      { name: "特级初榨橄榄油", amount: 10, unit: "g", category: "pantry", role: "other" },
    ],
  },
  {
    id: "basque_cake",
    name: "流心巴斯克芝士蛋糕（6寸）",
    servings: 6,
    isBaking: true,
    prepMin: 15,
    cookMin: 25,
    restMin: 60,
    ingredients: [
      { name: "奶油奶酪 Cream Cheese", amount: 250, unit: "g", category: "dairy", role: "other" },
      { name: "淡奶油", amount: 150, unit: "g", category: "dairy", role: "liquid" },
      { name: "细砂糖", amount: 65, unit: "g", category: "baking", role: "other" },
      { name: "全蛋（带壳约60g/枚）", amount: 120, unit: "g", category: "protein", role: "liquid" },
      { name: "玉米淀粉", amount: 10, unit: "g", category: "baking", role: "flour" },
    ],
  },
  {
    id: "braised_pork",
    name: "家常本帮红烧肉",
    servings: 3,
    isBaking: false,
    prepMin: 15,
    cookMin: 50,
    restMin: 5,
    ingredients: [
      { name: "带皮五花肉", amount: 500, unit: "g", category: "protein" },
      { name: "黄冰糖", amount: 25, unit: "g", category: "pantry" },
      { name: "生姜", amount: 20, unit: "g", category: "produce" },
      { name: "小葱", amount: 30, unit: "g", category: "produce" },
      { name: "生抽", amount: 30, unit: "ml", category: "pantry" },
      { name: "老抽", amount: 10, unit: "ml", category: "pantry" },
      { name: "黄酒 / 料酒", amount: 45, unit: "ml", category: "pantry" },
    ],
  },
  {
    id: "tomato_egg",
    name: "鲜汁番茄滑蛋",
    servings: 2,
    isBaking: false,
    prepMin: 8,
    cookMin: 8,
    restMin: 0,
    ingredients: [
      { name: "熟透番茄", amount: 320, unit: "g", category: "produce" },
      { name: "鸡蛋", amount: 4, unit: "个", category: "protein" },
      { name: "小葱", amount: 15, unit: "g", category: "produce" },
      { name: "细砂糖", amount: 6, unit: "g", category: "pantry" },
      { name: "食盐", amount: 3, unit: "g", category: "pantry" },
    ],
  },
];

export type PanShape = "round" | "square";

export function computePanScaleFactor(
  from: { shape: PanShape; a: number; b?: number },
  to: { shape: PanShape; a: number; b?: number },
): number {
  const area = (p: { shape: PanShape; a: number; b?: number }) => {
    const a = Math.max(1, Number(p.a) || 1);
    if (p.shape === "round") return Math.PI * (a / 2) * (a / 2);
    const b = Math.max(1, Number(p.b ?? a) || a);
    return a * b;
  };
  const base = area(from);
  return base > 0 ? Number((area(to) / base).toFixed(3)) : 1;
}

export function scaleRecipe(recipe: KitchenRecipe, factor: number) {
  const safeFactor = Math.max(0.1, Math.min(20, Number(factor) || 1));
  const scaled = recipe.ingredients.map((ing) => ({
    ...ing,
    scaledAmount: Number((ing.amount * safeFactor).toFixed(ing.amount * safeFactor >= 20 ? 1 : 2)),
  }));

  let flourTotal = 0;
  let liquidTotal = 0;
  let saltTotal = 0;
  let yeastTotal = 0;
  let totalWeightG = 0;

  for (const it of scaled) {
    if (it.unit === "g" || it.unit === "ml") totalWeightG += it.scaledAmount;
    if (it.role === "flour") flourTotal += it.scaledAmount;
    if (it.role === "liquid") liquidTotal += it.scaledAmount;
    if (it.role === "salt") saltTotal += it.scaledAmount;
    if (it.role === "yeast") yeastTotal += it.scaledAmount;
  }

  const bakers =
    flourTotal > 0
      ? {
          flourTotal: Number(flourTotal.toFixed(1)),
          hydrationPct: Number(((liquidTotal / flourTotal) * 100).toFixed(1)),
          saltPct: Number(((saltTotal / flourTotal) * 100).toFixed(2)),
          yeastPct: Number(((yeastTotal / flourTotal) * 100).toFixed(2)),
          rows: scaled.map((it) => ({
            ...it,
            bakersPct: Number(((it.scaledAmount / flourTotal) * 100).toFixed(1)),
          })),
        }
      : null;

  return {
    factor: safeFactor,
    targetServings: Number((recipe.servings * safeFactor).toFixed(1)),
    totalWeightG: Number(totalWeightG.toFixed(1)),
    ingredients: scaled,
    bakers,
  };
}

export type DensityEntry = {
  id: string;
  name: string;
  gramsPerMl: number;
};

export const CULINARY_DENSITIES: DensityEntry[] = [
  { id: "water", name: "水 / 高汤", gramsPerMl: 1.0 },
  { id: "milk", name: "全脂牛奶", gramsPerMl: 1.03 },
  { id: "cream", name: "淡奶油", gramsPerMl: 1.01 },
  { id: "ap_flour", name: "中筋/高筋面粉", gramsPerMl: 0.53 },
  { id: "cake_flour", name: "低筋蛋糕粉", gramsPerMl: 0.48 },
  { id: "cornstarch", name: "玉米淀粉", gramsPerMl: 0.54 },
  { id: "sugar", name: "细砂糖", gramsPerMl: 0.85 },
  { id: "brown_sugar", name: "压实红糖/黑糖", gramsPerMl: 0.93 },
  { id: "powder_sugar", name: "糖粉", gramsPerMl: 0.51 },
  { id: "butter", name: "黄油", gramsPerMl: 0.96 },
  { id: "olive_oil", name: "橄榄油 / 食用油", gramsPerMl: 0.92 },
  { id: "honey", name: "蜂蜜 / 枫糖浆", gramsPerMl: 1.42 },
  { id: "soy_sauce", name: "生抽 / 酱油", gramsPerMl: 1.15 },
  { id: "salt_fine", name: "细食盐", gramsPerMl: 1.22 },
  { id: "cocoa", name: "无糖可可粉", gramsPerMl: 0.5 },
  { id: "oats", name: "燕麦片", gramsPerMl: 0.38 },
];

export type KitchenUnit = "g" | "oz" | "lb" | "ml" | "tsp" | "tbsp" | "cup_us" | "cup_metric";

const UNIT_META: Record<KitchenUnit, { label: string; kind: "mass" | "vol"; toBase: number }> = {
  g: { label: "克 (g)", kind: "mass", toBase: 1 },
  oz: { label: "盎司 (oz)", kind: "mass", toBase: 28.3495 },
  lb: { label: "磅 (lb)", kind: "mass", toBase: 453.592 },
  ml: { label: "毫升 (ml)", kind: "vol", toBase: 1 },
  tsp: { label: "茶匙 (tsp · 5ml)", kind: "vol", toBase: 4.9289 },
  tbsp: { label: "汤匙 (tbsp · 15ml)", kind: "vol", toBase: 14.7868 },
  cup_us: { label: "美标杯 (US cup · 237ml)", kind: "vol", toBase: 236.588 },
  cup_metric: { label: "公制杯 (250ml)", kind: "vol", toBase: 250 },
};

export const KITCHEN_UNIT_LIST = (Object.keys(UNIT_META) as KitchenUnit[]).map((k) => ({
  key: k,
  ...UNIT_META[k],
}));

export function convertKitchenUnit(
  value: number,
  from: KitchenUnit,
  to: KitchenUnit,
  ingredientId: string,
): number {
  const density = CULINARY_DENSITIES.find((d) => d.id === ingredientId)?.gramsPerMl ?? 1;
  const fMeta = UNIT_META[from];
  const tMeta = UNIT_META[to];
  if (!Number.isFinite(value) || !fMeta || !tMeta) return 0;

  // 先转克 (g)
  const grams = fMeta.kind === "mass" ? value * fMeta.toBase : value * fMeta.toBase * density;
  const result = tMeta.kind === "mass" ? grams / tMeta.toBase : grams / density / tMeta.toBase;
  return Number(result.toFixed(2));
}

export function convertOvenTemp(celsius: number) {
  const c = Number(celsius) || 180;
  const f = Math.round((c * 9) / 5 + 32);
  const fanC = Math.max(50, Math.round(c - 20));
  const gasMark = Math.max(1, Math.min(9, Math.round((c - 121) / 14)));
  return { celsius: Math.round(c), fahrenheit: f, fanCelsius: fanC, gasMark };
}

export type SyncDish = {
  id: string;
  name: string;
  prepMin: number;
  cookMin: number;
  restMin: number;
};

export type SyncTimelineItem = {
  dishId: string;
  dishName: string;
  startMinOffset: number; // 距离总起点的分钟偏移
  prepStart: string;
  cookStart: string;
  restStart: string;
  serveTime: string;
  prepMin: number;
  cookMin: number;
  restMin: number;
  totalMin: number;
};

function fmtClockMin(totalMinutesFromMidnight: number): string {
  const norm = ((totalMinutesFromMidnight % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, "0");
  const mm = String(norm % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function computeDinnerSyncTimeline(dishes: SyncDish[], serveClock = "19:00"): {
  earliestStart: string;
  serveTime: string;
  totalSpanMin: number;
  items: SyncTimelineItem[];
  steps: Array<{ clock: string; text: string }>;
} {
  const m = /^(\d{1,2}):(\d{2})$/.exec(serveClock);
  const serveMin = m ? Number(m[1]) * 60 + Number(m[2]) : 19 * 60;
  if (!dishes.length) {
    return { earliestStart: fmtClockMin(serveMin), serveTime: fmtClockMin(serveMin), totalSpanMin: 0, items: [], steps: [] };
  }

  const normalized = dishes.map((d) => {
    const prep = Math.max(0, Math.round(d.prepMin));
    const cook = Math.max(1, Math.round(d.cookMin));
    const rest = Math.max(0, Math.round(d.restMin));
    return { ...d, prep, cook, rest, total: prep + cook + rest };
  });

  const maxSpan = Math.max(...normalized.map((d) => d.total));
  const earliestMin = serveMin - maxSpan;

  const items: SyncTimelineItem[] = normalized.map((d) => {
    const startMin = serveMin - d.total;
    return {
      dishId: d.id,
      dishName: d.name,
      startMinOffset: startMin - earliestMin,
      prepStart: fmtClockMin(startMin),
      cookStart: fmtClockMin(startMin + d.prep),
      restStart: fmtClockMin(startMin + d.prep + d.cook),
      serveTime: fmtClockMin(serveMin),
      prepMin: d.prep,
      cookMin: d.cook,
      restMin: d.rest,
      totalMin: d.total,
    };
  });

  const rawSteps: Array<{ min: number; text: string }> = [];
  for (const d of normalized) {
    const start = serveMin - d.total;
    if (d.prep > 0) rawSteps.push({ min: start, text: `🔪 开始备菜：${d.name}（约 ${d.prep} 分钟）` });
    rawSteps.push({ min: start + d.prep, text: `🔥 开始烹饪/入炉：${d.name}（约 ${d.cook} 分钟）` });
    if (d.rest > 0) rawSteps.push({ min: start + d.prep + d.cook, text: `⏳ 出锅静置/醒发：${d.name}（${d.rest} 分钟）` });
  }
  rawSteps.push({ min: serveMin, text: "🍽️ 全部菜品同步热腾腾上桌！" });
  rawSteps.sort((a, b) => a.min - b.min);

  return {
    earliestStart: fmtClockMin(earliestMin),
    serveTime: fmtClockMin(serveMin),
    totalSpanMin: maxSpan,
    items,
    steps: rawSteps.map((s) => ({ clock: fmtClockMin(s.min), text: s.text })),
  };
}

export type GroceryItem = {
  key: string;
  name: string;
  unit: string;
  amount: number;
  category: IngredientCategory;
  sources: string[];
};

export function aggregateGroceryList(
  selections: Array<{ recipe: KitchenRecipe; multiplier: number }>,
): GroceryItem[] {
  const map = new Map<string, GroceryItem>();
  for (const sel of selections) {
    const mult = Math.max(0.1, Number(sel.multiplier) || 1);
    for (const ing of sel.recipe.ingredients) {
      const key = `${ing.name.trim().toLowerCase()}|${ing.unit.trim().toLowerCase()}`;
      const amt = Number((ing.amount * mult).toFixed(2));
      const existing = map.get(key);
      if (existing) {
        existing.amount = Number((existing.amount + amt).toFixed(2));
        if (!existing.sources.includes(sel.recipe.name)) existing.sources.push(sel.recipe.name);
      } else {
        map.set(key, {
          key,
          name: ing.name,
          unit: ing.unit,
          amount: amt,
          category: ing.category,
          sources: [sel.recipe.name],
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export function exportGroceryMarkdown(items: GroceryItem[], mealNames: string[]): string {
  const lines = [
    "# 🛒 本周备餐采购清单",
    "",
    `- **包含菜谱**：${mealNames.join("、") || "自定义"}`,
    `- **食材合计**：${items.length} 项（已自动合并同类项）`,
    "",
  ];
  for (const cat of Object.keys(INGREDIENT_CAT_META) as IngredientCategory[]) {
    const list = items.filter((i) => i.category === cat);
    if (!list.length) continue;
    lines.push(`## ${INGREDIENT_CAT_META[cat].emoji} ${INGREDIENT_CAT_META[cat].label}`);
    for (const it of list) {
      lines.push(`- [ ] **${it.name}** — ${it.amount} ${it.unit}（用于：${it.sources.join(" / ")}）`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
