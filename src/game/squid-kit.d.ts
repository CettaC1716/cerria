import * as THREE from 'three';

export interface SquidActor {
  id: string;
  object: THREE.Group;
  setMotion(motion: string): void;
  update(dt: number): void;
  dispose?(): void;
}

export function loadSquid(basePath: string, ids?: string[]): Promise<void>;
export function createSquid(id: string, mantleCm?: number): SquidActor;
export function loadEgi(basePath: string): Promise<void>;
export function createEgi(cm?: number): THREE.Group;
