import { Html } from '@react-three/drei';
import { Peer } from '../collab/firebaseProvider';
import { ObjectInfo } from '../types/floorPlan';

/** 벽·구역·계단은 position이 중심이고, 나머지는 바닥 기준이다. */
const CENTERED_TYPES: ObjectInfo['type'][] = ['wall', 'zone', 'stairs'];

/** 다른 사람이 선택한 오브젝트를 그 사람의 색 테두리와 이름으로 표시한다. */
export default function PeerSelection({ peer, object }: { peer: Peer; object: ObjectInfo }) {
  const [x, y, z] = object.position;
  const [width, height, depth] = object.size;
  const centerY = CENTERED_TYPES.includes(object.type) ? y : y + height / 2;

  return (
    <group position={[x, centerY, z]} rotation={object.rotation ?? [0, 0, 0]}>
      {/* 테두리가 클릭을 가로채지 않게 raycast를 끈다 */}
      <mesh raycast={() => null}>
        <boxGeometry args={[width + 0.08, height + 0.08, depth + 0.08]} />
        <meshBasicMaterial color={peer.color} wireframe />
      </mesh>
      <Html position={[0, height / 2 + 0.3, 0]} center zIndexRange={[0, 0]} style={{ pointerEvents: 'none' }}>
        <span
          className="whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium text-white"
          style={{ backgroundColor: peer.color }}
        >
          {peer.name}
        </span>
      </Html>
    </group>
  );
}
