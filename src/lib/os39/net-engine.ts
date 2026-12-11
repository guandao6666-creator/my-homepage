/**
 * Guandao OS 1.10 · Aurora Net & CIDR Workbench 核心引擎
 *
 * 纯 TypeScript 零依赖，可独立单测：
 * - IPv4 CIDR 解析、掩码/通配符/网络号/广播地址/可用主机数（精确处理 /31 RFC 3021 与 /32）
 * - 32 位二进制分段与 IP 归属范围检测（isIpv4InCidr）
 * - 等分子网切分与 VLSM 变长子网掩码规划器
 * - IPv6 128-bit BigInt 完整解析、RFC 5952 最短压缩、完整展开与前缀区间计算
 * - URL 深度拆解与 UTM 追踪参数构建器
 * - 常用 TCP/UDP 端口速查库与 Content-Security-Policy (CSP) 安全审计器
 */

export interface Ipv4CidrResult {
  ip: string;
  ipInt: number;
  prefix: number;
  mask: string;
  wildcard: string;
  network: string;
  networkInt: number;
  broadcast: string;
  broadcastInt: number;
  firstHost: string;
  lastHost: string;
  totalAddresses: number;
  usableHosts: number;
  ipClass: string;
  scope: string;
  ipBinary: string;
  maskBinary: string;
  networkBinary: string;
}

export interface SubnetSlice {
  index: number;
  cidr: string;
  network: string;
  broadcast: string;
  firstHost: string;
  lastHost: string;
  usableHosts: number;
}

export interface VlsmRequest {
  name: string;
  hosts: number;
}

export interface VlsmAllocation {
  name: string;
  requestedHosts: number;
  allocatedPrefix: number;
  cidr: string;
  mask: string;
  network: string;
  firstHost: string;
  lastHost: string;
  broadcast: string;
  usableHosts: number;
  utilizationPct: number;
}

export interface VlsmPlanResult {
  baseCidr: string;
  allocations: VlsmAllocation[];
  usedAddresses: number;
  totalAddresses: number;
  remainingAddresses: number;
  overflow: boolean;
  overflowNames: string[];
}

export function parseIpv4(raw: string): number | null {
  const s = raw.trim();
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let val = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    if (p.length > 1 && p.startsWith("0")) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    val = ((val << 8) | n) >>> 0;
  }
  return val >>> 0;
}

export function formatIpv4(n: number): string {
  const u = n >>> 0;
  return `${(u >>> 24) & 255}.${(u >>> 16) & 255}.${(u >>> 8) & 255}.${u & 255}`;
}

export function toIpv4Binary(n: number): string {
  const u = n >>> 0;
  return [
    ((u >>> 24) & 255).toString(2).padStart(8, "0"),
    ((u >>> 16) & 255).toString(2).padStart(8, "0"),
    ((u >>> 8) & 255).toString(2).padStart(8, "0"),
    (u & 255).toString(2).padStart(8, "0"),
  ].join(".");
}

export function maskToPrefix(maskInt: number): number | null {
  const u = maskInt >>> 0;
  let seenZero = false;
  let prefix = 0;
  for (let bit = 31; bit >= 0; bit--) {
    const isOne = ((u >>> bit) & 1) === 1;
    if (isOne) {
      if (seenZero) return null;
      prefix++;
    } else {
      seenZero = true;
    }
  }
  return prefix;
}

export function prefixToMask(prefix: number): number {
  if (prefix <= 0) return 0;
  if (prefix >= 32) return 0xffffffff >>> 0;
  return (0xffffffff << (32 - prefix)) >>> 0;
}

