import { useEffect } from 'react';
import { api } from './api';
import type { SessionDetail } from './types';

/**
 * Tells the server which bill this desk has open, so that the customer screen can show it: the login
 * "FrontBildschirm" on any device, or the /kundenanzeige window on a second monitor of this PC.
 */
const DESK_KEY = 'tm-desk-id';
const REPEAT_MS = 20_000; // the server forgets a desk after 150 s without a repeat

/** Random id of this browser. crypto.randomUUID() is not available on plain http in the local network. */
export function deskId(): string {
  let id = localStorage.getItem(DESK_KEY);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DESK_KEY, id);
  }
  return id;
}

// One request after the other: a late "show" must not overtake the "clear" of a closed bill.
// Errors are ignored, the customer screen must never disturb the payment.
let queue: Promise<unknown> = Promise.resolve();
function send(body: Record<string, unknown>) {
  queue = queue.then(() => api.post('/api/display', { deskId: deskId(), ...body })).catch(() => undefined);
}

/** Shows the bill on the customer screen while the calling component is open */
export function useCustomerDisplay(detail: SessionDetail | undefined, kind: 'bill' | 'interim', bonusRewards = 0) {
  const sessionId = detail?.session.status === 'running' ? detail.session.id : undefined;
  const asOf = detail?.serverTime;
  useEffect(() => {
    if (!sessionId) return;
    const report = () => send({ action: 'show', kind, sessionId, bonusRewards, asOf });
    report();
    const t = setInterval(report, REPEAT_MS);
    return () => clearInterval(t);
  }, [sessionId, kind, bonusRewards, asOf]);
  useEffect(() => () => send({ action: 'clear' }), []);
}

export function openCustomerDisplay() {
  window.open('/kundenanzeige', 'tm-kundenanzeige', 'popup=yes,width=1024,height=768');
}
