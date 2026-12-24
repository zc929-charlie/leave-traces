/**
 * local-notify.ts — 免费本地通知（应用内 / 浏览器通知）
 *
 * 完全不依赖外部服务和 API：
 * - 注册 public/sw.js，用浏览器 Notification API 发本地通知；
 * - 页面打开时可按「每日提醒时间」触发当天回忆提醒；
 * - 用户点「发送测试通知」可当场验证整条链路。
 *
 * 边界（如实标注，不冒充）：这是「本地通知」，不是跨设备后台 Web Push。
 * 真正的 Web Push 需要服务端保存 VAPID 私钥与订阅、并有常驻调度器；
 * 纯静态页面 + 免费 Worker 代理无法提供，故按要求跳过，不伪造成功。
 */

const REMINDER_TIME_KEY = 'liuji-reminder-time';
const LAST_FIRED_KEY = 'liuji-reminder-last-fired';

export type NotifyPermission = 'default' | 'granted' | 'denied' | 'unsupported';

export function notificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
}

export function getPermission(): NotifyPermission {
  if (!notificationSupported()) return 'unsupported';
  return Notification.permission as NotifyPermission;
}

/** 注册 Service Worker（幂等） */
export async function registerServiceWorker(): Promise<boolean> {
  if (!notificationSupported()) return false;
  try {
    await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
    return true;
  } catch {
    return false;
  }
}

/** 请求通知权限 */
export async function requestPermission(): Promise<NotifyPermission> {
  if (!notificationSupported()) return 'unsupported';
  try {
    return (await Notification.requestPermission()) as NotifyPermission;
  } catch {
    return 'denied';
  }
}

/** 发一条本地通知（走 Service Worker，页面在后台也能显示） */
export async function showLocalNotification(title: string, body: string, tag = 'liuji-notice'): Promise<boolean> {
  if (getPermission() !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification(title, {
      body,
      icon: `${import.meta.env.BASE_URL}favicon.svg`,
      badge: `${import.meta.env.BASE_URL}favicon.svg`,
      tag,
    });
    return true;
  } catch {
    // 兜底：直接 new Notification
    try {
      new Notification(title, { body, tag });
      return true;
    } catch {
      return false;
    }
  }
}

export function saveReminderTime(time: string): void {
  localStorage.setItem(REMINDER_TIME_KEY, time);
}

export function getReminderTime(): string {
  return localStorage.getItem(REMINDER_TIME_KEY) || '20:00';
}

/**
 * 页面打开时检查：若到了当天提醒时间且今天没发过，则发一条「那年今日」提醒。
 * 由调用方在 App 里定时（如每分钟）触发。
 */
export async function maybeFireDailyReminder(hasMemories: boolean): Promise<boolean> {
  if (!hasMemories || getPermission() !== 'granted') return false;
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const target = getReminderTime();
  const today = now.toISOString().slice(0, 10);
  const last = localStorage.getItem(LAST_FIRED_KEY) || '';
  // 允许提醒时间后 10 分钟内触发，且每天只发一次
  if (hhmm >= target && hhmm <= addMinutes(target, 10) && last !== today) {
    const fired = await showLocalNotification(
      '留迹 · 那年今日',
      '有一条旧时光在等你回看，打开留迹看看吧。',
      'liuji-daily-reminder',
    );
    if (fired) localStorage.setItem(LAST_FIRED_KEY, today);
    return fired;
  }
  return false;
}

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m + minutes, 0, 0);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
