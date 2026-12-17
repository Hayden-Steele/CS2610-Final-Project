import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react';
import { memo } from 'react';

export const NOTE_SIZE = { width: 220, height: 120 };
export const MAX_NOTE_LENGTH = 2000;

/** A sticky note on the canvas. It has no sockets and is ignored when the rule runs. */
function NoteNode({ id, data, selected }: NodeProps) {
  const { updateNodeData } = useReactFlow();
  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={120}
        minHeight={60}
        maxWidth={4000}
        maxHeight={4000}
        color="#facc15"
        onResizeEnd={(_e, p) => updateNodeData(id, { width: Math.round(p.width), height: Math.round(p.height) })}
      />
      <div
        className={`flex h-full w-full flex-col rounded-md border bg-yellow-200/15 shadow-lg shadow-black/30 ${
          selected ? 'border-highlight' : 'border-yellow-300/40'
        }`}
      >
        <div className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-yellow-200/70">Note</div>
        <textarea
          className="nodrag nowheel min-h-0 w-full flex-1 resize-none bg-transparent px-2 pb-2 text-[12px] leading-snug text-yellow-50 outline-none placeholder:text-yellow-100/40"
          placeholder="Explain what this part of the rule does…"
          maxLength={MAX_NOTE_LENGTH}
          value={typeof data.text === 'string' ? data.text : ''}
          onChange={(e) => updateNodeData(id, { text: e.target.value })}
        />
      </div>
    </>
  );
}

export default memo(NoteNode);
