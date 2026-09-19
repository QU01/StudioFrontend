import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Clave que, al cambiar, reinicia el boundary (p. ej. el id del widget). */
  resetKey?: string;
  fallback?: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Error boundary de clase (React 18 y 19): un widget con datos raros nunca tumba la
 * página. Sin `componentDidCatch` ruidoso: el error se registra en consola y se pinta
 * el fallback.
 */
export class WidgetErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (typeof console !== "undefined") console.error("[quasar-render] widget falló:", error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        this.props.fallback ?? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-red-300">
            No se pudo renderizar este widget
          </div>
        )
      );
    }
    return this.props.children;
  }
}
