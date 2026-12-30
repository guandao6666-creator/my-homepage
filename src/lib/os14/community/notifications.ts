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
    case "sprint_joined": return "有人加入你的共学目标";
    case "sprint_checkin": return "共学目标收到新打卡";
    case "sprint_cheered": return "共学目标收到加油助威";
    case "collection_starred": return "宝藏清单被收藏";
    case "collection_contributed": return "宝藏清单收到共建条目";
    case "debate_argued": return "观点辩题收到新论点";
    case "debate_endorsed": return "辩论论点获得认同";
    case "wish_upvoted": return "灵感心愿获得支持";
    case "wish_commented": return "灵感心愿收到新反馈";
    case "wish_status": return "灵感心愿推进状态更新";
    case "showcase_applauded": return "展厅作品获得推荐点赞";
    case "showcase_feedback": return "展厅作品收到新评测反馈";
    case "event_rsvp": return "社区活动收到新报名";
    case "event_comment": return "社区活动收到新留言";
    case "club_endorse": return "书影音推荐获得共鸣";
    case "club_note": return "共读书影音收到新书评";
    case "direct_message": return "收到新私信";
    case "mention": return "有人提到了你";
    case "moderation": return "社区管理通知";
    default: return "社区通知";
  }
};

export const notificationBody = (item: api.NotificationItem) => {
  const payload = item.payload || {};
  if (typeof payload.message === "string") return payload.message;
  if (item.type === "sprint_joined") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的共学目标";
    return `${item.actor?.displayName || "社区成员"} 加入了 ${title}，与你一起打卡共学 🤝`;
  }
  if (item.type === "sprint_checkin") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的共学目标";
    const extra = typeof payload.excerpt === "string" ? `（${payload.excerpt}）` : "";
    return `${item.actor?.displayName || "共学伙伴"} 在 ${title} 提交了最新进展打卡${extra} 🎯`;
  }
  if (item.type === "sprint_cheered") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的共学目标";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 送上了加油助威 🔥`;
  }
  if (item.type === "collection_starred") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的宝藏清单";
    return `${item.actor?.displayName || "社区成员"} 收藏了你的宝藏清单 ${title} ⭐`;
  }
  if (item.type === "collection_contributed") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的宝藏清单";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 补充了新条目${extra} 📚`;
  }
  if (item.type === "debate_argued") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的观点辩题";
    const stance =
      payload.stance === "pro" ? "正方" : payload.stance === "con" ? "反方" : "中立";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 在 ${title} 发表了${stance}论点${extra} ⚖️`;
  }
  if (item.type === "debate_endorsed") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "该辩题";
    return `${item.actor?.displayName || "社区成员"} 认同了你在 ${title} 发表的观点 👍`;
  }
  if (item.type === "wish_upvoted") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的灵感心愿";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 点亮了「▲ 想要」支持 💡`;
  }
  if (item.type === "wish_commented") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的灵感心愿";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 留下了建议反馈${extra} 🚀`;
  }
  if (item.type === "wish_status") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的灵感心愿";
    const stageLabel = typeof payload.stageLabel === "string" ? payload.stageLabel : "新阶段";
    return `${title} 已更新推进状态为「${stageLabel}」 ✨`;
  }
  if (item.type === "showcase_applauded") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的展厅作品";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 送上了「🌟 推荐」点赞`;
  }
  if (item.type === "showcase_feedback") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的展厅作品";
    const kindLabel = typeof payload.kindLabel === "string" ? payload.kindLabel : "体验评测";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 给 ${title} 留下了${kindLabel}${extra} 🚀`;
  }
  if (item.type === "event_rsvp") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的社区活动";
    const rsvpLabel = typeof payload.rsvpLabel === "string" ? payload.rsvpLabel : "报名参与";
    return `${item.actor?.displayName || "社区成员"} 对活动 ${title} 标记了「${rsvpLabel}」 📅`;
  }
  if (item.type === "event_comment") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的社区活动";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 在活动 ${title} 下发表了留言${extra} 💬`;
  }
  if (item.type === "club_endorse") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的书影音推荐";
    return `${item.actor?.displayName || "社区成员"} 对你分享的 ${title} 点亮了共鸣推荐 📖`;
  }
  if (item.type === "club_note") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的共读书影音";
    const kindLabel = typeof payload.kindLabel === "string" ? payload.kindLabel : "书评笔记";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 写下了${kindLabel}${extra} ✨`;
  }
  if (item.type === "setup_inspired") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的装备清单";
    return `${item.actor?.displayName || "社区成员"} 收藏点赞了你的桌面装备 ${title} 🖥️`;
  }
  if (item.type === "setup_note") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的装备清单";
    const kindLabel = typeof payload.kindLabel === "string" ? payload.kindLabel : "装备交流";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 在 ${title} 下留下了${kindLabel}${extra} 💬`;
  }
  if (item.type === "bounty_claimed") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的互助需求";
    const extra = typeof payload.excerpt === "string" ? `：「${payload.excerpt}」` : "";
    return `${item.actor?.displayName || "社区成员"} 应征接力了 ${title}${extra} 🙋`;
  }
  if (item.type === "bounty_accepted") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "该互助需求";
    return `${item.actor?.displayName || "需求发起者"} 确认与你在 ${title} 结对协作 🤝`;
  }
  if (item.type === "bounty_cheered") {
    const title = typeof payload.title === "string" ? `「${payload.title}」` : "你的互助需求";
    return `${item.actor?.displayName || "社区成员"} 为 ${title} 帮顶加油 🔥`;
  }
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
  if (item.type === "direct_message") return `${item.actor?.displayName || "一位创作者"} 给你发来一条私信`;
  return "查看详情";
};
