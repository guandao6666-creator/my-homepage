/**
 * Guandao OS 1.6 · Community 客户端 API
 *
 * 只负责同源 fetch、类型与错误封装；权限与校验全部在服务端。
 * 这个模块不会接触 Session Token（HttpOnly Cookie），也不会执行社区内容。
 */

import { apiRequest, NetError } from "../quality/net";

export type CommunityRole = "visitor" | "member" | "moderator" | "admin";
export type PostType = "theme" | "widget" | "workspace" | "wallpaper" | "tutorial";
export type PostStatus = "draft" | "pending_review" | "published" | "hidden" | "rejected" | "deleted";

export type CommunityAuthor = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  creatorTitle: string;
  role: CommunityRole;
};

export type CommunityPost = {
  id: string;
  type: PostType;
  title: string;
  description: string;
  category: string;
  tags: string[];
  license: string;
  licenseNote: string;
  status: PostStatus;
  visibility: "public" | "unlisted";
  version: string;
  compatibility: { minimum?: string; maximum?: string };
  packageId: string | null;
  featured: boolean;
  featuredAt: number | null;
  likeCount: number;
  favoriteCount: number;
  commentCount: number;
  downloadCount: number;
  viewCount: number;
  reportCount: number;
  viewer: { liked: boolean; favorited: boolean; following: boolean };
  author: CommunityAuthor;
  coverUrl: string | null;
  coverThumbUrl: string | null;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
  moderationNote?: string;
  rightsConfirmed?: boolean;
  draftManifest?: Record<string, unknown> | null;
  favoriteCollection?: string;
};

export type CommunityAsset = {
  id: string;
  kind: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  parentAssetId: string | null;
  sortOrder: number;
};

export type CommunityViewer = {
  id: string | null;
  role: CommunityRole;
  staff: boolean;
  admin: boolean;
  displayName?: string;
  avatarUrl?: string | null;
  visibility?: "public" | "private";
  restriction?: string;
  unreadNotifications?: number;
  unreadMessages?: number;
};

export type MomentTopic = "general" | "showcase" | "idea" | "question" | "devlog";

export type CommunityMeta = {
  communityName: string;
  announcement: string;
  osVersion: string;
  registrationMode: "closed" | "open";
  requireReview: boolean;
  memberLogin: boolean;
  allowPublishing: boolean;
  counts: Partial<Record<PostType, number>>;
  viewer: CommunityViewer | null;
  unreadNotifications: number;
  unreadMessages?: number;
  momentTopics?: Array<{ id: MomentTopic; label: string }>;
  licenses: string[];
  categories: Record<PostType, string[]>;
  widgetTypes: string[];
  widgetPermissions: Record<string, string>;
  limits: {
    maxUploadBytes: number;
    maxPostsPerDay: number;
    maxCommentsPerDay: number;
    maxPackagesPerUser: number;
    maxUserStorageBytes: number;
  };
};

export type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

export type FeedResult = PageResult<CommunityPost> & {
  tab: string;
  viewer: CommunityViewer;
};

export type CreatorProfile = {
  id: string;
  displayName: string;
  bio: string;
  creatorTitle: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  visibility: "public" | "private";
  role: CommunityRole;
  joinedAt: number;
  isSelf: boolean;
  isFollowing: boolean;
  isMutual?: boolean;
  isBlocked?: boolean;
  canFollow: boolean;
  canMessage?: boolean;
  canModerate: boolean;
  stats: {
    posts: number;
    likes: number;
    favorites: number;
    downloads: number;
    followers: number;
    following: number;
  };
};

export type MomentReaction = {
  emoji: string;
  count: number;
  reacted: boolean;
};

export type MomentPollOption = {
  index: number;
  label: string;
  votes: number;
  pct: number;
};

export type MomentPoll = {
  totalVotes: number;
  myVote: number | null;
  options: MomentPollOption[];
};

export type MomentItem = {
  id: string;
  content: string;
  topic: MomentTopic;
  topicLabel: string;
  visibility: "public" | "followers";
  likeCount: number;
  replyCount: number;
  liked: boolean;
  canDelete: boolean;
  reactions?: MomentReaction[];
  poll?: MomentPoll | null;
  author: CommunityAuthor;
  createdAt: number;
  updatedAt: number;
};

export type CheckinMoodKey = "spark" | "chill" | "coding" | "create" | "music" | "night";

export type CheckinMoodSpec = {
  id: CheckinMoodKey;
  emoji: string;
  label: string;
};

export type CheckinItem = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  creatorTitle: string;
  mood: CheckinMoodKey;
  moodEmoji: string;
  moodLabel: string;
  note: string;
  streak: number;
  createdAt: number;
};

export type TodayCheckinsResult = {
  dayKey: string;
  todayCount: number;
  me: {
    checkedIn: boolean;
    mood: CheckinMoodKey | null;
    moodEmoji: string | null;
    moodLabel: string | null;
    note: string;
    streak: number;
  };
  moods: CheckinMoodSpec[];
  items: CheckinItem[];
};

export type MomentReply = {
  id: string;
  momentId: string;
  body: string;
  replyToUserId: string | null;
  replyToName: string | null;
  canDelete: boolean;
  author: CommunityAuthor;
  createdAt: number;
};

export type ConversationItem = {
  peer: CommunityAuthor;
  lastMessage: {
    id: string;
    body: string;
    senderId: string;
    createdAt: number;
  };
  unread: number;
  isFollowing: boolean;
  isMutual: boolean;
};

export type DirectMessageItem = {
  id: string;
  senderId: string;
  recipientId: string;
  isSelf: boolean;
  body: string;
  readAt: number | null;
  createdAt: number;
};

export type FollowRelationItem = {
  id: string;
  displayName: string;
  bio: string;
  creatorTitle: string;
  avatarUrl: string | null;
  role: CommunityRole;
  isSelf: boolean;
  isFollowing: boolean;
  isMutual: boolean;
  followedAt: number;
};

export type BlockedUserItem = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  creatorTitle: string;
  role: CommunityRole;
  blockedAt: number;
};

export type CreatorSummary = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  creatorTitle: string;
  bio: string;
  role: CommunityRole;
  postCount: number;
  followerCount: number;
  featuredCount: number;
  joinedAt: number;
  isFollowing: boolean;
};

export type CommunityComment = {
  id: string;
  postId: string;
  parentId: string | null;
  content: string;
  status: "visible" | "hidden" | "deleted";
  canDelete: boolean;
  author: CommunityAuthor | null;
  createdAt: number;
  updatedAt: number;
  replies: CommunityComment[];
};

export type PackageFile = {
  postId: string;
  packageId: string;
  type: string;
  version: string;
  license: string;
  compatibility: { minimum?: string; maximum?: string };
  checksum: string;
  sizeBytes: number;
  packageJson: string;
  postVersion: string;
};

export type NotificationItem = {
  id: string;
  type:
    | "comment"
    | "reply"
    | "post_review"
    | "post_update"
    | "follow"
    | "like"
    | "moderation"
    | "moment_like"
    | "moment_reaction"
    | "moment_reply"
    | "poke"
    | "bottle_star"
    | "bottle_reply"
    | "vault_helpful"
    | "qa_answered"
    | "qa_accepted"
    | "sprint_joined"
    | "sprint_checkin"
    | "sprint_cheered"
    | "collection_starred"
    | "collection_contributed"
    | "debate_argued"
    | "debate_endorsed"
    | "wish_upvoted"
    | "wish_commented"
    | "wish_status"
    | "showcase_applauded"
    | "showcase_feedback"
    | "event_rsvp"
    | "event_comment"
    | "club_endorse"
    | "club_note"
    | "setup_inspired"
    | "setup_note"
    | "bounty_claimed"
    | "bounty_accepted"
    | "bounty_cheered"
    | "direct_message"
    | "mention";
  actor: { id: string; displayName: string; avatarUrl: string | null } | null;
  postId: string | null;
  postTitle: string;
  postType: PostType | null;
  commentId: string | null;
  payload: Record<string, unknown>;
  read: boolean;
  createdAt: number;
};

export type UserUsage = {
  assetCount: number;
  assetBytes: number;
  packageCount: number;
  packageBytes: number;
  postCount: number;
  totalBytes: number;
};

export class CommunityApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code = "UNKNOWN", status = 0) {
    super(message);
    this.name = "CommunityApiError";
    this.code = code;
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await apiRequest<T>(path, {
      ...init,
      timeoutMs: init.body instanceof FormData ? 30_000 : 12_000,
    });
  } catch (error) {
    if (error instanceof NetError) {
      throw new CommunityApiError(error.message, error.code || "NETWORK_ERROR", error.status);
    }
    if (error instanceof CommunityApiError) throw error;
    throw new CommunityApiError("网络请求失败，请检查连接后重试", "NETWORK_ERROR");
  }
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) =>
  request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: "DELETE" });

/* ============================================================
   读取
   ============================================================ */

export const getMeta = () => get<CommunityMeta>("/api/community/meta");

