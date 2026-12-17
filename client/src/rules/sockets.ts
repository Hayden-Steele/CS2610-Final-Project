import type { NodeCategory, NodeTypeDef, SocketType } from '../api/types';

export const SOCKET_COLORS: Record<SocketType, string> = {
  items: '#2dd4bf',
  item: '#fbbf24',
  number: '#a1a1aa',
  boolean: '#f472b6',
  tags: '#a78bfa',
  color: '#c7c729',
  any: '#e7e5e4',
};

export const SOCKET_LABELS: Record<SocketType, string> = {
  items: 'List of items',
  item: 'One item',
  number: 'Number',
  boolean: 'True / false',
  tags: 'Tags',
  color: 'Color',
  any: 'Anything',
};

/** Header colors, loosely following Blender's node categories. */
export const CATEGORY_STYLES: Record<NodeCategory, { label: string; color: string }> = {
  input: { label: 'Input', color: '#83314a' },
  list: { label: 'List', color: '#246283' },
  color: { label: 'Color', color: '#6c6c2d' },
  logic: { label: 'Logic', color: '#3b5959' },
  output: { label: 'Output', color: '#4d0017' },
  note: { label: 'Layout', color: '#a16207' },
};

export const CATEGORIES: NodeCategory[] = ['input', 'list', 'color', 'logic', 'output', 'note'];

export function socketsCompatible(from: SocketType, to: SocketType) {
  return from === to || from === 'any' || to === 'any';
}

/*
 * React Flow handle ids are prefixed with the socket direction ("in:items" / "out:items")
 * because some nodes have an input and an output with the same id. Saved graphs use
 * the bare ids.
 */
export const inHandle = (id: string) => `in:${id}`;
export const outHandle = (id: string) => `out:${id}`;

export function parseHandle(handle: string | null | undefined): { dir: 'in' | 'out'; id: string } | null {
  if (!handle) return null;
  if (handle.startsWith('in:')) return { dir: 'in', id: handle.slice(3) };
  if (handle.startsWith('out:')) return { dir: 'out', id: handle.slice(4) };
  return null;
}

export function outputType(defs: Map<string, NodeTypeDef>, nodeType: string | undefined, socketId: string | null | undefined) {
  return defs.get(nodeType ?? '')?.outputs.find((s) => s.id === socketId)?.type;
}

export function inputType(defs: Map<string, NodeTypeDef>, nodeType: string | undefined, socketId: string | null | undefined) {
  return defs.get(nodeType ?? '')?.inputs.find((s) => s.id === socketId)?.type;
}
