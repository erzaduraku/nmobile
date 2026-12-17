import { Component } from 'react'
import { reportError } from '@/lib/errors.js'

// Catches render errors of its children so one broken screen does not take the whole app down.
// `name` says where it sits (used in the report); change `key` to reset it, e.g. when the editor step changes.
export default class ErrorBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error) {
    reportError(error, 'boundary:' + (this.props.name || 'app'))
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className={'p-6 text-center flex flex-col justify-center gap-3 max-w-sm mx-auto ' + (this.props.fullScreen ? 'min-h-full' : 'min-h-[50vh]')}>
        <h2 className="text-xl font-extrabold">Diçka shkoi keq</h2>
        <button className="btn-red" onClick={() => this.setState({ failed: false })}>
          Provo sërish
        </button>
        <button className="btn-light" onClick={() => location.reload()}>
          Rifillo aplikacionin
        </button>
      </div>
    )
  }
}
