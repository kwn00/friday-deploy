import { MoveKeys, type KeyMode } from './move-keys';

/** 키보드(WASD/방향키) + 터치 가상 조이스틱(화면 아무 곳이나 드래그) */
export class Input {
  /** 조이스틱 UI 표시용 (CSS 픽셀 좌표) */
  stick: { ox: number; oy: number; x: number; y: number } | null = null;

  private keys = new MoveKeys();
  private pointerId: number | null = null;
  /** 조이스틱이 가리키는 방향. null 이면 키보드를 따른다 (둘을 함께 쓰면 나중에 움직인 쪽) */
  private drag: { dx: number; dy: number } | null = null;
  private static readonly RADIUS = 48;

  /**
   * keyMode: 지금 키보드 이동 키를 어떻게 다룰지 (move-keys.ts 의 KeyMode. main.ts 가 알려준다).
   * 이동으로 쓰지 않을 때는 방향키·WASD 를 그냥 두어 브라우저가 스크롤 등에 쓴다
   */
  constructor(
    target: HTMLElement,
    private readonly keyMode: () => KeyMode = () => 'move',
  ) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (this.keys.down(e.code, this.keyMode())) {
        e.preventDefault();
        this.drag = null;
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.up(e.code);
      // 맥은 Cmd 를 누른 채 눌린 키(Cmd+S 등)의 keyup 을 보내지 않는다: Cmd 를 뗄 때 모두 비운다 (키가 눌린 채로 남지 않게)
      if (e.key === 'Meta') this.keys.clear();
    });
    window.addEventListener('blur', () => this.reset());

    target.addEventListener('pointerdown', (e) => {
      if (this.pointerId !== null) return;
      this.pointerId = e.pointerId;
      target.setPointerCapture(e.pointerId);
      this.stick = { ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
    });
    target.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointerId || !this.stick) return;
      const R = Input.RADIUS;
      let vx = e.clientX - this.stick.ox;
      let vy = e.clientY - this.stick.oy;
      const len = Math.hypot(vx, vy);
      if (len > R) {
        vx = (vx / len) * R;
        vy = (vy / len) * R;
      }
      this.stick.x = this.stick.ox + vx;
      this.stick.y = this.stick.oy + vy;
      this.drag = len < 6 ? { dx: 0, dy: 0 } : { dx: vx / R, dy: vy / R };
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.pointerId) this.release();
    };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** 지금 움직이려는 방향. 키보드는 읽을 때마다 새로 정한다: 겹친 화면이 떠 있으면 0, 닫히면 누르고 있던 방향 그대로 */
  get dx(): number {
    return (this.drag ?? this.keys.dir(this.keyMode())).dx;
  }
  get dy(): number {
    return (this.drag ?? this.keys.dir(this.keyMode())).dy;
  }

  /**
   * 조이스틱만 놓는다 (선택창·메뉴가 떴다, 다시 연결하는 중이다). 눌린 키는 그대로 기억한다:
   * 키를 떼면 keyup 이 계속 오므로 틀릴 일이 없다
   */
  release(): void {
    this.pointerId = null;
    this.stick = null;
    this.drag = null;
  }

  /** 모두 비운다: 창을 떠났거나(그동안의 keyup 은 받지 못한다) 판이 끝났다 */
  reset(): void {
    this.keys.clear();
    this.release();
  }
}
