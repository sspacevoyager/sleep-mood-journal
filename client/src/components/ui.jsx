export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && <div className="card-head">{title && <h2>{title}</h2>}{action}</div>}
      {children}
    </section>
  );
}

export function Seg({ options, value, onChange, label, labelledBy, allowDeselect, small, className = '' }) {
  return (
    <div className={`seg ${small ? 'seg-sm' : ''} ${className}`} role="group" aria-label={label} aria-labelledby={labelledBy}>
      {options.map(o => (
        <button key={String(o.v)} type="button" aria-pressed={value === o.v} title={o.title}
          aria-label={o.title && o.title !== o.t ? `${o.t}: ${o.title}` : undefined}
          className={o.color ? 'colored' : ''} style={o.color ? { '--mc': o.color } : undefined}
          onClick={() => onChange(allowDeselect && value === o.v ? null : o.v)}>{o.t}</button>
      ))}
    </div>
  );
}

export function Scale({ name, scale, value, onChange }) {
  const cur = scale.opts.find(o => o.v === value);
  return (
    <div className="field">
      <span className="lbl" id={`lbl-${name}`}>{scale.label}</span>
      <Seg options={scale.opts} value={value} onChange={onChange} labelledBy={`lbl-${name}`} allowDeselect />
      <span className="cap">{cur ? cur.title : ' '}</span>
    </div>
  );
}

export function Level({ lvl, children }) {
  return <span className={`lvl ${lvl.cls}`}><span className="dot" />{children ?? lvl.label}</span>;
}

export function Tile({ k, v, s, tone }) {
  return <div className="tile"><div className="k">{k}</div><div className={`v ${tone || ''}`}>{v}</div>{s && <div className="s">{s}</div>}</div>;
}

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };
export const Icon = {
  moon: () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path {...P} d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /></svg>,
  book: () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path {...P} d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v16H6.5A1.5 1.5 0 0 0 5 20.5v-16Z" /><path {...P} d="M5 20.5A1.5 1.5 0 0 0 6.5 22H19M9 7.5h6M9 11h4" /></svg>,
  chart: () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path {...P} d="M4 20h16M7 16v-5M12 16V6M17 16v-8" /></svg>,
  check: () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect {...P} x="3.5" y="3.5" width="17" height="17" rx="4" /><path {...P} d="m8 12 3 3 5-6" /></svg>,
  gear: () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle {...P} cx="12" cy="12" r="3" /><path {...P} d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" /></svg>,
  x: () => <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path {...P} d="M6 6l12 12M18 6 6 18" /></svg>
};
