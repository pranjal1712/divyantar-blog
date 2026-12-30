import React from 'react';
import {reportClientError} from '../lib/errorReporting';
import {isPreviewDevEnvironment} from '../lib/previewEnv';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, errorMessage: null};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {hasError: true, errorMessage: error?.message || 'Unexpected error'};
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Unhandled UI error:', error, info?.componentStack);
    reportClientError(error, {
      source: 'ErrorBoundary',
      componentStack: info?.componentStack ?? undefined,
    });
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      const showDetail = isPreviewDevEnvironment() && this.state.errorMessage;
      return (
        <div className="flow flow-step" style={{minHeight: '100dvh'}}>
          <div className="flow-inner" style={{maxWidth: '460px', textAlign: 'center'}}>
            <div className="card">
              <h1 className="big" style={{fontSize: '22px'}}>
                Something went wrong
              </h1>
              <p className="cs" style={{marginTop: '8px'}}>
                Your details are safe. Reload the app to continue where you left off.
              </p>
              {showDetail && (
                <p className="errcode" style={{marginTop: '10px', wordBreak: 'break-word'}}>
                  {this.state.errorMessage}
                </p>
              )}
              <button
                type="button"
                className="btn"
                style={{marginTop: '18px'}}
                onClick={this.handleReload}
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