export const getFeed = (params: { tab?: string; type?: string; page?: number; limit?: number }) => {
  const q = new URLSearchParams();
  if (params.tab) q.set("tab", params.tab);
  if (params.type) q.set("type", params.type);
  if (params.page) q.set("page", String(params.page));
  if (params.limit) q.set("limit", String(params.limit));
  return get<FeedResult>(`/api/community/feed?${q.toString()}`);
};

export const getExplore = (params: {
  type?: string;
  category?: string;
  tag?: string;
  sort?: string;
  page?: number;
  limit?: number;
}) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, String(value));
  }
  return get<PageResult<CommunityPost> & { typeCounts: Partial<Record<PostType, number>> }>(
    `/api/community/explore?${q.toString()}`,
  );
};

export const getSearch = (params: {
  q: string;
  type?: string;
  category?: string;
  sort?: string;
  page?: number;
  limit?: number;
}) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, String(value));
  }
  return get<PageResult<CommunityPost> & { query: string; creators: CreatorSummary[] }>(
    `/api/community/search?${q.toString()}`,
  );
};

export const getCreators = (params: { sort?: string; q?: string; page?: number; limit?: number } = {}) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, String(value));
  }
  return get<PageResult<CreatorSummary>>(`/api/community/creators?${q.toString()}`);
};

export const getCreator = (id: string, params: { type?: string; sort?: string; page?: number; limit?: number } = {}) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, String(value));
  }
  return get<{
    creator: CreatorProfile;
    featured: CommunityPost[];
    posts: CommunityPost[];
    total: number;
    page: number;
    hasMore: boolean;
  }>(`/api/community/creators/${encodeURIComponent(id)}?${q.toString()}`);
};

export const getPost = (id: string) =>
  get<{
    post: CommunityPost;
    previews: CommunityAsset[];
    wallpapers: CommunityAsset[];
    versions: Array<{
      id: string;
      version: string;
      changelog: string;
      compatibility: Record<string, unknown>;
      checksum: string;
      sizeBytes: number;
      createdAt: number;
      publishedAt: number | null;
    }>;
    package: {
      version: string;
      type: string;
      checksum: string;
      sizeBytes: number;
      license: string;
      compatibility: Record<string, unknown>;
    } | null;
    viewer: CommunityViewer & { isOwner: boolean; canModerate: boolean };
    thumbsByParent: Record<string, string>;
  }>(`/api/community/posts/${encodeURIComponent(id)}`);

export const getComments = (id: string, page = 1, limit = 12) =>
  get<PageResult<CommunityComment> & { viewer: CommunityViewer }>(
    `/api/community/posts/${encodeURIComponent(id)}/comments?page=${page}&limit=${limit}`,
  );

export const getVersions = (id: string) =>
  get<{ versions: Array<{ version: string; changelog: string; checksum: string; sizeBytes: number; createdAt: number; publishedAt: number | null }> }>(
    `/api/community/posts/${encodeURIComponent(id)}/versions`,
  );

/**
 * 读取内容包。
 *
 * 2.0：`count` 默认改为 false。
 * 1.x 默认 true，而每次打开作品详情页都会 fetchVerifiedPackage →
 * download_count 被「浏览详情」灌水，安装数/热门排序都失真。
 * 现在只有真正执行安装时才传 count=true，计数语义 = 安装下载。
 */
export const getPackage = (id: string, version?: string, count = false) => {
  const q = new URLSearchParams();
  if (version) q.set("version", version);
  if (count) q.set("count", "1");
  return get<PackageFile>(`/api/community/posts/${encodeURIComponent(id)}/package?${q.toString()}`);
};

export const getMyCreations = (params: { status?: string; type?: string; sort?: string; page?: number } = {}) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) q.set(key, String(value));
  return get<PageResult<CommunityPost> & { byStatus: Record<string, number> }>(`/api/community/me/creations?${q.toString()}`);
};

export const getMyFavorites = (params: { collection?: string; page?: number } = {}) => {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) q.set(key, String(value));
  return get<PageResult<CommunityPost> & { collections: Array<{ name: string; count: number }> }>(
    `/api/community/me/favorites?${q.toString()}`,
  );
};

export const getMyProfile = () =>
  get<{
    profile: {
      id: string;
      displayName: string;
      bio: string;
      creatorTitle: string;
      avatarUrl: string | null;
      coverUrl: string | null;
      visibility: "public" | "private";
      restriction: string;
      createdAt: number;
      role: CommunityRole;
    };
    stats: CreatorProfile["stats"];
    usage: UserUsage;
  }>("/api/community/me/profile");

export const getMyNotifications = (page = 1) =>
  get<{ items: NotificationItem[]; unread: number; page: number; limit: number }>(
    `/api/community/me/notifications?page=${page}`,
  );

export const getMyUsage = () => get<{ usage: UserUsage; limits: CommunityMeta["limits"] }>("/api/community/me/usage");

export const getFollowingFeed = (page = 1) =>
  get<PageResult<CommunityPost> & { page: number; viewer: CommunityViewer }>(
    `/api/community/me/following?page=${page}`,
  );

/* ============================================================
   写入
   ============================================================ */

export type UploadKind = "avatar" | "cover" | "preview" | "wallpaper";

export async function uploadImage(
  file: File,
  kind: UploadKind,
  options: { postId?: string; order?: number } = {},
): Promise<{ asset: CommunityAsset; thumb: CommunityAsset | null }> {
  if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
    throw new CommunityApiError("只支持 JPG / PNG / WebP / GIF 图片", "UNSUPPORTED_IMAGE");
  }
  if (file.size > 24 * 1024 * 1024) {
    throw new CommunityApiError("图片不能超过 24 MB", "FILE_TOO_LARGE");
  }

  const limits: Record<UploadKind, number> = {
    avatar: 512,
    cover: 1600,
    preview: 1600,
    wallpaper: 3200,
  };
  const max = limits[kind];
  const main = kind === "avatar" ? await resizeImage(file, max, 0.9) : await resizeImage(file, max, 0.88);
  const thumb = kind === "avatar" ? null : await resizeImage(file, 640, 0.8);

  const form = new FormData();
  form.set("kind", kind);
  if (options.postId) form.set("postId", options.postId);
  if (options.order != null) form.set("order", String(options.order));
  form.set("file", main, `upload.${main.name.split(".").pop() || "webp"}`);
  if (thumb) form.set("thumb", thumb, `thumb.${thumb.name.split(".").pop() || "webp"}`);

  const response = await fetch("/api/community/uploads", {
    method: "POST",
    body: form,
    credentials: "same-origin",
    headers: { accept: "application/json" },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    throw new CommunityApiError(
      payload?.error?.message || "图片上传失败",
      payload?.error?.code || "UPLOAD_FAILED",
      response.status,
    );
  }
  return payload.data as { asset: CommunityAsset; thumb: CommunityAsset | null };
}

