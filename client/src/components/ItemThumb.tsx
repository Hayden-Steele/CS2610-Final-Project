import type { Item } from '../api/types';

const ICONS: Record<Item['type'], string> = { shirt: '👕', hoodie: '🧶', pants: '👖', jacket: '🧥', coat: '🧥' };

/** Photo of an item, or a color swatch with an icon if there's no photo. */
export default function ItemThumb({ item, size = 'md' }: { item: Pick<Item, 'imageUrl' | 'color' | 'type' | 'name'>; size?: 'sm' | 'md' | 'lg' }) {
  const dims = { sm: 'h-10 w-10 text-lg', md: 'h-20 w-20 text-3xl', lg: 'h-full w-full text-5xl' }[size];
  if (item.imageUrl) {
    return <img src={item.imageUrl} alt={item.name} className={`${dims} rounded-lg object-cover`} style={{ backgroundColor: item.color }} />;
  }
  return (
    <div className={`${dims} flex items-center justify-center rounded-lg`} style={{ backgroundColor: item.color }}>
      <span className="drop-shadow">{ICONS[item.type]}</span>
    </div>
  );
}
