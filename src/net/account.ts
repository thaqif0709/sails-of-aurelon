import type { SaveData } from '../game/save';

/**
 * Accounts: sign up or log in with a username and password; the server keeps your save.
 * The session token lives in localStorage. Saves are sent a few seconds after changes.
 */

const TOKEN_KEY = 'soa.token';

export interface Friend { username: string; status: 'friends' | 'incoming' | 'outgoing'; online: boolean; sea: string | null }

export interface AccountState { username: string | null; syncing: 'idle' | 'saving' | 'saved' | 'error' | 'offline' }

export class Account {
  username: string | null = null;
  status: AccountState['syncing'] = 'idle';
  private token: string | null = localStorage.getItem(TOKEN_KEY);
  private timer = 0;
  private pending: SaveData | null = null;
  onChange: () => void = () => {};

  get signedIn() { return !!this.token && !!this.username; }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: method === 'PUT',
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      const msg = (data as { error?: string } | null)?.error || `The harbour master is away (${res.status}).`;
      if (res.status === 401) this.forget();
      throw new Error(msg);
    }
    return data as T;
  }

  /** The session token, for the sea server to know who you are. */
  get sessionToken() { return this.signedIn ? this.token : null; }

  async friends(): Promise<Friend[]> {
    return (await this.call<{ friends: Friend[] }>('GET', '/api/friends')).friends;
  }
  async friendAction(action: 'add' | 'accept' | 'remove', username: string): Promise<Friend[]> {
    return (await this.call<{ friends: Friend[] }>('POST', `/api/friends/${action}`, { username })).friends;
  }

  /** Resume a stored session. Returns the server save, or null if there isn't one. */
  async resume(): Promise<SaveData | null | undefined> {
    if (!this.token) return undefined;
    try {
      const r = await this.call<{ username: string; save: SaveData | null }>('GET', '/api/me');
      this.username = r.username;
      this.onChange();
      return r.save;
    } catch {
      this.onChange();
      return undefined;
    }
  }

  async login(username: string, password: string, create: boolean): Promise<SaveData | null> {
    const r = await this.call<{ token: string; username: string; save: SaveData | null }>('POST', create ? '/api/register' : '/api/login', { username, password });
    this.token = r.token;
    this.username = r.username;
    localStorage.setItem(TOKEN_KEY, r.token);
    this.status = 'idle';
    this.onChange();
    return r.save;
  }

  async logout() {
    window.clearTimeout(this.timer);
    if (this.pending) await this.flush();
    try { await this.call('POST', '/api/logout'); } catch { /* already gone */ }
    this.forget();
  }

  private forget() {
    this.token = null;
    this.username = null;
    localStorage.removeItem(TOKEN_KEY);
    this.onChange();
  }

  /** Queue a save; it goes to the server after a short pause, coalescing bursts. */
  queue(save: SaveData, delay = 2500) {
    if (!this.signedIn) return;
    this.pending = save;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), delay);
  }

  async flush() {
    if (!this.signedIn || !this.pending) return;
    const save = this.pending;
    this.pending = null;
    this.status = 'saving';
    this.onChange();
    try {
      await this.call('PUT', '/api/save', { save });
      this.status = 'saved';
    } catch {
      this.status = navigator.onLine ? 'error' : 'offline';
      // Try again later.
      this.pending = this.pending ?? save;
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => void this.flush(), 15000);
    }
    this.onChange();
  }
}
