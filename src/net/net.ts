import type { PlayerNet } from '../player/player';
import type { SharkEvent, SharkSnap } from '../shared/sharks';
import type { MonsterEvent, MonsterSnap } from '../shared/monsters';

export interface ShipNet { x: number; z: number; h: number; sp: number; sl: number; r: number; st: [number, number, number]; /** Sprung planks, as a bitmask. */ ho?: number }
export interface SailorState { ship: ShipNet; p: PlayerNet }
export interface SailorInfo { id: number; name: string; look: Record<string, number>; state: SailorState | null }

export interface ChatLine { ch: 'global' | 'friends' | 'system'; from?: string; user?: string | null; text: string; at?: number }

type Handlers = {
  welcome(id: number, sea: string, clock: number, dayMs: number, sailors: SailorInfo[]): void;
  join(info: SailorInfo): void;
  leave(id: number): void;
  states(list: [number, SailorState][]): void;
  sharks(list: SharkSnap[]): void;
  sharkEvents(list: SharkEvent[]): void;
  monsters(list: MonsterSnap[]): void;
  monsterEvents(list: MonsterEvent[]): void;
  look(id: number, look: Record<string, number>, name: string): void;
  emote(id: number, e: string): void;
  /** Another crew's gun went off: where, and which way. */
  shot(o: [number, number, number], d: [number, number, number]): void;
  /** A crewmate mended plank `k` aboard our ship. */
  patch(k: number): void;
  status(s: 'connecting' | 'online' | 'offline' | 'full'): void;
  /** A chat line (global, friends, or a note from the server). */
  chat(line: ChatLine): void;
  /** Something changed in your friends list: fetch it again. */
  friends(): void;
  clock(clock: number): void;
};

/** WebSocket link to a sea. Falls back to offline play if the server can't be reached. */
export class SeaLink {
  private ws: WebSocket | null = null;
  id = 0;
  sea = '';
  online = false;
  private pingTimer = 0;
  private retry = 0;
  private closedByUs = false;

  constructor(private h: Handlers) {}

  /** The account session token, sent with hello so the server knows who you are. */
  token: () => string | null = () => null;

  connect(name: string, look: Record<string, number>, sea: string) {
    this.closedByUs = false;
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    this.h.status('connecting');
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { this.h.status('offline'); return; }
    this.ws = ws;
    const timeout = window.setTimeout(() => { if (!this.online) { ws.close(); } }, 5000);
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'hello', name, look, sea, token: this.token() ?? undefined }));
    };
    ws.onmessage = (ev) => {
      let m: any;
      try { m = JSON.parse(ev.data); } catch { return; }
      switch (m.t) {
        case 'welcome':
          window.clearTimeout(timeout);
          this.online = true;
          this.retry = 0;
          this.id = m.id;
          this.sea = m.sea;
          this.h.status('online');
          this.h.welcome(m.id, m.sea, m.clock, m.dayMs, m.sailors);
          for (const line of m.chat ?? []) this.h.chat(line);
          window.clearInterval(this.pingTimer);
          this.pingTimer = window.setInterval(() => this.send({ t: 'ping', c: performance.now() }), 10000);
          break;
        case 'join': this.h.join({ id: m.id, name: m.name, look: m.look, state: null }); break;
        case 'leave': this.h.leave(m.id); break;
        case 'states': this.h.states(m.list); break;
        case 'sharks': this.h.sharks(m.list); break;
        case 'sharkEv': this.h.sharkEvents(m.list); break;
        case 'mons': this.h.monsters(m.list); break;
        case 'monEv': this.h.monsterEvents(m.list); break;
        case 'look': this.h.look(m.id, m.look, m.name); break;
        case 'emote': this.h.emote(m.id, m.e); break;
        case 'shot': this.h.shot(m.o, m.d); break;
        case 'patch': this.h.patch(m.k); break;
        case 'pong': this.h.clock(m.clock + (performance.now() - m.c) / 2); break;
        case 'full': this.h.status('full'); break;
        case 'chat': this.h.chat(m); break;
        case 'friends': this.h.friends(); break;
      }
    };
    ws.onclose = () => {
      window.clearTimeout(timeout);
      window.clearInterval(this.pingTimer);
      const was = this.online;
      this.online = false;
      this.h.status('offline');
      if (this.closedByUs) return;
      // Try again a few times, with backoff.
      if (this.retry < 5) {
        this.retry++;
        window.setTimeout(() => this.connect(name, look, sea), (was ? 1000 : 3000) * this.retry);
      }
    };
  }

  send(msg: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.closedByUs = true;
    this.ws?.close();
  }
}
