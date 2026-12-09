import { describe, expect, it } from "vitest";
import {
  conversationKey,
  extractMentions,
  filterSocialText,
  MOMENT_TOPICS,
} from "../../worker/api/community/social.js";
import { notificationBody, notificationTitle } from "../../src/lib/os14/community/notifications";

describe("community social · 文本过滤、@提及、私信会话键与通知映射", () => {
  it("filterSocialText 清洗零宽字符并拦截垃圾内容", () => {
    expect(filterSocialText("  今天做了新主题\u200b！  ")).toBe("今天做了新主题！");
    expect(() => filterSocialText("   ")).toThrow("不能为空");
    expect(() => filterSocialText("aaaaaaaaaaaa")).toThrow("过多重复字符");
    expect(() => filterSocialText("加微信领取福利")).toThrow("疑似垃圾广告");
    expect(() =>
      filterSocialText("https://a.com https://b.com https://c.com https://d.com"),
    ).toThrow("最多允许 3 个链接");
  });

  it("extractMentions 支持中英文用户名、去重并限制最多 5 个", () => {
    const mentions = extractMentions("感谢 @Alice 和 @小明 还有 @alice 以及 @u1 @u2 @u3 @u4");
    expect(mentions).toEqual(["Alice", "小明", "u1", "u2", "u3"]);
    expect(extractMentions("邮箱 test@example.com 不应被误识别")).toEqual([]);
  });

  it("conversationKey 对双方顺序对称", () => {
    expect(conversationKey("user-b", "user-a")).toBe("user-a:user-b");
    expect(conversationKey("user-a", "user-b")).toBe("user-a:user-b");
  });

  it("包含完整的动态话题白名单", () => {
    expect(MOMENT_TOPICS).toContain("general");
    expect(MOMENT_TOPICS).toContain("showcase");
    expect(MOMENT_TOPICS).toContain("devlog");
  });

  it("通知标题与文案完整覆盖新增社交通知类型", () => {
    const base = {
      id: "n1",
      actor: { id: "u1", displayName: "小林", avatarUrl: null },
      postId: null,
      postTitle: "",
      postType: null,
      commentId: null,
      payload: {},
      read: false,
      createdAt: Date.now(),
    };
    expect(notificationTitle({ ...base, type: "moment_like" })).toBe("动态获得点赞");
    expect(notificationBody({ ...base, type: "moment_like" })).toContain("小林");
    expect(notificationTitle({ ...base, type: "moment_reply" })).toBe("动态收到回复");
    expect(notificationTitle({ ...base, type: "direct_message" })).toBe("收到新私信");
    expect(notificationBody({ ...base, type: "direct_message" })).toContain("私信");
    expect(notificationTitle({ ...base, type: "mention" })).toBe("有人提到了你");
  });
});
