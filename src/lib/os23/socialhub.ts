/**
 * Guandao OS 2.4 · 独立社交桌面软件（社交中心 / Guandao Social）
 *
 * 专注于社交体验的独立窗口应用：
 *   动态广场（话题/关注流/点赞/回复/@提及）· 1v1 站内私信 · 发现好友与互关 · 互动通知
 * 与后端 /api/community/* 及社区数据 100% 互通，支持邮箱注册/登录与 GitHub 登录。
 */

import communityCssUrl from "../../styles/community.css?url";
import { ensureCss } from "../ui/lazy-css";
import { emptyState, shell, type Ctx } from "../os14/core";
import * as api from "../community/api";
import type { InstallRecord } from "../community/install";
import type { DetailCache, ModerationTab, PublishState, VersionState, ViewState } from "../os14/community/types";
import type { CommunityContext } from "../os14/community/context";
import { errorPanel, loginGate, skeleton } from "../os14/community/ui";
import { loadCreator, loadCreators, loadNotifications } from "../os14/community/loaders";
import { pickPageButton } from "../os14/community/interactions";
import {
  handleSocialClick,
  handleSocialSubmit,
  loadDiscoverUsersImpl,
  loadMessagesImpl,
  loadMomentsImpl,
  openBlocksModal,
  type MessagesState,
  type MomentsState,
} from "../os14/community/social-views";
import { connectivitySnapshot } from "../quality/connectivity";

/** `load()` 会等样式就绪后再渲染 */
export const stylesReady = ensureCss(communityCssUrl);

export const renderSocialHub = () => {
  const nav: Array<[string, string, string]> = [
    ["moments", "动态广场", "✦"],
    ["messages", "私信", "✉"],
    ["creators", "发现好友", "◎"],
    ["notifications", "互动通知", "◔"],
  ];
  return shell(
    "socialhub",
    nav,
    `<div class="cx-app">
      <header class="cx-top">
        <div class="cx-search">
          <span>✦</span>
          <input type="search" data-sh-search placeholder="搜索动态内容或好友昵称…" maxlength="60" autocomplete="off"/>
          <button type="button" data-sh-act="search">搜索</button>
        </div>
        <div class="cx-topacts">
          <button type="button" class="cx-btn is-ghost" data-tab="messages">私信<span class="cx-unread" data-cx-unread-dm hidden>0</span></button>
          <button type="button" class="cx-btn is-ghost" data-tab="notifications">通知<span class="cx-unread" data-cx-unread hidden>0</span></button>
          <button type="button" class="cx-btn is-ghost" data-action="manage-blocks">屏蔽名单</button>
          <button type="button" class="cx-btn is-primary" data-sh-act="login" data-sh-login-btn hidden>登录 / 注册</button>
        </div>
      </header>
      <div class="cx-offline-bar" data-cx-offline hidden>
        <span>当前处于离线状态，网络恢复后可一键重试。</span>
        <button type="button" class="cx-btn is-ghost" data-action="retry-view">重试</button>
      </div>
      <div class="cx-body" data-cx-body>${skeleton("正在启动社交中心…")}</div>
    </div>`,
    "社交中心",
  );
};

const disposers = new WeakMap<HTMLElement, () => void>();