async function resizeImage(file: File, max: number, quality: number): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1_200_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${name}.webp`, { type: "image/webp" });
  } catch {
    return file;
  }
}

export const createPost = (body: Record<string, unknown>) => post<{ post: CommunityPost; status: string; message: string }>("/api/community/posts", body);
export const patchPost = (id: string, body: Record<string, unknown>) =>
  patch<{ post: CommunityPost; message: string }>(`/api/community/posts/${encodeURIComponent(id)}`, body);
export const deletePost = (id: string) => del<{ deleted: boolean }>(`/api/community/posts/${encodeURIComponent(id)}`);
export const publishPost = (id: string, body: Record<string, unknown> = {}) =>
  post<{ post: CommunityPost; message: string }>(`/api/community/posts/${encodeURIComponent(id)}/publish`, body);
export const withdrawPost = (id: string) =>
  post<{ post: CommunityPost; message: string }>(`/api/community/posts/${encodeURIComponent(id)}/withdraw`);
export const createVersion = (id: string, body: Record<string, unknown>) =>
  post<{ post: CommunityPost; version: string; message: string }>(
    `/api/community/posts/${encodeURIComponent(id)}/versions`,
    body,
  );

export const likePost = (id: string) =>
  post<{ liked: boolean; likeCount: number }>(`/api/community/posts/${encodeURIComponent(id)}/like`);
export const unlikePost = (id: string) =>
  del<{ liked: boolean; likeCount: number }>(`/api/community/posts/${encodeURIComponent(id)}/like`);
export const favoritePost = (id: string, collection = "default") =>
  post<{ favorited: boolean; favoriteCount: number; collection: string }>(
    `/api/community/posts/${encodeURIComponent(id)}/favorite`,
    { collection },
  );
export const unfavoritePost = (id: string) =>
  del<{ favorited: boolean; favoriteCount: number }>(`/api/community/posts/${encodeURIComponent(id)}/favorite`);

export const addComment = (id: string, content: string, parentId: string | null = null) =>
  post<{ comment: CommunityComment; commentCount: number }>(
    `/api/community/posts/${encodeURIComponent(id)}/comments`,
    { content, parentId },
  );
export const removeComment = (id: string) =>
  del<{ deleted: boolean; commentCount: number }>(`/api/community/comments/${encodeURIComponent(id)}`);

export const reportContent = (body: { targetType: string; targetId: string; reason: string; description?: string }) =>
  post<{ reported: boolean; message: string }>("/api/community/reports", body);
export const reportComment = (id: string, reason: string, description = "") =>
  post<{ reported: boolean; message: string }>(`/api/community/comments/${encodeURIComponent(id)}/report`, {
    reason,
    description,
  });

export const followCreator = (id: string) =>
  post<{ following: boolean; followerCount: number }>(`/api/community/creators/${encodeURIComponent(id)}/follow`);
export const unfollowCreator = (id: string) =>
  del<{ following: boolean; followerCount: number }>(`/api/community/creators/${encodeURIComponent(id)}/follow`);

export const viewPost = (id: string) =>
  post<{ viewCount: number; counted: boolean }>(`/api/community/posts/${encodeURIComponent(id)}/view`);

export const updateMyProfile = (body: Record<string, unknown>) =>
  patch<{ profile: Record<string, unknown>; message: string }>("/api/community/me/profile", body);
export const markNotifications = (body: { all?: boolean; ids?: string[] }) =>
  patch<{ unread: number }>("/api/community/me/notifications", body);

/* ============================================================
   管理
   ============================================================ */

export const adminGetQueue = (status = "pending_review") =>
  get<PageResult<CommunityPost> & { byStatus: Record<string, number>; status: string }>(
    `/api/community/admin/queue?status=${encodeURIComponent(status)}`,
  );
export const adminReviewPost = (id: string, action: string, note = "") =>
  post<{ post: CommunityPost; message: string }>(`/api/community/admin/posts/${encodeURIComponent(id)}/review`, {
    action,
    note,
  });
export const adminFeaturePost = (id: string, featured: boolean) =>
  post<{ featured: boolean; message: string }>(`/api/community/admin/posts/${encodeURIComponent(id)}/feature`, {
    featured,
  });

export const adminGetReports = (status = "open") =>
  get<{
    items: Array<{
      id: string;
      reporterId: string;
      reporterName: string;
      targetType: string;
      targetId: string;
      reason: string;
      description: string;
      status: string;
      resolution: string;
      createdAt: number;
      reviewedAt: number | null;
      target: Record<string, unknown>;
    }>;
    byStatus: Record<string, number>;
    status: string;
  }>(`/api/community/admin/reports?status=${encodeURIComponent(status)}`);
export const adminReviewReport = (id: string, action: string, resolution = "", restriction = "limited") =>
  post<{ message: string }>(`/api/community/admin/reports/${encodeURIComponent(id)}/review`, {
    action,
    resolution,
    restriction,
  });

export const adminGetUsers = (q = "") =>
  get<{ items: Array<Record<string, unknown>> }>(`/api/community/admin/users?q=${encodeURIComponent(q)}`);
export const adminSetUserRole = (id: string, role: string) =>
  patch<{ role: string; message: string }>(`/api/community/admin/users/${encodeURIComponent(id)}/role`, { role });
export const adminSetUserStatus = (id: string, status: string) =>
  patch<{ status: string; message: string }>(`/api/community/admin/users/${encodeURIComponent(id)}/status`, { status });
export const adminSetRestriction = (id: string, restriction: string, reason = "") =>
  patch<{ restriction: string; message: string }>(
    `/api/community/admin/users/${encodeURIComponent(id)}/restriction`,
    { restriction, reason },
  );

export const adminGetSettings = () =>
  get<{ settings: CommunityMeta["limits"] & { communityName: string; announcement: string }; raw: Record<string, unknown> }>(
    "/api/community/admin/settings",
  );
export const adminSaveSettings = (body: Record<string, unknown>) =>
  patch<{ settings: Record<string, unknown>; message: string }>("/api/community/admin/settings", body);

export const adminGetAudit = (page = 1) =>
  get<{ items: Array<Record<string, unknown>>; page: number; limit: number }>(
    `/api/community/admin/audit?page=${page}`,
  );
export const adminGetStats = () => get<{ stats: Record<string, number> }>("/api/community/admin/stats");

/* ============================================================
   社交升级：动态广场 / 站内私信 / 关注列表 / 屏蔽管理
   ============================================================ */

export interface DiscoverUserItem {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  bio: string;
  creatorTitle: string;
  role: CommunityRole;
  followerCount: number;
  momentCount: number;
  isFollowing: boolean;
  isMutual: boolean;
}

export const discoverUsers = (params: { q?: string; limit?: number } = {}) => {
  const q = new URLSearchParams();
  if (params.q) q.set("q", params.q);
  if (params.limit) q.set("limit", String(params.limit));
  return get<{ items: DiscoverUserItem[]; query: string }>(`/api/community/users?${q.toString()}`);
};

export const getMoments = (
  params: {
    tab?: "all" | "following";
    topic?: string;
    sort?: "latest" | "hot";
    q?: string;
    authorId?: string;
    page?: number;
    limit?: number;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.tab) q.set("tab", params.tab);
  if (params.topic) q.set("topic", params.topic);
  if (params.sort) q.set("sort", params.sort);
  if (params.q) q.set("q", params.q);
  if (params.authorId) q.set("authorId", params.authorId);
  if (params.page) q.set("page", String(params.page));
  if (params.limit) q.set("limit", String(params.limit));
  return get<
    PageResult<MomentItem> & { topics: Array<{ id: MomentTopic; label: string; count: number }> }
  >(`/api/community/moments?${q.toString()}`);
};

export const createMoment = (body: {
  content: string;
  topic?: MomentTopic;
  visibility?: "public" | "followers";
  pollOptions?: string[];
}) => post<{ moment: MomentItem }>("/api/community/moments", body);

export const toggleMomentReaction = (id: string, emoji: string) =>
  post<{ momentId: string; emoji: string; reacted: boolean; reactions: MomentReaction[] }>(
    `/api/community/moments/${encodeURIComponent(id)}/react`,
    { emoji },
  );

export const voteMomentPoll = (id: string, optionIndex: number) =>
  post<{ momentId: string; poll: MomentPoll }>(
    `/api/community/moments/${encodeURIComponent(id)}/vote`,
    { optionIndex },
  );

export const getTodayCheckins = () => get<TodayCheckinsResult>("/api/community/checkins/today");

export const submitDailyCheckin = (body: { mood: CheckinMoodKey; note?: string }) =>
  post<TodayCheckinsResult>("/api/community/checkins", body);

export const pokeCreator = (id: string) =>
  post<{ poked: boolean; targetId: string; message: string }>(
    `/api/community/creators/${encodeURIComponent(id)}/poke`,
  );

export type BottleTopicKey = "wish" | "mood" | "idea" | "question" | "blessing";

export type BottleAuthor = {
  id: string | null;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
};

export type DriftBottleReply = {
  id: string;
  bottleId: string;
  content: string;
  anonymous: boolean;
  isOwn: boolean;
  author: BottleAuthor;
  createdAt: number;
};

export type DriftBottleItem = {
  id: string;
  topic: BottleTopicKey;
  topicLabel: string;
  topicEmoji: string;
  content: string;
  anonymous: boolean;
  isOwn: boolean;
  author: BottleAuthor;
  starCount: number;
  replyCount: number;
  starredByMe: boolean;
  createdAt: number;
  replies: DriftBottleReply[];
};

export type DriftBottleStats = {
  totalBottles: number;
  totalReplies: number;
  topics: Record<BottleTopicKey, { emoji: string; label: string }>;
  featured: DriftBottleItem | null;
};

export const getBottleStats = () => get<DriftBottleStats>("/api/community/bottles/stats");

export const pickDriftBottle = (params: { exclude?: string; topic?: BottleTopicKey | "" } = {}) => {
  const q = new URLSearchParams();
  if (params.exclude) q.set("exclude", params.exclude);
  if (params.topic) q.set("topic", params.topic);
  const qs = q.toString();
  return get<{ bottle: DriftBottleItem | null; topics: DriftBottleStats["topics"] }>(
    `/api/community/bottles/pick${qs ? `?${qs}` : ""}`,
  );
};

export const throwDriftBottle = (body: { topic: BottleTopicKey; content: string; anonymous?: boolean }) =>
  post<{ bottle: DriftBottleItem }>("/api/community/bottles", body);

export const getMyDriftBottles = () => get<{ items: DriftBottleItem[] }>("/api/community/bottles/mine");

export const toggleBottleStar = (id: string) =>
  post<{ id: string; starredByMe: boolean; starCount: number }>(
    `/api/community/bottles/${encodeURIComponent(id)}/star`,
  );

export const replyDriftBottle = (id: string, body: { content: string; anonymous?: boolean }) =>
  post<{ reply: DriftBottleReply }>(`/api/community/bottles/${encodeURIComponent(id)}/reply`, body);

export const deleteDriftBottle = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/bottles/${encodeURIComponent(id)}`);

export type PixelCellItem = {
  x: number;
  y: number;
  color: string;
  authorName: string;
  updatedAt: number;
};

export type PixelWallResult = {
  width: number;
  height: number;
  palette: string[];
  totalPainted: number;
  cells: PixelCellItem[];
  contributors: Array<{ id: string; displayName: string; pixels: number }>;
};

