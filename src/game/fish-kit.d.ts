import * as THREE from 'three';

export interface FishActor {
  id: string;
  object: THREE.Group;
  setMotion(motion: string): void;
  update(dt: number): void;
  dispose?(): void;
}

export const MOTIONS: string[];
export const FISH: Record<string, { id: string; cm: number; [key: string]: unknown }>;

export function loadFish(basePath: string, ids?: string[], options?: { lo?: boolean }): Promise<void>;
export function createFish(id: string, cm?: number, options?: { lo?: boolean }): FishActor;
