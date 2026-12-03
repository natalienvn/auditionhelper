// Prova brand mark: a fermata (the "hold" sign) printed on a bordeaux block.
export function ProvaMark(props) {
  var size = props.size || 32;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={props.className}>
      <rect x="1.5" y="1.5" width="61" height="61" fill="#7b1e2b" stroke="#1b1915" strokeWidth="3" />
      <path d="M14 40 A18 18 0 0 1 50 40" fill="none" stroke="#fffdf7" strokeWidth="5" strokeLinecap="round" />
      <circle cx="32" cy="36" r="4.5" fill="#fffdf7" />
    </svg>
  );
}
