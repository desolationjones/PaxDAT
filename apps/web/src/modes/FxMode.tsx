// Effects: the track's 8 FX slots. Parameter names come from the file itself; values
// are shown as stored (the firmware's display scaling isn't decoded for every effect).

import { fxName, type FxParam, type FxSlot } from '@paxdat/core';
import { Encoder } from '../ui/Encoder';
import { useEditor } from '../session';

export const FxMode = ({ track, pattern }: { track: number; pattern: number }) => {
  const { doc, edit } = useEditor();
  const t = doc.project.tracks[track];
  const slots = t.fx.slots
    .map((s, i) => ({ s, i }))
    .filter((x): x is { s: FxSlot; i: number } => x.s !== null)
    .sort((a, b) => a.s.position - b.s.position);

  const setParam = (slot: number, pi: number, fn: (p: FxParam) => void) =>
    edit((d) => {
      const s = d.project.tracks[track].fx.slots[slot];
      if (s) fn(s.params[pi]);
    });

  return (
    <div className="mode">
      <p className="muted small">
        Values are the stored numbers. Changing a value also sets its live value, so the effect starts from it.
        A ● marks a value locked for pattern {pattern + 1}; editing then changes the lock. Add or remove effects on the device.
      </p>
      {!slots.length && <p className="muted">No effects on track {track + 1}.</p>}
      <div className="fx-slots">
        {slots.map(({ s, i }) => {
          const onOff = s.params.find((p) => p.idx === 0xff);
          const on = onOff ? onOff.value !== 0 : true;
          return (
            <section key={i} className={`fx${on ? '' : ' off'}`}>
              <header>
                <span>{s.position + 1}. {fxName(s.type)}</span>
                {onOff && (
                  <button
                    className={on ? 'active' : ''}
                    onClick={() => edit((d) => {
                      const sl = d.project.tracks[track].fx.slots[i]!;
                      const p = sl.params[s.params.indexOf(onOff)];
                      p.value = p.liveValue = on ? 0 : 1;
                      sl.liveOff = on ? 1 : 0; // 1 when the live ON/OFF value is 0 (FORMAT §3.3)
                    })}
                  >
                    {on ? 'ON' : 'OFF'}
                  </button>
                )}
              </header>
              <div className="enc-grid">
                {s.params.map((p, pi) =>
                  p.idx === 0xff ? null : (
                    <Encoder
                      key={pi}
                      label={p.name.toUpperCase()}
                      value={p.locks[pattern] ?? p.value}
                      min={0}
                      max={0xffff}
                      format={(v) => [String(v), p.locks[pattern] !== null ? `● LOCK P${pattern + 1}` : p.liveValue !== p.value ? `live ${p.liveValue}` : '']}
                      onChange={(v) => setParam(i, pi, (q) => {
                        if (q.locks[pattern] !== null) q.locks[pattern] = v;
                        else q.value = q.liveValue = v;
                      })}
                    >
                      {p.locks[pattern] !== null && (
                        <button
                          className="unlock"
                          title="Remove this pattern's lock"
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onClick={() => setParam(i, pi, (q) => void (q.locks[pattern] = null))}
                        >
                          ✕
                        </button>
                      )}
                    </Encoder>
                  ),
                )}
              </div>
              {s.type === 0 && (
                <div className="muted small">
                  {s.modRoutes.filter((m) => m.source || m.target).length} mod route(s) set
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
