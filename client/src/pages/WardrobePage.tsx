import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import { ITEM_TYPE_LABELS, ITEM_TYPES, type Item, type ItemType, type PhotoStorage, type Tag } from '../api/types';
import { useApi } from '../api/useApi';
import { formatBytes } from '../lib';
import ItemThumb from '../components/ItemThumb';
import NumberInput from '../components/NumberInput';
import { ColorPicker, TAG_COLORS, TagChip, TagEditor } from '../components/Tags';
import { Alert, EmptyState, Help, Modal, PageHeader, Spinner, WarmthDots } from '../components/ui';

type Filter = 'all' | ItemType;

export default function WardrobePage() {
  const { data, error, loading, reload } = useApi<{ items: Item[] }>('/items');
  const tagsApi = useApi<{ tags: Tag[] }>('/tags');
  const storage = useApi<PhotoStorage>('/items/storage');
  const reloadStorage = storage.reload;
  // Photo use changes whenever items do.
  useEffect(() => {
    if (data) reloadStorage();
  }, [data, reloadStorage]);
  const photoLimit = storage.data?.limit ?? null;
  const tags = tagsApi.data?.tags ?? [];
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const [filter, setFilter] = useState<Filter>('all');
  const [tagFilter, setTagFilter] = useState<number | null>(null);
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const [managingTags, setManagingTags] = useState(false);

  const items = useMemo(
    () =>
      (data?.items ?? []).filter(
        (i) => (filter === 'all' || i.type === filter) && (tagFilter === null || i.tagIds.includes(tagFilter)),
      ),
    [data, filter, tagFilter],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: data?.items.length ?? 0 };
    for (const i of data?.items ?? []) c[i.type] = (c[i.type] ?? 0) + 1;
    return c;
  }, [data]);

  return (
    <div>
      <PageHeader
        title="Wardrobe"
        subtitle={
          storage.data && photoLimit !== null ? (
            <span className={storage.data.used >= photoLimit ? 'text-amber-400' : undefined}>
              Photos: {formatBytes(storage.data.used)} of {formatBytes(photoLimit)} used
            </span>
          ) : undefined
        }
        help={
          <>
            Everything the planner can choose from. An item's type decides which outfit slot it fills, and its warmth (1–5) and color are what
            rules filter on. Each item can be worn a set number of times between washes; once it reaches that, it shows{' '}
            <span className="text-amber-300">Needs wash</span> and is left out of suggestions until you mark it washed on the Laundry page.
          </>
        }
        actions={
          <>
            <button className="btn-secondary" onClick={() => setManagingTags(true)}>Tags</button>
            <button className="btn-primary" onClick={() => setEditing('new')}>+ Add item</button>
          </>
        }
      />
      <div className="mb-5 flex flex-wrap gap-2">
        {(['all', ...ITEM_TYPES] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-sm ${filter === f ? 'bg-accent text-white' : 'bg-surface text-stone-300 ring-1 ring-edge hover:bg-raised'}`}
          >
            {f === 'all' ? 'All' : ITEM_TYPE_LABELS[f]} <span className="opacity-60">{counts[f] ?? 0}</span>
          </button>
        ))}
      </div>
      {tags.length > 0 && (
        <div className="-mt-2 mb-5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-stone-500">Show only items tagged:</span>
          {tags.map((t) => (
            <TagChip key={t.id} tag={t} active={tagFilter === t.id} onClick={() => setTagFilter(tagFilter === t.id ? null : t.id)} />
          ))}
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState title="No items">
          {data?.items.length
            ? 'Nothing matches the type and tag filters above.'
            : 'Add your clothes with + Add item. Start with shirts and pants: those two slots are filled in every outfit.'}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {items.map((item) => (
            <button key={item.id} onClick={() => setEditing(item)} className="card group overflow-hidden text-left transition hover:shadow-md">
              <div className="relative aspect-square">
                <ItemThumb item={item} size="lg" />
                {!item.clean && (
                  <span className="absolute left-2 top-2 rounded-full bg-amber-900/60 px-2 py-0.5 text-xs font-medium text-amber-200">Needs wash</span>
                )}
              </div>
              <div className="p-3">
                <p className="truncate font-medium">{item.name}</p>
                <div className="mt-1 flex items-center justify-between text-xs text-stone-400">
                  <span>{ITEM_TYPE_LABELS[item.type]}</span>
                  <WarmthDots warmth={item.warmth} />
                </div>
                <p className="mt-1 text-xs text-stone-500">
                  Worn {item.wearCount}/{item.wearLimit}
                </p>
                {item.tagIds.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {item.tagIds.map((id) => tagMap.get(id)).filter((t): t is Tag => !!t).map((t) => <TagChip key={t.id} tag={t} small />)}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {editing && (
        <ItemForm
          item={editing === 'new' ? null : editing}
          tags={tags}
          onTagsChanged={tagsApi.reload}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
            void tagsApi.reload();
          }}
        />
      )}

      {managingTags && (
        <Modal title="Tags" onClose={() => setManagingTags(false)}>
          <Help className="mb-3">
            Tags group items (like Work or Formal) so rules can pick from them. They're the same tags you schedule on days on the Schedule
            page, so a rule can match a Work shirt to a Work day. The number is how many items have each tag. Deleting a tag removes it from
            every item and day.
          </Help>
          <TagEditor
            endpoint="/tags"
            tags={tags}
            onChange={() => {
              void tagsApi.reload();
              void reload();
            }}
            extra={(t) => <span className="text-xs text-stone-500">{t.itemCount}</span>}
          />
        </Modal>
      )}
    </div>
  );
}

function ItemForm({
  item,
  tags,
  onTagsChanged,
  onClose,
  onSaved,
}: {
  item: Item | null;
  tags: Tag[];
  onTagsChanged: () => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tagIds, setTagIds] = useState<Set<number>>(new Set(item?.tagIds ?? []));
  const [newTag, setNewTag] = useState<{ name: string; color: string } | null>(null);
  const [name, setName] = useState(item?.name ?? '');
  const [type, setType] = useState<ItemType>(item?.type ?? 'shirt');
  const [color, setColor] = useState(item?.color ?? '#4f46e5');
  const [warmth, setWarmth] = useState(item?.warmth ?? 3);
  const [wearLimit, setWearLimit] = useState(item?.wearLimit ?? 1);
  const [wearCount, setWearCount] = useState(item?.wearCount ?? 0);
  const [file, setFile] = useState<File | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : removeImage ? null : (item?.imageUrl ?? null)), [file, removeImage, item]);
  useEffect(() => () => {
    if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
  }, [preview]);

  const toggleTag = (id: number) => {
    const next = new Set(tagIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTagIds(next);
  };

  const createTag = async () => {
    if (!newTag?.name.trim()) return;
    try {
      const { tag } = await api<{ tag: Tag }>('/tags', { method: 'POST', body: newTag });
      await onTagsChanged();
      setTagIds(new Set([...tagIds, tag.id]));
      setNewTag(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set('name', name);
    form.set('type', type);
    form.set('color', color);
    form.set('warmth', String(warmth));
    form.set('wearLimit', String(wearLimit));
    form.set('wearCount', String(wearCount));
    form.set('tagIds', JSON.stringify([...tagIds]));
    if (file) form.set('image', file);
    if (removeImage && !file) form.set('removeImage', 'true');
    try {
      await api(item ? `/items/${item.id}` : '/items', { method: item ? 'PUT' : 'POST', body: form });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!item || !confirm(`Delete "${item.name}"? It will also disappear from past outfits.`)) return;
    setBusy(true);
    try {
      await api(`/items/${item.id}`, { method: 'DELETE' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={item ? 'Edit item' : 'Add item'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex gap-4">
          <div className="h-28 w-28 shrink-0">
            <ItemThumb item={{ name, type, color, imageUrl: preview }} size="lg" />
          </div>
          <div className="flex-1 space-y-2">
            <label className="label" htmlFor="photo">Photo</label>
            <input
              id="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-raised file:px-3 file:py-1.5 file:text-sm"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setRemoveImage(false);
              }}
            />
            <Help className="text-xs text-stone-500">Optional. JPEG, PNG, WebP or GIF; counts toward your photo storage. Without one, the item's color is shown.</Help>
            {(item?.imageUrl || file) && !removeImage && (
              <button type="button" className="text-xs text-rose-400 hover:underline" onClick={() => { setFile(null); setRemoveImage(true); }}>
                Remove photo
              </button>
            )}
          </div>
        </div>
        <div>
          <label className="label" htmlFor="name">Name</label>
          <input id="name" required maxLength={100} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Blue flannel" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="type">Type</label>
            <select id="type" className="input" value={type} onChange={(e) => setType(e.target.value as ItemType)}>
              {ITEM_TYPES.map((t) => (
                <option key={t} value={t}>{ITEM_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="color">Color</label>
            <div className="flex gap-2">
              <input id="color" type="color" className="h-9 w-12 cursor-pointer rounded border border-edge" value={color} onChange={(e) => setColor(e.target.value)} />
              <input className="input font-mono" value={color} pattern="#[0-9a-fA-F]{6}" onChange={(e) => setColor(e.target.value)} />
            </div>
            <Help className="mt-1 text-xs text-stone-500">The main color. Rules use it to filter by color or find items that go together.</Help>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="warmth">Warmth: {warmth} <span className="font-normal text-stone-500">({['', 'very light', 'light', 'medium', 'warm', 'very warm'][warmth]})</span></label>
          <input id="warmth" type="range" min={1} max={5} className="w-full accent-orange-500" value={warmth} onChange={(e) => setWarmth(Number(e.target.value))} />
          <Help className="text-xs text-stone-500">How warm it keeps you. Weather rules use it, e.g. only warmth 4+ on cold days.</Help>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="limit">Wears between washes</label>
            <NumberInput id="limit" min={1} max={100} required className="input" value={wearLimit} onChange={setWearLimit} />
            <Help className="mt-1 text-xs text-stone-500">E.g. 1 for a T-shirt, 4 for jeans.</Help>
          </div>
          <div>
            <label className="label" htmlFor="count">Worn since last wash</label>
            <NumberInput id="count" min={0} max={1000} required className="input" value={wearCount} onChange={setWearCount} />
            <Help className="mt-1 text-xs text-stone-500">Counted for you when you mark outfits worn; change it only to correct it.</Help>
          </div>
        </div>
        <div>
          <p className="label">Tags</p>
          <Help className="-mt-1 mb-1.5 text-xs text-stone-500">Click to toggle. Rules can pick items by tag, or match them to tags on the day.</Help>
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((t) => <TagChip key={t.id} tag={t} active={tagIds.has(t.id)} onClick={() => toggleTag(t.id)} />)}
            {!newTag && (
              <button type="button" className="rounded-full border border-dashed border-edge px-2.5 py-0.5 text-xs text-stone-400 hover:bg-raised" onClick={() => setNewTag({ name: '', color: TAG_COLORS[0]! })}>
                + New tag
              </button>
            )}
          </div>
          {newTag && (
            <div className="mt-2 space-y-2 rounded-lg border border-edge p-2">
              <div className="flex gap-2">
                <input
                  className="input"
                  placeholder="Tag name"
                  autoFocus
                  maxLength={40}
                  value={newTag.name}
                  onChange={(e) => setNewTag({ ...newTag, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void createTag();
                    }
                  }}
                />
                <button type="button" className="btn-primary shrink-0" onClick={createTag}>Add</button>
                <button type="button" className="btn-ghost shrink-0" onClick={() => setNewTag(null)}>✕</button>
              </div>
              <ColorPicker value={newTag.color} onChange={(color) => setNewTag({ ...newTag, color })} />
            </div>
          )}
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-between gap-2 pt-2">
          {item ? <button type="button" className="btn-danger" disabled={busy} onClick={remove}>Delete</button> : <span />}
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
