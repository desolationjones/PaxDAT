// Automation mode: the track's lanes and a point editor for the selected pattern.
// Click to add a point, drag to move it, right-click to delete, Shift+drag to draw.

import {
  TICKS_PER_STEP, addAutomLane, automLanes, ccTarget, clamp, patternTicks, removeAutomLane, targetLabel, targetRange,
  type AutomationLane,
} from '@paxdat/core';
import { useEffect, useRef, useState } from 'react';
import { Encoder, Screen } from '../ui/Encoder';
import { useEditor } from '../session';

const H = 260;

export const AutomMode = ({ track, pattern }: { track: number; pattern: number }) => {
  const { doc, edit } = useEditor();
  const t = doc.project.tracks[track];
  const lanes = automLanes(doc.autom, track);
  const [laneIdx, setLaneIdx] = useState(0);
  const [newCc, setNewCc] = useState(1);
  const [grid, setGrid] = useState(TICKS_PER_STEP / 4);
  const [zoom, setZoom] = useState(32);
  useEffect(() => setLaneIdx((i) => Math.min(i, Math.max(0, lanes.length - 1))), [lanes.length]);
  const lane: AutomationLane | undefined = lanes[laneIdx];

  const el = (fn: (l: AutomationLane) => void) =>
    edit((d) => {
      const l = automLanes(d.autom, track)[laneIdx];
      if (l) fn(l);
    });

  return (
    <div className="mode">
      <div className="lanes-bar">
        {lanes.map((l, i) => (
          <button key={i} className={i === laneIdx ? 'active' : ''} onClick={() => setLaneIdx(i)}>
            {targetLabel(l.target)}
            <span className="muted small"> {l.patterns[pattern].points.length || ''}</span>
          </button>
        ))}
        <span className="add-lane">
          CC <input type="number" min={0} max={127} value={newCc} onChange={(e) => setNewCc(clamp(Number(e.target.value), 0, 127))} />
          <button
            onClick={() => {
              edit((d) => void addAutomLane(d.autom, track, ccTarget(newCc), null));
              setLaneIdx(lanes.length);
            }}
            disabled={lanes.some((l) => l.target.bytes[0] === 0 && l.target.bytes[5] === newCc)}
          >
            Add CC lane
          </button>
        </span>
      </div>

      {!lane ? (
        <p className="muted">Track {track + 1} has no automation lanes. Add a CC lane above.</p>
      ) : (
        <>
          <Screen title={`${targetLabel(lane.target)} · P${pattern + 1}`}>
            <Encoder
              label="INTERP" value={lane.patterns[pattern].flag} min={0} max={1} options={['STEPPED', 'SMOOTH']}
              format={(v) => (v ? 'SMOOTH' : 'STEP')} onChange={(v) => el((l) => void (l.patterns[pattern].flag = v))}
              title="Interpolate between points (smooth) or jump (stepped)"
            />
            <Encoder
              label="DEFAULT" value={lane.defaultValue ?? -1} min={-1} max={targetRange(lane.target)[1]}
              format={(v) => (v < 0 ? ['––', 'NONE'] : [String(v), 'LANE DEFAULT'])}
              onChange={(v) => el((l) => void (l.defaultValue = v < 0 ? null : v))}
              title="Value the lane returns to where a pattern has no points"
            />
            <Encoder
              label="GRID" value={[1, 12, 24, 48, 96].indexOf(grid)} min={0} max={4}
              options={['OFF', '1/4 STEP', '1/2 STEP', '1 STEP', '2 STEPS']}
              format={(v) => ['OFF', '1/4', '1/2', '1', '2'][v] + (v ? ' ST' : '')}
              onChange={(v) => setGrid([1, 12, 24, 48, 96][v])}
            />
            <Encoder label="ZOOM" value={zoom} min={8} max={96} format={(v) => [String(v), 'PX/STEP']} onChange={setZoom} />
          </Screen>
          <div className="actions">
            <button onClick={() => el((l) => void (l.patterns[pattern].points = []))} disabled={!lane.patterns[pattern].points.length}>
              Clear pattern {pattern + 1}
            </button>
            <button
              onClick={() => {
                if (confirm(`Delete the ${targetLabel(lane.target)} lane and all its points?`)) edit((d) => removeAutomLane(d.autom, track, laneIdx));
              }}
            >
              Delete lane
            </button>
            <span className="muted small">Click: add · drag: move · right-click: delete · Shift+drag: draw</span>
          </div>
          <PointEditor
            key={`${track}.${pattern}.${laneIdx}`}
            lane={lane}
            pattern={pattern}
            ticks={patternTicks(t, pattern)}
            grid={grid}
            ppt={zoom / TICKS_PER_STEP}
            onChange={(pts) => el((l) => void (l.patterns[pattern].points = pts))}
          />
        </>
      )}
    </div>
  );
};

