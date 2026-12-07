/** Keyboard and mouse state. Mouse look uses pointer lock, or drag when unlocked. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  rightHeld = false;
  leftPressed = false;
  /** A left click while the mouse is already captured: an attack, not a capture. */
  firePressed = false;
  locked = false;
  enabled = false;
  private dragging = false;

  constructor(el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    el.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 2) this.rightHeld = true;
      if (e.button === 0) {
        this.leftPressed = true;
        if (this.locked) this.firePressed = true;
        if (!this.locked && el.requestPointerLock) {
          const p = el.requestPointerLock() as unknown as Promise<void> | undefined;
          p?.catch?.(() => { this.dragging = true; });
        }
        this.dragging = !this.locked;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.rightHeld = false;
      if (e.button === 0) this.dragging = false;
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked || this.dragging) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (this.locked) this.dragging = false;
    });
  }

  held(code: string) { return this.down.has(code); }
  tap(code: string) { return this.pressed.has(code); }
  axis(neg: string[], pos: string[]) {
    return (pos.some((k) => this.down.has(k)) ? 1 : 0) - (neg.some((k) => this.down.has(k)) ? 1 : 0);
  }

  /** Call at the end of each frame. */
  endFrame() {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.leftPressed = false;
    this.firePressed = false;
  }

  release() {
    if (document.pointerLockElement) document.exitPointerLock();
    this.down.clear();
  }
}
