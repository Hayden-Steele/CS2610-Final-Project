import { createContext, useContext } from 'react';
import type { NodeTypeDef, Tag } from '../api/types';

export interface EditorContextValue {
  defs: Map<string, NodeTypeDef>;
  /** Keys "nodeId:socketId" of inputs that have a wire attached. */
  connectedInputs: Set<string>;
  /** "Wear This" node id -> item name, from the last test run. */
  testHits: Map<string, string>;
  tags: Tag[];
  /** While a wire is pulled off an input, the output it is still attached to. */
  detachFrom: { nodeId: string; handleId: string } | null;
}

export const EditorContext = createContext<EditorContextValue>({
  defs: new Map(),
  connectedInputs: new Set(),
  testHits: new Map(),
  tags: [],
  detachFrom: null,
});

export const useEditor = () => useContext(EditorContext);
