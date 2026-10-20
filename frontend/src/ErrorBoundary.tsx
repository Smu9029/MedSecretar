import { Component, type ReactNode } from "react";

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
        <main className="loading-page" role="alert">
          <h1>Не удалось показать страницу</h1>
          <p>
            Перезагрузите приложение. Несохранённые изменения могут быть
            потеряны.
          </p>
          <button className="button primary" onClick={() => location.reload()}>
            Перезагрузить
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}
