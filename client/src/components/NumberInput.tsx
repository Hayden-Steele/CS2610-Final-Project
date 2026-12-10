import { useEffect, useState, type InputHTMLAttributes } from 'react';

/** Empty text counts as 0. */
function parse(text: string): number {
  return text.trim() === '' ? 0 : Number(text);
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number;
  onChange: (value: number) => void;
};

/**
 * A number box that lets you edit freely: you can clear it (it counts as 0) or type a
 * partial number like "-" or "1." without it snapping back. The text is tidied up
 * to the actual number when the box loses focus.
 */
export default function NumberInput({ value, onChange, onBlur, ...rest }: Props) {
  const [text, setText] = useState(String(value));

  // Follow changes made elsewhere, unless the text already means this value (e.g. "" for 0).
  useEffect(() => {
    setText((t) => (parse(t) === value ? t : String(value)));
  }, [value]);

  return (
    <input
      {...rest}
      type="number"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parse(e.target.value);
        if (Number.isFinite(n)) onChange(n);
      }}
      onBlur={(e) => {
        setText(String(value));
        onBlur?.(e);
      }}
    />
  );
}
