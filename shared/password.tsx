import { useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import './password.css';

const EYE = 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6';
const EYE_OFF = 'M9.9 5.2A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.1M6.6 6.6A16.6 16.6 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M2 2l20 20';

/** Password box with a show/hide eye button, for the three login screens only. Starts hidden each time it is mounted. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<[number | null, number | null] | null>(null);
  const toggle = () => {
    const el = input.current;
    caret.current = el && document.activeElement === el ? [el.selectionStart, el.selectionEnd] : null;
    setVisible((s) => !s);
  };
  // Browsers may move the cursor when the input type changes: put it back.
  useLayoutEffect(() => { if (caret.current) input.current?.setSelectionRange(...caret.current); }, [visible]);
  return (
    <div className="pw">
      <input {...props} ref={input} type={visible ? 'text' : 'password'} />
      {/* preventDefault on mouse down keeps the focus (and the phone keyboard) on the input. */}
      <button type="button" className="pw-eye" aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onMouseDown={(e) => e.preventDefault()} onClick={toggle}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={visible ? EYE_OFF : EYE} /></svg>
      </button>
    </div>
  );
}
