// Prova brand mark: a fermata (the "hold" sign) printed on a bordeaux block.
export function ProvaMark(props) {
  var size = props.size || 32;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={props.className}>
      <rect width="64" height="64" rx="18" fill="#a3243b" />
      <path d="M14 40 A18 18 0 0 1 50 40" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <circle cx="32" cy="36" r="4.5" fill="#fff" />
    </svg>
  );
}