export const getPixelWall = () => get<PixelWallResult>("/api/community/pixels");

export const paintPixelCell = (body: { x: number; y: number; color: string }) =>
  post<{ cell: PixelCellItem }>("/api/community/pixels", body);

export type CapsuleMoodKey = "hope" | "memory" | "dream" | "gratitude" | "secret";

export type TimeCapsuleItem = {
  id: string;
  title: string;
  content: string | null;
  locked: boolean;
  remainingMs: number;
  mood: CapsuleMoodKey;
  moodEmoji: string;
  moodLabel: string;
  visibility: "public" | "private";
  unlockAt: number;
  createdAt: number;
  cheerCount: number;
  cheeredByMe: boolean;
  isOwn: boolean;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type TimeCapsuleStats = {
  totalPublic: number;
  unlockedCount: number;
  sealedCount: number;
  moods: Record<CapsuleMoodKey, { emoji: string; label: string }>;
  nextUnlock: TimeCapsuleItem | null;
};

export const getCapsuleStats = () => get<TimeCapsuleStats>("/api/community/capsules/stats");

export const listTimeCapsules = (filter: "all" | "unlocked" | "sealed" | "mine" = "all") =>
  get<{ items: TimeCapsuleItem[]; moods: TimeCapsuleStats["moods"] }>(
    `/api/community/capsules?filter=${encodeURIComponent(filter)}`,
  );

export const createTimeCapsule = (body: {
  title: string;
  content: string;
  mood: CapsuleMoodKey;
  visibility: "public" | "private";
  unlockAt: number;
}) => post<{ capsule: TimeCapsuleItem }>("/api/community/capsules", body);

export const toggleCapsuleCheer = (id: string) =>
  post<{ id: string; cheeredByMe: boolean; cheerCount: number }>(
    `/api/community/capsules/${encodeURIComponent(id)}/cheer`,
  );

export const deleteTimeCapsule = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/capsules/${encodeURIComponent(id)}`);

export type JukeboxGenreKey = "lofi" | "indie" | "synth" | "anime" | "pop" | "classic";

export type JukeboxTrackItem = {
  id: string;
  title: string;
  artist: string;
  genre: JukeboxGenreKey;
  genreEmoji: string;
  genreLabel: string;
  note: string;
  linkUrl: string;
  vibeCount: number;
  vibedByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type JukeboxStats = {
  totalTracks: number;
  totalVibes: number;
  genres: Record<JukeboxGenreKey, { emoji: string; label: string }>;
  topTrack: JukeboxTrackItem | null;
};

export const getJukeboxStats = () => get<JukeboxStats>("/api/community/jukebox/stats");

export const listJukeboxTracks = (params: { sort?: "hot" | "latest"; genre?: JukeboxGenreKey | "" } = {}) => {
  const q = new URLSearchParams();
  if (params.sort) q.set("sort", params.sort);
  if (params.genre) q.set("genre", params.genre);
  const qs = q.toString();
  return get<{ items: JukeboxTrackItem[]; genres: JukeboxStats["genres"] }>(
    `/api/community/jukebox${qs ? `?${qs}` : ""}`,
  );
};

export const createJukeboxTrack = (body: {
  title: string;
  artist: string;
  genre: JukeboxGenreKey;
  note?: string;
  linkUrl?: string;
}) => post<{ track: JukeboxTrackItem }>("/api/community/jukebox", body);

export const toggleJukeboxVibe = (id: string) =>
  post<{ id: string; vibedByMe: boolean; vibeCount: number }>(
    `/api/community/jukebox/${encodeURIComponent(id)}/vibe`,
  );

export const deleteJukeboxTrack = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/jukebox/${encodeURIComponent(id)}`);

export type VaultCategoryKey = "prompt" | "snippet" | "shortcut" | "tool" | "study" | "life";

export type VaultItem = {
  id: string;
  title: string;
  category: VaultCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  body: string;
  tags: string[];
  linkUrl: string;
  helpfulCount: number;
  bookmarkCount: number;
  helpfulByMe: boolean;
  bookmarkedByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type VaultStats = {
  totalItems: number;
  totalHelpful: number;
  totalBookmarks: number;
  categories: Record<VaultCategoryKey, { emoji: string; label: string }>;
  topItem: VaultItem | null;
};

export const getVaultStats = () => get<VaultStats>("/api/community/vault/stats");

export const listVaultItems = (
  params: {
    sort?: "hot" | "latest";
    category?: VaultCategoryKey | "";
    q?: string;
    bookmarked?: boolean;
    mine?: boolean;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.sort) q.set("sort", params.sort);
  if (params.category) q.set("category", params.category);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.bookmarked) q.set("bookmarked", "1");
  if (params.mine) q.set("mine", "1");
  const qs = q.toString();
  return get<{ items: VaultItem[]; categories: VaultStats["categories"] }>(
    `/api/community/vault${qs ? `?${qs}` : ""}`,
  );
};

export const createVaultItem = (body: {
  title: string;
  category: VaultCategoryKey;
  body: string;
  tags?: string[] | string;
  linkUrl?: string;
}) => post<{ item: VaultItem }>("/api/community/vault", body);

export const toggleVaultHelpful = (id: string) =>
  post<{ id: string; helpfulByMe: boolean; helpfulCount: number }>(
    `/api/community/vault/${encodeURIComponent(id)}/helpful`,
  );

export const toggleVaultBookmark = (id: string) =>
  post<{ id: string; bookmarkedByMe: boolean; bookmarkCount: number }>(
    `/api/community/vault/${encodeURIComponent(id)}/bookmark`,
  );

export const deleteVaultItem = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/vault/${encodeURIComponent(id)}`);

export type QaCategoryKey = "dev" | "study" | "design" | "os" | "life";

export type QaQuestionItem = {
  id: string;
  title: string;
  category: QaCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  body: string;
  tags: string[];
  solved: boolean;
  acceptedAnswerId: string | null;
  answerCount: number;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type QaAnswerItem = {
  id: string;
  questionId: string;
  body: string;
  upvoteCount: number;
  upvotedByMe: boolean;
  isAccepted: boolean;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type QaStats = {
  totalQuestions: number;
  openCount: number;
  solvedCount: number;
  totalAnswers: number;
  categories: Record<QaCategoryKey, { emoji: string; label: string }>;
  latestQuestion: QaQuestionItem | null;
};

export const getQaStats = () => get<QaStats>("/api/community/qa/stats");

export const listQaQuestions = (
  params: {
    status?: "all" | "open" | "solved";
    sort?: "latest" | "hot";
    category?: QaCategoryKey | "";
    q?: string;
    mine?: boolean;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.status) q.set("status", params.status);
  if (params.sort) q.set("sort", params.sort);
  if (params.category) q.set("category", params.category);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.mine) q.set("mine", "1");
  const qs = q.toString();
  return get<{ items: QaQuestionItem[]; categories: QaStats["categories"] }>(
    `/api/community/qa${qs ? `?${qs}` : ""}`,
  );
};

export const createQaQuestion = (body: {
  title: string;
  category: QaCategoryKey;
  body: string;
  tags?: string[] | string;
}) => post<{ question: QaQuestionItem }>("/api/community/qa", body);

export const getQaQuestionDetail = (id: string) =>
  get<{ question: QaQuestionItem; answers: QaAnswerItem[]; canAccept: boolean }>(
    `/api/community/qa/${encodeURIComponent(id)}`,
  );

export const deleteQaQuestion = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/qa/${encodeURIComponent(id)}`);

export const createQaAnswer = (questionId: string, body: string) =>
  post<{ answer: QaAnswerItem }>(`/api/community/qa/${encodeURIComponent(questionId)}/answers`, { body });

