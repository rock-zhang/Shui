/**
 * 免费版跨端会话：配对、presence、今日进度。
 *
 * 与 Pro 的边界：
 * - 这里只写 rooms/{roomId}/drink/{今天的 key}，不碰历史日期；
 * - 只读对端 presence，不做主设备裁决与提醒接管；
 * - 不同步配置、不做历史合并预览。
 *
 * Firebase SDK 只在真正需要网络时由 index.ts 动态加载。
 */
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentSnapshot,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import {
  cloudAuth,
  cloudFirestore,
  ensureCloudUid,
} from "@/lib/firebase/identity";
import { isCrossDeviceConfigured } from "./firebase-config";
import { readPersistedRoom, writePersistedRoom } from "./pairing";
import {
  getCrossDeviceState,
  resetCrossDeviceState,
  setCrossDeviceState,
} from "./state";
import { readLocalToday } from "./store";
import { combineToday } from "./aggregate";
import { clearTodayCache, writeTodayCache } from "./cache";
import {
  CROSS_DEVICE_STALE_MS,
  type CrossDeviceDevice,
  type CrossDeviceEntry,
  type CrossDeviceRemoteDay,
  type CrossDeviceRole,
  type CrossDeviceRoom,
  type CrossDeviceSlots,
} from "./types";
import {
  dateKeyInZone,
  detectPlatformLabel,
  isInviteCodeValid,
  localDateKey,
  newInviteCode,
  newRoomId,
  normalizeInviteCode,
  roomTimezone,
  toMillis,
} from "./time";

interface PresenceSnapshot {
  role: CrossDeviceRole | null;
  platform: string;
  lastSeen: number;
}

