import { Component, type ErrorInfo, type ReactNode } from "react";
import { saveDemo } from "@/lib/storage";

/** Last resort. An unfinished payment is stored separately and is never touched from here. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("RoboMesh crashed", error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="crash">
        <h1>RoboMesh stopped working</h1>
        <p>Reload to carry on where you were. If it happens again, start with a fresh mesh. A payment in progress is kept either way.</p>
        <div className="task-actions">
          <button type="button" className="btn primary" onClick={() => location.reload()}>Reload</button>
          <button type="button" className="btn" onClick={() => { saveDemo(null); location.reload(); }}>Start with a fresh mesh</button>
        </div>
      </main>
    );
  }
}