function classifyIpv4(ipInt: number): { ipClass: string; scope: string } {
  const o1 = (ipInt >>> 24) & 255;
  const o2 = (ipInt >>> 16) & 255;
  const ipClass =
    o1 < 128 ? "A 类" : o1 < 192 ? "B 类" : o1 < 224 ? "C 类" : o1 < 240 ? "D 类（组播）" : "E 类（保留）";

  let scope = "公网地址（Public）";
  if (o1 === 10) scope = "RFC 1918 内网私有（10.0.0.0/8）";
  else if (o1 === 172 && o2 >= 16 && o2 <= 31) scope = "RFC 1918 内网私有（172.16.0.0/12）";
  else if (o1 === 192 && o2 === 168) scope = "RFC 1918 内网私有（192.168.0.0/16）";
  else if (o1 === 100 && o2 >= 64 && o2 <= 127) scope = "RFC 6598 运营商级 NAT（CGNAT 100.64/10）";
  else if (o1 === 127) scope = "本机环回地址（Loopback 127/8）";
  else if (o1 === 169 && o2 === 254) scope = "链路本地地址（Link-Local 169.254/16）";
  else if (o1 >= 224 && o1 <= 239) scope = "组播地址（Multicast 224/4）";
  else if (o1 === 0) scope = "保留网络（0.0.0.0/8）";
  else if (o1 >= 240) scope = "实验/广播保留（240/4）";

  return { ipClass, scope };
}

export function analyzeIpv4Cidr(input: string): Ipv4CidrResult | null {
  const s = input.trim();
  if (!s) return null;
  let ipStr = s;
  let prefix = 24;

  if (s.includes("/")) {
    const [a, b] = s.split("/");
    ipStr = a.trim();
    if (!/^\d{1,2}$/.test(b.trim())) return null;
    prefix = Number(b.trim());
    if (prefix < 0 || prefix > 32) return null;
  } else if (/\s+/.test(s)) {
    const [a, b] = s.split(/\s+/);
    ipStr = a.trim();
    const maskInt = parseIpv4(b.trim());
    if (maskInt === null) return null;
    const p = maskToPrefix(maskInt);
    if (p === null) return null;
    prefix = p;
  }

  const ipInt = parseIpv4(ipStr);
  if (ipInt === null) return null;

  const maskInt = prefixToMask(prefix);
  const wildcardInt = (~maskInt) >>> 0;
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;
  const totalAddresses = Math.pow(2, 32 - prefix);

  let usableHosts = Math.max(0, totalAddresses - 2);
  let firstHostInt = (networkInt + 1) >>> 0;
  let lastHostInt = (broadcastInt - 1) >>> 0;
  if (prefix === 32) {
    usableHosts = 1;
    firstHostInt = networkInt;
    lastHostInt = networkInt;
  } else if (prefix === 31) {
    // RFC 3021 点对点链路
    usableHosts = 2;
    firstHostInt = networkInt;
    lastHostInt = broadcastInt;
  }

  const { ipClass, scope } = classifyIpv4(ipInt);

  return {
    ip: formatIpv4(ipInt),
    ipInt,
    prefix,
    mask: formatIpv4(maskInt),
    wildcard: formatIpv4(wildcardInt),
    network: formatIpv4(networkInt),
    networkInt,
    broadcast: formatIpv4(broadcastInt),
    broadcastInt,
    firstHost: formatIpv4(firstHostInt),
    lastHost: formatIpv4(lastHostInt),
    totalAddresses,
    usableHosts,
    ipClass,
    scope,
    ipBinary: toIpv4Binary(ipInt),
    maskBinary: toIpv4Binary(maskInt),
    networkBinary: toIpv4Binary(networkInt),
  };
}

export function isIpv4InCidr(ipStr: string, cidrStr: string): boolean {
  const ip = parseIpv4(ipStr);
  const cidr = analyzeIpv4Cidr(cidrStr);
  if (ip === null || !cidr) return false;
  return ip >= cidr.networkInt && ip <= cidr.broadcastInt;
}

