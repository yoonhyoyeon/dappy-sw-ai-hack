import * as Y from 'yjs';
import {
  Database,
  onChildAdded,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  runTransaction,
  set,
  update as updatePaths,
} from 'firebase/database';

/** 드래그 중에는 변경이 프레임마다 생기므로 이 간격으로 묶어 보낸다. */
const FLUSH_INTERVAL_MS = 50;
/** 쌓인 변경분이 이보다 많으면 하나로 합친다. */
const COMPACT_THRESHOLD = 200;

export interface Peer {
  clientId: string;
  name: string;
  color: string;
  selectedId: string | null;
}

export type SyncStatus = 'connecting' | 'synced' | 'offline' | 'error';

interface ProviderOptions {
  database: Database;
  doc: Y.Doc;
  roomPath: string;
  /** 방이 처음 열릴 때 넣을 도면 */
  seed: Uint8Array;
  me: Omit<Peer, 'clientId' | 'selectedId'>;
  onStatus: (status: SyncStatus) => void;
  onPeers: (peers: Peer[]) => void;
}

/**
 * Firebase Realtime Database로 Yjs 변경분을 주고받는 provider
 *
 * 합치는 일은 각 브라우저의 Yjs가 하고, DB는 변경분을 순서 없이 전달·보관만 한다.
 *
 * {roomPath}/seed            처음 불러온 도면
 * {roomPath}/updates/{key}   변경분(base64)
 * {roomPath}/presence/{id}   접속자와 선택 중인 오브젝트
 */
export function connectFirebaseProvider({
  database,
  doc,
  roomPath,
  seed,
  me,
  onStatus,
  onPeers,
}: ProviderOptions) {
  const seedRef = ref(database, `${roomPath}/seed`);
  const updatesRef = ref(database, `${roomPath}/updates`);
  const presenceRef = ref(database, `${roomPath}/presence`);
  const clientId = String(doc.clientID);
  const myPresenceRef = ref(database, `${roomPath}/presence/${clientId}`);

  // 원격에서 받아 적용한 변경을 다시 보내지 않도록 구분하는 origin
  const REMOTE = {};
  const stored = new Map<string, Uint8Array>();
  const unsubscribes: Array<() => void> = [];
  let pending: Uint8Array[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let selectedId: string | null = null;
  let seeded = false;
  let connected = false;
  let destroyed = false;

  const fail = (error: unknown) => {
    console.error('동시 편집 동기화 실패:', error);
    if (!destroyed) onStatus('error');
  };

  const flush = () => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (pending.length === 0) return;
    const merged = Y.mergeUpdates(pending);
    pending = [];
    // 연결이 끊긴 동안의 쓰기는 SDK가 보관했다가 다시 연결되면 보낸다.
    push(updatesRef, toBase64(merged)).catch(fail);
  };

  const handleDocUpdate = (change: Uint8Array, origin: unknown) => {
    if (origin === REMOTE) return;
    pending.push(change);
    flushTimer ??= setTimeout(flush, FLUSH_INTERVAL_MS);
  };

  /**
   * 변경분을 하나로 합쳐 다음 사람이 빨리 열 수 있게 한다.
   * 합친 것 추가와 원본 삭제를 한 번에 쓰고, 같은 변경은 여러 번 적용해도 결과가 같으므로
   * 두 사람이 동시에 실행해도 내용이 사라지지 않는다.
   */
  const compact = () => {
    const keys = Array.from(stored.keys());
    const merged = Y.mergeUpdates(Array.from(stored.values()));
    const changes: Record<string, string | null> = {};
    keys.forEach((key) => { changes[key] = null; });
    changes[push(updatesRef).key as string] = toBase64(merged);
    stored.clear();
    updatePaths(updatesRef, changes).catch(fail);
  };

  const publishPresence = () => {
    set(myPresenceRef, { ...me, selectedId }).catch(fail);
  };

  const start = async () => {
    // 두 사람이 동시에 처음 열어도 먼저 쓴 도면 하나만 쓰이도록 트랜잭션으로 넣는다.
    // 각자 넣으면 같은 오브젝트가 두 벌 생겨 한쪽 편집이 사라질 수 있다.
    const result = await runTransaction(seedRef, (current) =>
      current === null ? toBase64(seed) : undefined,
    );
    if (destroyed) return;
    Y.applyUpdate(doc, fromBase64(result.snapshot.val()), REMOTE);
    seeded = true;

    unsubscribes.push(
      onChildAdded(updatesRef, (snapshot) => {
        const change = fromBase64(snapshot.val());
        stored.set(snapshot.key as string, change);
        Y.applyUpdate(doc, change, REMOTE);
        if (stored.size > COMPACT_THRESHOLD) compact();
      }, fail),
    );

    unsubscribes.push(
      onValue(presenceRef, (snapshot) => {
        const value = (snapshot.val() ?? {}) as Record<string, Omit<Peer, 'clientId'>>;
        onPeers(
          Object.entries(value)
            .filter(([id]) => id !== clientId)
            .map(([id, peer]) => ({ ...peer, clientId: id, selectedId: peer.selectedId ?? null })),
        );
      }, fail),
    );

    // 연결될 때마다 접속 정보를 다시 올린다. 탭이 닫히거나 끊기면 서버가 지운다.
    unsubscribes.push(
      onValue(ref(database, '.info/connected'), (snapshot) => {
        connected = snapshot.val() === true;
        onStatus(connected ? 'synced' : 'offline');
        if (!connected) return;
        onDisconnect(myPresenceRef)
          .remove()
          .then(() => { if (!destroyed) publishPresence(); })
          .catch(fail);
      }),
    );
  };

  onStatus('connecting');
  doc.on('update', handleDocUpdate);
  start().catch(fail);

  return {
    setSelectedId(id: string | null) {
      if (selectedId === id) return;
      selectedId = id;
      if (seeded && connected) publishPresence();
    },
    destroy() {
      flush();
      destroyed = true;
      doc.off('update', handleDocUpdate);
      unsubscribes.forEach((unsubscribe) => unsubscribe());
      if (seeded) remove(myPresenceRef).catch(() => {});
    },
  };
}

export type FirebaseProvider = ReturnType<typeof connectFirebaseProvider>;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}