export const deleteQaAnswer = (answerId: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/qa/answers/${encodeURIComponent(answerId)}`);

export const toggleAcceptQaAnswer = (questionId: string, answerId: string) =>
  post<{ questionId: string; acceptedAnswerId: string | null; solved: boolean }>(
    `/api/community/qa/${encodeURIComponent(questionId)}/accept/${encodeURIComponent(answerId)}`,
  );

export const toggleQaAnswerUpvote = (answerId: string) =>
  post<{ id: string; upvotedByMe: boolean; upvoteCount: number }>(
    `/api/community/qa/answers/${encodeURIComponent(answerId)}/upvote`,
  );

/* ---------- 社区目标共学室（Community Goal Sprints, 1.8） ---------- */

export type SprintCategoryKey = "study" | "code" | "fitness" | "reading" | "craft";

export type SprintItem = {
  id: string;
  title: string;
  category: SprintCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  summary: string;
  targetCount: number;
  unit: string;
  currentCount: number;
  progressPct: number;
  memberCount: number;
  cheerCount: number;
  completed: boolean;
  joinedByMe: boolean;
  myProgress: number;
  cheeredByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
};

export type SprintLogItem = {
  id: string;
  sprintId: string;
  note: string;
  delta: number;
  dayKey: string;
  isOwn: boolean;
  createdAt: number;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
};

export type SprintStats = {
  totalSprints: number;
  activeCount: number;
  completedCount: number;
  totalLogs: number;
  categories: Record<SprintCategoryKey, { emoji: string; label: string }>;
  featuredSprint: SprintItem | null;
};

export const getSprintStats = () => get<SprintStats>("/api/community/sprints/stats");

export const listSprints = (
  params: {
    status?: "active" | "completed" | "all";
    sort?: "latest" | "popular";
    category?: SprintCategoryKey | "";
    q?: string;
    mine?: boolean;
    joined?: boolean;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.status) q.set("status", params.status);
  if (params.sort) q.set("sort", params.sort);
  if (params.category) q.set("category", params.category);
  if (params.q) q.set("q", params.q);
  if (params.mine) q.set("mine", "1");
  if (params.joined) q.set("joined", "1");
  const qs = q.toString();
  return get<{ items: SprintItem[]; categories: SprintStats["categories"] }>(
    `/api/community/sprints${qs ? `?${qs}` : ""}`,
  );
};

export const createSprint = (body: {
  title: string;
  category: SprintCategoryKey;
  summary?: string;
  targetCount: number;
  unit?: string;
}) => post<{ sprint: SprintItem }>("/api/community/sprints", body);

export const getSprintDetail = (id: string) =>
  get<{ sprint: SprintItem; logs: SprintLogItem[] }>(
    `/api/community/sprints/${encodeURIComponent(id)}`,
  );

export const deleteSprint = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/sprints/${encodeURIComponent(id)}`);

export const toggleJoinSprint = (id: string) =>
  post<{ joined: boolean; memberCount: number | null; message?: string }>(
    `/api/community/sprints/${encodeURIComponent(id)}/join`,
  );

export const createSprintLog = (id: string, body: { note: string; delta?: number }) =>
  post<{ log: SprintLogItem; currentCount: number; completed: boolean; memberCount: number }>(
    `/api/community/sprints/${encodeURIComponent(id)}/logs`,
    body,
  );

export const toggleCheerSprint = (id: string) =>
  post<{ cheered: boolean; cheerCount: number }>(
    `/api/community/sprints/${encodeURIComponent(id)}/cheer`,
  );

/* ---------- 社区宝藏清单广场（Community Curated Collections, 1.9） ---------- */

export type CollectionCategoryKey = "dev" | "tools" | "learn" | "media" | "life";

export type CollectionItem = {
  id: string;
  title: string;
  category: CollectionCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  description: string;
  allowContribute: boolean;
  itemCount: number;
  starCount: number;
  starredByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
};

export type CollectionEntryItem = {
  id: string;
  collectionId: string;
  title: string;
  url: string;
  note: string;
  sortOrder: number;
  isOwn: boolean;
  createdAt: number;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
};

export type CollectionStats = {
  totalCollections: number;
  totalItems: number;
  totalStars: number;
  categories: Record<CollectionCategoryKey, { emoji: string; label: string }>;
  featuredCollection: CollectionItem | null;
};

export const getCollectionStats = () => get<CollectionStats>("/api/community/collections/stats");

export const listCollections = (
  params: {
    sort?: "latest" | "popular";
    category?: CollectionCategoryKey | "";
    q?: string;
    mine?: boolean;
    starred?: boolean;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.sort) q.set("sort", params.sort);
  if (params.category) q.set("category", params.category);
  if (params.q) q.set("q", params.q);
  if (params.mine) q.set("mine", "1");
  if (params.starred) q.set("starred", "1");
  const qs = q.toString();
  return get<{ items: CollectionItem[]; categories: CollectionStats["categories"] }>(
    `/api/community/collections${qs ? `?${qs}` : ""}`,
  );
};

export const createCollection = (body: {
  title: string;
  category: CollectionCategoryKey;
  description?: string;
  allowContribute?: boolean;
  items?: Array<{ title: string; url?: string; note?: string }>;
}) => post<{ collection: CollectionItem }>("/api/community/collections", body);

export const getCollectionDetail = (id: string) =>
  get<{ collection: CollectionItem; items: CollectionEntryItem[]; canContribute: boolean }>(
    `/api/community/collections/${encodeURIComponent(id)}`,
  );

export const deleteCollection = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/collections/${encodeURIComponent(id)}`);

export const addCollectionItem = (
  id: string,
  body: { title: string; url?: string; note?: string },
) => post<{ item: CollectionEntryItem }>(`/api/community/collections/${encodeURIComponent(id)}/items`, body);

export const deleteCollectionItem = (itemId: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/collections/items/${encodeURIComponent(itemId)}`);

export const toggleStarCollection = (id: string) =>
  post<{ starred: boolean; starCount: number }>(
    `/api/community/collections/${encodeURIComponent(id)}/star`,
  );

/* ============================================================
   社区观点辩论场（Guandao OS 1.10）
   ============================================================ */

export type DebateCategoryKey = "tech" | "career" | "study" | "design" | "life";
export type DebateStanceKey = "pro" | "con" | "neutral";

export type DebateTopicItem = {
  id: string;
  title: string;
  category: DebateCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  context: string;
  proLabel: string;
  conLabel: string;
  proVotes: number;
  conVotes: number;
  neutralVotes: number;
  totalVotes: number;
  proPct: number;
  conPct: number;
  argCount: number;
  myStance: DebateStanceKey | null;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type DebateArgItem = {
  id: string;
  debateId: string;
  stance: DebateStanceKey;
  stanceEmoji: string;
  stanceLabel: string;
  body: string;
  endorseCount: number;
  endorsedByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type DebateStats = {
  totalDebates: number;
  totalArgs: number;
  totalVotes: number;
  categories: Record<DebateCategoryKey, { emoji: string; label: string }>;
  featuredDebate: DebateTopicItem | null;
};

export const getDebateStats = () => get<DebateStats>("/api/community/debates/stats");

export const listDebates = (
  params: {
    sort?: "hot" | "latest";
    category?: DebateCategoryKey | "";
    q?: string;
    mine?: boolean;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.sort) q.set("sort", params.sort);
  if (params.category) q.set("category", params.category);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.mine) q.set("mine", "1");
  const qs = q.toString();
  return get<{ items: DebateTopicItem[]; categories: DebateStats["categories"] }>(
    `/api/community/debates${qs ? `?${qs}` : ""}`,
  );
};

export const createDebate = (body: {
  title: string;
  category: DebateCategoryKey;
  context?: string;
  proLabel?: string;
  conLabel?: string;
  initialStance?: DebateStanceKey;
  initialArgument?: string;
}) => post<{ debate: DebateTopicItem }>("/api/community/debates", body);

export const getDebateDetail = (id: string) =>
  get<{ debate: DebateTopicItem; arguments: DebateArgItem[] }>(
    `/api/community/debates/${encodeURIComponent(id)}`,
  );

export const deleteDebate = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/debates/${encodeURIComponent(id)}`);

export const voteDebateStance = (id: string, stance: DebateStanceKey) =>
  post<{
    id: string;
    myStance: DebateStanceKey | null;
    proVotes: number;
    conVotes: number;
    neutralVotes: number;
    totalVotes: number;
    proPct: number;
    conPct: number;
  }>(`/api/community/debates/${encodeURIComponent(id)}/vote`, { stance });

export const createDebateArg = (id: string, body: { stance: DebateStanceKey; body: string }) =>
  post<{
    argument: DebateArgItem;
    argCount: number;
    myStance: DebateStanceKey | null;
    proVotes: number;
    conVotes: number;
    neutralVotes: number;
    totalVotes: number;
    proPct: number;
    conPct: number;
  }>(`/api/community/debates/${encodeURIComponent(id)}/args`, body);

export const deleteDebateArg = (argId: string) =>
  del<{ id: string; deleted: boolean; argCount: number }>(
    `/api/community/debates/args/${encodeURIComponent(argId)}`,
  );

export const toggleEndorseDebateArg = (argId: string) =>
  post<{ id: string; endorsed: boolean; endorseCount: number }>(
    `/api/community/debates/args/${encodeURIComponent(argId)}/endorse`,
  );

/* ---------- 社区灵感与心愿墙（Community Wishlist & Build Board, 1.11） ---------- */

export type WishCategoryKey = "feature" | "tool" | "creative" | "improve" | "project";
export type WishStageKey = "open" | "planned" | "building" | "shipped";
export type WishNoteKindKey = "suggestion" | "usecase" | "support";

export type WishItem = {
  id: string;
  title: string;
  category: WishCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  stage: WishStageKey;
  stageEmoji: string;
  stageLabel: string;
  summary: string;
  tags: string[];
  upvoteCount: number;
  noteCount: number;
  upvotedByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type WishNoteItem = {
  id: string;
  wishId: string;
  kind: WishNoteKindKey;
  kindEmoji: string;
  kindLabel: string;
  body: string;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type WishStats = {
  totalWishes: number;
  buildingCount: number;
  shippedCount: number;
  totalVotes: number;
  totalNotes: number;
  topWish: {
    id: string;
    title: string;
    category: WishCategoryKey;
    categoryEmoji: string;
    stage: WishStageKey;
    stageLabel: string;
    upvoteCount: number;
    noteCount: number;
  } | null;
};

export const getWishStats = () => get<WishStats>("/api/community/wishes/stats");

export const listWishes = (
  params: {
    category?: WishCategoryKey | "all";
    stage?: WishStageKey | "all";
    sort?: "hot" | "new" | "active";
    q?: string;
    mine?: boolean;
    page?: number;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.category && params.category !== "all") q.set("category", params.category);
  if (params.stage && params.stage !== "all") q.set("stage", params.stage);
  if (params.sort) q.set("sort", params.sort);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.mine) q.set("mine", "1");
  if (params.page && params.page > 1) q.set("page", String(params.page));
  const qs = q.toString();
  return get<{ items: WishItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/wishes${qs ? `?${qs}` : ""}`,
  );
};