export function splitIpv4Subnets(baseCidr: string, targetPrefix: number, maxCount = 64): SubnetSlice[] {
  const base = analyzeIpv4Cidr(baseCidr);
  if (!base || targetPrefix < base.prefix || targetPrefix > 32) return [];
  const count = Math.min(maxCount, Math.pow(2, targetPrefix - base.prefix));
  const step = Math.pow(2, 32 - targetPrefix);
  const slices: SubnetSlice[] = [];
  for (let i = 0; i < count; i++) {
    const netInt = (base.networkInt + i * step) >>> 0;
    const info = analyzeIpv4Cidr(`${formatIpv4(netInt)}/${targetPrefix}`);
    if (!info) break;
    slices.push({
      index: i + 1,
      cidr: `${info.network}/${targetPrefix}`,
      network: info.network,
      broadcast: info.broadcast,
      firstHost: info.firstHost,
      lastHost: info.lastHost,
      usableHosts: info.usableHosts,
    });
  }
  return slices;
}

export function allocateVlsm(baseCidr: string, requests: VlsmRequest[]): VlsmPlanResult | null {
  const base = analyzeIpv4Cidr(baseCidr);
  if (!base) return null;

  const sorted = requests
    .filter((r) => r.name.trim() && Number.isFinite(r.hosts) && r.hosts > 0)
    .map((r) => ({ name: r.name.trim(), hosts: Math.floor(r.hosts) }))
    .sort((a, b) => b.hosts - a.hosts);

  const allocations: VlsmAllocation[] = [];
  const overflowNames: string[] = [];
  let cursor = base.networkInt;
  const endBound = base.networkInt + base.totalAddresses;

  for (const req of sorted) {
    let prefix = 30;
    if (req.hosts === 1) {
      prefix = 32;
    } else if (req.hosts === 2) {
      prefix = 30;
    } else {
      const hostBits = Math.ceil(Math.log2(req.hosts + 2));
      prefix = Math.max(0, 32 - hostBits);
    }
    const blockSize = Math.pow(2, 32 - prefix);
    // Align cursor to blockSize boundary
    const aligned = Math.ceil(cursor / blockSize) * blockSize;
    if (aligned + blockSize > endBound) {
      overflowNames.push(req.name);
      continue;
    }
    const info = analyzeIpv4Cidr(`${formatIpv4(aligned >>> 0)}/${prefix}`);
    if (!info) {
      overflowNames.push(req.name);
      continue;
    }
    allocations.push({
      name: req.name,
      requestedHosts: req.hosts,
      allocatedPrefix: prefix,
      cidr: `${info.network}/${prefix}`,
      mask: info.mask,
      network: info.network,
      firstHost: info.firstHost,
      lastHost: info.lastHost,
      broadcast: info.broadcast,
      usableHosts: info.usableHosts,
      utilizationPct: Math.min(100, Math.round((req.hosts / Math.max(1, info.usableHosts)) * 1000) / 10),
    });
    cursor = aligned + blockSize;
  }

  const usedAddresses = Math.max(0, cursor - base.networkInt);
  return {
    baseCidr: `${base.network}/${base.prefix}`,
    allocations,
    usedAddresses,
    totalAddresses: base.totalAddresses,
    remainingAddresses: Math.max(0, base.totalAddresses - usedAddresses),
    overflow: overflowNames.length > 0,
    overflowNames,
  };
}

/* ============================================================
   IPv6 128-bit BigInt 引擎（RFC 5952）
   ============================================================ */

export interface Ipv6CidrResult {
  canonical: string;
  expanded: string;
  prefix: number;
  scope: string;
  networkStart: string;
  networkEnd: string;
}

