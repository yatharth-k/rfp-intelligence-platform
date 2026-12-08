import { createContext, useCallback, useContext, useState, ReactNode } from 'react';
import { AlertCircle, CheckCircle, X } from 'lucide-react';

export type ToastVariant = 'default' | 'success' | 'warning' | 'destructive';

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
}

interface ToastContextValue {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, 'id'>) => string;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
let toastId = 0;

const ICON: Record<ToastVariant, ReactNode> = {
  default: <AlertCircle size={16} />,
  success: <CheckCircle size={16} />,
  warning: <AlertCircle size={16} />,
  destructive: <AlertCircle size={16} />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (toast: Omit<Toast, 'id'>) => {
      const id = String(++toastId);
      const newToast: Toast = { ...toast, id, duration: toast.duration ?? 4000 };
      setToasts((prev) => [...prev, newToast]);
      if (newToast.duration && newToast.duration > 0) {
        setTimeout(() => {
          removeToast(id);
        }, newToast.duration);
      }
      return id;
    },
    [removeToast],
  );

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}
      <ToastList toasts={toasts} removeToast={removeToast} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}

interface ToastListProps {
  toasts: Toast[];
  removeToast: (id: string) => void;
}

function ToastList({ toasts, removeToast }: ToastListProps) {
  return (
    <div className="toast-container" aria-live="polite" role="region" aria-label="Notifications">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`toast toast-${t.variant ?? 'default'}`}
          role="alert"
          aria-label={t.title}
        >
          <span className="toast-icon">{ICON[t.variant ?? 'default']}</span>
          <div className="toast-content">
            <div className="toast-title">{t.title}</div>
            {t.description && <div className="toast-description">{t.description}</div>}
          </div>
          <button
            className="toast-close"
            onClick={() => removeToast(t.id)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