export const initSocialHub = (win: HTMLElement, ctx: Ctx): (() => void) => {
  disposers.get(win)?.();
  const root = win.querySelector<HTMLElement>(".g14-shell") ?? win;
  const body = win.querySelector<HTMLElement>("[data-cx-body]");
  const searchInput = win.querySelector<HTMLInputElement>("[data-sh-search]");
  if (!body) return () => undefined;

  let meta: api.CommunityMeta | null = null;
  let view: ViewState = { kind: "tab", tab: "moments" };
  let lastTab = "moments";
  let loadToken = 0;
  let disposed = false;
  let creatorsSort = "active";
  let creatorPostType = "";
  let creatorPostSort = "latest";
  let notificationsPage = 1;
  let detailCache: DetailCache | null = null;
  let publishState: PublishState | null = null;
  let versionState: VersionState | null = null;
  let installedCache: InstallRecord[] = [];
  let moderationTab: ModerationTab = "queue";
  let moderationQueueStatus = "pending_review";
  let moderationReportStatus = "open";
  const explore = { type: "", category: "", sort: "latest", page: 1 };
  const searchState = { q: "", type: "", sort: "latest", page: 1 };
  const momentsState: MomentsState = { tab: "all", topic: "", sort: "latest", q: "", page: 1 };
  const messagesState: MessagesState = { activePeerId: null };
  let discoverQuery = "";

  const viewer = () => meta?.viewer ?? null;
  const isStaff = () => Boolean(meta?.viewer?.staff);
  const isAdmin = () => Boolean(meta?.viewer?.admin);

  let metaPromise: Promise<api.CommunityMeta> | null = null;
  const ensureMeta = async () => {
    if (meta) return meta;
    if (!metaPromise) {
      metaPromise = api
        .getMeta()
        .then((res) => {
          meta = res;
          applyViewerChrome();
          return res;
        })
        .finally(() => {
          metaPromise = null;
        });
    }
    return metaPromise;
  };

  const applyViewerChrome = () => {
    const unread = meta?.unreadNotifications ?? 0;
    const badge = win.querySelector<HTMLElement>("[data-cx-unread]");
    if (badge) {
      badge.hidden = unread <= 0;
      badge.textContent = unread > 99 ? "99+" : String(unread);
    }
    const unreadDm = meta?.unreadMessages ?? 0;
    const dmBadge = win.querySelector<HTMLElement>("[data-cx-unread-dm]");
    if (dmBadge) {
      dmBadge.hidden = unreadDm <= 0;
      dmBadge.textContent = unreadDm > 99 ? "99+" : String(unreadDm);
    }
    const loginBtn = win.querySelector<HTMLElement>("[data-sh-login-btn]");
    if (loginBtn) loginBtn.hidden = Boolean(viewer());
    window.dispatchEvent(
      new CustomEvent("guandao:social-unread", {
        detail: { total: unread + unreadDm, unread, unreadDm },
      }),
    );
  };

  const setActiveNav = (tab: string) => {
    root.querySelectorAll<HTMLElement>(".g14-nav").forEach((node) => {
      node.classList.toggle("is-active", node.dataset.tab === tab);
    });
  };

  const setBody = (html: string) => {
    if (disposed) return;
    body.innerHTML = html;
    body.scrollTop = 0;
  };

  const showError = (error: unknown) => {
    setBody(errorPanel(error instanceof Error ? error.message : "未知错误"));
  };

  const needLogin = () => {
    if (viewer()) return false;
    setBody(loginGate());
    return true;
  };

  const socialCtx: CommunityContext = {
    setActiveNav,
    needLogin,
    setBody,
    showError,
    ensureMeta,
    emptyState,
    nextToken: () => ++loadToken,
    isStale: (token) => token !== loadToken,
    get layout() {
      return "grid";
    },
    get favoritesCollection() {
      return "";
    },
    getMeta: () => meta,
    setMetaUnread: (unread) => {
      if (meta) meta.unreadNotifications = unread;
    },
    setMetaUnreadMessages: (unread) => {
      if (meta) meta.unreadMessages = unread;
    },
    getViewer: () => viewer(),
    applyViewerChrome,
    win,
    toast: (msg) => ctx.toast(msg),
    isStaff,
    isAdmin,
    getExplore: () => explore,
    getSearchState: () => searchState,
    setView: (next) => {
      view = next;
    },
    getView: () => view,
    getLastTab: () => lastTab,
    setLastTab: (v) => {
      lastTab = v;
    },
    getDetailCache: () => detailCache,
    setDetailCache: (v) => {
      detailCache = v;
    },
    getPublishState: () => publishState,
    setPublishState: (v) => {
      publishState = v;
    },
    getVersionState: () => versionState,
    setVersionState: (v) => {
      versionState = v;
    },
    getModerationTab: () => moderationTab,
    setModerationTab: (v) => {
      moderationTab = v;
    },
    getModerationQueueStatus: () => moderationQueueStatus,
    setModerationQueueStatus: (v) => {
      moderationQueueStatus = v;
    },
    getModerationReportStatus: () => moderationReportStatus,
    setModerationReportStatus: (v) => {
      moderationReportStatus = v;
    },
    getCreatorsSort: () => creatorsSort,
    setCreatorsSort: (v) => {
      creatorsSort = v;
    },
    getCreatorPostType: () => creatorPostType,
    setCreatorPostType: (v) => {
      creatorPostType = v;
    },
    getCreatorPostSort: () => creatorPostSort,
    setCreatorPostSort: (v) => {
      creatorPostSort = v;
    },
    getCreationsTab: () => "works",
    setCreationsTab: () => undefined,
    getCreationsStatus: () => "all",
    setCreationsStatus: () => undefined,
    getCreationsType: () => "",
    setCreationsType: () => undefined,
    getNotificationsPage: () => notificationsPage,
    setNotificationsPage: (v) => {
      notificationsPage = v;
    },
    getInstalledCache: () => installedCache,
    setInstalledCache: (v) => {
      installedCache = v;
    },
    loadHome: () => loadMomentsImpl(socialCtx, momentsState),
  };

  const openTab = (tab: string) => {
    lastTab = tab;
    view = { kind: "tab", tab };
    setActiveNav(tab);
    if (tab === "messages") void loadMessagesImpl(socialCtx, messagesState);
    else if (tab === "creators") void loadDiscoverUsersImpl(socialCtx, discoverQuery);
    else if (tab === "notifications") void loadNotifications(socialCtx, 1);
    else void loadMomentsImpl(socialCtx, momentsState);
  };

  const runSearch = () => {
    const q = searchInput?.value.trim() || "";
    if (view.kind === "tab" && view.tab === "creators") {
      discoverQuery = q;
      void loadDiscoverUsersImpl(socialCtx, discoverQuery);
      return;
    }
    momentsState.q = q;
    momentsState.page = 1;
    view = { kind: "tab", tab: "moments" };
    void loadMomentsImpl(socialCtx, momentsState, { resetPage: true });
  };

  const onClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;

    const navBtn = target.closest<HTMLElement>("[data-tab]");
    if (navBtn) {
      event.preventDefault();
      openTab(navBtn.dataset.tab || "moments");
      return;
    }

    const shAct = target.closest<HTMLElement>("[data-sh-act]");
    if (shAct) {
      event.preventDefault();
      if (shAct.dataset.shAct === "search") runSearch();
      if (shAct.dataset.shAct === "login") window.dispatchEvent(new Event("guandao:open-login"));
      return;
    }

    const creatorEl = target.closest<HTMLElement>("[data-creator]");
    if (creatorEl) {
      event.preventDefault();
      const id = creatorEl.dataset.creator || "";
      if (id) void loadCreator(socialCtx, id, 1);
      return;
    }

    const followBtn = target.closest<HTMLElement>("[data-follow]");
    if (followBtn) {
      event.preventDefault();
      if (!viewer()) {
        window.dispatchEvent(new Event("guandao:open-login"));
        return;
      }
      const id = followBtn.dataset.follow || "";
      const was = followBtn.dataset.followState === "1";
      void (was ? api.unfollowCreator(id) : api.followCreator(id))
        .then(() => {
          followBtn.dataset.followState = was ? "0" : "1";
          followBtn.classList.toggle("is-primary", was);
          followBtn.textContent = was ? "关注创作者" : "已关注";
          ctx.toast(was ? "已取消关注" : "已关注");
        })
        .catch((err) => ctx.toast(err instanceof Error ? err.message : "操作失败"));
      return;
    }

    const notifEl = target.closest<HTMLElement>("[data-notif]");
    if (notifEl) {
      event.preventDefault();
      const notifId = notifEl.dataset.notif || "";
      const notifType = notifEl.dataset.notifType || "";
      const notifActor = notifEl.dataset.notifActor || "";
      if (notifId && notifEl.classList.contains("is-unread")) {
        notifEl.classList.remove("is-unread");
        void api.markNotifications({ ids: [notifId] }).then((res) => {
          if (meta) meta.unreadNotifications = res.unread;
          applyViewerChrome();
        }).catch(() => undefined);
      }
      if (notifType === "direct_message" && notifActor) {
        view = { kind: "tab", tab: "messages" };
        void loadMessagesImpl(socialCtx, messagesState, notifActor);
      } else if (notifType === "follow" && notifActor) {
        void loadCreator(socialCtx, notifActor, 1);
      } else {
        openTab("moments");
      }
      return;
    }

    if (target.closest("[data-discover-clear]")) {
      event.preventDefault();
      discoverQuery = "";
      if (searchInput) searchInput.value = "";
      void loadDiscoverUsersImpl(socialCtx, "");
      return;
    }

    if (handleSocialClick(target, socialCtx, momentsState, messagesState, (id) => loadCreator(socialCtx, id, 1))) {
      event.preventDefault();
      return;
    }

    const actionEl = target.closest<HTMLElement>("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action || "";
      if (action === "login") {
        window.dispatchEvent(new Event("guandao:open-login"));
        return;
      }
      if (action === "join") {
        window.dispatchEvent(new Event("guandao:open-community-join"));
        return;
      }
      if (action === "open-dm" && actionEl.dataset.id) {
        view = { kind: "tab", tab: "messages" };
        void loadMessagesImpl(socialCtx, messagesState, actionEl.dataset.id);
        return;
      }
      if (action === "manage-blocks") {
        void openBlocksModal(socialCtx);
        return;
      }
      if (action === "back") {
        openTab(lastTab || "moments");
        return;
      }
      if (action === "mark-all") {
        void api.markNotifications({ all: true }).then((res) => {
          if (meta) meta.unreadNotifications = res.unread;
          applyViewerChrome();
          ctx.toast("已全部标为已读");
          void loadNotifications(socialCtx, notificationsPage);
        }).catch((err) => ctx.toast(err instanceof Error ? err.message : "操作失败"));
        return;
      }
      if (action === "retry-view") {
        openTab(view.kind === "tab" ? view.tab : "moments");
        return;
      }
    }

    const page = pickPageButton(target);
    if (page) {
      event.preventDefault();
      const next = Math.max(1, Number(page.dataset.page) || 1);
      if (view.kind === "creator") void loadCreator(socialCtx, view.id, next);
      else if (view.kind === "tab" && view.tab === "notifications") void loadNotifications(socialCtx, next);
      else {
        momentsState.page = next;
        void loadMomentsImpl(socialCtx, momentsState);
      }
    }
  };

  const onSubmit = (event: SubmitEvent) => {
    const form = event.target as HTMLFormElement;
    if (form.matches("[data-discover-form]")) {
      event.preventDefault();
      const input = form.querySelector<HTMLInputElement>('input[name="q"]');
      discoverQuery = input?.value.trim() || "";
      void loadDiscoverUsersImpl(socialCtx, discoverQuery);
      return;
    }
    if (handleSocialSubmit(form, socialCtx, momentsState, messagesState)) {
      event.preventDefault();
    }
  };

  const onInput = (event: Event) => {
    const target = event.target as HTMLElement;
    if (target.matches("[data-moment-form] textarea[name='content']")) {
      const counter = win.querySelector<HTMLElement>("[data-moment-counter]");
      if (counter) counter.textContent = `${(target as HTMLTextAreaElement).value.length} / 800`;
    }
  };

  const onKeydown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.key === "Enter" && target.matches("[data-sh-search]")) {
      event.preventDefault();
      runSearch();
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && target.matches("[data-dm-form] textarea")) {
      event.preventDefault();
      target.closest<HTMLFormElement>("form")?.requestSubmit();
    }
  };

  const onChange = (event: Event) => {
    const target = event.target as HTMLSelectElement;
    if (target.matches("[data-creator-sort]")) {
      creatorsSort = target.value;
      void loadCreators(socialCtx);
    }
  };

  root.addEventListener("click", onClick);
  root.addEventListener("submit", onSubmit);
  root.addEventListener("input", onInput);
  root.addEventListener("keydown", onKeydown);
  root.addEventListener("change", onChange);

  const onAuthChange = () => {
    meta = null;
    void ensureMeta().then(() => openTab(view.kind === "tab" ? view.tab : "moments")).catch(() => undefined);
  };
  window.addEventListener("guandao:community-change", onAuthChange);

  const offlineBar = win.querySelector<HTMLElement>("[data-cx-offline]");
  const syncOfflineBar = () => {
    if (offlineBar) offlineBar.hidden = connectivitySnapshot().network !== "offline";
  };
  syncOfflineBar();
  window.addEventListener("guandao:connectivity", syncOfflineBar);

  const unreadTimer = window.setInterval(() => {
    if (disposed || document.visibilityState !== "visible" || !viewer()) return;
    if (connectivitySnapshot().network === "offline") return;
    void api.getMeta().then((fresh) => {
      if (disposed) return;
      meta = fresh;
      applyViewerChrome();
    }).catch(() => undefined);
  }, 60_000);

  void (async () => {
    try {
      await ensureMeta();
      if (!disposed) await loadMomentsImpl(socialCtx, momentsState);
    } catch (error) {
      if (!disposed) showError(error);
    }
  })();

  const dispose = () => {
    disposed = true;
    loadToken++;
    window.clearInterval(unreadTimer);
    root.removeEventListener("click", onClick);
    root.removeEventListener("submit", onSubmit);
    root.removeEventListener("input", onInput);
    root.removeEventListener("keydown", onKeydown);
    root.removeEventListener("change", onChange);
    window.removeEventListener("guandao:community-change", onAuthChange);
    window.removeEventListener("guandao:connectivity", syncOfflineBar);
    if (disposers.get(win) === dispose) disposers.delete(win);
  };
  disposers.set(win, dispose);
  return dispose;
};
