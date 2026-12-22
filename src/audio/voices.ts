// Казахская озвучка юнитов (1 канал, приоритеты P1/P2/P3, anti-repeat, ducking).
// Строгий фильтр: реплики звучат ТОЛЬКО при getLang() === 'kk'.
// AudioContext создаётся только в voices.init(); при импорте нет обращения к window/document.
import type { SquadKind, SquadState } from '../core/types';
import { getLang, onLangChange, type Lang } from '../ui/i18n';

export type VoiceRole = SquadKind | 'khan';
export type VoiceCategory =
  | 'select'
  | 'move'
  | 'attack'
  | 'fight'
  | 'flee'
  | 'all'
  | 'uran'
  | 'feint'
  | 'kui'
  | 'retreat'
  | 'victory'
  | 'defeat';

export type VoicePriority = 1 | 2 | 3;

export interface VoiceClipCallbacks {
  onPlaying?(durationSec: number): void;
  onDone?(): void;
}

export interface Voices {
  init(): void;
  setMuted(muted: boolean): void;
  setPaused(paused: boolean): void;
  stop(): void;
  speak(role: VoiceRole, category: VoiceCategory): boolean;
  /** Воспроизвести конкретный клип по id (например, фразу рассказчика во вступлении). */
  playId(id: string, cb?: VoiceClipCallbacks): boolean;
  update(dt: number, squads: readonly SquadState[]): void;
  setDuckHandler(fn: ((active: boolean) => void) | null): void;
}

export const VOICE_LINES: Readonly<Record<string, readonly string[]>> = {
  'archer:select': ['archer_select_1', 'archer_select_2', 'archer_select_3'],
  'archer:move': ['archer_move_1', 'archer_move_2', 'archer_move_3'],
  'archer:attack': ['archer_attack_1', 'archer_attack_2', 'archer_attack_3'],
  'archer:fight': ['archer_fight_1', 'archer_fight_2'],
  'archer:flee': ['archer_flee_1'],
  'spear:select': ['spear_select_1', 'spear_select_2', 'spear_select_3'],
  'spear:move': ['spear_move_1', 'spear_move_2', 'spear_move_3'],
  'spear:attack': ['spear_attack_1', 'spear_attack_2', 'spear_attack_3'],
  'spear:fight': ['spear_fight_1', 'spear_fight_2'],
  'spear:flee': ['spear_flee_1'],
  'batyr:select': ['batyr_select_1', 'batyr_select_2', 'batyr_select_3'],
  'batyr:move': ['batyr_move_1', 'batyr_move_2', 'batyr_move_3'],
  'batyr:attack': ['batyr_attack_1', 'batyr_attack_2', 'batyr_attack_3'],
  'batyr:fight': ['batyr_fight_1', 'batyr_fight_2'],
  'batyr:flee': ['batyr_flee_1'],
  'khan:all': ['khan_all_1', 'khan_all_2'],
  'khan:uran': ['khan_uran'],
  'khan:feint': ['khan_feint'],
  'khan:kui': ['khan_kui'],
  'khan:retreat': ['khan_retreat_1', 'khan_retreat_2'],
  'khan:victory': ['khan_victory'],
  'khan:defeat': ['khan_defeat'],
};

export const P2_COOLDOWN_SEC = 0.7;
export const FIGHT_INTERVAL_MIN = 9;
export const FIGHT_INTERVAL_MAX = 15;
const VOICE_MASTER = 0.92;

export function priorityFor(category: VoiceCategory): VoicePriority {
  switch (category) {
    case 'retreat':
    case 'uran':
    case 'feint':
    case 'kui':
    case 'victory':
    case 'defeat':
      return 1;
    case 'attack':
    case 'move':
    case 'select':
    case 'all':
      return 2;
    case 'fight':
    case 'flee':
      return 3;
  }
}

export interface VoicePlayCallbacks {
  onPlaying(durationSec?: number): void;
  onDone(): void;
}

export interface VoicePlayHandle {
  stop(): void;
}