export const createWish = (body: {
  title: string;
  category: WishCategoryKey;
  summary: string;
  tags?: string[] | string;
}) => post<{ wish: WishItem }>("/api/community/wishes", body);

export const getWishDetail = (id: string) =>
  get<{ wish: WishItem; canManageStage: boolean; notes: WishNoteItem[] }>(
    `/api/community/wishes/${encodeURIComponent(id)}`,
  );

export const updateWishStage = (id: string, stage: WishStageKey) =>
  patch<{ id: string; stage: WishStageKey; stageEmoji: string; stageLabel: string }>(
    `/api/community/wishes/${encodeURIComponent(id)}/stage`,
    { stage },
  );

export const deleteWish = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/wishes/${encodeURIComponent(id)}`);

export const toggleWishUpvote = (id: string) =>
  post<{ id: string; upvoted: boolean; upvoteCount: number }>(
    `/api/community/wishes/${encodeURIComponent(id)}/upvote`,
  );

export const createWishNote = (id: string, body: { kind: WishNoteKindKey; body: string }) =>
  post<{ note: WishNoteItem; noteCount: number }>(
    `/api/community/wishes/${encodeURIComponent(id)}/notes`,
    body,
  );

export const deleteWishNote = (noteId: string) =>
  del<{ id: string; deleted: boolean; noteCount: number }>(
    `/api/community/wishes/notes/${encodeURIComponent(noteId)}`,
  );

/* ---------- 社区作品展厅与更新日志（Community Showcase & Ship Log, 1.12） ---------- */

export type ShowcaseCategoryKey = "webapp" | "tool" | "design" | "content" | "hardware";
export type ShowcaseStageKey = "wip" | "beta" | "launched";
export type ShowcaseFeedbackKindKey = "review" | "idea" | "bug" | "praise";

export type ShowcaseItem = {
  id: string;
  title: string;
  tagline: string;
  description: string;
  category: ShowcaseCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  stage: ShowcaseStageKey;
  stageEmoji: string;
  stageLabel: string;
  versionLabel: string;
  demoUrl: string;
  repoUrl: string;
  stackTags: string[];
  applaudCount: number;
  feedbackCount: number;
  updateCount: number;
  applaudedByMe: boolean;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type ShowcaseUpdateItem = {
  id: string;
  showcaseId: string;
  versionLabel: string;
  notes: string;
  createdAt: number;
};

export type ShowcaseFeedbackItem = {
  id: string;
  showcaseId: string;
  kind: ShowcaseFeedbackKindKey;
  kindEmoji: string;
  kindLabel: string;
  body: string;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type ShowcaseStats = {
  totalShowcases: number;
  launchedCount: number;
  totalApplauds: number;
  totalFeedback: number;
  totalUpdates: number;
  topShowcase: {
    id: string;
    title: string;
    tagline: string;
    category: ShowcaseCategoryKey;
    categoryEmoji: string;
    stage: ShowcaseStageKey;
    stageLabel: string;
    versionLabel: string;
    applaudCount: number;
    feedbackCount: number;
  } | null;
};

export const getShowcaseStats = () => get<ShowcaseStats>("/api/community/showcases/stats");

export const listShowcases = (
  params: {
    category?: ShowcaseCategoryKey | "all";
    stage?: ShowcaseStageKey | "all";
    sort?: "hot" | "new" | "active";
    q?: string;
    mine?: boolean;
    page?: number;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.category && params.category !== "all") q.set("category", params.category);
  if (params.stage && params.stage !== "all") q.set("stage", params.stage);
  if (params.sort) q.set("sort", params.sort);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.mine) q.set("mine", "1");
  if (params.page && params.page > 1) q.set("page", String(params.page));
  const qs = q.toString();
  return get<{ items: ShowcaseItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/showcases${qs ? `?${qs}` : ""}`,
  );
};

export const createShowcase = (body: {
  title: string;
  tagline: string;
  description?: string;
  category: ShowcaseCategoryKey;
  stage?: ShowcaseStageKey;
  versionLabel?: string;
  demoUrl?: string;
  repoUrl?: string;
  stackTags?: string[] | string;
  initialLog?: string;
}) => post<{ showcase: ShowcaseItem }>("/api/community/showcases", body);

export const getShowcaseDetail = (id: string) =>
  get<{
    showcase: ShowcaseItem;
    updates: ShowcaseUpdateItem[];
    feedback: ShowcaseFeedbackItem[];
  }>(`/api/community/showcases/${encodeURIComponent(id)}`);

export const deleteShowcase = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/showcases/${encodeURIComponent(id)}`);

export const toggleShowcaseApplaud = (id: string) =>
  post<{ id: string; applauded: boolean; applaudCount: number }>(
    `/api/community/showcases/${encodeURIComponent(id)}/applaud`,
  );

export const createShowcaseUpdate = (
  id: string,
  body: { versionLabel: string; notes: string; stage?: ShowcaseStageKey },
) =>
  post<{
    update: ShowcaseUpdateItem;
    versionLabel: string;
    stage: ShowcaseStageKey;
    stageLabel: string;
    stageEmoji: string;
    updateCount: number;
  }>(`/api/community/showcases/${encodeURIComponent(id)}/updates`, body);

export const createShowcaseFeedback = (
  id: string,
  body: { kind: ShowcaseFeedbackKindKey; body: string },
) =>
  post<{ feedback: ShowcaseFeedbackItem; feedbackCount: number }>(
    `/api/community/showcases/${encodeURIComponent(id)}/feedback`,
    body,
  );

export const deleteShowcaseFeedback = (feedbackId: string) =>
  del<{ id: string; deleted: boolean; feedbackCount: number }>(
    `/api/community/showcases/feedback/${encodeURIComponent(feedbackId)}`,
  );

/* ---------- 社区活动与共创日程（Community Events & Meetup Hub, 1.13） ---------- */

export type EventCategoryKey = "workshop" | "study" | "meetup" | "ama" | "hackathon";
export type EventModeKey = "online" | "offline" | "hybrid";
export type EventLifecycleKey = "upcoming" | "live" | "ended" | "cancelled";
export type EventRsvpStatusKey = "going" | "interested" | "none";

export type CommunityEventItem = {
  id: string;
  title: string;
  summary: string;
  description: string;
  category: EventCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  mode: EventModeKey;
  modeEmoji: string;
  modeLabel: string;
  location: string;
  joinUrl: string;
  startsAt: number;
  endsAt: number;
  capacity: number;
  isFull: boolean;
  goingCount: number;
  interestedCount: number;
  commentCount: number;
  tags: string[];
  eventState: "scheduled" | "cancelled";
  lifecycle: EventLifecycleKey;
  lifecycleEmoji: string;
  lifecycleLabel: string;
  myRsvp: EventRsvpStatusKey;
  isOwn: boolean;
  createdAt: number;
  updatedAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type EventAttendeeItem = {
  userId: string;
  rsvpStatus: "going" | "interested";
  note: string;
  updatedAt: number;
  user: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type EventCommentItem = {
  id: string;
  eventId: string;
  isAnnouncement: boolean;
  body: string;
  isOwn: boolean;
  createdAt: number;
  author: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
  };
};

export type EventStats = {
  totalEvents: number;
  upcomingCount: number;
  liveCount: number;
  totalGoing: number;
  totalComments: number;
  nextEvent: {
    id: string;
    title: string;
    category: EventCategoryKey;
    categoryEmoji: string;
    mode: EventModeKey;
    modeLabel: string;
    startsAt: number;
    endsAt: number;
    goingCount: number;
    capacity: number;
    lifecycle: EventLifecycleKey;
    lifecycleLabel: string;
  } | null;
};

export const getEventStats = () => get<EventStats>("/api/community/events/stats");

export const listEvents = (
  params: {
    category?: EventCategoryKey | "all";
    mode?: EventModeKey | "all";
    when?: "upcoming" | "past" | "all";
    q?: string;
    mine?: boolean;
    page?: number;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.category && params.category !== "all") q.set("category", params.category);
  if (params.mode && params.mode !== "all") q.set("mode", params.mode);
  if (params.when) q.set("when", params.when);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.mine) q.set("mine", "1");
  if (params.page && params.page > 1) q.set("page", String(params.page));
  const qs = q.toString();
  return get<{ items: CommunityEventItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/events${qs ? `?${qs}` : ""}`,
  );
};

