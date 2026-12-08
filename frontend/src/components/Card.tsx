import React from 'react';

export interface CardProps {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export function Card({
  children,
  className = '',
  style,
  ...props
}: CardProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className' | 'style'>) {
  return (
    <div className={`card ${className}`} style={style} {...props}>
      {children}
    </div>
  );
}

export interface CardHeaderProps {
  title?: string;
  subtitle?: string;
  children?: React.ReactNode;
  className?: string;
}

export function CardHeader({
  title,
  subtitle,
  children,
  className = '',
  ...props
}: CardHeaderProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className'>) {
  return (
    <div className={`card-header ${className}`} {...props}>
      <div>
        {title && <h3 className="card-title">{title}</h3>}
        {subtitle && <p className="card-subtitle">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export interface CardContentProps {
  children?: React.ReactNode;
  className?: string;
}

export function CardContent({
  children,
  className = '',
  ...props
}: CardContentProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className'>) {
  return <div className={`card-content ${className}`} {...props}>{children}</div>;
}

export interface CardFooterProps {
  children?: React.ReactNode;
  className?: string;
}

export function CardFooter({
  children,
  className = '',
  ...props
}: CardFooterProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'children' | 'className'>) {
  return <div className={`card-footer ${className}`} {...props}>{children}</div>;
}