export function parseIpv6(raw: string): bigint | null {
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  // Handle IPv4-mapped suffix like ::ffff:192.0.2.128
  const lastColon = s.lastIndexOf(":");
  if (lastColon >= 0 && s.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(s.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    s = `${s.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleParts = s.split("::");
  if (doubleParts.length > 2) return null;

  let groups: string[];
  if (doubleParts.length === 2) {
    const left = doubleParts[0] ? doubleParts[0].split(":") : [];
    const right = doubleParts[1] ? doubleParts[1].split(":") : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    groups = s.split(":");
    if (groups.length !== 8) return null;
  }

  let acc = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    acc = (acc << 16n) | BigInt(parseInt(g, 16));
  }
  return acc;
}

export function expandIpv6(val: bigint): string {
  const groups: string[] = [];
  for (let i = 7; i >= 0; i--) {
    const part = Number((val >> BigInt(i * 16)) & 0xffffn);
    groups.push(part.toString(16).padStart(4, "0"));
  }
  return groups.join(":");
}

export function compressIpv6(val: bigint): string {
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) {
    groups.push(Number((val >> BigInt(i * 16)) & 0xffffn));
  }
  // Find longest run of zeros (length >= 2)
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (curStart < 0) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestLen < 2) {
    return groups.map((g) => g.toString(16)).join(":");
  }
  const left = groups.slice(0, bestStart).map((g) => g.toString(16)).join(":");
  const right = groups.slice(bestStart + bestLen).map((g) => g.toString(16)).join(":");
  return `${left}::${right}`;
}

function classifyIpv6(val: bigint): string {
  if (val === 0n) return "未指定地址（::/128）";
  if (val === 1n) return "本机环回地址（::1/128）";
  const top16 = Number((val >> 112n) & 0xffffn);
  if ((top16 & 0xffc0) === 0xfe80) return "链路本地地址（fe80::/10）";
  if ((top16 & 0xfe00) === 0xfc00) return "唯一本地私有地址（ULA fc00::/7）";
  if ((top16 & 0xff00) === 0xff00) return "组播地址（Multicast ff00::/8）";
  if ((top16 & 0xe000) === 0x2000) return "全球单播公网地址（Global Unicast 2000::/3）";
  return "保留/特殊 IPv6 地址";
}

export function analyzeIpv6Cidr(input: string): Ipv6CidrResult | null {
  const s = input.trim();
  if (!s) return null;
  let addrPart = s;
  let prefix = 64;
  if (s.includes("/")) {
    const [a, b] = s.split("/");
    addrPart = a.trim();
    if (!/^\d{1,3}$/.test(b.trim())) return null;
    prefix = Number(b.trim());
    if (prefix < 0 || prefix > 128) return null;
  }
  const val = parseIpv6(addrPart);
  if (val === null) return null;

  const allOnes = (1n << 128n) - 1n;
  const hostBits = BigInt(128 - prefix);
  const mask = prefix === 0 ? 0n : (allOnes << hostBits) & allOnes;
  const netStart = val & mask;
  const netEnd = netStart | (allOnes ^ mask);

  return {
    canonical: compressIpv6(val),
    expanded: expandIpv6(val),
    prefix,
    scope: classifyIpv6(val),
    networkStart: compressIpv6(netStart),
    networkEnd: compressIpv6(netEnd),
  };
}

/* ============================================================
   URL 与 UTM 参数构造器
   ============================================================ */

export interface ParsedUrlInfo {
  protocol: string;
  host: string;
  hostname: string;
  port: string;
  pathname: string;
  hash: string;
  origin: string;
  params: Array<{ key: string; value: string }>;
}

export function parseUrlParts(raw: string): ParsedUrlInfo | null {
  try {
    const u = new URL(raw.trim());
    const params: Array<{ key: string; value: string }> = [];
    u.searchParams.forEach((value, key) => params.push({ key, value }));
    return {
      protocol: u.protocol,
      host: u.host,
      hostname: u.hostname,
      port: u.port,
      pathname: u.pathname,
      hash: u.hash,
      origin: u.origin,
      params,
    };
  } catch {
    return null;
  }
}

export function buildUrlWithParams(
  baseUrl: string,
  params: Array<{ key: string; value: string }>,
): string | null {
  try {
    const u = new URL(baseUrl.trim());
    u.search = "";
    for (const p of params) {
      const k = p.key.trim();
      if (!k) continue;
      u.searchParams.append(k, p.value);
    }
    return u.toString();
  } catch {
    return null;
  }
}

/* ============================================================
   常用端口速查 + CSP 安全头体检引擎
   ============================================================ */

export interface PortEntry {
  port: number;
  proto: "TCP" | "UDP" | "TCP/UDP";
  service: string;
  category: "web" | "db" | "ops" | "mail" | "net";
  desc: string;
}

export const WELL_KNOWN_PORTS: PortEntry[] = [
  { port: 20, proto: "TCP", service: "FTP-DATA", category: "net", desc: "FTP 主动模式数据通道" },
  { port: 21, proto: "TCP", service: "FTP", category: "net", desc: "文件传输协议控制端口" },
  { port: 22, proto: "TCP", service: "SSH / SFTP", category: "ops", desc: "安全远程登录与文件传输" },
  { port: 25, proto: "TCP", service: "SMTP", category: "mail", desc: "邮件服务器间传输" },
  { port: 53, proto: "TCP/UDP", service: "DNS", category: "net", desc: "域名解析服务" },
  { port: 67, proto: "UDP", service: "DHCP Server", category: "net", desc: "动态主机配置服务端" },
  { port: 80, proto: "TCP", service: "HTTP", category: "web", desc: "超文本传输协议（明文）" },
  { port: 110, proto: "TCP", service: "POP3", category: "mail", desc: "邮局协议收信" },
  { port: 123, proto: "UDP", service: "NTP", category: "net", desc: "网络时间同步协议" },
  { port: 143, proto: "TCP", service: "IMAP", category: "mail", desc: "交互式邮件访问" },
  { port: 443, proto: "TCP/UDP", service: "HTTPS / HTTP3", category: "web", desc: "TLS 加密网页与 QUIC" },
  { port: 465, proto: "TCP", service: "SMTPS", category: "mail", desc: "隐式 TLS 加密发信" },
  { port: 587, proto: "TCP", service: "SMTP Submission", category: "mail", desc: "客户端 STARTTLS 提交邮件" },
  { port: 993, proto: "TCP", service: "IMAPS", category: "mail", desc: "TLS 加密 IMAP 收信" },
  { port: 1433, proto: "TCP", service: "SQL Server", category: "db", desc: "Microsoft SQL Server" },
  { port: 1883, proto: "TCP", service: "MQTT", category: "net", desc: "物联网消息队列协议" },
  { port: 2375, proto: "TCP", service: "Docker API", category: "ops", desc: "Docker 守护进程明文接口（勿公网暴露）" },
  { port: 3000, proto: "TCP", service: "Dev Server", category: "web", desc: "Node / Next.js / Grafana 常见端口" },
  { port: 3306, proto: "TCP", service: "MySQL / MariaDB", category: "db", desc: "MySQL 关系型数据库" },
  { port: 3389, proto: "TCP/UDP", service: "RDP", category: "ops", desc: "Windows 远程桌面协议" },
  { port: 4321, proto: "TCP", service: "Astro Dev", category: "web", desc: "Astro 本地开发服务器默认端口" },
  { port: 5173, proto: "TCP", service: "Vite Dev", category: "web", desc: "Vite 前端开发服务器" },
  { port: 5432, proto: "TCP", service: "PostgreSQL", category: "db", desc: "PostgreSQL 数据库" },
  { port: 5672, proto: "TCP", service: "RabbitMQ", category: "ops", desc: "AMQP 消息代理" },
  { port: 6379, proto: "TCP", service: "Redis", category: "db", desc: "内存键值数据库与缓存" },
  { port: 6443, proto: "TCP", service: "Kubernetes API", category: "ops", desc: "K8s apiserver HTTPS 端口" },
  { port: 8000, proto: "TCP", service: "HTTP Alt", category: "web", desc: "Python / FastAPI / Django 常用开发口" },
  { port: 8080, proto: "TCP", service: "HTTP Proxy", category: "web", desc: "反向代理 / Tomcat / 本地网关" },
  { port: 8443, proto: "TCP", service: "HTTPS Alt", category: "web", desc: "备用 HTTPS 管理后台" },
  { port: 8787, proto: "TCP", service: "Wrangler Dev", category: "web", desc: "Cloudflare Workers 本地调试端口" },
  { port: 9000, proto: "TCP", service: "MinIO / PHP-FPM", category: "ops", desc: "对象存储 API / FastCGI" },
  { port: 9090, proto: "TCP", service: "Prometheus", category: "ops", desc: "监控指标采集与 Web UI" },
  { port: 9200, proto: "TCP", service: "Elasticsearch", category: "db", desc: "ES RESTful 检索引擎" },
  { port: 27017, proto: "TCP", service: "MongoDB", category: "db", desc: "MongoDB 文档数据库" },
  { port: 51820, proto: "UDP", service: "WireGuard", category: "net", desc: "现代轻量 VPN 隧道默认端口" },
];

export interface CspFinding {
  severity: "high" | "medium" | "ok";
  directive: string;
  message: string;
}

export interface CspAuditResult {
  score: number;
  directives: Array<{ name: string; values: string[] }>;
  findings: CspFinding[];
}

export function auditCspHeader(raw: string): CspAuditResult {
  const directives: Array<{ name: string; values: string[] }> = [];
  const map = new Map<string, string[]>();

  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const name = tokens[0].toLowerCase();
    const values = tokens.slice(1);
    directives.push({ name, values });
    map.set(name, values);
  }

  const findings: CspFinding[] = [];
  let score = 100;

  if (!directives.length) {
    return {
      score: 0,
      directives: [],
      findings: [{ severity: "high", directive: "(empty)", message: "未检测到任何有效 CSP 指令。" }],
    };
  }

  const scriptSrc = map.get("script-src") || map.get("default-src") || [];
  if (!map.has("default-src") && !map.has("script-src")) {
    score -= 25;
    findings.push({
      severity: "high",
      directive: "script-src",
      message: "缺少 script-src 或 default-src，无法限制恶意脚本加载。",
    });
  }
  if (scriptSrc.includes("'unsafe-inline'")) {
    score -= 25;
    findings.push({
      severity: "high",
      directive: "script-src",
      message: "包含 'unsafe-inline'，XSS 攻击可直接执行内联脚本，建议改用 nonce 或 sha256 哈希。",
    });
  }
  if (scriptSrc.includes("'unsafe-eval'")) {
    score -= 20;
    findings.push({
      severity: "high",
      directive: "script-src",
      message: "包含 'unsafe-eval'，允许 eval()/new Function() 动态执行字符串代码。",
    });
  }
  if (scriptSrc.includes("*") || scriptSrc.includes("https:") || scriptSrc.includes("http:")) {
    score -= 18;
    findings.push({
      severity: "high",
      directive: "script-src",
      message: "脚本源使用了宽泛通配符（* / https: / http:），容易被第三方域绕过。",
    });
  }

  const objSrc = map.get("object-src");
  if (!objSrc || !objSrc.includes("'none'")) {
    score -= 10;
    findings.push({
      severity: "medium",
      directive: "object-src",
      message: "建议显式设置 object-src 'none' 以彻底禁用旧式插件对象注入。",
    });
  }

  if (!map.has("frame-ancestors")) {
    score -= 8;
    findings.push({
      severity: "medium",
      directive: "frame-ancestors",
      message: "未设置 frame-ancestors（如 'none' 或 'self'），页面可能面临点击劫持风险。",
    });
  }

  if (!map.has("base-uri")) {
    score -= 6;
    findings.push({
      severity: "medium",
      directive: "base-uri",
      message: "建议设置 base-uri 'self' 或 'none' 防止 <base> 标签劫持相对路径。",
    });
  }

  for (const d of directives) {
    if (d.values.some((v) => v.startsWith("http://"))) {
      score -= 8;
      findings.push({
        severity: "medium",
        directive: d.name,
        message: `${d.name} 允许明文 http:// 来源，建议升级为 https://。`,
      });
    }
  }

  if (!findings.length) {
    findings.push({
      severity: "ok",
      directive: "summary",
      message: "未发现常见高危或中危 CSP 配置漏洞，策略强度优秀！",
    });
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    directives,
    findings,
  };
}
