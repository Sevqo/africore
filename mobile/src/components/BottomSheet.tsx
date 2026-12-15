import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function BottomSheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="m-sheet-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="m-sheet">
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-sheet-header">
          <h2 className="m-sheet-title">{title}</h2>
          <button
            type="button"
            className="m-icon-btn"
            aria-label="Close"
            onClick={onClose}
            style={{ width: 34, height: 34 }}
          >
            <X size={17} />
          </button>
        </div>
        <div className="m-sheet-body">{children}</div>
        {footer && <div className="m-sheet-footer">{footer}</div>}
      </div>
    </div>
  );
}
