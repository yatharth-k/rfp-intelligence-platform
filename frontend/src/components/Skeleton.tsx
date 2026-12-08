interface SkeletonProps {
  className?: string;
  height?: number;
  width?: string | number;
}

export function Skeleton({ className = '', height = 16, width = '100%' }: SkeletonProps) {
  return (
    <div className={`skeleton ${className}`} style={{ height, width }} aria-hidden="true" />
  );
}
