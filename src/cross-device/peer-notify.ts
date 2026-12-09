/**
 * 桌面记水后通知手机刷新小组件。
 *
 * 手机端 WebView 没运行时，Firestore 的实时监听是断的，桌面这一杯要等用户
 * 打开手机 App 才会出现在手机桌面小组件上。这里让 Worker 给同房间的手机发
 * 一条静默数据消息，原生侧收到后把「桌面这一段的增量」记进小组件缓存并重绘，
 * 无需用户打开 App。
 *
 * 为什么推「本机今日总量」而不是增量：
 * - 桌面端还有一条 Rust 原生逐杯直传（主窗口隐藏时也生效），它同样会触发
 *   通知。两条链路各算各的增量就会重复累加。
 * - 总量交给 Worker，用「房间 + 日期 + 设备」的基线自己相减：同一次水位重复
 *   上报只会推一次，两条链路谁先到都不影响结果。
 *
 * 失败一律静默：这一条只影响小组件的即时性，不影响饮水记录本身。
 */
import { readRelayKey } from "./relay-key";

const ENDPOINT = "https://shui-reminder-push.zsq276987359.workers.dev/notify";

interface NotifyInput {
  roomId: string;
  deviceId: string;
  dateKey: string;
  /** 桌面本机今天的水量总账。 */
  total: number;
}

/** 串行化发送：连点快捷杯量时保持上报顺序，避免总量乱序到达。 */
let queue: Promise<void> = Promise.resolve();

export async function notifyPeerToday(input: NotifyInput): Promise<void> {
  const { roomId, deviceId, dateKey } = input;
  const total = Math.max(0, Math.round(input.total));
  if (!roomId || !deviceId || !/^\d{8}$/.test(dateKey) || total <= 0) return;

  queue = queue.catch(() => undefined).then(async () => {
    const relayKey = await readRelayKey(roomId);
    if (!relayKey) return;
    try {
      await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ roomId, deviceId, relayKey, dateKey, total }),
      });
    } catch {
      // 离线 / 被拦截：手机下次打开 App 仍会从 Firestore 拉到正确水量。
    }
  });
  return queue;
}
