import styles from './Chip.module.css';

function Chip({ label, iconUrl, meta, invalid = false, title, onRemove }) {
  return (
    <span
      className={`${styles.chip} ${invalid ? styles.invalid : ''}`.trim()}
      title={title}
    >
      {iconUrl && (
        <img src={iconUrl} alt="" className={styles.icon} aria-hidden="true" />
      )}
      <span className={styles.label}>{label}</span>
      {meta && <span className={styles.meta}>{meta}</span>}
      <button
        type="button"
        className={styles.removeBtn}
        aria-label={`Видалити ${label}`}
        onClick={onRemove}
      >
        ×
      </button>
    </span>
  );
}

export default Chip;
