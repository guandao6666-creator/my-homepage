/**
 * Guandao OS 2.5 · 通知文案映射（批次 2 的第一个纯函数模块）。
 *
 * 从 src/lib/os14/community.ts 的 initCommunity 闭包里搬出。
 * 这两个函数本来就不读任何闭包状态，只是被定义在了闭包里；
 * 搬出来之后可以单独测试，行为完全不变。
 */
import type * as api from "../../community/api";

export const notificationTitle = (item: api.NotificationItem) => {
  switch (item.type) {
    case "comment": return "收到新评论";
    case "reply": return "收到回复";
    case "post_review": return "作品审核结果";
    case "post_update": return "关注的作品更新";
    case "follow": return "有新的关注者";
    case "moment_like": return "动态获得点赞";
    case "moment_reaction": return "动态收到表情表态";
    case "moment_reply": return "动态收到回复";
    case "poke": return "有人拍了拍你";
    case "bottle_star": return "漂流瓶被点亮";
    case "bottle_reply": return "漂流瓶收到回信";
    case "vault_helpful": return "实用卡片获得认可";
    case "qa_answered": return "提问收到新回答";
    case "qa_accepted": return "回答被采纳为最佳答案";
    case "direct_message": return "收到新私信";
    case "mention": return "有人提到了你";
    case "moderation": return "社区管理通知";
    default: return "社区通知";
  }
};

export const notificationBody = (item: api.NotificationItem) => {
  const payload = item.payload || {};
  if (typeof payload.message === "string") return payload.message;
  if (typeof payload.excerpt === "string") return `${item.actor?.displayName || "社区成员"}：${payload.excerpt}`;
  if (typeof payload.title === "string") return payload.title;
  if (item.type === "follow") return `${item.actor?.displayName || "一位创作者"} 关注了你`;
  if (item.type === "moment_like") return `${item.actor?.displayName || "一位创作者"} 赞了你的动态`;
  if (item.type === "moment_reaction") {
    const emoji = typeof payload.emoji === "string" ? payload.emoji : "✨";
    return `${item.actor?.displayName || "一位创作者"} 对你的动态回应了 ${emoji}`;
  }
  if (item.type === "poke") return `${item.actor?.displayName || "一位朋友"} 拍了拍你`;
  if (item.type === "bottle_star") return `${item.actor?.displayName || "星海旅人"} 点亮了你的漂流瓶 ✨`;
  if (item.type === "bottle_reply") return `${item.actor?.displayName || "星海旅人"} 给你的漂流瓶写了一封回信`;
  if (item.type === "vault_helpful") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "实用卡片";
    return `${item.actor?.displayName || "社区成员"} 觉得你的 ${title} 很有用 👍`;
  }
  if (item.type === "qa_answered") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的提问";
    return `${item.actor?.displayName || "社区成员"} 回答了 ${title}`;
  }
  if (item.type === "qa_accepted") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "该提问";
    return `${item.actor?.displayName || "提问者"} 采纳了你在 ${title} 的回答作为最佳答案 ✅`;
  }
  if (item.type === "direct_message") return `${item.actor?.displayName || "一位创作者"} 给你发来一条私信`;
  return "查看详情";
};
