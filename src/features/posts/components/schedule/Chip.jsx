const Chip = ({ on, disabled, onClick, children, className = '' }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`rounded-2xl border-2 font-bold disabled:opacity-30 ${on ? 'border-brand bg-brand text-white' : 'border-neutral-200 text-neutral-700'} ${className}`}
  >
    {children}
  </button>
)

export default Chip
