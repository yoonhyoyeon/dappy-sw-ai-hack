import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { getDb } from '../lib/firebase';
import { ObjectInfo } from '../types/floorPlan';
import * as floorPlan from './floorPlanDoc';
import { connectFirebaseProvider, FirebaseProvider, Peer, SyncStatus } from './firebaseProvider';

const PEER_COLORS = ['#e11d48', '#d97706', '#059669', '#7c3aed', '#db2777', '#0891b2'];

interface Session {
  doc: Y.Doc;
  undoManager: Y.UndoManager;
}

/**
 * 도면 편집 상태
 *
 * roomPath가 있으면 같은 도면을 연 사람들과 함께 편집하고, 없으면(새 도면) 혼자 편집한다.
 * 두 경우 모두 Yjs 문서 하나만 원본으로 두어 편집 코드가 나뉘지 않게 한다.
 */
export function useFloorPlan(roomPath: string | null, initialObjects: ObjectInfo[] | null) {
  const [objects, setObjects] = useState<ObjectInfo[]>([]);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const providerRef = useRef<FirebaseProvider | null>(null);

  useEffect(() => {
    const doc = new Y.Doc();
    const yObjects = floorPlan.getObjects(doc);
    const undoManager = new Y.UndoManager(yObjects, {
      trackedOrigins: new Set([floorPlan.LOCAL_EDIT]),
    });
    const render = () => setObjects(floorPlan.readObjects(doc));
    yObjects.observeDeep(render);
    sessionRef.current = { doc, undoManager };
    render();

    const seed = floorPlan.encodeSeed(initialObjects ?? []);
    if (roomPath) {
      providerRef.current = connectFirebaseProvider({
        database: getDb(),
        doc,
        roomPath,
        seed,
        me: {
          name: `편집자 ${doc.clientID % 100}`,
          color: PEER_COLORS[doc.clientID % PEER_COLORS.length],
        },
        onStatus: setStatus,
        onPeers: setPeers,
      });
    } else {
      Y.applyUpdate(doc, seed);
      setStatus(null);
    }

    return () => {
      providerRef.current?.destroy();
      providerRef.current = null;
      sessionRef.current = null;
      undoManager.destroy();
      doc.destroy();
      setPeers([]);
    };
  }, [roomPath, initialObjects]);

  const add = useCallback((object: ObjectInfo) => {
    if (sessionRef.current) floorPlan.addObject(sessionRef.current.doc, object);
  }, []);

  const update = useCallback((id: string, updates: Partial<ObjectInfo>) => {
    if (sessionRef.current) floorPlan.updateObject(sessionRef.current.doc, id, updates);
  }, []);

  const remove = useCallback((id: string) => {
    if (sessionRef.current) floorPlan.removeObject(sessionRef.current.doc, id);
  }, []);

  const undo = useCallback(() => { sessionRef.current?.undoManager.undo(); }, []);
  const redo = useCallback(() => { sessionRef.current?.undoManager.redo(); }, []);

  /** 다음 편집부터 새 실행 취소 단위로 묶는다 (드래그 한 번 = 실행 취소 한 번) */
  const beginEdit = useCallback(() => { sessionRef.current?.undoManager.stopCapturing(); }, []);

  const setSelectedId = useCallback((id: string | null) => {
    providerRef.current?.setSelectedId(id);
  }, []);

  return { objects, peers, status, add, update, remove, undo, redo, beginEdit, setSelectedId };
}
