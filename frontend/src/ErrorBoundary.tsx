import { tr } from "./i18n";
import { Component, type ReactNode } from "react";
import LoadingScreen from "./LoadingScreen";

// Clinical content must not be logged on render failure.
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
          error={tr("Не удалось открыть страницу.")}
          detail={tr("Несохранённые изменения могут быть потеряны.")}
        />
      );
    }
    return this.props.children;
  }
}
