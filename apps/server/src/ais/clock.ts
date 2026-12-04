// 리플레이 시계. 벽시계 경과 × 배속만큼 리플레이 시간이 흐른다.
export interface ClockOptions {
  startMs: number;
  endMs: number;
  speed: number;
  loop: boolean;
  /** 시험에서 바꿔 끼운다 */
  wallNow?: () => number;
}

export class ReplayClock {
  readonly startMs: number;
  readonly endMs: number;
  #speed: number;
  #loop: boolean;
  #wallNow: () => number;
  /** 이 벽시계 시각에 리플레이 경과가 #offsetMs였다 */
  #anchorWall: number;
  #offsetMs = 0;

  constructor(o: ClockOptions) {
    if (!(o.endMs > o.startMs)) throw new RangeError("리플레이 끝이 처음보다 뒤여야 한다");
    this.startMs = o.startMs;
    this.endMs = o.endMs;
    this.#speed = validSpeed(o.speed);
    this.#loop = o.loop;
    this.#wallNow = o.wallNow ?? Date.now;
    this.#anchorWall = this.#wallNow();
  }

  get duration(): number {
    return this.endMs - this.startMs;
  }
  get speed(): number {
    return this.#speed;
  }
  get loop(): boolean {
    return this.#loop;
  }

  /** 처음부터 잰 경과(밀리초). loop면 길이로 나눈 나머지, 아니면 끝에서 멈춘다 */
  #elapsed(): number {
    const raw = this.#offsetMs + (this.#wallNow() - this.#anchorWall) * this.#speed;
    return this.#loop ? raw % this.duration : Math.min(raw, this.duration);
  }

  nowMs(): number {
    return this.startMs + this.#elapsed();
  }

  get ended(): boolean {
    return !this.#loop && this.#elapsed() >= this.duration;
  }

  /** 지금 자리를 고정하고 이후 배속만 바꾼다 */
  setSpeed(speed: number): void {
    this.#rebase();
    this.#speed = validSpeed(speed);
  }

  setLoop(loop: boolean): void {
    this.#rebase();
    this.#loop = loop;
  }

  restart(): void {
    this.#anchorWall = this.#wallNow();
    this.#offsetMs = 0;
  }

  #rebase(): void {
    this.#offsetMs = this.#elapsed();
    this.#anchorWall = this.#wallNow();
  }
}

function validSpeed(s: number): number {
  if (!Number.isFinite(s) || s <= 0) throw new RangeError("배속은 0보다 큰 수");
  return s;
}
