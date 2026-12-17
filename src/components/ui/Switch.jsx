// Toggle chip with icon (on/off switch look)
const Switch = ({ on, onClick, icon: I, label, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    disabled={disabled}
    onClick={onClick}
    className={`flex items-center gap-1.5 rounded-xl border-2 px-3 py-2 text-sm font-bold disabled:opacity-40 ${on ? 'border-brand bg-brand-soft text-brand' : 'border-neutral-200 text-neutral-500'}`}
  >
    <I size={15} /> {label}
    <span className={`ml-1 w-7 h-4 rounded-full relative transition ${on ? 'bg-brand' : 'bg-neutral-300'}`}>
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${on ? 'left-3.5' : 'left-0.5'}`} />
    </span>
  </button>
)

export default Switch
