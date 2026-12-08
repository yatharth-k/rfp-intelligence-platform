export interface ProgressBarProps {
  value?: number;
  label?: string;
  showValue?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function ProgressBar({
  value = 0,
  label,
  showValue = false,
  size = 'md',
  className = '',
}: ProgressBarProps) {
  const pct = Math.min(100, Math.max(0, value ?? 0));
  const height = size === 'sm' ? '4px' : '8px';
  const classes = className ? `progress-bar ${className}` : 'progress-bar';

  return (
    <div className={classes} style={{ height }}>
      <div
        className="progress-bar-fill"
        style={{ width: `${pct}%` }}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      />
      {showValue && label && (
        <span className="progress-label">{label} - {pct}%</span>
      )}
    </div>
  );
}
