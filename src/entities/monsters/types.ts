import type * as THREE from 'three';

/** What a monster is doing, for its animation. `poseTime` counts seconds since the pose began. */
export type MonsterPose = 'idle' | 'move' | 'tell' | 'attack' | 'hurt' | 'dead';
export const POSES: MonsterPose[] = ['idle', 'move', 'tell', 'attack', 'hurt', 'dead'];

export interface MonsterAttack {
  name: string;
  /** What players see and hear just before it, so they can react. */
  tell: string;
  effect: string;
}

export interface MonsterLoot { id: string; name: string; value: number; blurb: string }

export interface MonsterInfo {
  id: string;
  name: string;
  /** A short epithet, e.g. "the Trench Lantern". */
  title: string;
  blurb: string;
  habitat: string;
  /** Metres below the surface where it is found. */
  depth: [number, number];
  /** Body length in metres (a sailor is about 1.8 m). */
  length: number;
  hp: number;
  /** Players the fight is tuned for. */
  party: number;
  attacks: MonsterAttack[];
  /** How a group beats it: where to strike and how to work together. */
  weakPoint: string;
  loot: MonsterLoot[];
}

export interface MonsterRig {
  root: THREE.Group;
  /** Rough hit radius in metres. */
  radius: number;
  /** `attack` names the attack being wound up or made, for monsters whose attacks look different. */
  animate(dt: number, time: number, pose: MonsterPose, poseTime: number, attack?: string): void;
}

export interface MonsterModule { info: MonsterInfo; build(): MonsterRig }