export interface VoiceBackend {
  init?(): void;
  canPlay?(): boolean;
  isAvailable?(id: string): boolean;
  setMuted(muted: boolean): void;
  play(id: string, cb: VoicePlayCallbacks): VoicePlayHandle;
}

export interface VoiceControllerOptions {
  backend: VoiceBackend;
  getLang?: () => Lang;
  onLangChange?: (fn: (lang: Lang) => void) => () => void;
  now?: () => number;
  rand?: () => number;
}

interface ActiveVoice {
  token: number;
  priority: VoicePriority;
  startedAt: number;
  id: string;
  playing: boolean;
  handle: VoicePlayHandle | null;
}

function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() / 1000;
  }
  return Date.now() / 1000;
}

function randRange(min: number, max: number, rand: () => number): number {
  const r = Math.min(1, Math.max(0, rand()));
  return min + (max - min) * r;
}

export class VoiceController implements Voices {
  private backend: VoiceBackend;
  private getLangFn: () => Lang;
  private nowFn: () => number;
  private randFn: () => number;
  private unsubLang: () => void;

  private muted = false;
  private paused = false;
  private token = 0;
  private active: ActiveVoice | null = null;
  private duckActive = false;
  private duckHandler: ((active: boolean) => void) | null = null;

  private lastPlayed = new Map<string, string>();
  private prevModes = new Map<number, SquadState['mode']>();
  private fightTimer: number;

  constructor(opts: VoiceControllerOptions) {
    this.backend = opts.backend;
    this.getLangFn = opts.getLang ?? getLang;
    this.nowFn = opts.now ?? defaultNow;
    this.randFn = opts.rand ?? Math.random;
    this.fightTimer = randRange(FIGHT_INTERVAL_MIN, FIGHT_INTERVAL_MAX, this.randFn);
    const sub = opts.onLangChange ?? onLangChange;
    this.unsubLang = sub((lang) => {
      if (lang !== 'kk') this.stop();
    });
  }

  init(): void {
    this.backend.init?.();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.backend.setMuted(muted);
    if (muted) this.stop();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.stop();
  }

  setDuckHandler(fn: ((active: boolean) => void) | null): void {
    this.duckHandler = fn;
    if (!fn) this.duckActive = false;
  }

  stop(): void {
    this.token++;
    const prev = this.active;
    this.active = null;
    if (prev?.handle) {
      try {
        prev.handle.stop();
      } catch {
        /* ignore */
      }
    }
    this.setDuck(false);
  }

  speak(role: VoiceRole, category: VoiceCategory): boolean {
    if (this.getLangFn() !== 'kk') return false;
    if (this.muted || this.paused) return false;
    if (this.backend.canPlay && !this.backend.canPlay()) return false;

    const key = `${role}:${category}`;
    const pool = VOICE_LINES[key];
    if (!pool || pool.length === 0) return false;

    const prio = priorityFor(category);
    const now = this.nowFn();
    if (this.active !== null) {
      if (prio === 3) return false;
      if (prio === 2) {
        if (this.active.priority === 1) return false;
        if (this.active.priority === 2 && now - this.active.startedAt < P2_COOLDOWN_SEC) {
          return false;
        }
      }
    }

    const available = this.backend.isAvailable
      ? pool.filter((id) => this.backend.isAvailable!(id))
      : pool;
    if (available.length === 0) return false;

    const prevId = this.lastPlayed.get(key);
    const candidates =
      available.length >= 2 && prevId !== undefined
        ? available.filter((id) => id !== prevId)
        : available;
    const pickPool = candidates.length > 0 ? candidates : available;
    const idx = Math.floor(Math.min(0.999999, Math.max(0, this.randFn())) * pickPool.length);
    const id = pickPool[idx];
    this.lastPlayed.set(key, id);

    return this.startSlot(id, prio, now);
  }

  playId(id: string, cb?: VoiceClipCallbacks): boolean {
    if (!id) return false;
    if (this.getLangFn() !== 'kk') return false;
    if (this.muted || this.paused) return false;
    if (this.backend.canPlay && !this.backend.canPlay()) return false;
    if (this.backend.isAvailable && !this.backend.isAvailable(id)) return false;

    return this.startSlot(id, 1, this.nowFn(), cb);
  }

