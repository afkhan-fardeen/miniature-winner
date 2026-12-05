import styles from '../marketing.module.css';

/**
 * Hero entry form. A plain GET form (works without JavaScript) into the unverified scan flow:
 * `/scan?domain=<d>`. The scan route validates and normalises the domain.
 */
export function DomainForm({
  id = 'home-domain',
  cta = 'Monitor my store',
  defaultValue,
}: {
  id?: string;
  cta?: string;
  defaultValue?: string;
}) {
  return (
    <form action="/scan" method="get" className={styles.domainForm}>
      <label htmlFor={id} className={styles.domainLabel}>
        Your store domain
      </label>
      <div className={styles.domainRow}>
        <input
          id={id}
          name="domain"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="shop.example.com"
          className={styles.domainInput}
          required
          defaultValue={defaultValue}
          maxLength={253}
        />
        <button type="submit" className="kw-btn kw-btn-primary">
          {cta}
        </button>
      </div>
    </form>
  );
}
