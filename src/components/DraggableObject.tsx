import { ReactNode, useEffect, useRef } from 'react';
import { ThreeEvent, useThree } from '@react-three/fiber';
import { Plane, Vector3 } from 'three';
import { ObjectInfo, Vec3 } from '../types/floorPlan';

const SNAP = 0.1;
const FINE_SNAP = 0.05; // Shift: 미세 조정 (방향키와 같은 단위)

interface DragState {
  plane: Plane;
  startPoint: Vector3;
  startPosition: Vec3;
  moved: boolean;
}

interface DraggableObjectProps {
  object: ObjectInfo;
  /** 선택된 오브젝트만 끌 수 있다. 선택 전의 드래그는 카메라 회전으로 남겨 실수로 도면이 바뀌지 않게 한다. */
  enabled: boolean;
  onDragStart: () => void;
  onDrag: (position: Vec3) => void;
  /** 끌고 나서 손을 떼면 click도 발생하므로, 끈 경우에는 선택이 풀리지 않게 알린다. */
  onDragEnd: () => void;
  children: ReactNode;
}

/**
 * 오브젝트를 바닥과 평행한 면 위에서 끌어 옮긴다.
 * 마우스의 화면 좌표가 아니라 시선(ray)과 평면이 만나는 점의 이동량을 쓰므로, 카메라 각도와 상관없이 포인터를 따라온다.
 */
export default function DraggableObject({
  object,
  enabled,
  onDragStart,
  onDrag,
  onDragEnd,
  children,
}: DraggableObjectProps) {
  const controls = useThree((state) => state.controls) as { enabled: boolean } | null;
  const dragRef = useRef<DragState | null>(null);

  // 끄는 도중 다른 사람이 이 오브젝트를 지우면 pointerup을 받지 못하므로 여기서 카메라를 되돌린다
  useEffect(() => () => {
    if (dragRef.current && controls) controls.enabled = true;
  }, [controls]);

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (!enabled || e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    if (controls) controls.enabled = false;
    dragRef.current = {
      plane: new Plane(new Vector3(0, 1, 0), -e.point.y),
      startPoint: e.point.clone(),
      startPosition: object.position,
      moved: false,
    };
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const point = e.ray.intersectPlane(drag.plane, new Vector3());
    if (!point) return;

    const step = e.shiftKey ? FINE_SNAP : SNAP;
    const dx = Math.round((point.x - drag.startPoint.x) / step) * step;
    const dz = Math.round((point.z - drag.startPoint.z) / step) * step;
    if (!drag.moved) {
      if (dx === 0 && dz === 0) return;
      drag.moved = true;
      onDragStart();
    }

    const [x, y, z] = drag.startPosition;
    const next: Vec3 = [round(x + dx), y, round(z + dz)];
    if (next[0] !== object.position[0] || next[2] !== object.position[2]) onDrag(next);
  };

  const finish = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (controls) controls.enabled = true;
    if (drag.moved) onDragEnd();
  };

  return (
    <group
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      {children}
    </group>
  );
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}
