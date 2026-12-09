export function MonthNav({ month, onChange }: { month: Date; onChange: (m: Date) => void }) {
  const shift = (n: number) => onChange(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <>
      <button className="btn-secondary" onClick={() => shift(-1)} aria-label="Previous month">←</button>
      <button
        className="btn-secondary"
        onClick={() => {
          const d = new Date();
          onChange(new Date(d.getFullYear(), d.getMonth(), 1));
        }}
      >
        Today
      </button>
      <button className="btn-secondary" onClick={() => shift(1)} aria-label="Next month">→</button>
    </>
  );
}

export function startOfMonth(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
