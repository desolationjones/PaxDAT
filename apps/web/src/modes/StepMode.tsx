// Step mode: a piano roll for POLY/MPE/AFTR tracks and a lane grid for DRUM tracks.
// Click an empty cell to add a note, drag notes to move them, drag their right edge
// to change the length, right-click or double-click to delete. The left screen edits
// the selected notes, like the device's step mode.

import {
  MATH, ROLL, TICKS_PER_STEP, clamp, decodePayload, encodePayload, eventKind, getEvents, newMpeNote, newNote,
  noteName, patternTicks, setEvents, type DecodedPayload, type MpeEvent, type NoteEvent, type ProjectDoc, type Track,
} from '@paxdat/core';
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Encoder, Screen } from '../ui/Encoder';
import { useEditor } from '../session';
import { ticksLabel } from './TrackMode';

interface Item {
  e: NoteEvent;
  sel: boolean;
}

interface Row {
  key: number; // pitch, or drum lane index
  label: string;
  shade?: boolean;
}

type Drag =
  | { kind: 'move'; x0: number; y0: number; dt: number; dr: number; copy: boolean }
  | { kind: 'resize'; x0: number; dt: number }
  | { kind: 'band'; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { kind: 'velocity'; index: number };

const GRIDS: [string, number][] = [
  ['1/4 step', 12], ['1/3 step', 16], ['1/2 step', 24], ['1 step', 48], ['2 steps', 96], ['1 beat', 192], ['off', 1],
];

const ROW_H = 14;
const BLACK = [1, 3, 6, 8, 10];
/** Lanes top to bottom: row 16 … 9, then row 8 … 1 (lane index 7 = row 1). */
const DRUM_ROWS = [8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6, 7];

export const StepMode = ({ track, pattern }: { track: number; pattern: number }) => {
  const { doc, edit } = useEditor();
  const t = doc.project.tracks[track];
  const kind = eventKind(t);
  const isDrum = kind === 'drums';
  const events = getEvents<NoteEvent>(doc[kind], track, pattern);
  const [sel, setSel] = useState<number[]>([]);
  const [grid, setGrid] = useState(48);
  const [zoom, setZoom] = useState(32); // px per step
  const [drag, setDrag] = useState<Drag | null>(null);
  const [clip, setClip] = useState<{ events: NoteEvent[]; span: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);

  // selection is by index into the sorted list; reset when the pattern changes
  useEffect(() => setSel([]), [track, pattern]);
  const selected = sel.filter((i) => i < events.length);

  const ppt = zoom / TICKS_PER_STEP;
  const end = patternTicks(t, pattern);
  const lastEnd = events.reduce((m, e) => Math.max(m, e.position + decodePayload(e.payload).length), 0);
  const width = Math.max(end, lastEnd) * ppt + zoom * 4;

  const rows: Row[] = useMemo(
    () =>
      isDrum
        ? DRUM_ROWS.map((li) => ({ key: li, label: `${li < 8 ? 8 - li : 24 - li} ${t.lanes[li]?.name ?? ''}`, shade: li >= 8 }))
        : Array.from({ length: 128 }, (_, i) => 127 - i).map((p) => ({ key: p, label: noteName(p), shade: BLACK.includes(p % 12) })),
    [isDrum, t.lanes],
  );
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows]);
  const rowOf = (e: NoteEvent) => {
    const d = decodePayload(e.payload);
    return isDrum ? d.laneOrPad : d.pitch;
  };
  const height = rows.length * ROW_H;

  // scroll the piano roll to the notes (or to the device's view note) once per pattern
  useEffect(() => {
    const el = scroller.current;
    if (!el || isDrum) return;
    const pitches = events.map((e) => decodePayload(e.payload).pitch);
    const centre = pitches.length ? (Math.min(...pitches) + Math.max(...pitches)) / 2 : t.patterns[pattern]?.viewNote ?? 60;
    el.scrollTop = (127 - centre) * ROW_H - el.clientHeight / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, pattern, isDrum]);

  /** Apply an edit to this pattern's events; selection follows the edited items. */
  const update = (fn: (items: Item[], t: Track) => Item[]) => {
    let newSel: number[] = [];
    edit((d: ProjectDoc) => {
      const tt = d.project.tracks[track];
      const f = d[kind];
      const cur = getEvents<NoteEvent>(f, track, pattern).map((e, i) => ({ e, sel: selected.includes(i) }));
      const next = fn(cur, tt)
        .map((it, i) => [it, i] as const)
        .sort((a, b) => a[0].e.position - b[0].e.position || a[1] - b[1])
        .map(([it]) => it);
      newSel = next.flatMap((it, i) => (it.sel ? [i] : []));
      setEvents(f, track, pattern, next.map((it) => it.e));
    });
    setSel(newSel);
  };

  const snap = (tick: number, free: boolean) => (free || grid === 1 ? Math.round(tick) : Math.round(tick / grid) * grid);
  const snapDown = (tick: number, free: boolean) => (free || grid === 1 ? Math.floor(tick) : Math.floor(tick / grid) * grid);

  const at = (ev: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };

  const create = (pos: number, rowKey: number, tt: Track): NoteEvent => {
    const n = isDrum
      ? { position: pos, lane: rowKey, length: tt.newNoteLength || TICKS_PER_STEP }
      : { position: pos, pitch: rowKey };
    const base = kind === 'mpe' ? newMpeNote(tt, n) : newNote(tt, n);
    return {
      ...base,
      payload: {
        raw: encodePayload(base.payload.raw, { chance: tt.newChance, math: tt.newMath, roll: tt.newRoll }),
      },
    };
  };

  const withFields = (e: NoteEvent, f: Partial<DecodedPayload>, position?: number): NoteEvent => ({
    ...e,
    position: position ?? e.position,
    payload: { raw: encodePayload(e.payload.raw, f) },
  });

  // ------------------------------------------------------------------ pointer handling

  const onDown = (ev: RPointerEvent<SVGSVGElement>) => {
    if (ev.button !== 0) return;
    scroller.current?.focus({ preventScroll: true });
    const { x, y } = at(ev);
    const hit = hitTest(x, y);
    (ev.target as Element).setPointerCapture?.(ev.pointerId);
    if (hit) {
      const { index, edge } = hit;
      let s = selected;
      if (ev.shiftKey) s = s.includes(index) ? s.filter((i) => i !== index) : [...s, index];
      else if (!s.includes(index)) s = [index];
      setSel(s);
      if (edge && !isDrum) setDrag({ kind: 'resize', x0: x, dt: 0 });
      else setDrag({ kind: 'move', x0: x, y0: y, dt: 0, dr: 0, copy: ev.altKey || ev.ctrlKey || ev.metaKey });
    } else {
      setDrag({ kind: 'band', x0: x, y0: y, x1: x, y1: y, add: ev.shiftKey });
    }
  };

  const onMove = (ev: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const { x, y } = at(ev);
    if (drag.kind === 'move') {
      const free = ev.altKey && !drag.copy;
      setDrag({ ...drag, dt: snap((x - drag.x0) / ppt, free), dr: Math.round((y - drag.y0) / ROW_H) });
    } else if (drag.kind === 'resize') setDrag({ ...drag, dt: snap((x - drag.x0) / ppt, ev.altKey) });
    else if (drag.kind === 'band') setDrag({ ...drag, x1: x, y1: y });
  };

  const onUp = (ev: RPointerEvent<SVGSVGElement>) => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.kind === 'move' && (d.dt || d.dr)) {
      update((items) => {
        const moved = items.flatMap((it) => {
          if (!it.sel) return [it];
          const ri = (rowIndex.get(rowOf(it.e)) ?? 0) + d.dr;
          const row = rows[clamp(ri, 0, rows.length - 1)].key;
          const pos = clamp(it.e.position + d.dt, 0, 0xffff);
          const next = { e: withFields(it.e, isDrum ? { laneOrPad: row } : { pitch: row }, pos), sel: true };
          return d.copy ? [{ e: it.e, sel: false }, next] : [next];
        });
        return moved;
      });
    } else if (d.kind === 'resize' && d.dt) {
      update((items) =>
        items.map((it) => (it.sel ? { ...it, e: withFields(it.e, { length: Math.max(1, decodePayload(it.e.payload).length + d.dt) }) } : it)),
      );
    } else if (d.kind === 'band') {
      const moved = Math.abs(d.x1 - d.x0) > 3 || Math.abs(d.y1 - d.y0) > 3;
      if (moved) {
        const [xa, xb] = [Math.min(d.x0, d.x1), Math.max(d.x0, d.x1)];
        const [ya, yb] = [Math.min(d.y0, d.y1), Math.max(d.y0, d.y1)];
        const inBand = events.flatMap((e, i) => {
          const r = rect(e);
          return r.x < xb && r.x + r.w > xa && r.y < yb && r.y + r.h > ya ? [i] : [];
        });
        setSel(d.add ? [...new Set([...selected, ...inBand])] : inBand);
      } else if (!d.add) {
        // click on empty space: add a note
        const { x, y } = at(ev);
        const row = rows[Math.floor(y / ROW_H)];
        if (!row) return;
        const pos = snapDown(x / ppt, ev.altKey);
        update((items) => [...items.map((it) => ({ ...it, sel: false })), { e: create(pos, row.key, doc.project.tracks[track]), sel: true }]);
      }
    }
  };

  const rect = (e: NoteEvent, i?: number) => {
    const p = decodePayload(e.payload);
    let pos = e.position;
    let row = rowIndex.get(isDrum ? p.laneOrPad : p.pitch) ?? 0;
    let len = isDrum ? Math.min(p.length, TICKS_PER_STEP) : p.length;
    if (drag && i !== undefined && selected.includes(i)) {
      if (drag.kind === 'move') {
        pos = Math.max(0, pos + drag.dt);
        row = clamp(row + drag.dr, 0, rows.length - 1);
      } else if (drag.kind === 'resize') len = Math.max(1, len + drag.dt);
    }
    return { x: pos * ppt, y: row * ROW_H, w: Math.max(3, len * ppt), h: ROW_H - 1, p };
  };

  const hitTest = (x: number, y: number): { index: number; edge: boolean } | null => {
    for (let i = events.length - 1; i >= 0; i--) {
      const r = rect(events[i]);
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return { index: i, edge: x > r.x + r.w - 6 };
    }
    return null;
  };

  const removeAt = (x: number, y: number) => {
    const hit = hitTest(x, y);
    if (!hit) return;
    update((items) => items.filter((_, i) => i !== hit.index).map((it) => ({ ...it, sel: false })));
  };

  // ------------------------------------------------------------------ keyboard

  const onKey = (ev: React.KeyboardEvent) => {
    const mod = ev.ctrlKey || ev.metaKey;
    if (mod && ev.key.toLowerCase() === 'a') setSel(events.map((_, i) => i));
    else if (mod && ev.key.toLowerCase() === 'c' && selected.length) copySel();
    else if (mod && ev.key.toLowerCase() === 'x' && selected.length) {
      copySel();
      update((items) => items.filter((it) => !it.sel));
    } else if (mod && ev.key.toLowerCase() === 'v' && clip) paste();
    else if (mod && ev.key.toLowerCase() === 'd' && selected.length) duplicate();
    else if (ev.key === 'Delete' || ev.key === 'Backspace') update((items) => items.filter((it) => !it.sel));
    else if (ev.key === 'Escape') setSel([]);
    else if (selected.length && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
      const step = (ev.key === 'ArrowUp' ? -1 : 1) * (ev.shiftKey && !isDrum ? 12 : 1);
      update((items) =>
        items.map((it) => {
          if (!it.sel) return it;
          const row = rows[clamp((rowIndex.get(rowOf(it.e)) ?? 0) + step, 0, rows.length - 1)].key;
          return { ...it, e: withFields(it.e, isDrum ? { laneOrPad: row } : { pitch: row }) };
        }),
      );
    } else if (selected.length && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      const g = grid === 1 ? 1 : grid;
      const dt = (ev.key === 'ArrowLeft' ? -g : g) * (ev.shiftKey ? 4 : 1);
      update((items) => items.map((it) => (it.sel ? { ...it, e: { ...it.e, position: clamp(it.e.position + dt, 0, 0xffff) } } : it)));
    } else return;
    ev.preventDefault();
  };

  const copySel = () => {
    const chosen = selected.map((i) => events[i]);
    const start = Math.min(...chosen.map((e) => e.position));
    const stop = Math.max(...chosen.map((e) => e.position + decodePayload(e.payload).length));
    const span = Math.ceil((stop - start) / TICKS_PER_STEP) * TICKS_PER_STEP;
    setClip({ events: chosen.map((e) => ({ ...e, position: e.position - start })), span });
  };

  const paste = () => {
    if (!clip) return;
    // after the selection, else at the start of the pattern
    const anchor = selected.length
      ? Math.ceil(Math.max(...selected.map((i) => events[i].position + 1)) / TICKS_PER_STEP) * TICKS_PER_STEP
      : 0;
    update((items) => [
      ...items.map((it) => ({ ...it, sel: false })),
      ...clip.events.map((e) => ({ e: structuredClone({ ...e, position: e.position + anchor }), sel: true })),
    ]);
  };

  const duplicate = () => {
    const chosen = selected.map((i) => events[i]);
    const start = Math.min(...chosen.map((e) => e.position));
    const stop = Math.max(...chosen.map((e) => e.position + decodePayload(e.payload).length));
    const span = Math.ceil((stop - start) / TICKS_PER_STEP) * TICKS_PER_STEP;
    update((items) => [
      ...items.map((it) => ({ ...it, sel: false })),
      ...items.filter((it) => it.sel).map((it) => ({ e: structuredClone({ ...it.e, position: it.e.position + span }), sel: true })),
    ]);
  };

  // ------------------------------------------------------------------ left screen

  const first = selected.length ? decodePayload(events[selected[0]].payload) : null;
  const firstPos = selected.length ? events[selected[0]].position : 0;
  const setAll = (f: (d: DecodedPayload, e: NoteEvent) => Partial<DecodedPayload> & { position?: number }) =>
    update((items) =>
      items.map((it) => {
        if (!it.sel) return it;
        const { position, ...rest } = f(decodePayload(it.e.payload), it.e);
        return { ...it, e: withFields(it.e, rest, position) };
      }),
    );
  const micro = (pos: number) => {
    // µTIME: offset from the nearest step, −24…+23 ticks = ±50 %
    const step = Math.round(pos / TICKS_PER_STEP) * TICKS_PER_STEP;
    return pos - step;
  };

  const screen = (
    <Screen
      title={selected.length ? `${selected.length} NOTE${selected.length > 1 ? 'S' : ''} SELECTED` : `TRACK ${track + 1} · P${pattern + 1} · ${events.length} NOTES`}
    >
      {isDrum ? (
        <Encoder
          label="LANE" value={first?.laneOrPad ?? 7} min={0} max={15} disabled={!first}
          format={(v) => [t.lanes[v]?.name ?? `#${v}`, `ROW ${v < 8 ? 8 - v : 24 - v}`]}
          onChange={(v) => setAll(() => ({ laneOrPad: v }))}
        />
      ) : (
        <Encoder
          label="NOTE" value={first?.pitch ?? 60} min={0} max={127} coarse={12} disabled={!first}
          format={(v) => [noteName(v), String(v)]}
          onChange={(v) => first && setAll((d) => ({ pitch: clamp(d.pitch + v - first.pitch, 0, 127) }))}
          title="Moves every selected note by the same interval"
        />
      )}
      <Encoder
        label="VELOCITY" value={first?.velocity ?? 100} min={1} max={127} disabled={!first} defaultValue={100}
        onChange={(v) => setAll(() => ({ velocity: v }))}
      />
      <Encoder
        label="LENGTH" value={first?.length ?? 48} min={1} max={0xffff} fine={TICKS_PER_STEP / 4} coarse={TICKS_PER_STEP}
        disabled={!first} defaultValue={TICKS_PER_STEP} format={(v) => [ticksLabel(v), `${v} ticks`]}
        onChange={(v) => setAll(() => ({ length: v }))}
      />
      <Encoder
        label="µTIME" value={micro(firstPos)} min={-24} max={23} disabled={!first} defaultValue={0}
        format={(v) => [`${v > 0 ? '+' : ''}${Math.round((v / TICKS_PER_STEP) * 100)}%`, `${v} ticks`]}
        onChange={(v) => setAll((_, e) => ({ position: Math.max(0, Math.round(e.position / TICKS_PER_STEP) * TICKS_PER_STEP + v) }))}
        title="Offset from the step, ±50 %"
      />
      <Encoder
        label="CHANCE" value={first?.chance ?? 100} min={0} max={100} disabled={!first} defaultValue={100}
        format={(v) => [`${v}`, '%']} onChange={(v) => setAll(() => ({ chance: v }))}
      />
      <Encoder
        label="ROLL" value={first?.roll ?? 0} min={0} max={ROLL.length - 1} disabled={!first} defaultValue={0}
        options={ROLL.map((r) => r || '––')} format={(v) => ROLL[v] || '––'}
        onChange={(v) => setAll(() => ({ roll: v }))}
      />
      <Encoder
        label="MATH" value={first?.math ?? 23} min={0} max={MATH.length - 1} disabled={!first} defaultValue={23}
        options={MATH.map((m) => m || '––')} format={(v) => MATH[v] || '––'}
        onChange={(v) => setAll(() => ({ math: v }))}
      />
      <Encoder
        label={first?.disabled ? 'MUTED' : 'REL VELO'} value={first?.releaseVelocity ?? 0} min={0} max={127} disabled={!first}
        format={(v) => [String(v), 'NOTE-OFF VEL']} onChange={(v) => setAll(() => ({ releaseVelocity: v }))}
        title="Release (note-off) velocity"
      />
    </Screen>
  );

  // ------------------------------------------------------------------ render

  const band = drag?.kind === 'band' ? drag : null;
  const steps = Math.ceil(width / zoom);
  return (
    <div className="mode step">
      {screen}
      <div className="toolbar">
        <label>
          Grid{' '}
          <select value={grid} onChange={(e) => setGrid(Number(e.target.value))}>
            {GRIDS.map(([l, v]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Zoom <input type="range" min={8} max={96} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <button onClick={() => update((items) => items.filter((it) => !it.sel))} disabled={!selected.length}>Delete</button>
        <button onClick={duplicate} disabled={!selected.length} title="Ctrl+D">Duplicate</button>
        <button onClick={copySel} disabled={!selected.length} title="Ctrl+C">Copy</button>
        <button onClick={paste} disabled={!clip} title="Ctrl+V: after the selection, or at the start">Paste</button>
        <span className="muted small">
          Click: add · drag: move (Alt: off-grid, Ctrl: copy) · edge: length · right-click: delete · Shift: add to selection · arrows: nudge
        </span>
      </div>
      <div className="roll" ref={scroller} tabIndex={0} onKeyDown={onKey} style={isDrum ? { height: height + 18, minHeight: 0 } : undefined}>
        <div className="roll-inner" style={{ height, width: width + 64 }}>
          <div className="keys" style={{ height }}>
            {rows.map((r, i) => (
              <div key={r.key} className={`key${r.shade ? ' black' : ''}${!isDrum && r.key % 12 === 0 ? ' c' : ''}`} style={{ top: i * ROW_H, height: ROW_H }}>
                {isDrum || r.key % 12 === 0 ? r.label : ''}
              </div>
            ))}
          </div>
          <svg
            ref={svg}
            className="grid"
            width={width}
            height={height}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onContextMenu={(ev) => {
              ev.preventDefault();
              const { x, y } = at(ev);
              removeAt(x, y);
            }}
            onDoubleClick={(ev) => {
              const { x, y } = at(ev);
              removeAt(x, y);
            }}
          >
            {rows.map((r, i) => (r.shade ? <rect key={r.key} x={0} y={i * ROW_H} width={width} height={ROW_H} className="shade" /> : null))}
            {Array.from({ length: steps + 1 }, (_, s) => (
              <line key={s} x1={s * zoom} x2={s * zoom} y1={0} y2={height} className={s % 16 === 0 ? 'bar' : s % 4 === 0 ? 'beat' : 'step'} />
            ))}
            <rect x={end * ppt} y={0} width={Math.max(0, width - end * ppt)} height={height} className="beyond" />
            {events.map((e, i) => {
              const r = rect(e, i);
              const on = selected.includes(i);
              return (
                <g key={i} className={`note${on ? ' sel' : ''}${r.p.disabled ? ' muted' : ''}${e.position >= end ? ' late' : ''}`}>
                  <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={2} style={{ opacity: 0.35 + (r.p.velocity / 127) * 0.65 }} />
                  {r.p.chance < 100 && <circle cx={r.x + 5} cy={r.y + r.h / 2} r={2.5} className="flag" />}
                  {r.p.roll > 0 && <rect x={r.x + r.w - 8} y={r.y + 3} width={4} height={r.h - 6} className="flag" />}
                </g>
              );
            })}
            {band && (
              <rect
                className="band"
                x={Math.min(band.x0, band.x1)} y={Math.min(band.y0, band.y1)}
                width={Math.abs(band.x1 - band.x0)} height={Math.abs(band.y1 - band.y0)}
              />
            )}
          </svg>
        </div>
      </div>
      <VelocityLane events={events} selected={selected} ppt={ppt} width={width} onSet={(index, v) => {
        const targets = selected.includes(index) ? selected : [index];
        update((items) => items.map((it, i) => (targets.includes(i) ? { ...it, e: withFields(it.e, { velocity: v }) } : it)));
      }} />
      {kind === 'mpe' && (
        <p className="muted small">
          MPE/AFTR notes: per-note curves are kept as recorded; new notes get the device's default one-point curves.
          {' '}{(events as MpeEvent[]).filter((e) => e.curves.some((c) => c.points.length > 1)).length} note(s) carry recorded curves.
        </p>
      )}
    </div>
  );
};

const VelocityLane = ({
  events, selected, ppt, width, onSet,
}: { events: NoteEvent[]; selected: number[]; ppt: number; width: number; onSet: (index: number, v: number) => void }) => {
  const H = 60;
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ index: number; v: number } | null>(null);
  const value = (ev: { clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return clamp(127 - ((ev.clientY - r.top) / H) * 127, 1, 127);
  };
  return (
    <div className="velocity">
      <div className="velocity-label">VELOCITY</div>
      <svg
        ref={ref}
        width={width}
        height={H}
        onPointerMove={(ev) => drag && setDrag({ ...drag, v: value(ev) })}
        onPointerUp={() => {
          if (drag) onSet(drag.index, drag.v);
          setDrag(null);
        }}
      >
        {events.map((e, i) => {
          const d = decodePayload(e.payload);
          const v = drag && (drag.index === i || (selected.includes(drag.index) && selected.includes(i))) ? drag.v : d.velocity;
          const h = (v / 127) * H;
          return (
            <rect
              key={i}
              x={e.position * ppt}
              y={H - h}
              width={5}
              height={h}
              className={selected.includes(i) ? 'sel' : ''}
              onPointerDown={(ev) => {
                (ev.target as Element).setPointerCapture?.(ev.pointerId);
                setDrag({ index: i, v: value(ev) });
              }}
            />
          );
        })}
      </svg>
    </div>
  );
};
