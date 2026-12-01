import { useGame } from "../store";
import { CheckIcon, CloseIcon, SparklesIcon } from "./icons";

export function Toasts() {
  const toasts = useGame((state) => state.toasts);
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          <span className="toast-icon" aria-hidden="true">
            {toast.tone === "success" ? (
              <CheckIcon size={15} />
            ) : toast.tone === "warn" ? (
              <CloseIcon size={15} />
            ) : (
              <SparklesIcon size={15} />
            )}
          </span>
          <span>{toast.text}</span>
        </div>
      ))}
    </div>
  );
}