export const createEvent = (body: {
  title: string;
  summary?: string;
  description?: string;
  category: EventCategoryKey;
  mode: EventModeKey;
  location?: string;
  joinUrl?: string;
  startsAt: number;
  endsAt: number;
  capacity?: number;
  tags?: string | string[];
}) => post<{ event: CommunityEventItem }>("/api/community/events", body);

export const getEventDetail = (id: string) =>
  get<{
    event: CommunityEventItem;
    attendees: EventAttendeeItem[];
    comments: EventCommentItem[];
  }>(`/api/community/events/${encodeURIComponent(id)}`);

export const updateEvent = (
  id: string,
  body: {
    eventState?: "scheduled" | "cancelled";
    location?: string;
    joinUrl?: string;
    capacity?: number;
  },
) => patch<{ event: CommunityEventItem }>(`/api/community/events/${encodeURIComponent(id)}`, body);

export const deleteEvent = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/events/${encodeURIComponent(id)}`);

export const setEventRsvp = (
  id: string,
  body: { rsvpStatus: EventRsvpStatusKey; note?: string },
) =>
  post<{
    id: string;
    myRsvp: EventRsvpStatusKey;
    goingCount: number;
    interestedCount: number;
    isFull?: boolean;
  }>(`/api/community/events/${encodeURIComponent(id)}/rsvp`, body);

export const createEventComment = (
  id: string,
  body: { body: string; isAnnouncement?: boolean },
) =>
  post<{ comment: EventCommentItem; commentCount: number }>(
    `/api/community/events/${encodeURIComponent(id)}/comments`,
    body,
  );

export const deleteEventComment = (commentId: string) =>
  del<{ id: string; deleted: boolean; commentCount: number }>(
    `/api/community/events/comments/${encodeURIComponent(commentId)}`,
  );

/* ============================================================
   社区共读与书影音评（Community Book & Media Club · 1.14）
   ============================================================ */

export type ClubMediaTypeKey = "book" | "film" | "course" | "podcast" | "game";
export type ClubProgressKey = "reading" | "finished" | "wishlist";
export type ClubNoteKindKey = "review" | "quote" | "progress";

export type CommunityClubEntry = {
  id: string;
  mediaType: ClubMediaTypeKey;
  mediaEmoji: string;
  mediaLabel: string;
  title: string;
  creatorName: string;
  releaseYear: number;
  rating: number;
  progressState: ClubProgressKey;
  progressEmoji: string;
  progressLabel: string;
  summary: string;
  refUrl: string;
  tags: string[];
  endorseCount: number;
  noteCount: number;
  endorsed: boolean;
  canManage: boolean;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
  updatedAt: number;
};

export type ClubNoteItem = {
  id: string;
  entryId: string;
  kind: ClubNoteKindKey;
  kindEmoji: string;
  kindLabel: string;
  progressPct: number;
  spoiler: boolean;
  body: string;
  canDelete: boolean;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
};

export type ClubStats = {
  totalEntries: number;
  readingCount: number;
  finishedCount: number;
  totalEndorses: number;
  totalNotes: number;
  topPick: {
    id: string;
    mediaType: ClubMediaTypeKey;
    mediaEmoji: string;
    mediaLabel: string;
    title: string;
    creatorName: string;
    rating: number;
    progressState: ClubProgressKey;
    progressLabel: string;
    endorseCount: number;
    noteCount: number;
  } | null;
};

export const getClubStats = () => get<ClubStats>("/api/community/clubs/stats");

export const listClubEntries = (
  params: {
    mediaType?: ClubMediaTypeKey | "all";
    progress?: ClubProgressKey | "all";
    sort?: "recent" | "top" | "discussed";
    q?: string;
    mine?: boolean;
    page?: number;
  } = {},
) => {
  const q = new URLSearchParams();
  if (params.mediaType && params.mediaType !== "all") q.set("mediaType", params.mediaType);
  if (params.progress && params.progress !== "all") q.set("progress", params.progress);
  if (params.sort && params.sort !== "recent") q.set("sort", params.sort);
  if (params.q && params.q.trim()) q.set("q", params.q.trim());
  if (params.mine) q.set("mine", "1");
  if (params.page && params.page > 1) q.set("page", String(params.page));
  const qs = q.toString();
  return get<{ items: CommunityClubEntry[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/clubs${qs ? `?${qs}` : ""}`,
  );
};

export const createClubEntry = (body: {
  title: string;
  creatorName?: string;
  mediaType: ClubMediaTypeKey;
  progressState: ClubProgressKey;
  rating: number;
  releaseYear?: number;
  summary: string;
  refUrl?: string;
  tags?: string | string[];
}) => post<{ entry: CommunityClubEntry }>("/api/community/clubs", body);

export const getClubEntryDetail = (id: string) =>
  get<{ entry: CommunityClubEntry; notes: ClubNoteItem[] }>(
    `/api/community/clubs/${encodeURIComponent(id)}`,
  );

export const updateClubEntry = (
  id: string,
  body: { progressState?: ClubProgressKey; rating?: number; summary?: string },
) => patch<{ entry: CommunityClubEntry }>(`/api/community/clubs/${encodeURIComponent(id)}`, body);

export const deleteClubEntry = (id: string) =>
  del<{ id: string; deleted: boolean }>(`/api/community/clubs/${encodeURIComponent(id)}`);

export const toggleClubEndorse = (id: string) =>
  post<{ id: string; endorsed: boolean; endorseCount: number }>(
    `/api/community/clubs/${encodeURIComponent(id)}/endorse`,
  );

export const createClubNote = (
  id: string,
  body: { kind: ClubNoteKindKey; progressPct?: number; spoiler?: boolean; body: string },
) =>
  post<{ note: ClubNoteItem; noteCount: number }>(
    `/api/community/clubs/${encodeURIComponent(id)}/notes`,
    body,
  );

export const deleteClubNote = (noteId: string) =>
  del<{ id: string; deleted: boolean; noteCount: number }>(
    `/api/community/clubs/notes/${encodeURIComponent(noteId)}`,
  );

/* ============================================================
   Guandao OS 2.0.1 · 社区桌面装备与工作流陈列馆（Setups）
   ============================================================ */

export type SetupCategoryKey = "desk" | "edc" | "homelab" | "study" | "mobile";
export type SetupStyleKey = "minimal" | "cyber" | "warm" | "portable" | "pro";
export type SetupCurrencyKey = "CNY" | "USD" | "EUR" | "JPY" | "HKD";
export type SetupNoteKindKey = "question" | "praise" | "tip";

export type SetupGearItem = {
  slot: string;
  name: string;
  price: number;
  rating: number;
  note: string;
  link: string;
};

export type CommunitySetupItem = {
  id: string;
  category: SetupCategoryKey;
  categoryEmoji: string;
  categoryLabel: string;
  styleTag: SetupStyleKey;
  styleEmoji: string;
  styleLabel: string;
  title: string;
  summary: string;
  currency: SetupCurrencyKey;
  currencySymbol: string;
  totalBudget: number;
  gear: SetupGearItem[];
  gearCount: number;
  tags: string[];
  inspireCount: number;
  noteCount: number;
  inspired: boolean;
  canManage: boolean;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
  updatedAt: number;
};

export type SetupNoteItem = {
  id: string;
  setupId: string;
  kind: SetupNoteKindKey;
  kindEmoji: string;
  kindLabel: string;
  body: string;
  canDelete: boolean;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
};

export type SetupStats = {
  totalSetups: number;
  totalGear: number;
  totalInspires: number;
  totalNotes: number;
  topSetup: {
    id: string;
    category: SetupCategoryKey;
    categoryEmoji: string;
    categoryLabel: string;
    styleLabel: string;
    title: string;
    currency: SetupCurrencyKey;
    currencySymbol: string;
    totalBudget: number;
    gearCount: number;
    inspireCount: number;
  } | null;
};

export const getSetupStats = () => get<SetupStats>("/api/community/setups/stats");

