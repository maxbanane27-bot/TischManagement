import type { SessionDetail } from './types';

/** Mirrors the bill to the customer display (second monitor, /kundenanzeige) on the same PC */
export type DisplayMessage =
  | { type: 'bill'; title: string; detail: SessionDetail; interim: boolean }
  | { type: 'paid'; title: string; totalCents: number; method: string; pointsEarned: number; balance: number | null }
  | { type: 'idle' };

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tm-kundenanzeige') : null;

export function showOnCustomerDisplay(msg: DisplayMessage) {
  channel?.postMessage(msg);
}

export function onCustomerDisplay(fn: (msg: DisplayMessage) => void): () => void {
  if (!channel) return () => undefined;
  const h = (e: MessageEvent) => fn(e.data as DisplayMessage);
  channel.addEventListener('message', h);
  return () => channel.removeEventListener('message', h);
}

export function openCustomerDisplay() {
  window.open('/kundenanzeige', 'tm-kundenanzeige', 'popup=yes,width=1024,height=768');
}
