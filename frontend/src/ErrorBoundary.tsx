import { Component, type ReactNode } from "react";
import LoadingScreen from "./LoadingScreen";

/** Keep a rendering failure recoverable without exposing clinical data in logs. */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <LoadingScreen
          active={false}
          error="Не удалось открыть страницу."
          detail="Несохранённые изменения могут быть потеряны."
        />
      );
    }
    return this.props.children;
  }
}