export const getSetups = (params: {
  category?: SetupCategoryKey | "all";
  style?: SetupStyleKey | "all";
  sort?: "recent" | "top" | "budget";
  q?: string;
  mine?: boolean;
  page?: number;
} = {}) => {
  const sp = new URLSearchParams();
  if (params.category && params.category !== "all") sp.set("category", params.category);
  if (params.style && params.style !== "all") sp.set("style", params.style);
  if (params.sort) sp.set("sort", params.sort);
  if (params.q) sp.set("q", params.q);
  if (params.mine) sp.set("mine", "1");
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return get<{ items: CommunitySetupItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/setups${qs ? `?${qs}` : ""}`,
  );
};

export const createSetup = (body: {
  category: SetupCategoryKey;
  styleTag: SetupStyleKey;
  currency: SetupCurrencyKey;
  title: string;
  summary: string;
  tags?: string | string[];
  gear: SetupGearItem[];
}) => post<{ setup: CommunitySetupItem }>("/api/community/setups", body);

export const getSetupDetail = (id: string) =>
  get<{ setup: CommunitySetupItem; notes: SetupNoteItem[] }>(
    `/api/community/setups/${encodeURIComponent(id)}`,
  );

export const deleteSetup = (id: string) =>
  del<{ deleted: boolean; id: string }>(`/api/community/setups/${encodeURIComponent(id)}`);

export const toggleSetupInspire = (id: string) =>
  post<{ inspired: boolean; inspireCount: number }>(
    `/api/community/setups/${encodeURIComponent(id)}/inspire`,
  );

export const createSetupNote = (id: string, body: { kind: SetupNoteKindKey; body: string }) =>
  post<{ note: SetupNoteItem }>(`/api/community/setups/${encodeURIComponent(id)}/notes`, body);

export const deleteSetupNote = (noteId: string) =>
  del<{ deleted: boolean; id: string }>(`/api/community/setups/notes/${encodeURIComponent(noteId)}`);

/* ============================================================
   Guandao OS 2.0.1 · 社区微任务与技能互换广场（Bounties）
   ============================================================ */

export type BountyModeKey = "help" | "swap" | "collab";
export type BountyDomainKey = "code" | "design" | "writing" | "career" | "life";
export type BountyEffortKey = "quick" | "medium" | "deep";
export type BountyStateKey = "open" | "matched" | "done";

export type CommunityBountyItem = {
  id: string;
  mode: BountyModeKey;
  modeEmoji: string;
  modeLabel: string;
  domain: BountyDomainKey;
  domainEmoji: string;
  domainLabel: string;
  effort: BountyEffortKey;
  effortEmoji: string;
  effortLabel: string;
  state: BountyStateKey;
  stateEmoji: string;
  stateLabel: string;
  title: string;
  needDetail: string;
  offerDetail: string;
  tags: string[];
  claimCount: number;
  cheerCount: number;
  cheered: boolean;
  canManage: boolean;
  author: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
  updatedAt: number;
};

export type BountyClaimItem = {
  id: string;
  bountyId: string;
  pitch: string;
  claimStatus: "pending" | "accepted";
  canAccept: boolean;
  canDelete: boolean;
  applicant: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  createdAt: number;
};

export type BountyStats = {
  totalBounties: number;
  openCount: number;
  matchedCount: number;
  doneCount: number;
  totalClaims: number;
  totalCheers: number;
  topBounty: {
    id: string;
    mode: BountyModeKey;
    modeEmoji: string;
    modeLabel: string;
    domainLabel: string;
    state: BountyStateKey;
    stateLabel: string;
    title: string;
    claimCount: number;
    cheerCount: number;
  } | null;
};

export const getBountyStats = () => get<BountyStats>("/api/community/bounties/stats");

export const getBounties = (params: {
  mode?: BountyModeKey | "all";
  domain?: BountyDomainKey | "all";
  state?: BountyStateKey | "all";
  sort?: "recent" | "hot" | "open";
  q?: string;
  mine?: boolean;
  page?: number;
} = {}) => {
  const sp = new URLSearchParams();
  if (params.mode && params.mode !== "all") sp.set("mode", params.mode);
  if (params.domain && params.domain !== "all") sp.set("domain", params.domain);
  if (params.state && params.state !== "all") sp.set("state", params.state);
  if (params.sort) sp.set("sort", params.sort);
  if (params.q) sp.set("q", params.q);
  if (params.mine) sp.set("mine", "1");
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return get<{ items: CommunityBountyItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/bounties${qs ? `?${qs}` : ""}`,
  );
};

export const createBounty = (body: {
  mode: BountyModeKey;
  domain: BountyDomainKey;
  effort: BountyEffortKey;
  title: string;
  needDetail: string;
  offerDetail?: string;
  tags?: string | string[];
}) => post<{ bounty: CommunityBountyItem }>("/api/community/bounties", body);

export const getBountyDetail = (id: string) =>
  get<{ bounty: CommunityBountyItem; claims: BountyClaimItem[] }>(
    `/api/community/bounties/${encodeURIComponent(id)}`,
  );

export const updateBounty = (
  id: string,
  body: { state?: BountyStateKey; title?: string; needDetail?: string; offerDetail?: string },
) => patch<{ bounty: CommunityBountyItem }>(`/api/community/bounties/${encodeURIComponent(id)}`, body);

export const deleteBounty = (id: string) =>
  del<{ deleted: boolean; id: string }>(`/api/community/bounties/${encodeURIComponent(id)}`);

export const toggleBountyCheer = (id: string) =>
  post<{ cheered: boolean; cheerCount: number }>(
    `/api/community/bounties/${encodeURIComponent(id)}/cheer`,
  );

export const createBountyClaim = (id: string, body: { pitch: string }) =>
  post<{ claim: BountyClaimItem }>(`/api/community/bounties/${encodeURIComponent(id)}/claims`, body);

export const toggleAcceptBountyClaim = (claimId: string) =>
  patch<{ claimId: string; claimStatus: "pending" | "accepted"; bountyState: BountyStateKey }>(
    `/api/community/bounties/claims/${encodeURIComponent(claimId)}`,
    {},
  );

export const deleteBountyClaim = (claimId: string) =>
  del<{ deleted: boolean; id: string }>(
    `/api/community/bounties/claims/${encodeURIComponent(claimId)}`,
  );

export const deleteMoment = (id: string) =>
  del<{ deleted: boolean; id: string }>(`/api/community/moments/${encodeURIComponent(id)}`);

export const likeMoment = (id: string) =>
  post<{ liked: boolean; likeCount: number }>(`/api/community/moments/${encodeURIComponent(id)}/like`);

export const unlikeMoment = (id: string) =>
  del<{ liked: boolean; likeCount: number }>(`/api/community/moments/${encodeURIComponent(id)}/like`);

export const getMomentReplies = (id: string, page = 1) =>
  get<{ items: MomentReply[]; page: number; hasMore: boolean }>(
    `/api/community/moments/${encodeURIComponent(id)}/replies?page=${page}`,
  );

export const createMomentReply = (id: string, body: string, replyToUserId?: string) =>
  post<{ reply: MomentReply; replyCount: number }>(
    `/api/community/moments/${encodeURIComponent(id)}/replies`,
    { body, replyToUserId },
  );

export const deleteMomentReply = (id: string) =>
  del<{ deleted: boolean; id: string; replyCount: number }>(
    `/api/community/moments/replies/${encodeURIComponent(id)}`,
  );

export const getConversations = () =>
  get<{ items: ConversationItem[]; totalUnread: number }>("/api/community/messages/conversations");

export const getUnreadMessagesCount = () =>
  get<{ unread: number }>("/api/community/messages/unread");

export const getConversationMessages = (userId: string, page = 1) =>
  get<{
    peer: CommunityAuthor;
    isFollowing: boolean;
    isMutual: boolean;
    isBlocked: boolean;
    blockedByPeer: boolean;
    messages: DirectMessageItem[];
    page: number;
    hasMore: boolean;
  }>(`/api/community/messages/with/${encodeURIComponent(userId)}?page=${page}`);

export const sendDirectMessage = (userId: string, body: string) =>
  post<{ message: DirectMessageItem }>(`/api/community/messages/with/${encodeURIComponent(userId)}`, { body });

export const deleteDirectMessage = (id: string) =>
  del<{ deleted: boolean; id: string }>(`/api/community/messages/${encodeURIComponent(id)}`);

export const getCreatorFollowers = (id: string, page = 1) =>
  get<{ items: FollowRelationItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/creators/${encodeURIComponent(id)}/followers?page=${page}`,
  );

export const getCreatorFollowing = (id: string, page = 1) =>
  get<{ items: FollowRelationItem[]; total: number; page: number; hasMore: boolean }>(
    `/api/community/creators/${encodeURIComponent(id)}/following?page=${page}`,
  );

export const blockCreator = (id: string) =>
  post<{ blocked: boolean; userId: string }>(`/api/community/creators/${encodeURIComponent(id)}/block`);

export const unblockCreator = (id: string) =>
  del<{ blocked: boolean; userId: string }>(`/api/community/creators/${encodeURIComponent(id)}/block`);

export const getMyBlocks = () => get<{ items: BlockedUserItem[] }>("/api/community/me/blocks");

/* ============================================================
   工具
   ============================================================ */

export function mediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  return url.startsWith("/api/community/media/") ? url : "";
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function fetchVerifiedPackage(
  postId: string,
  version?: string,
  count = false,
): Promise<{ file: PackageFile; manifest: Record<string, unknown> }> {
  const file = await getPackage(postId, version, count);
  const digest = await sha256Hex(file.packageJson);
  if (digest !== file.checksum) {
    throw new CommunityApiError("内容包校验失败，已阻止安装", "CHECKSUM_MISMATCH");
  }
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(file.packageJson) as Record<string, unknown>;
  } catch {
    throw new CommunityApiError("内容包不是有效的 JSON", "INVALID_PACKAGE");
  }
  return { file, manifest };
}

export const COMMUNITY_EVENT = "guandao:community-change";
export const notifyCommunityChange = (detail: Record<string, unknown> = {}) => {
  window.dispatchEvent(new CustomEvent(COMMUNITY_EVENT, { detail }));
};
