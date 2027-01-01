import { HitZone, KillFeedEntry, MatchSummary, PlayerProfile, RadioMessage, TeamId } from '../types/game';
import { GameSettings } from '../types/settings';

export interface EventMap {
  settingsChanged: GameSettings;
  profileChanged: PlayerProfile;
  kill: KillFeedEntry;
  hitConfirm: { zone: HitZone; killed: boolean; damage: number; distance: number };
  playerDamaged: { amount: number; directionAngle: number; bleed: boolean };
  radio: RadioMessage;
  waveChanged: { wave: number; remaining: number; isBlackout: boolean; isBoss: boolean; intermission: number };
  matchEnded: MatchSummary;
  banner: { title: string; subtitle?: string; color?: 'amber' | 'red' | 'cyan' | 'green'; duration?: number };
  pointerLockChanged: boolean;
  openShop: boolean;
  squadMenu: boolean;
  ammoChanged: void;
  gunshotWorld: { x: number; y: number; z: number; team: TeamId; suppressed: boolean; radius: number };
  damagePopup: { text: string; sub?: string; color: string };
}

type Listener<T> = (payload: T) => void;

class TypedEventBus {
  private listeners: Map<string, Set<Listener<unknown>>> = new Map();

  on<K extends keyof EventMap>(event: K, fn: Listener<EventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn as Listener<unknown>);
    return () => set!.delete(fn as Listener<unknown>);
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as Listener<EventMap[K]>)(payload);
    }
  }
}

export const bus = new TypedEventBus();
