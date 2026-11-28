import { api } from './api.js';

const FLAG = 'push.on'; // this device receives reminders by push, so the in-page runner stays quiet

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const pushActiveHere = () => { try { return localStorage.getItem(FLAG) === '1'; } catch { return false; } };
const setFlag = on => { try { on ? localStorage.setItem(FLAG, '1') : localStorage.removeItem(FLAG); } catch {} };

function keyToBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) throw new Error('The app needs to be loaded from your server (not the dev server) to use push.');
  return reg;
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  setFlag(!!sub);
  return sub || null;
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser doesn\'t support push notifications.');
  if (isIOS() && !isStandalone()) throw new Error('On iPhone and iPad, first add the app to your Home Screen, then enable notifications from there.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser or phone settings.');
  const { publicKey } = await api.get('/api/push');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
  const label = `${isIOS() ? 'iOS' : /Android/.test(navigator.userAgent) ? 'Android' : 'Desktop'} · ${new Date().toLocaleDateString()}`;
  const r = await api.post('/api/push/subscribe', { subscription: sub.toJSON(), label });
  setFlag(true);
  return r;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (sub) {
    await api.post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  setFlag(false);
}
