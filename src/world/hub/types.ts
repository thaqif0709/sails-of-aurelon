import type * as THREE from 'three';

/**
 * One building or prop for Tidehaven, the hub town. Built in local space: the origin is
 * the centre of its footprint at ground level (y = 0 is the plateau), its front (door,
 * counter, open side) faces +Z. The town places, rotates and registers it.
 */
export interface HubPiece {
  group: THREE.Group;
  /** Solid boxes the player can't walk through (local space; rot is about Y). */
  solids: { x: number; z: number; w: number; d: number; rot: number; y0: number; y1: number }[];
  /** Solid upright cylinders (posts, barrels, trunks). */
  circles: { x: number; z: number; r: number; y0: number; y1: number }[];
  /** Floors you can stand on above the ground (raised floors, stairs, decks): top is their height. */
  platforms: { x: number; z: number; w: number; d: number; rot: number; top: number }[];
  /**
   * Named points: where townsfolk stand ('npc:barkeep'), where players interact
   * ('use:board'), seats ('seat:1'). facing is the yaw they look along (0 = toward -Z,
   * the same convention as the player: yaw = atan2(-dx, -dz)).
   */
  spots: { id: string; x: number; y: number; z: number; facing: number }[];
  /** Outer size of the footprint in metres, for laying out the town. */
  footprint: { w: number; d: number };
  /** Optional animation: flags, smoke, flickering lamps. night is 0 by day, 1 at night. */
  update?(dt: number, time: number, night: number): void;
  /** For a lamp: how lit it is (0..1), set by whoever lights it. Unset: it follows night. */
  light?: number;
  /** Rooms you can walk into (local space, floor y0 to ceiling y1): the camera stays inside them. */
  rooms?: { x: number; z: number; w: number; d: number; rot: number; y0: number; y1: number }[];
  /**
   * Doors that swing open as someone comes near: `leaf` turns about its own Y axis (the
   * hinge) to `swing` radians when open. (x, z) is the doorway's middle, local space.
   */
  doors?: { leaf: THREE.Object3D; x: number; z: number; swing: number }[];
  /** Lanterns that shine at night (local space), so the town can give them real light. */
  lanterns?: { x: number; y: number; z: number }[];
}

/** A module of pieces: default-export one of these from src/world/hub/pieces/<name>.ts. */
export interface HubKit { name: string; pieces: Record<string, () => HubPiece> }
