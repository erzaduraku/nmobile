
const Chips = ({ list, value, onPick }) => <div className="flex flex-wrap gap-2 mb-2">{list.map((c) => <button type="button" key={c} onClick={() => onPick(value === c ? '' : c)} className={`min-h-[40px] rounded-full px-3 text-sm font-bold border-2 ${value === c ? 'bg-brand border-brand text-white' : 'border-neutral-200 text-neutral-700'}`}>{c}</button>)}</div>

export default Chips
