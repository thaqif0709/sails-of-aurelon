import type { Account, Friend } from '../net/account';
import type { ChatLine } from '../net/net';

/**
 * Chat and friends.
 *
 * The chat box sits bottom left. Enter opens it; Tab switches between Global (everyone
 * on the server) and Friends (your friends, wherever they sail); Enter sends; Esc closes.
 * Lines fade after a while unless the box is open.
 *
 * The friends panel lives in the ship's log (Esc): add a sailor by account name, accept
 * or decline requests, see who is online. Friends need an account; chat does not, but a
 * guest's name is marked as a guest so nobody can pass for someone else.
 */

const SHOW_MS = 14000;
const KEEP = 60;

export class Social {
  private log = document.getElementById('chat-log')!;
  private bar = document.getElementById('chat-bar')!;
  private input = document.getElementById('chat-input') as HTMLInputElement;
  private chBtn = document.getElementById('chat-ch')!;
  private hint = document.getElementById('chat-hint')!;
  private ch: 'global' | 'friends' = 'global';
  private friends: Friend[] = [];
  private known = false;
  typing = false;

  constructor(
    private account: Account,
    private send: (msg: unknown) => void,
    private hooks: { focus(on: boolean): void; toast(title: string, sub: string): void; feed(text: string): void },
  ) {
    this.chBtn.onclick = () => { this.switchChannel(); this.input.focus(); };
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); this.submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'Tab') { e.preventDefault(); this.switchChannel(); }
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
    // Friends panel.
    const add = document.getElementById('friend-add') as HTMLButtonElement;
    const name = document.getElementById('friend-name') as HTMLInputElement;
    const go = () => { const n = name.value.trim(); if (n) void this.act('add', n).then((ok) => { if (ok) name.value = ''; }); };
    add.onclick = go;
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    name.addEventListener('keyup', (e) => e.stopPropagation());
    window.setInterval(() => this.fade(), 1000);
  }

  // ── chat ──

  open() {
    if (this.typing) return;
    this.typing = true;
    this.bar.classList.remove('hidden');
    this.hint.classList.add('hidden');
    document.getElementById('chat')!.classList.add('open');
    this.renderChannel();
    this.hooks.focus(true);
    window.setTimeout(() => this.input.focus(), 0);
  }

  close() {
    if (!this.typing) return;
    this.typing = false;
    this.input.blur();
    this.bar.classList.add('hidden');
    this.hint.classList.remove('hidden');
    document.getElementById('chat')!.classList.remove('open');
    this.hooks.focus(false);
  }

  private switchChannel() {
    this.ch = this.ch === 'global' ? 'friends' : 'global';
    this.renderChannel();
  }

  private renderChannel() {
    this.chBtn.textContent = this.ch === 'global' ? 'Global' : 'Friends';
    this.chBtn.className = 'ch-' + this.ch;
    this.input.placeholder = this.ch === 'global' ? 'Say something to everyone...' : this.account.signedIn ? 'Say something to your friends...' : 'Sign in to chat with friends';
  }

  private submit() {
    const text = this.input.value.trim();
    this.input.value = '';
    if (text) this.send({ t: 'chat', ch: this.ch, text });
    this.close();
  }

  /** Before the server replays recent chat on (re)joining. */
  clearLog() { this.log.innerHTML = ''; }

  add(line: ChatLine) {
    const row = document.createElement('div');
    row.className = 'chat-line ch-' + line.ch;
    row.dataset.at = String(Date.now());
    if (line.ch === 'system') {
      row.textContent = line.text;
    } else {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = line.ch === 'friends' ? 'Friends' : 'All';
      const who = document.createElement('b');
      who.textContent = line.user ?? `${line.from ?? 'Sailor'} (guest)`;
      const txt = document.createElement('span');
      txt.textContent = ' ' + line.text;
      row.append(tag, who, txt);
    }
    this.log.appendChild(row);
    while (this.log.children.length > KEEP) this.log.firstElementChild!.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  private fade() {
    const now = Date.now();
    for (const el of this.log.children as HTMLCollectionOf<HTMLElement>) {
      el.classList.toggle('old', now - Number(el.dataset.at) > SHOW_MS);
    }
  }

  // ── friends ──

  async refresh() {
    const list = document.getElementById('friend-list')!;
    const note = document.getElementById('friend-note')!;
    const form = document.getElementById('friend-form')!;
    if (!this.account.signedIn) {
      this.friends = [];
      this.known = false;
      form.classList.add('hidden');
      list.innerHTML = '';
      note.textContent = 'Sign in to an account to add friends.';
      return;
    }
    form.classList.remove('hidden');
    if (!this.known) note.textContent = '';
    try {
      this.apply(await this.account.friends());
    } catch (e) {
      note.textContent = (e as Error).message;
    }
  }

  private apply(next: Friend[]) {
    // Tell the player what changed since last time: new requests, friends coming online.
    if (this.known) {
      for (const f of next) {
        const was = this.friends.find((o) => o.username === f.username);
        if (f.status === 'incoming' && !was) this.hooks.toast(f.username, 'wants to be friends · Esc to answer');
        if (f.status === 'friends' && was?.status === 'outgoing') this.hooks.feed(`${f.username} accepted your friend request`);
        if (f.status === 'friends' && f.online && was && !was.online) this.hooks.feed(`${f.username} is online`);
      }
    }
    this.friends = next;
    this.known = true;
    this.render();
  }

  private async act(action: 'add' | 'accept' | 'remove', username: string): Promise<boolean> {
    const note = document.getElementById('friend-note')!;
    note.textContent = '';
    try {
      this.apply(await this.account.friendAction(action, username));
      if (action === 'add') note.textContent = this.friends.find((f) => f.username.toLowerCase() === username.toLowerCase())?.status === 'friends' ? `You and ${username} are now friends.` : `Request sent to ${username}.`;
      return true;
    } catch (e) {
      note.textContent = (e as Error).message;
      return false;
    }
  }

  private render() {
    const list = document.getElementById('friend-list')!;
    const note = document.getElementById('friend-note')!;
    list.innerHTML = '';
    if (!this.friends.length && !note.textContent) note.textContent = 'No friends yet. Add a sailor by their account name.';
    for (const f of this.friends) {
      const li = document.createElement('li');
      const dot = document.createElement('span');
      dot.className = 'dot' + (f.online ? ' on' : '');
      const name = document.createElement('b');
      name.textContent = f.username;
      const state = document.createElement('span');
      state.className = 'state';
      state.textContent = f.status === 'incoming' ? 'wants to be friends' : f.status === 'outgoing' ? 'request sent' : f.online ? (!f.sea || f.sea === 'PUBLIC' ? 'online' : /^PUBLIC\d+$/.test(f.sea) ? `online · public sea ${f.sea.slice(6)}` : `online · sea ${f.sea}`) : 'offline';
      li.append(dot, name, state);
      const btn = (label: string, cls: string, fn: () => void) => {
        const b = document.createElement('button');
        b.className = 'link ' + cls;
        b.textContent = label;
        b.onclick = fn;
        li.appendChild(b);
      };
      if (f.status === 'incoming') {
        btn('Accept', 'yes', () => void this.act('accept', f.username));
        btn('Decline', 'no', () => void this.act('remove', f.username));
      } else if (f.status === 'outgoing') {
        btn('Cancel', 'no', () => void this.act('remove', f.username));
      } else {
        btn('Remove', 'no', () => { if (confirm(`Remove ${f.username} from your friends?`)) void this.act('remove', f.username); });
      }
      list.appendChild(li);
    }
  }
}
