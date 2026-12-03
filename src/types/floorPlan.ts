import { Zone } from './zone';

export type ObjectType = 'wall' | 'zone' | 'extinguisher' | 'stairs' | 'elevator' | 'firehydrant';

export type Vec3 = [number, number, number];

/** 도면에 놓이는 오브젝트 하나 */
export interface ObjectInfo {
  id: string;
  type: ObjectType;
  position: Vec3;
  size: Vec3;
  rotation?: Vec3;
  // Zone 전용
  zone?: Zone;
  zoneName?: string;
}
