// Prova brand mark: a fermata (the "hold" sign) on a bordeaux tile.
export function ProvaMark(props) {
  var size = props.size || 32;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={props.className}>
      <rect width="64" height="64" rx="16" fill="#8a2f3a" />
      <path d="M14 40 A18 18 0 0 1 50 40" fill="none" stroke="#f6ecd4" strokeWidth="5" strokeLinecap="round" />
      <circle cx="32" cy="36" r="4.5" fill="#e2c47f" />
    </svg>
  );
}

export function ProvaWordmark(props) {
  var size = props.size || 28;
  return (
    <span className={"inline-flex items-center gap-2 " + (props.className || "")}>
      <ProvaMark size={size} />
      <span className="font-serif font-semibold tracking-tight text-gray-900" style={{ fontSize: size * 0.8 }}>
        Prova
      </span>
    </span>
  );
}