  private startSlot(
    id: string,
    prio: VoicePriority,
    now: number,
    clipCb?: VoiceClipCallbacks,
  ): boolean {
    // Перебиваем текущую реплику (ducking оставим, если новая стартует синхронно).
    const myToken = ++this.token;
    const prev = this.active;
    const slot: ActiveVoice = {
      token: myToken,
      priority: prio,
      startedAt: now,
      id,
      playing: false,
      handle: null,
    };
    this.active = slot;

    if (prev?.handle) {
      try {
        prev.handle.stop();
      } catch {
        /* ignore */
      }
    }

    let handle: VoicePlayHandle;
    try {
      handle = this.backend.play(id, {
        onPlaying: (durationSec) => {
          if (myToken !== this.token || !this.active) return;
          this.active.playing = true;
          this.setDuck(true);
          try {
            const dur = typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
              ? durationSec
              : 0;
            clipCb?.onPlaying?.(dur);
          } catch {
            /* ignore */
          }
        },
        onDone: () => {
          if (myToken !== this.token) return;
          this.active = null;
          this.setDuck(false);
          try {
            clipCb?.onDone?.();
          } catch {
            /* ignore */
          }
        },
      });
    } catch {
      if (myToken === this.token) {
        this.active = null;
        this.setDuck(false);
      }
      return false;
    }

    // Если старт асинхронный (идёт fetch/decode), снимаем ducking от предыдущей реплики.
    if (this.active === slot) {
      slot.handle = handle;
      if (!slot.playing) this.setDuck(false);
    }
    return true;
  }

  update(dt: number, squads: readonly SquadState[]): void {
    if (squads.length === 0) {
      this.prevModes.clear();
      this.fightTimer = randRange(FIGHT_INTERVAL_MIN, FIGHT_INTERVAL_MAX, this.randFn);
      return;
    }

    const seen = new Set<number>();
    const fighting: SquadState[] = [];
    const newlyFleeing: SquadKind[] = [];

    for (const s of squads) {
      seen.add(s.id);
      const prevMode = this.prevModes.get(s.id);
      if (s.side === 'khanate' && s.alive > 0) {
        if (s.mode === 'flee' && prevMode !== undefined && prevMode !== 'flee') {
          newlyFleeing.push(s.kind);
        } else if (s.mode === 'fight') {
          fighting.push(s);
        }
      }
      this.prevModes.set(s.id, s.mode);
    }

    for (const id of [...this.prevModes.keys()]) {
      if (!seen.has(id)) this.prevModes.delete(id);
    }

    if (this.getLangFn() !== 'kk' || this.muted || this.paused) return;

    for (const kind of newlyFleeing) {
      if (this.speak(kind, 'flee')) break;
    }

    if (fighting.length === 0) return;

    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.fightTimer -= step;
    if (this.fightTimer <= 0) {
      const idx = Math.floor(Math.min(0.999999, Math.max(0, this.randFn())) * fighting.length);
      this.speak(fighting[idx].kind, 'fight');
      this.fightTimer = randRange(FIGHT_INTERVAL_MIN, FIGHT_INTERVAL_MAX, this.randFn);
    }
  }

  dispose(): void {
    this.stop();
    this.unsubLang();
  }

  private setDuck(active: boolean): void {
    if (this.duckActive === active) return;
    this.duckActive = active;
    try {
      this.duckHandler?.(active);
    } catch {
      /* ignore */
    }
  }
}

