import { getBezierPath, Position, useInternalNode, type ConnectionLineComponentProps } from '@xyflow/react';
import { useEditor } from './EditorContext';
import { SOCKET_COLORS, inputType, outputType, parseHandle } from './sockets';

/**
 * The wire drawn while dragging. When a wire has been pulled off an input it
 * stays attached to its output, like in Blender.
 */
export default function ConnectionLine({ fromX, fromY, toX, toY, fromPosition, fromNode, fromHandle }: ConnectionLineComponentProps) {
  const { defs, detachFrom } = useEditor();
  const source = useInternalNode(detachFrom?.nodeId ?? '');

  let start = { x: fromX, y: fromY, position: fromPosition };
  let socketType = (() => {
    const h = parseHandle(fromHandle?.id);
    if (!h) return undefined;
    return h.dir === 'out' ? outputType(defs, fromNode?.type, h.id) : inputType(defs, fromNode?.type, h.id);
  })();

  if (detachFrom && source) {
    const bounds = source.internals.handleBounds?.source?.find((b) => b.id === detachFrom.handleId);
    if (bounds) {
      start = {
        x: source.internals.positionAbsolute.x + bounds.x + bounds.width / 2,
        y: source.internals.positionAbsolute.y + bounds.y + bounds.height / 2,
        position: Position.Right,
      };
      socketType = outputType(defs, source.type, parseHandle(detachFrom.handleId)?.id);
    }
  }

  const [path] = getBezierPath({
    sourceX: start.x,
    sourceY: start.y,
    sourcePosition: start.position,
    targetX: toX,
    targetY: toY,
    targetPosition: start.position === Position.Right ? Position.Left : Position.Right,
  });
  return <path d={path} fill="none" stroke={SOCKET_COLORS[socketType ?? 'any']} strokeWidth={2.5} />;
}