type Pt = { position: number; value: number };

const PointEditor = ({
  lane, pattern, ticks, grid, ppt, onChange,
}: { lane: AutomationLane; pattern: number; ticks: number; grid: number; ppt: number; onChange: (p: Pt[]) => void }) => {
  const [lo, hi] = targetRange(lane.target);
  const pts = lane.patterns[pattern].points;
  const smooth = lane.patterns[pattern].flag === 1;
  const W = Math.max(ticks, ...pts.map((p) => p.position + 1)) * ppt + 40;
  const ref = useRef<SVGSVGElement>(null);
  const [live, setLive] = useState<Pt[] | null>(null);
  const [drag, setDrag] = useState<{ kind: 'move'; index: number } | { kind: 'draw' } | null>(null);
  const shown = live ?? pts;

  const at = (ev: { clientX: number; clientY: number }, free: boolean) => {
    const r = ref.current!.getBoundingClientRect();
    const tick = Math.max(0, (ev.clientX - r.left) / ppt);
    return {
      position: free || grid === 1 ? Math.round(tick) : Math.round(tick / grid) * grid,
      value: clamp(hi - ((ev.clientY - r.top) / H) * (hi - lo), lo, hi),
    };
  };
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const sorted = (a: Pt[]) => [...a].sort((p, q) => p.position - q.position);
  const near = (ev: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const yy = ev.clientY - r.top;
    return shown.findIndex((p) => Math.abs(p.position * ppt - x) < 6 && Math.abs(y(p.value) - yy) < 6);
  };

  let path = '';
  shown.forEach((p, i) => {
    const X = p.position * ppt;
    const Y = y(p.value);
    if (i === 0) path += `M0 ${Y} L${X} ${Y}`;
    else path += smooth ? ` L${X} ${Y}` : ` H${X} V${Y}`;
  });
  if (shown.length) path += ` H${W}`;

  return (
    <div className="autom">
      <svg
        ref={ref}
        width={W}
        height={H}
        onPointerDown={(ev) => {
          if (ev.button !== 0) return;
          (ev.target as Element).setPointerCapture?.(ev.pointerId);
          const i = near(ev);
          if (i >= 0) {
            setLive(pts);
            setDrag({ kind: 'move', index: i });
          } else if (ev.shiftKey) {
            setLive(pts);
            setDrag({ kind: 'draw' });
          } else {
            const p = at(ev, ev.altKey);
            onChange(sorted([...pts.filter((q) => q.position !== p.position), p]));
          }
        }}
        onPointerMove={(ev) => {
          if (!drag || !live) return;
          const p = at(ev, ev.altKey);
          if (drag.kind === 'move') setLive(live.map((q, i) => (i === drag.index ? p : q)));
          else setLive(sorted([...live.filter((q) => q.position !== p.position), p]));
        }}
        onPointerUp={() => {
          if (live) onChange(sorted(live));
          setLive(null);
          setDrag(null);
        }}
        onContextMenu={(ev) => {
          ev.preventDefault();
          const i = near(ev);
          if (i >= 0) onChange(pts.filter((_, k) => k !== i));
        }}
      >
        {Array.from({ length: Math.ceil(W / ppt / TICKS_PER_STEP) + 1 }, (_, s) => (
          <line key={s} x1={s * TICKS_PER_STEP * ppt} x2={s * TICKS_PER_STEP * ppt} y1={0} y2={H} className={s % 16 === 0 ? 'bar' : s % 4 === 0 ? 'beat' : 'step'} />
        ))}
        {lane.defaultValue !== null && <line x1={0} x2={W} y1={y(lane.defaultValue)} y2={y(lane.defaultValue)} className="default" />}
        <rect x={ticks * ppt} y={0} width={Math.max(0, W - ticks * ppt)} height={H} className="beyond" />
        <path d={path} className="curve" />
        {shown.map((p, i) => (
          <circle key={i} cx={p.position * ppt} cy={y(p.value)} r={4} className="pt">
            <title>{`step ${(p.position / TICKS_PER_STEP + 1).toFixed(2)} · ${p.value}`}</title>
          </circle>
        ))}
      </svg>
      <div className="muted small">{lo}–{hi} · {pts.length} point(s)</div>
    </div>
  );
};