interface VoiceEngine {
  ctx: AudioContext;
  master: GainNode;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function voiceUrl(id: string): string {
  const raw = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const base = raw.endsWith('/') ? raw : `${raw}/`;
  return `${base}audio/voices/${id}.mp3`;
}

function createWebAudioBackend(): VoiceBackend {
  let engine: VoiceEngine | null = null;
  let failed = false;
  let muted = false;
  let visBound = false;

  const buffers = new Map<string, AudioBuffer>();
  const inFlight = new Map<string, Promise<AudioBuffer | null>>();
  const failedIds = new Set<string>();

  function buildEngine(): VoiceEngine | null {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = muted ? 0 : VOICE_MASTER;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    comp.connect(master).connect(ctx.destination);

    if (!visBound && typeof document !== 'undefined') {
      visBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!engine) return;
        if (document.hidden) void engine.ctx.suspend().catch(() => {});
        else void engine.ctx.resume().catch(() => {});
      });
    }
    return { ctx, master };
  }

  function loadBuffer(ctx: AudioContext, id: string): Promise<AudioBuffer | null> {
    const cached = buffers.get(id);
    if (cached) return Promise.resolve(cached);
    if (failedIds.has(id)) return Promise.resolve(null);
    const pending = inFlight.get(id);
    if (pending) return pending;
    if (typeof fetch !== 'function') {
      failedIds.add(id);
      return Promise.resolve(null);
    }

    const req = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(voiceUrl(id));
        if (!res.ok) {
          failedIds.add(id);
          return null;
        }
        const arr = await res.arrayBuffer();
        const buf = await ctx.decodeAudioData(arr);
        buffers.set(id, buf);
        return buf;
      } catch {
        failedIds.add(id);
        return null;
      } finally {
        inFlight.delete(id);
      }
    })();

    inFlight.set(id, req);
    return req;
  }

  function startBuffer(
    eng: VoiceEngine,
    buf: AudioBuffer,
    cb: VoicePlayCallbacks,
  ): AudioBufferSourceNode | null {
    if (eng.ctx.state === 'closed') {
      cb.onDone();
      return null;
    }
    if (eng.ctx.state === 'suspended') {
      void eng.ctx.resume().catch(() => {});
    }
    const src = eng.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(eng.master);
    src.onended = () => {
      src.onended = null;
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      cb.onDone();
    };
    try {
      const durationSec = Number.isFinite(buf.duration) && buf.duration > 0 ? buf.duration : 0;
      cb.onPlaying(durationSec);
      src.start(0);
      return src;
    } catch {
      src.onended = null;
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      cb.onDone();
      return null;
    }
  }

  return {
    init() {
      if (failed) return;
      if (!engine) {
        try {
          engine = buildEngine();
        } catch {
          engine = null;
        }
        if (!engine) {
          failed = true;
          return;
        }
      }
      if (engine.ctx.state === 'suspended') {
        void engine.ctx.resume().catch(() => {});
      }
    },

    canPlay() {
      return !failed && engine !== null && engine.ctx.state !== 'closed';
    },

    isAvailable(id: string) {
      return !failedIds.has(id);
    },

    setMuted(m: boolean) {
      muted = m;
      const e = engine;
      if (!e) return;
      try {
        const now = e.ctx.currentTime;
        const g = e.master.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
        g.linearRampToValueAtTime(m ? 0 : VOICE_MASTER, now + 0.05);
      } catch {
        /* ignore */
      }
    },

    play(id: string, cb: VoicePlayCallbacks): VoicePlayHandle {
      const e = engine;
      if (!e || e.ctx.state === 'closed') {
        cb.onDone();
        return { stop() {} };
      }

      let stopped = false;
      let src: AudioBufferSourceNode | null = null;

      const stop = () => {
        if (stopped) return;
        stopped = true;
        if (src) {
          src.onended = null;
          try {
            src.stop();
          } catch {
            /* already stopped */
          }
          try {
            src.disconnect();
          } catch {
            /* ignore */
          }
          src = null;
        }
      };

      const cached = buffers.get(id);
      if (cached) {
        src = startBuffer(e, cached, cb);
        return { stop };
      }

      void loadBuffer(e.ctx, id).then((buf) => {
        if (stopped) return;
        if (!buf) {
          cb.onDone();
          return;
        }
        src = startBuffer(e, buf, cb);
      });

      return { stop };
    },
  };
}

export const voices: Voices = new VoiceController({
  backend: createWebAudioBackend(),
});
