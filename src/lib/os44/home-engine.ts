/**
 * Guandao OS 2.0.1 · 极光家居面积、装修预算与用电功率引擎（Home Engine）
 *
 * 100% 本地离线纯函数：
 *   - 多房间装修净面积测算（长×宽×高扣除门窗）、乳胶漆升数、瓷砖/地板片数与损耗预算
 *   - 全屋家电功率负荷与空开过载预警（10A/16A/20A/32A）、UPS 续航推算、中国居民阶梯电价核算
 *   - 桌椅/显示器人体工学高度推荐、房间照度（Lux/Lumen/LED 瓦数）与观影距离/PPI 计算
 */

export type RoomInput = {
  id: string;
  name: string;
  lengthM: number;
  widthM: number;
  heightM: number;
  openingsSqm: number; // 门窗扣除面积
  tileSizeMm: 300 | 600 | 800 | 1200;
  paintCoats: number;
  wastagePct: number; // e.g. 8 (%)
};

export function estimateRoomMaterials(rooms: RoomInput[], unitPrices = { paintPerL: 48, tilePerSqm: 135, laborPerSqm: 65 }) {
  const details = rooms.map((r) => {
    const floorSqm = Math.max(0, r.lengthM * r.widthM);
    const perimeterM = 2 * (r.lengthM + r.widthM);
    const grossWallSqm = Math.max(0, perimeterM * r.heightM);
    const netWallSqm = Math.max(0, grossWallSqm - Math.max(0, r.openingsSqm));
    const paintableSqm = netWallSqm + floorSqm; // walls + ceiling
    const wasteFactor = 1 + Math.max(0, r.wastagePct) / 100;
    // Standard latex paint ~10 sqm/L per coat
    const paintLiters = Math.ceil(((paintableSqm * Math.max(1, r.paintCoats)) / 10) * wasteFactor * 10) / 10;
    const tileAreaSqm = (r.tileSizeMm / 1000) * (r.tileSizeMm === 1200 ? 0.6 : r.tileSizeMm / 1000);
    const tilePieces = Math.ceil((floorSqm * wasteFactor) / Math.max(0.05, tileAreaSqm));
    const baseboardM = Math.round(perimeterM * 1.05 * 10) / 10;
    const estCost = Math.round(
      paintLiters * unitPrices.paintPerL +
        floorSqm * wasteFactor * unitPrices.tilePerSqm +
        (floorSqm + netWallSqm) * unitPrices.laborPerSqm,
    );
    return {
      ...r,
      floorSqm: Math.round(floorSqm * 100) / 100,
      netWallSqm: Math.round(netWallSqm * 100) / 100,
      paintLiters,
      tilePieces,
      baseboardM,
      estCost,
    };
  });

  const totals = details.reduce(
    (acc, d) => ({
      floorSqm: Math.round((acc.floorSqm + d.floorSqm) * 100) / 100,
      netWallSqm: Math.round((acc.netWallSqm + d.netWallSqm) * 100) / 100,
      paintLiters: Math.round((acc.paintLiters + d.paintLiters) * 10) / 10,
      tilePieces: acc.tilePieces + d.tilePieces,
      baseboardM: Math.round((acc.baseboardM + d.baseboardM) * 10) / 10,
      estCost: acc.estCost + d.estCost,
    }),
    { floorSqm: 0, netWallSqm: 0, paintLiters: 0, tilePieces: 0, baseboardM: 0, estCost: 0 },
  );

  return { details, totals };
}

export type ApplianceItem = {
  id: string;
  name: string;
  watts: number;
  hoursPerDay: number;
  simultaneous: boolean;
};

/** 中国居民三档阶梯电价估算（月度口径：一档<=220度 0.53元，二档221~400度 0.58元，三档>400度 0.83元） */
export function calcTieredElectricityBill(monthlyKwh: number): {
  tier1Kwh: number;
  tier2Kwh: number;
  tier3Kwh: number;
  totalYuan: number;
  avgPrice: number;
} {
  const kwh = Math.max(0, monthlyKwh);
  const t1 = Math.min(kwh, 220);
  const t2 = Math.min(Math.max(0, kwh - 220), 180);
  const t3 = Math.max(0, kwh - 400);
  const totalYuan = Math.round((t1 * 0.53 + t2 * 0.58 + t3 * 0.83) * 100) / 100;
  const avgPrice = kwh > 0 ? Math.round((totalYuan / kwh) * 1000) / 1000 : 0.53;
  return {
    tier1Kwh: Math.round(t1 * 10) / 10,
    tier2Kwh: Math.round(t2 * 10) / 10,
    tier3Kwh: Math.round(t3 * 10) / 10,
    totalYuan,
    avgPrice,
  };
}

export function analyzeHomePower(items: ApplianceItem[], voltage = 220, breakerAmps = 16) {
  const breakdown = items.map((it) => {
    const monthlyKwh = Math.round(((it.watts * it.hoursPerDay * 30) / 1000) * 100) / 100;
    return { ...it, monthlyKwh };
  });
  const peakWatts = items.filter((i) => i.simultaneous).reduce((s, i) => s + i.watts, 0);
  const peakAmps = Math.round((peakWatts / Math.max(100, voltage)) * 100) / 100;
  const maxSafeWatts = Math.round(voltage * breakerAmps);
  const loadPct = Math.round((peakAmps / Math.max(1, breakerAmps)) * 1000) / 10;
  const overload = peakAmps > breakerAmps * 0.85;
  const monthlyKwh = Math.round(breakdown.reduce((s, b) => s + b.monthlyKwh, 0) * 100) / 100;
  const bill = calcTieredElectricityBill(monthlyKwh);

  return {
    breakdown,
    peakWatts,
    peakAmps,
    maxSafeWatts,
    loadPct,
    overload,
    monthlyKwh,
    bill,
  };
}

export function calcErgonomicsAndLighting(params: {
  userHeightCm: number;
  roomAreaSqm: number;
  roomType: "study" | "living" | "bedroom" | "kitchen";
  screenInches: number;
  resWidth: number;
  resHeight: number;
}) {
  const h = Math.max(140, Math.min(210, params.userHeightCm));
  const chairHeightCm = Math.round(h * 0.255);
  const deskSitHeightCm = Math.round(h * 0.42);
  const deskStandHeightCm = Math.round(h * 0.625);
  const monitorTopEyeCm = Math.round(h * 0.725);

  const luxTargetMap = { study: 400, kitchen: 300, living: 200, bedroom: 120 };
  const targetLux = luxTargetMap[params.roomType] || 300;
  const requiredLumens = Math.round(Math.max(1, params.roomAreaSqm) * targetLux * 1.25);
  const recommendedLedWatts = Math.ceil(requiredLumens / 95); // ~95 lm/W high-CRI LED

  const diagPx = Math.hypot(params.resWidth, params.resHeight);
  const ppi = Math.round((diagPx / Math.max(5, params.screenInches)) * 10) / 10;
  const optimalViewCm = Math.round(params.screenInches * 2.54 * 1.5);

  return {
    chairHeightCm,
    deskSitHeightCm,
    deskStandHeightCm,
    monitorTopEyeCm,
    targetLux,
    requiredLumens,
    recommendedLedWatts,
    ppi,
    optimalViewCm,
  };
}
