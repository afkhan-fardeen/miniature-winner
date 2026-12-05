import styles from './overview.module.css';

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const FULL = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/**
 * Hand-written SVG stacked bars (no chart library in v1): passed checks in the accent hue, failures in the
 * Critical hue on top, 2px gap between segments, quiet gridlines, legend, per-bar tooltip and a table view.
 */
export function ActivityChart({
  data,
}: {
  data: { day: string; checks: number; failures: number }[];
}) {
  const max = Math.max(1, ...data.map((d) => d.checks));
  const W = 560;
  const H = 150;
  const top = 8;
  const bottom = 24;
  const plot = H - top - bottom;
  const slot = W / data.length;
  const bw = Math.min(40, slot * 0.56);
  const total = data.reduce((a, d) => a + d.checks, 0);
  const fails = data.reduce((a, d) => a + d.failures, 0);
  return (
    <figure className={styles.figure}>
      <svg
        role="img"
        aria-label={`Checks per day for the last ${data.length} days: ${total.toLocaleString('en-GB')} checks, ${fails} failures`}
        viewBox={`0 0 ${W} ${H}`}
        className={styles.chart}
      >
        {[0, 0.5, 1].map((t) => (
          <line
            key={t}
            x1="0"
            x2={W}
            y1={top + plot * (1 - t)}
            y2={top + plot * (1 - t)}
            stroke="var(--kw-line)"
            strokeWidth="1"
            strokeDasharray={t === 0 ? undefined : '3 4'}
          />
        ))}
        {data.map((d, i) => {
          const passed = Math.max(0, d.checks - d.failures);
          const ph = (passed / max) * plot;
          const fh = d.failures > 0 ? Math.max(4, (d.failures / max) * plot) : 0;
          const x = i * slot + (slot - bw) / 2;
          const t = new Date(`${d.day}T00:00:00Z`);
          const yPass = top + plot - ph;
          return (
            <g key={d.day} className={styles.bar} tabIndex={0}>
              <title>{`${FULL.format(t)}: ${d.checks.toLocaleString('en-GB')} checks, ${d.failures} failures`}</title>
              <rect x={i * slot} y={top} width={slot} height={plot} fill="transparent" />
              <rect
                x={x}
                y={yPass}
                width={bw}
                height={ph}
                rx="5"
                fill="var(--kw-accent-fill)"
                opacity="0.9"
              />
              {fh > 0 ? (
                <rect
                  x={x}
                  y={yPass - fh - 2}
                  width={bw}
                  height={fh}
                  rx="3"
                  fill="var(--kw-crit)"
                />
              ) : null}
              <text
                x={i * slot + slot / 2}
                y={H - 6}
                textAnchor="middle"
                fontSize="11.5"
                fill="var(--kw-ink-3)"
              >
                {DAY.format(t)}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className={styles.legend}>
        <li>
          <span className={styles.sw} style={{ background: 'var(--kw-accent-fill)' }} aria-hidden />
          Passed
        </li>
        <li>
          <span className={styles.sw} style={{ background: 'var(--kw-crit)' }} aria-hidden />
          Failed
        </li>
        <li className={styles.legendTotal}>
          {total.toLocaleString('en-GB')} checks, {fails} failures
        </li>
      </ul>
      <details className={styles.tableView}>
        <summary>View as table</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Checks</th>
              <th scope="col">Failures</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.day}>
                <th scope="row">{d.day}</th>
                <td>{d.checks.toLocaleString('en-GB')}</td>
                <td>{d.failures}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
