/** Hand-written SVG bars (no chart library in v1). Text summary below keeps it accessible. */
export function ActivityChart({
  data,
}: {
  data: { day: string; checks: number; failures: number }[];
}) {
  const max = Math.max(1, ...data.map((d) => d.checks));
  const w = 28;
  const gap = 12;
  const h = 100;
  const width = data.length * (w + gap);
  return (
    <figure style={{ margin: 0 }}>
      <svg
        role="img"
        aria-label="Checks per day for the last 7 days"
        viewBox={`0 0 ${width} ${h + 4}`}
        style={{ inlineSize: '100%', maxInlineSize: 520 }}
      >
        {data.map((d, i) => {
          const bh = Math.round((d.checks / max) * h);
          const fh = Math.max(d.failures > 0 ? 3 : 0, Math.round((d.failures / max) * h));
          return (
            <g key={d.day} transform={`translate(${i * (w + gap)},0)`}>
              <rect y={h - bh} width={w} height={bh} rx={3} fill="currentColor" opacity={0.35} />
              <rect y={h - fh} width={w} height={fh} rx={3} fill="currentColor" />
            </g>
          );
        })}
      </svg>
      <figcaption style={{ fontSize: 13 }}>
        {data.reduce((a, d) => a + d.checks, 0).toLocaleString('en-GB')} checks,{' '}
        {data.reduce((a, d) => a + d.failures, 0)} failures. Darker bars are failures.
      </figcaption>
    </figure>
  );
}
