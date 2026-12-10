import { Component } from 'react'

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
    this.handleReload = this.handleReload.bind(this)
    this.handleDismiss = this.handleDismiss.bind(this)
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('VYRA stopped unexpectedly.', error, info)
  }

  handleReload() {
    window.location.reload()
  }

  handleDismiss() {
    this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-obsidian px-6 text-center">
        <span className="mono-label text-danger">SESSION INTERRUPTED</span>
        <div className="max-w-[420px]">
          <h1 className="font-display text-[26px] leading-[1.1] tracking-[-0.02em] text-cloud">
            The studio hit an unexpected frame.
          </h1>
          <p className="mt-4 text-[13px] leading-relaxed text-steel">
            Your clips never leave this machine, and the draft is saved locally when storage
            allows. Reload to pick up where you left off, or try dismissing the error.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={this.handleReload}
            className="mono-label border border-cloud/40 bg-cloud px-4 py-3 text-obsidian transition-colors hover:bg-white"
          >
            Reload studio
          </button>
          <button
            type="button"
            onClick={this.handleDismiss}
            className="mono-label border border-hairline px-4 py-3 text-steel transition-colors hover:border-hairline-strong hover:text-cloud"
          >
            Dismiss
          </button>
        </div>
        <p className="mono-meta max-w-[460px] break-words text-[9px] text-steel/35">
          {error?.message || 'Unknown renderer error.'}
        </p>
      </div>
    )
  }
}
