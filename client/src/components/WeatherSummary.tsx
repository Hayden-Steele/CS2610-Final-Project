import type { DayWeather } from '../api/types';

export function weatherEmoji(w: Pick<DayWeather, 'summary' | 'precipChance'>): string {
  const s = w.summary.toLowerCase();
  if (s.includes('snow')) return '🌨️';
  if (s.includes('thunder')) return '⛈️';
  if (s.includes('rain') || s.includes('shower') || (w.precipChance ?? 0) >= 50) return '🌧️';
  if (s.includes('fog')) return '🌫️';
  if (s.includes('cloud') || s.includes('overcast')) return s.includes('partly') || s.includes('mostly sunny') ? '⛅' : '☁️';
  return '☀️';
}

export function WeatherLine({ day }: { day: DayWeather }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-stone-300">
      <span>{weatherEmoji(day)}</span>
      <span className="font-medium text-stone-200">{day.high ?? '–'}°</span>
      <span>/ {day.low ?? '–'}°</span>
      {(day.precipChance ?? 0) > 0 && <span className="text-sky-400">💧{day.precipChance}%</span>}
    </span>
  );
}
