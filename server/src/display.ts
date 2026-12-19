/**
 * What the customer-facing screen shows right now. Each desk (browser) reports the bill it has open;
 * the state is deliberately in memory only - desks repeat it regularly, so it recovers after a restart.
 */
export interface DisplayEntry {
  kind: 'bill' | 'interim' | 'paid';
  sessionId: number;
  bonusRewards: number;
  /** Time the cashier's bill was calculated for, so that both screens show the same amount */
  asOf: Date;
  openedAt: number;
  expiresAt: number;
}

export interface ShowInput {
  kind: 'bill' | 'interim';
  sessionId: number;
  bonusRewards: number;
  asOf: Date;
}

/** A desk that stops reporting (browser closed, PC off) disappears after this time */
export const BILL_TTL_MS = 150_000;
/** How long "Vielen Dank" stays visible after the payment */
export const PAID_MS = 15_000;

export class DisplayState {
  private desks = new Map<string, DisplayEntry>();

  /** Returns true if the customer screen has to refresh */
  show(deskId: string, input: ShowInput, now = Date.now()): boolean {
    this.prune(now);
    const prev = this.desks.get(deskId);
    const same = prev?.sessionId === input.sessionId;
    if (same && prev.kind === 'paid') return false; // late repeat of a bill that has just been paid
    const asOf = new Date(Math.min(input.asOf.getTime(), now));
    this.desks.set(deskId, {
      ...input,
      asOf,
      openedAt: same && prev.kind === input.kind ? prev.openedAt : now,
      expiresAt: now + BILL_TTL_MS,
    });
    return !same || prev.kind !== input.kind || prev.bonusRewards !== input.bonusRewards || prev.asOf.getTime() !== asOf.getTime();
  }

  /** Desk closed the bill. The thank-you screen stays until it expires on its own. */
  clear(deskId: string, now = Date.now()): boolean {
    this.prune(now);
    if (this.desks.get(deskId)?.kind === 'paid') return false;
    return this.desks.delete(deskId);
  }

  /** Session was paid: every desk showing it switches to "Vielen Dank" */
  paid(sessionId: number, now = Date.now()): boolean {
    this.prune(now);
    let changed = false;
    for (const e of this.desks.values()) {
      if (e.sessionId !== sessionId) continue;
      e.kind = 'paid';
      e.openedAt = now;
      e.expiresAt = now + PAID_MS;
      changed = true;
    }
    return changed;
  }

  /** Newest first; with a deskId only that desk (second monitor on the same PC) */
  entries(deskId?: string, now = Date.now()): DisplayEntry[] {
    this.prune(now);
    if (deskId) return [this.desks.get(deskId)].filter((e) => e !== undefined);
    return [...this.desks.values()].sort((a, b) => b.openedAt - a.openedAt);
  }

  private prune(now: number) {
    for (const [k, e] of this.desks) if (e.expiresAt <= now) this.desks.delete(k);
  }
}

export const displayState = new DisplayState();
