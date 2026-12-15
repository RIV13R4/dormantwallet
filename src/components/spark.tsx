/** Small trend without axes: the number beside it carries the value. */
export function Spark({ values, label }: { values: number[]; label: string }) {
  const W = 120, H = 32, max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * (W - 8) + 4, H - 4 - (v / max) * (H - 8)]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [ex, ey] = pts[pts.length - 1] ?? [0, H];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-8 w-full max-w-32" role="img" aria-label={label}><title>{label}</title>
      <polygon points={`4,${H - 4} ${line} ${W - 4},${H - 4}`} fill="#6a9c00" opacity=".12" />
      <polyline points={line} fill="none" stroke="#55703a" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={ex} cy={ey} r="3.5" fill="#b5f22b" stroke="#0c100e" strokeWidth="1.5" />
    </svg>
  );
}

/** Ring with one figure in the middle. */
export function Ring({ value, center, caption }: { value: number; center: string; caption: string }) {
  const R = 52, L = 2 * Math.PI * R;
  return (
    <div className="relative mx-auto size-36" role="img" aria-label={`${center} ${caption}`}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90"><circle cx="60" cy="60" r={R} fill="none" stroke="#1c2a0c" strokeWidth="7" /><circle cx="60" cy="60" r={R} fill="none" stroke="#b5f22b" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${Math.max(0.001, value) * L} ${L}`} /></svg>
      <div className="absolute inset-0 grid place-content-center text-center"><span className="text-2xl font-semibold">{center}</span><span className="max-w-20 text-[11px] leading-tight text-mute">{caption}</span></div>
    </div>
  );
}
