import * as Y from 'yjs';
import { ObjectInfo } from '../types/floorPlan';

/**
 * 도면을 담는 Yjs 문서
 *
 * 배열이 아니라 "오브젝트 id → 속성 맵" 구조로 둔다.
 * - 두 사람이 서로 다른 오브젝트를 고치면 충돌하지 않는다.
 * - 같은 오브젝트라도 한 사람은 옮기고 한 사람은 돌리면 둘 다 남는다.
 * - 같은 속성을 동시에 고치면 한쪽 값으로 정해지고, 모든 화면이 같은 값이 된다.
 *
 * 삭제는 맵을 없애지 않고 deleted 표시만 한다. 맵을 없애면, 내가 지우는 동안 다른 사람이
 * 고친 속성은 실행 취소로 복원되지 않아 위치가 없는 오브젝트가 되살아난다.
 */
const OBJECTS_KEY = 'objects';

/** 내가 직접 한 편집임을 나타내는 origin. 실행 취소는 이 origin의 변경만 되돌린다. */
export const LOCAL_EDIT = Symbol('local-edit');

type ObjectMap = Y.Map<unknown>;

export function getObjects(doc: Y.Doc): Y.Map<ObjectMap> {
  return doc.getMap<ObjectMap>(OBJECTS_KEY);
}

/** 화면에 그릴 목록. Y.Map은 순서를 보장하지 않으므로 order로 정렬해 모든 화면의 순서를 맞춘다. */
export function readObjects(doc: Y.Doc): ObjectInfo[] {
  return Array.from(getObjects(doc).values())
    .filter((map) => !map.get('deleted'))
    .map((map) => {
      const { order, ...object } = map.toJSON();
      delete object.deleted;
      return { order: order as number, object: object as ObjectInfo };
    })
    .sort((a, b) => a.order - b.order || a.object.id.localeCompare(b.object.id))
    .map(({ object }) => object);
}

function toMap(object: ObjectInfo, order: number): ObjectMap {
  const map: ObjectMap = new Y.Map();
  Object.entries(object).forEach(([key, value]) => {
    if (value !== undefined) map.set(key, value);
  });
  map.set('order', order);
  return map;
}

export function addObject(doc: Y.Doc, object: ObjectInfo) {
  // 숨긴 채로 만든 뒤 표시한다. 실행 취소 대상은 표시뿐이라 추가를 취소해도 맵은 남는다.
  const map = toMap(object, Date.now());
  map.set('deleted', true);
  doc.transact(() => getObjects(doc).set(object.id, map));
  doc.transact(() => map.set('deleted', false), LOCAL_EDIT);
}

/** 바뀐 속성만 기록한다. 다른 사람이 이미 지운 오브젝트면 아무 일도 하지 않는다. */
export function updateObject(doc: Y.Doc, id: string, updates: Partial<ObjectInfo>) {
  const map = getObjects(doc).get(id);
  if (!map || map.get('deleted')) return;
  doc.transact(() => {
    Object.entries(updates).forEach(([key, value]) => map.set(key, value));
  }, LOCAL_EDIT);
}

export function removeObject(doc: Y.Doc, id: string) {
  const map = getObjects(doc).get(id);
  if (!map) return;
  doc.transact(() => map.set('deleted', true), LOCAL_EDIT);
}

/** 저장된 도면(오브젝트 배열)을 Yjs 변경분으로 바꾼다. */
export function encodeSeed(objects: ObjectInfo[]): Uint8Array {
  const doc = new Y.Doc();
  doc.transact(() => {
    objects.forEach((object, index) => getObjects(doc).set(object.id, toMap(object, index)));
  });
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}