function errorCode(error: unknown): string {
  const code =
    error && typeof error === "object"
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  if (
    code === "unavailable" ||
    code === "deadline-exceeded" ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  ) {
    return "NETWORK";
  }
  if (code.startsWith("auth/")) return "AUTH";
  if (code === "permission-denied") return "PERMISSION";
  return "GENERIC";
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Android 桌面小组件读的是原生文件，缓存变化后叫醒原生化重画。 */
function refreshNativeWidget(): void {
  if (typeof navigator === "undefined" || !/Android/i.test(navigator.userAgent)) {
    return;
  }
  void invoke("refresh_widget").catch(() => {
    // 桌面端没有这个命令；刷新失败也不影响同步本身。
  });
}

class CrossDeviceSession {
  private db: Firestore | null = null;
  private initPromise: Promise<void> | null = null;
  private uid = "";
  private role: CrossDeviceRole = "desktop";
  private room: CrossDeviceRoom | null = null;
  private remoteDay: CrossDeviceRemoteDay | null = null;
  private presence = new Map<string, PresenceSnapshot>();
  private unsubs: Unsubscribe[] = [];
  private unsubToday: Unsubscribe | null = null;
  private todayKeyValue = "";
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private uploadTimer: ReturnType<typeof setTimeout> | null = null;
  private uploading = false;
  private eventsBound = false;
  /** restore 进行中标记：App 启动与卡片挂载会几乎同时触发恢复。 */
  private restoring = false;

  nowMs(): number {
    return Date.now();
  }

  private async init(): Promise<void> {
    if (!isCrossDeviceConfigured()) throw new Error("NOT_CONFIGURED");
    if (this.db && this.uid) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        // 与权益层、Pro 同步共用同一个 Firebase app，避免生成第二个匿名 uid。
        await ensureCloudUid();
        const auth = cloudAuth();
        const db = cloudFirestore();
        if (!auth?.currentUser || !db) throw new Error("NOT_CONFIGURED");
        this.uid = auth.currentUser.uid;
        this.db = db;
      })().finally(() => {
        this.initPromise = null;
      });
    }
    await this.initPromise;
  }

  async restore(role: CrossDeviceRole): Promise<void> {
    this.role = role;
    // 已挂着的房间不必重复恢复；监听被清空时仍允许重试接回。
    if (this.restoring || (this.room && this.unsubs.length)) return;
    this.restoring = true;
    try {
      const stored = await readPersistedRoom();
      if (!stored) return;
      setCrossDeviceState({ status: "offline", room: stored });
      try {
        await this.init();
      } catch (error) {
        setCrossDeviceState({ status: "offline", error: errorCode(error) });
        return;
      }

      const roomRef = doc(this.db!, "rooms", stored.roomId);
      let snapshot: DocumentSnapshot | null = null;
      try {
        snapshot = await getDocFromServer(roomRef);
      } catch (error) {
        if (errorCode(error) === "PERMISSION") {
          await this.forget();
          return;
        }
        // 离线冷启动：先用本地快照挂起监听，联网后 onSnapshot 会校正。
        await this.attach(stored);
        return;
      }

      if (!snapshot.exists()) {
        await this.forget();
        return;
      }
      const room = this.asRoom(stored.roomId, snapshot.data());
      if (!room || !room.members.includes(this.uid)) {
        await this.forget();
        return;
      }
      await this.attach(room);
    } finally {
      this.restoring = false;
    }
  }

  async create(role: CrossDeviceRole): Promise<void> {
    // 角色决定本机占哪个席位。这里必须由调用方传入：首次配对不会走 restore，
    // 否则手机也会带着默认的 desktop 角色去抢已在使用的席位，被规则直接拒绝。
    this.role = role;
    await this.init();
    const db = this.db!;
    const roomId = newRoomId();
    const inviteCode = newInviteCode();
    const timezone = roomTimezone();
    const slots: CrossDeviceSlots = {
      desktop: this.role === "desktop" ? this.uid : "",
      mobile: this.role === "mobile" ? this.uid : "",
    };
    await setDoc(doc(db, "rooms", roomId), {
      roomId,
      inviteCode,
      members: [this.uid],
      primaryUid: this.uid,
      primaryEpoch: 1,
      timezone,
      marketingOptIn: false,
      slots,
      version: 1,
      // 免费房间显式标记，规则据此放行今日同步、拒绝 Pro 专属字段。
      tier: "free",
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, "invites", inviteCode), {
      roomId,
      ownerUid: this.uid,
      createdAt: serverTimestamp(),
    });
    await this.attach({
      roomId,
      inviteCode,
      members: [this.uid],
      timezone,
      slots,
      tier: "free",
    });
  }

  async join(rawCode: string, role: CrossDeviceRole): Promise<void> {
    // 同 create：加入方也要先声明自己是桌面还是手机，才能占到空的那个席位。
    this.role = role;
    const inviteCode = normalizeInviteCode(rawCode);
    if (!isInviteCodeValid(inviteCode)) throw new Error("INVALID_CODE");
    await this.init();
    const db = this.db!;
    const inviteRef = doc(db, "invites", inviteCode);
    const invite = await getDocFromServer(inviteRef);
    if (!invite.exists()) throw new Error("INVALID_CODE");
    const roomId = String(invite.data()?.roomId ?? "");
    if (!roomId) throw new Error("INVALID_CODE");

    const roomRef = doc(db, "rooms", roomId);
    const patch: Record<string, unknown> = {
      members: arrayUnion(this.uid),
      joinCode: inviteCode,
    };
    patch[`slots.${this.role}`] = this.uid;

    // 房间读权限只给成员，加入前不能先读房间。先按配对码加入，
    // 再由规则判断「房间已满 / 设备位被占 / 配对码已失效」。
    try {
      await updateDoc(roomRef, patch);
    } catch (error) {
      const code =
        error && typeof error === "object"
          ? String((error as { code?: unknown }).code ?? "")
          : "";
      if (code === "not-found") throw new Error("INVALID_CODE");
      if (code === "permission-denied") {
        // 已经是成员时（重复输入同一配对码）直接恢复，不再报「房间已满」。
        const roomSnap = await getDocFromServer(roomRef).catch(() => null);
        if (roomSnap && roomSnap.exists()) {
          const existing = this.asRoom(roomId, roomSnap.data());
          if (existing?.members.includes(this.uid)) {
            await this.attach(existing);
            return;
          }
        }
        const still = await getDocFromServer(inviteRef).catch(() => null);
        throw new Error(still?.exists() ? "ROOM_FULL" : "INVALID_CODE");
      }
      throw error;
    }
    try {
      await updateDoc(roomRef, { joinCode: "" });
    } catch {
      // joinCode 只是过渡字段，清理失败不影响已经完成的加入。
    }

    const after = await getDocFromServer(roomRef);
    if (!after.exists()) throw new Error("INVALID_CODE");
    const room = this.asRoom(roomId, after.data());
    if (!room) throw new Error("INVALID_CODE");
    await this.attach(room);
  }

  /** 移除对端设备，用于换机 / 重装后释放被占用的设备位。 */
  async removeDevice(targetUid: string): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid || targetUid === this.uid) return;
    const patch: Record<string, unknown> = {
      members: arrayRemove(targetUid),
    };
    if (room.slots.desktop === targetUid) patch["slots.desktop"] = "";
    if (room.slots.mobile === targetUid) patch["slots.mobile"] = "";
    await updateDoc(doc(this.db, "rooms", room.roomId), patch);
  }

  async refreshInviteCode(): Promise<string> {    const room = this.room;
    if (!room || !this.db) return "";
    const nextCode = newInviteCode();
    const roomRef = doc(this.db, "rooms", room.roomId);
    await setDoc(doc(this.db, "invites", nextCode), {
      roomId: room.roomId,
      ownerUid: this.uid,
      createdAt: serverTimestamp(),
    });
    await updateDoc(roomRef, { inviteCode: nextCode });
    try {
      await deleteDoc(doc(this.db, "invites", room.inviteCode));
    } catch {
      // 旧配对码清理失败时，指向同一房间也仍然可用。
    }
    const next = { ...room, inviteCode: nextCode };
    this.room = next;
    await writePersistedRoom(next);
    setCrossDeviceState({ room: next });
    return nextCode;
  }

  async unbind(keepCloudData: boolean): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid) {
      await this.forget();
      return;
    }
    const db = this.db;
    const lastMember = room.members.length <= 1;
    // 先停掉监听，避免删除过程中房间快照返回 permission-denied 把状态改成「被移除」。
    this.stop();
    try {
      await deleteDoc(doc(db, "rooms", room.roomId, "presence", this.uid));
    } catch {
      // presence 可能已经不存在。
    }
    if (lastMember) {
      if (!keepCloudData) {
        try {
          await deleteDoc(doc(db, "invites", room.inviteCode));
        } catch {
          // invite 可能已被清理。
        }
      }
      try {
        await deleteDoc(doc(db, "rooms", room.roomId));
      } catch {
        // 已被其他端删除。
      }
    } else {
      try {
        await updateDoc(doc(db, "rooms", room.roomId), {
          members: arrayRemove(this.uid),
          [`slots.${this.role}`]: "",
        });
      } catch {
        // 已被移除时保持幂等。
      }
    }
    await this.forget();
  }

  async forget(): Promise<void> {
    this.stop();
    this.room = null;
    this.remoteDay = null;
    this.presence.clear();
    this.uid = "";
    await writePersistedRoom(null);
    resetCrossDeviceState();
  }

  /**
   * Pro 层接管房间时让位：停掉本会话的监听、心跳与状态，
   * 但保留落盘房间——同一个房间由 Pro 层继续用，不需要重新配对。
   * 与 forget() 的区别：forget 是「解除绑定」（连落盘一起清）。
   */
  standDown(): void {
    this.stop();
    this.room = null;
    this.remoteDay = null;
    this.presence.clear();
    resetCrossDeviceState();
  }

  private async attach(room: CrossDeviceRoom): Promise<void> {
    // 换房间（重新配对 / 冷启动恢复）必须先停掉旧房间的监听：
    // 否则 presence / drink 还挂在旧房间上，新房间既收不到对端数据，
    // 旧房间被删除时还会把当前状态重置成「未配对」。
    if (this.room?.roomId !== room.roomId) this.stop();
    this.room = room;
    await writePersistedRoom(room);
    setCrossDeviceState({
      room,
      status: room.members.length >= 2 ? "connected" : "waiting",
      devices: this.buildDevices(),
      error: null,
    });
    // 桌面设置页和托盘都会尝试恢复同一个房间，避免重复注册监听。
    if (this.unsubs.length) return;
    this.listenRoom();
    this.listenPresence();
    this.listenToday();
    await this.writePresence();
    this.startTimers();
    void this.uploadToday();
  }

  private listenRoom(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubs.push(
      onSnapshot(
        doc(this.db, "rooms", room.roomId),
        (snapshot) => {
          if (!snapshot.exists()) {
            void this.forget().then(() => {
              setCrossDeviceState({ error: "REMOVED" });
            });
            return;
          }
          const next = this.asRoom(room.roomId, snapshot.data());
          if (!next) return;
          if (!next.members.includes(this.uid)) {
            void this.forget().then(() => {
              setCrossDeviceState({ error: "REMOVED" });
            });
            return;
          }
          this.room = next;
          void writePersistedRoom(next);
          setCrossDeviceState({
            room: next,
            status: next.members.length >= 2 ? "connected" : "waiting",
            devices: this.buildDevices(),
          });
        },
        (error) => this.handleListenerError(error)
      )
    );
  }

  private listenPresence(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubs.push(
      onSnapshot(
        collection(this.db, "rooms", room.roomId, "presence"),
        (snapshot) => {
          this.presence.clear();
          snapshot.forEach((item) => {
            const data = item.data();
            this.presence.set(item.id, {
              role:
                data.role === "desktop" || data.role === "mobile"
                  ? data.role
                  : null,
              platform: typeof data.platform === "string" ? data.platform : "",
              lastSeen: toMillis(data.lastSeen),
            });
          });
          setCrossDeviceState({
            devices: this.buildDevices(),
          });
        },
        (error) => this.handleListenerError(error)
      )
    );
  }

  private listenToday(): void {
    const room = this.room;
    if (!room || !this.db) return;
    this.unsubToday?.();
    const key = this.todayKey(room);
    if (!key) return;
    this.todayKeyValue = key;
    this.unsubToday = onSnapshot(
      doc(this.db, "rooms", room.roomId, "drink", key),
      (snapshot) => {
        this.remoteDay = this.asRemoteDay(key, snapshot.data());
        void this.recompute();
      },
      (error) => this.handleListenerError(error)
    );
  }

  private startTimers(): void {
    this.clearTimers();
    this.heartbeatTimer = setInterval(() => {
      void this.writePresence();
    }, 15 * 60 * 1000);
    this.tickTimer = setInterval(() => {
      const room = this.room;
      if (!room) return;
      const key = this.todayKey(room);
      if (key && key !== this.todayKeyValue) {
        this.listenToday();
        void this.uploadToday();
      }
    }, 45 * 1000);
    this.bindEvents();
  }

  private bindEvents(): void {
    if (this.eventsBound) return;
    this.eventsBound = true;
    // payload 是 plugin-store 发来的对象（{ path, key }），path 为解析后的
    // 绝对路径；早期按字符串比较永远匹配不上，记水后不会触发上传。
    void listen<{ path?: unknown; key?: unknown }>("store://change", (event) => {
      const path = typeof event.payload?.path === "string" ? event.payload.path : "";
      if (path.endsWith("drink_history_store.json")) {
        // 本地记水 / 撤销先就地重算：今日合计立刻变，上传云端仍走防抖，
        // 连点不会把写云端刷成风暴。
        console.info("[cd] 记水事件(store)");
        void this.recompute();
        this.scheduleUpload();
      }
    });
    void listen("shui:drink-recorded", () => {
      console.info("[cd] 记水事件(event)");
      void this.recompute();
      this.scheduleUpload();
    });
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        void this.writePresence();
        void this.uploadToday();
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.room) {
          void this.writePresence();
          void this.uploadToday();
        }
      });
    }
  }

  private scheduleUpload(): void {
    if (this.uploadTimer) clearTimeout(this.uploadTimer);
    console.info("[cd] 安排上传(防抖 600ms)");
    this.uploadTimer = setTimeout(() => {
      this.uploadTimer = null;
      void this.uploadToday();
    }, 600);
  }

  private async writePresence(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid) return;
    try {
      await setDoc(
        doc(this.db, "rooms", room.roomId, "presence", this.uid),
        {
          role: this.role,
          platform: detectPlatformLabel(),
          available: true,
          reason: "active",
          lastSeen: serverTimestamp(),
          writerUid: this.uid,
        }
      );
    } catch (error) {
      this.handleListenerError(error);
    }
  }

  private async uploadToday(): Promise<void> {
    const room = this.room;
    if (!room || !this.db || !this.uid || this.uploading) {
      console.warn("[cd] 上传跳过(前置条件)", {
        room: !!room,
        db: !!this.db,
        uid: !!this.uid,
        uploading: this.uploading,
      });
      return;
    }
    const key = this.todayKey(room);
    if (!key) {
      console.warn("[cd] 上传跳过(无今日 key)", { roomId: room.roomId });
      return;
    }
    const startedAt = Date.now();
    this.uploading = true;
    try {
      const local = await readLocalToday(key, room.timezone);
      // 只剩撤销墓碑时也必须上传：否则「删掉最后一笔」永远同步不到对端。
      if (
        !local.entries.length &&
        !local.goal &&
        !local.revokedRequestIds.length
      ) {
        console.warn("[cd] 上传跳过(本机今天无数据)", { key });
        setCrossDeviceState({ syncing: false });
        return;
      }
      const ref = doc(this.db, "rooms", room.roomId, "drink", key);
      const existingSnap = await getDocFromServer(ref).catch(() => null);
      const existing =
        existingSnap && existingSnap.exists()
          ? this.asRemoteDay(key, existingSnap.data())
          : null;
      const merged = new Map<string, CrossDeviceEntry>();
      const revoked = new Set([
        ...(existing?.revokedRequestIds ?? []),
        ...local.revokedRequestIds,
      ]);
      for (const entry of existing?.entries ?? []) {
        if (!revoked.has(entry.requestId)) merged.set(entry.requestId, entry);
      }
      for (const entry of local.entries) {
        if (!revoked.has(entry.requestId)) merged.set(entry.requestId, entry);
      }
      setCrossDeviceState({ syncing: true });
      await setDoc(ref, {
        entries: [...merged.values()],
        revokedRequestIds: [...revoked],
        goal: local.goal || existing?.goal || 0,
        legacyTotal: local.legacyTotal || existing?.legacyTotal || 0,
        updatedAt: serverTimestamp(),
        writerUid: this.uid,
      });
      setCrossDeviceState({
        syncing: false,
        lastSyncedAt: Date.now(),
        error: null,
      });
      console.info("[cd] 上传完成", {
        roomId: room.roomId,
        key,
        entries: merged.size,
        elapsed: Date.now() - startedAt,
      });
      await this.recompute();
    } catch (error) {
      console.warn("[cd] 上传失败", {
        code: errorCode(error),
        error: String(error),
      });
      setCrossDeviceState({ syncing: false, error: errorCode(error) });
    } finally {
      this.uploading = false;
    }
  }

  private async recompute(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const key = this.todayKey(room);
    if (!key) return;
    const local = await readLocalToday(key, room.timezone);
    const remote = this.remoteDay?.dateKey === key ? this.remoteDay : null;
    const combined = combineToday(
      local.entries,
      local.goal,
      local.revokedRequestIds,
      remote
    );
    setCrossDeviceState({
      today: {
        dateKey: key,
        total: combined.total,
        goal: combined.goal,
        localAmount: combined.localAmount,
        remoteAmount: combined.remoteAmount,
        entries: combined.remoteEntries,
      },
    });
    // 桌面小窗、菜单栏进度环在独立 WebView 里没有会话，用落盘缓存共享对端水量。
    void writeTodayCache(key, combined.remoteAmount).then((changed) => {
      if (changed) refreshNativeWidget();
    });
  }

  private buildDevices(): CrossDeviceDevice[] {
    const room = this.room;
    if (!room) return [];
    const slotRole = (uid: string): CrossDeviceRole | null => {
      if (room.slots.desktop === uid) return "desktop";
      if (room.slots.mobile === uid) return "mobile";
      return null;
    };
    return room.members
      .map((uid) => {
        const snapshot = this.presence.get(uid);
        const lastSeen = snapshot?.lastSeen ?? 0;
        const isSelf = uid === this.uid;
        return {
          uid,
          role: snapshot?.role ?? slotRole(uid),
          platform: snapshot?.platform ?? "",
          isSelf,
          online:
            isSelf ||
            (lastSeen > 0 && Date.now() - lastSeen <= CROSS_DEVICE_STALE_MS),
          lastSeen,
        };
      })
      .sort(
        (left, right) =>
          Number(right.isSelf) - Number(left.isSelf) ||
          left.uid.localeCompare(right.uid)
      );
  }

  private todayKey(room: CrossDeviceRoom): string {
    return (
      dateKeyInZone(Date.now(), room.timezone) ??
      localDateKey(Date.now()) ??
      ""
    );
  }

  private asRoom(
    roomId: string,
    data: Record<string, unknown> | undefined
  ): CrossDeviceRoom | null {
    if (!data) return null;
    const members = asStringArray(data.members);
    if (!members.length) return null;
    const rawSlots =
      data.slots && typeof data.slots === "object"
        ? (data.slots as Record<string, unknown>)
        : null;
    if (!rawSlots) return null;
    return {
      roomId,
      inviteCode: typeof data.inviteCode === "string" ? data.inviteCode : "",
      members,
      timezone:
        typeof data.timezone === "string" && data.timezone
          ? data.timezone
          : roomTimezone(),
      slots: {
        desktop: typeof rawSlots.desktop === "string" ? rawSlots.desktop : "",
        mobile: typeof rawSlots.mobile === "string" ? rawSlots.mobile : "",
      },
      tier: data.tier === "pro" ? "pro" : "free",
    };
  }

  private asRemoteDay(
    dateKey: string,
    data: Record<string, unknown> | undefined
  ): CrossDeviceRemoteDay {
    if (!data) {
      return {
        dateKey,
        entries: [],
        revokedRequestIds: [],
        goal: 0,
        legacyTotal: 0,
      };
    }
    const entries = Array.isArray(data.entries)
      ? data.entries.flatMap((raw): CrossDeviceEntry[] => {
          if (!raw || typeof raw !== "object") return [];
          const item = raw as Record<string, unknown>;
          const amount = Number(item.amount);
          if (!Number.isFinite(amount) || amount <= 0) return [];
          if (typeof item.timestamp !== "string") return [];
          const requestId =
            typeof item.requestId === "string" ? item.requestId : "";
          if (!requestId) return [];
          return [
            {
              amount,
              timestamp: item.timestamp,
              requestId,
              type: typeof item.type === "string" ? item.type : "water",
              tzOffset:
                typeof item.tzOffset === "number" ? item.tzOffset : null,
            },
          ];
        })
      : [];
    return {
      dateKey,
      entries,
      revokedRequestIds: asStringArray(data.revokedRequestIds),
      goal: Number.isFinite(Number(data.goal)) ? Number(data.goal) : 0,
      legacyTotal: Number.isFinite(Number(data.legacyTotal))
        ? Number(data.legacyTotal)
        : 0,
    };
  }

  private handleListenerError(error: unknown): void {
    const code =
      error && typeof error === "object"
        ? String((error as { code?: unknown }).code ?? "")
        : "";
    console.warn("[cd] 同步监听错误", { code, error: String(error) });
    if (code === "permission-denied") {
      void this.forget().then(() => {
        setCrossDeviceState({ error: "REMOVED" });
      });
      return;
    }
    setCrossDeviceState({
      status: this.room ? "offline" : "disabled",
      error: errorCode(error),
    });
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.uploadTimer) clearTimeout(this.uploadTimer);
    this.heartbeatTimer = null;
    this.tickTimer = null;
    this.uploadTimer = null;
  }

  private stop(): void {
    for (const unsubscribe of this.unsubs) {
      try {
        unsubscribe();
      } catch {
        // 忽略重复注销。
      }
    }
    this.unsubs = [];
    this.unsubToday?.();
    this.unsubToday = null;
    this.clearTimers();
    // 解绑 / 换房间 / 交给 Pro 层时同步清掉小窗缓存，避免继续累加旧房间的水量。
    void clearTodayCache();
  }
}

export const crossDeviceSession = new CrossDeviceSession();

/** 供调试与测试读取当前快照。 */
export function currentCrossDeviceState() {
  return getCrossDeviceState();
}
