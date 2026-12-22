import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { monthIndex } from "../../domain/retirement/premium-calendar";

export type ChartSeries = {
  readonly label: string;
  readonly color: string;
  readonly values: readonly (number | null)[];
  readonly dashed?: boolean;
  readonly dashPattern?: string;
  readonly primary?: boolean;
  readonly endTestId?: string;
  readonly detail?: boolean;
  readonly tooltipOnly?: boolean;
  readonly jump?: { readonly month: string; readonly before: number; readonly after: number };
  readonly band?: {
    readonly from: readonly (number | null)[];
    readonly to: readonly (number | null)[];
    readonly side?: "positive" | "negative";
  };
};

type AnnualChart = {
  axisLabel: string;
  age: (month: string, opening: boolean) => number | null;
};
type MonthlyChart = AnnualChart & {
  secondary?: boolean;
  openingLabel?: string;
  capitalComparison?: boolean;
  eventValue?: number | null;
  phases?: readonly { from: string; label: string }[];
  describeLinked?: (index: number) => string;
};
type AnnualSelection = { index: number; source: "mouse" | "touch" | "range" };

const shortMoney = new Intl.NumberFormat("de-DE", { notation: "compact", maximumFractionDigits: 1 });
const axisNumber = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });
const money = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const percent = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 2 });
export const monthLabel = (month: string) => month.slice(5) + "/" + month.slice(0, 4);
export const chartMoney = (cents: number) => money.format((cents === 0 ? 0 : cents) / 100);

function scaleFor(series: readonly ChartSeries[], isPercent: boolean, bandsUsePlotCoordinates: boolean) {
  if (isPercent) return { low: 0, high: 100, ticks: [0, 20, 40, 60, 80, 100] };
  const values = series.flatMap(({ values, band, jump, tooltipOnly }) => {
    if (tooltipOnly) return [];
    const coordinates = band ? [...band.from, ...band.to.map((value, i) => {
      const base = band.from[i];
      if (value === null || base === null || !band.side) return value;
      return band.side === "positive" ? Math.max(base, value) : Math.min(base, value);
    })] : [];
    return (bandsUsePlotCoordinates && band ? coordinates : [...values, ...coordinates, ...(jump ? [jump.before, jump.after] : [])])
      .filter(value => value !== null);
  });
  const min = Math.min(0, ...values), max = Math.max(0, ...values);
  const range = Math.max(max - min, 100);
  const unit = 10 ** Math.floor(Math.log10(range / 4));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * unit >= range / 5) ?? 10) * unit;
  const low = Math.floor(min / step) * step, high = Math.max(step, Math.ceil(max / step) * step);
  return { low, high, ticks: Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step) };
}

// Split diverging areas where the balance crosses the cumulative contributions.
function signedBandPath(band: NonNullable<ChartSeries["band"]>, x: (i: number) => number, y: (value: number) => number) {
  const path: string[] = [];
  for (let i = 1; i < band.to.length; i++) {
    const [from, to, previousFrom, previousTo] = [band.from[i], band.to[i], band.from[i - 1], band.to[i - 1]];
    if (from === null || to === null || previousFrom === null || previousTo === null) continue;
    const direction = band.side === "positive" ? 1 : -1;
    const previous = direction * (previousTo - previousFrom), current = direction * (to - from);
    if (previous <= 0 && current <= 0) continue;
    const start = x(i - 1), end = x(i);
    if (previous >= 0 && current >= 0) {
      path.push(`M${start} ${y(previousFrom)} L${start} ${y(previousTo)} L${end} ${y(to)} L${end} ${y(from)} Z`);
    } else {
      const fraction = previous / (previous - current);
      const crossing = `${start + fraction * (end - start)} ${y(previousFrom + fraction * (from - previousFrom))}`;
      path.push(previous > 0
        ? `M${start} ${y(previousFrom)} L${start} ${y(previousTo)} L${crossing} Z`
        : `M${crossing} L${end} ${y(to)} L${end} ${y(from)} Z`);
    }
  }
  return path.join(" ");
}

export function PremiumChart({ title, months, series, isPercent = false, selected, inspect, eventMonth, moveEvent, compact = false, annual, monthly }: {
  title: string; months: readonly string[]; series: readonly ChartSeries[]; isPercent?: boolean;
  selected?: number | null; inspect?: (index: number | null) => void; eventMonth?: string;
  moveEvent?: (month: string) => void; compact?: boolean; annual?: AnnualChart; monthly?: MonthlyChart;
}) {
  const id = useId(), svg = useRef<SVGSVGElement>(null);
  const yearControl = useRef<HTMLLabelElement>(null);
  const pendingTouch = useRef<number | null>(null);
  const lastMouse = useRef<{ x: number; y: number } | null>(null);
  const linkedMonths = Boolean(monthly);
  const responsive = Boolean(annual) || linkedMonths;
  const [tableOpen, setTableOpen] = useState(false);
  const [size, setSize] = useState({ width: 900, height: 250 });
  const hasData = months.length > 0 && series.some(line => line.values.some(value => value !== null));
  useEffect(() => {
    const element = svg.current;
    if (!responsive || !element || !hasData) return;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) setSize(current => current.width === width && current.height === height ? current : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [responsive, hasData]);
  const [local, setLocal] = useState<number | null>(null);
  const [focus, setFocus] = useState(false);
  const dragPointer = useRef<number | null>(null);
  const dragIndex = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [legacyDrag, setLegacyDrag] = useState<number | null>(null);
  const endDrag = useMemo(() => () => {
    const pointer = dragPointer.current;
    dragPointer.current = null;
    dragIndex.current = null;
    setDragging(false);
    setLegacyDrag(null);
    if (pointer !== null && svg.current?.hasPointerCapture(pointer)) svg.current.releasePointerCapture(pointer);
  }, []);
  const [annualSelection, setAnnualSelection] = useState<AnnualSelection | null>(null);
  useEffect(() => {
    if (!responsive || !hasData) return;
    const dismiss = () => {
      pendingTouch.current = null;
      setAnnualSelection(null);
      if (linkedMonths) { endDrag(); setFocus(false); inspect?.(null); }
    };
    const dismissOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    const dismissOutside = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      const surface = linkedMonths ? svg.current?.closest(".avd-linked-plots") : svg.current;
      if (!surface?.contains(target) && !yearControl.current?.contains(target)) dismiss();
    };
    // Observe dismissal without cancelling the focused control's key or pointer event.
    document.addEventListener("keydown", dismissOnEscape, true);
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => {
      document.removeEventListener("keydown", dismissOnEscape, true);
      document.removeEventListener("pointerdown", dismissOutside, true);
    };
  }, [responsive, hasData, linkedMonths, inspect, endDrag]);
  const active = annual ? annualSelection?.index ?? null : legacyDrag ?? (inspect ? selected ?? null : local);
  const setIndex = (index: number | null) => inspect ? inspect(index) : setLocal(index);
  const width = responsive ? size.width : 900, height = responsive ? size.height : compact ? 157 : 250;
  const left = responsive ? (width < 400 ? 55 : 66) : 65;
  const right = width - (responsive ? 12 : 22), top = responsive ? 11 : 13, bottom = height - 30;
  const last = months.length - 1;
  const index = active === null ? null : Math.min(Math.max(active, 0), last);
  const { low, high, ticks } = scaleFor(series, isPercent, responsive);
  const offsets = annual ? months.map((month, i) => i === 0 ? 0 : monthIndex(month) - monthIndex(months[0]) + 1) : null;
  const x = (i: number) => left + (right - left) * (offsets?.[i] ?? i) / Math.max(1, offsets?.[last] ?? last);
  const y = (value: number) => bottom - (bottom - top) * (value - low) / (high - low);
  const details = series.filter(line => line.detail !== false);
  const format = (value: number | null | undefined) => value == null ? "Offen" : isPercent ? percent.format(value / 100) : chartMoney(value);
  const periodLabel = (index: number) => !annual ? (index === 0 && monthly?.openingLabel || monthLabel(months[index]))
    : index === 0 ? `Start · ${monthLabel(months[index])}`
      : months[index].endsWith("-12") ? months[index].slice(0, 4) : monthLabel(months[index]);
  const event = eventMonth ? months.indexOf(eventMonth) : -1;
  const marker = legacyDrag ?? event;
  const phaseMarkers = monthly?.phases?.map(phase => ({ ...phase, index: months.indexOf(phase.from) }))
    .filter(phase => phase.index >= 0) ?? [];
  const tickCount = responsive && width < 470 ? 4 : 6;
  const tickMonths = [...new Set(Array.from({ length: tickCount }, (_, i) => Math.round(last * i / (tickCount - 1))))]
    .filter(i => !responsive || i === 0 || i === last || (x(i) - left >= 74 && right - x(i) >= 66));
  const pointAge = (i: number) => (annual ?? monthly)?.age(months[i], Boolean(annual && i === 0)) ?? null;
  const locate = (clientX: number) => {
    const bounds = svg.current!.getBoundingClientRect();
    const position = ((clientX - bounds.left) * width / bounds.width - left) / (right - left);
    if (!offsets) return Math.max(0, Math.min(last, Math.round(position * last)));
    const target = position * offsets[last];
    return offsets.reduce((nearest, offset, i) => Math.abs(offset - target) < Math.abs(offsets[nearest] - target) ? i : nearest, 0);
  };
  function selectWithMouse(e: PointerEvent<SVGSVGElement>, clicked = false) {
    const previous = lastMouse.current;
    if (!clicked && previous?.x === e.clientX && previous.y === e.clientY) return;
    lastMouse.current = { x: e.clientX, y: e.clientY };
    const next = locate(e.clientX);
    setAnnualSelection(current => current?.source === "mouse" && current.index === next ? current : { index: next, source: "mouse" });
  }
  const keyIndex = (e: KeyboardEvent, current: number) => {
    const next = ({ ArrowLeft: current - 1, ArrowDown: current - 1, ArrowRight: current + 1, ArrowUp: current + 1,
      Home: 0, End: last, PageUp: current + (annual ? 5 : 12), PageDown: current - (annual ? 5 : 12) })[e.key];
    if (next === undefined) return null;
    e.preventDefault();
    return Math.max(0, Math.min(last, next));
  };
  function moveCrash(next: number) {
    if (dragIndex.current === next) return;
    dragIndex.current = next;
    if (next !== event) moveEvent?.(months[next]);
  }
  function inPlot(e: PointerEvent<SVGSVGElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    const plotX = (e.clientX - bounds.left) * width / bounds.width;
    const plotY = (e.clientY - bounds.top) * height / bounds.height;
    return plotX >= left && plotX <= right && plotY >= top && plotY <= bottom;
  }
  if (!hasData) return null;
  const primary = series.find(line => line.primary);
  const selectedBalance = index === null ? null : primary?.values[index];
  const age = index === null ? null : pointAge(index);
  const lines = series.filter(line => !line.band && !line.tooltipOnly);
  const plotLines = annual ? lines.filter(line => !line.primary).concat(lines.filter(line => line.primary)) : lines;
  const showEndValues = annual && lines.some(line => line.dashed);
  const comparison = monthly?.capitalComparison && event >= 0 && primary?.jump ? primary.jump : null;
  const reference = comparison ? lines.find(line => line !== primary) : null;
  const coordinate = (i: number, value: number) => `${x(i)},${y(value)}`;
  const monthPoint = (value: number | null, i: number) => value === null ? [] : [coordinate(i, value)];
  const hasGap = comparison && reference && primary && (comparison.before !== comparison.after ||
    primary.values.some((value, i) => i >= event && value !== reference.values[i]));
  const differencePoints = hasGap && reference && primary && comparison
    ? [coordinate(event, comparison.before), ...reference.values.slice(event).flatMap((value, i) => monthPoint(value, event + i)),
      ...primary.values.slice(event).flatMap((value, i) => monthPoint(value, event + i)).reverse(), coordinate(event, comparison.after)]
    : [];
  return <figure className={annual ? "avd-chart avd-chart-annual" : monthly ? "avd-chart avd-chart-monthly" : "avd-chart"} aria-labelledby={id + "-title"}>
    <div className="avd-chart-heading"><figcaption id={id + "-title"}>{title}</figcaption>
      {event >= 0 && moveEvent && <span className="avd-chart-event-label">Crashmonat {monthLabel(months[marker])} · Marker ziehbar</span>}
    </div>
    {!monthly?.secondary && <ul className="avd-chart-legend">{(annual ? lines : series.filter(line => !line.tooltipOnly)).map(line => <li key={line.label}
      className={line.primary ? "avd-chart-primary" : undefined}>
      <i aria-hidden="true" className={line.band ? "avd-band-swatch" : line.dashPattern === "2 4" ? "avd-dotted" : line.dashed ? "avd-dashed" : ""} style={{ color: line.color }} />
      {annual ? <span>{line.label}</span> : line.label}
      {showEndValues && <b data-testid={line.endTestId}>{format(line.values[last])}</b>}
    </li>)}</ul>}
    {(annual || monthly) && <div className="avd-chart-axis-label">{(annual ?? monthly)?.axisLabel}</div>}
    {phaseMarkers.length > 0 && <ul className="avd-stress-phases" aria-label="Modellierte Anlagephasen">
      {phaseMarkers.map(({ from, label }) => <li key={from}><b>{monthLabel(from)}</b> {label}</li>)}
    </ul>}
    <div className="avd-chart-surface">
      <svg ref={svg} className={compact ? "avd-chart-compact" : moveEvent ? "avd-chart-draggable" : undefined}
        data-dragging={dragging || undefined} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"
        onPointerDown={responsive || moveEvent ? e => {
          if (e.button !== 0 || !e.isPrimary) return;
          const handle = (e.target as Element).closest(".avd-event-grab");
          if (moveEvent && (handle || monthly && e.pointerType === "mouse" && inPlot(e))) {
            dragPointer.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDragging(true);
            if (monthly) {
              setIndex(null);
              if (!handle) moveCrash(locate(e.clientX));
            } else {
              const next = locate(e.clientX);
              setLegacyDrag(next);
              setIndex(next);
            }
            return;
          }
          if (!responsive) return;
          if (e.pointerType === "mouse") {
            if (annual) selectWithMouse(e, true);
            else setIndex(locate(e.clientX));
          }
          else pendingTouch.current = e.pointerId;
        } : undefined}
        onPointerUp={responsive || moveEvent ? e => {
          if (dragPointer.current === e.pointerId) {
            const next = locate(e.clientX);
            if (monthly && dragIndex.current !== null) moveCrash(next);
            if (!monthly) moveEvent?.(months[next]);
            endDrag();
            if (!monthly || e.pointerType !== "mouse") setIndex(next);
            return;
          }
          if (e.pointerType === "mouse" || pendingTouch.current !== e.pointerId) return;
          pendingTouch.current = null;
          const hit = document.elementFromPoint(e.clientX, e.clientY);
          if (!e.currentTarget.contains(hit)) return;
          const next = locate(e.clientX);
          if (annual) setAnnualSelection(current => current?.source === "touch" && current.index === next ? null : { index: next, source: "touch" });
          else setIndex(index === next ? null : next);
        } : undefined}
        onPointerCancel={responsive || moveEvent ? e => {
          if (dragPointer.current === e.pointerId) endDrag();
          if (pendingTouch.current === e.pointerId) pendingTouch.current = null;
        } : undefined}
        onLostPointerCapture={moveEvent ? e => { if (dragPointer.current === e.pointerId) endDrag(); } : undefined}
        onPointerMove={e => {
          if (dragPointer.current === e.pointerId) {
            const next = locate(e.clientX);
            if (monthly) moveCrash(next);
            else { setLegacyDrag(next); setIndex(next); }
            return;
          }
          if (e.pointerType !== "mouse" || dragPointer.current !== null || monthly && e.buttons !== 0) return;
          if (annual) selectWithMouse(e);
          else {
            const previous = lastMouse.current;
            if (monthly && previous?.x === e.clientX && previous.y === e.clientY) return;
            lastMouse.current = { x: e.clientX, y: e.clientY };
            setIndex(locate(e.clientX));
          }
        }}
        onPointerLeave={e => {
          if (annual) {
            if (e.pointerType !== "mouse") return;
            lastMouse.current = null;
            setAnnualSelection(current => current?.source === "mouse" ? null : current);
          } else if ((!linkedMonths || e.pointerType === "mouse") && !focus && dragPointer.current === null) {
            lastMouse.current = null;
            setIndex(null);
          }
        }}>
        {responsive && <rect width={width} height={height} fill="transparent" pointerEvents="all" />}
        {phaseMarkers.map((phase, i) => <rect key={phase.from} className="avd-stress-phase" data-phase={i + 1}
          x={x(phase.index)} y={top} width={x(phaseMarkers[i + 1]?.index ?? last) - x(phase.index)}
          height={bottom - top} />)}
        {ticks.map(tick => <g key={tick}><line x1={left} x2={right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? "avd-axis" : "avd-gridline"} />
          <text x={left - (annual ? 9 : 10)} y={y(tick) + 4} textAnchor="end">{isPercent ? tick + " %" : annual
            ? Math.abs(tick) >= 1e5 && Math.abs(tick) < 1e8 ? `${axisNumber.format(tick / 1e5)} Tsd.` : shortMoney.format(tick / 100)
            : shortMoney.format(tick / 100) + " €"}</text></g>)}
        {tickMonths.map((i, position) => <text key={i} x={x(i)} y={height - 8}
          className={!annual && position % 2 === 1 && position !== tickMonths.length - 1 ? "avd-minor-tick" : undefined}
          textAnchor={position === 0 ? "start" : position === tickMonths.length - 1 ? "end" : "middle"}>{annual && i === 0 && width < 470 ? monthLabel(months[i]) : periodLabel(i)}</text>)}
        <defs>
          <clipPath id={id + "-plot"}><rect x={left - 3} y={top - 3} width={right - left + 6} height={bottom - top + 6} /></clipPath>
          {series.filter(line => line.band?.side === "negative").map(line =>
            <pattern key={line.label} id={id + "-loss"} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
              <rect width="7" height="7" fill={line.color} opacity=".10" />
              <line x1="0" x2="0" y1="0" y2="7" stroke={line.color} strokeWidth="1.25" opacity=".65" />
            </pattern>)}
        </defs>
        <g clipPath={`url(#${id}-plot)`}>
        {series.filter(line => line.band).map(line => {
          const band = line.band!;
          if (band.side) return <path key={line.label} data-band={band.side} d={signedBandPath(band, x, y)}
            fill={band.side === "negative" ? `url(#${id}-loss)` : line.color} />;
          const segments: number[][] = [];
          band.to.forEach((value, i) => {
            if (value === null || band.from[i] === null) return;
            if (i === 0 || band.to[i - 1] === null || band.from[i - 1] === null) segments.push([]);
            segments.at(-1)!.push(i);
          });
          return <g key={line.label}>{segments.map((part, i) => <polygon key={i}
            points={[...part.map(p => `${x(p)},${y(band.to[p]!)}`), ...part.slice().reverse().map(p => `${x(p)},${y(band.from[p]!)}`)].join(" ")}
            fill={line.color} fillOpacity={annual ? ".36" : ".24"} />)}</g>;
        })}
        {comparison && reference && <g aria-hidden="true">
          {hasGap && <polygon className="avd-stress-gap" points={differencePoints.join(" ")} />}
          <polyline className="avd-stress-shared-path" fill="none" strokeWidth="2.4" points={[
            ...reference.values.slice(0, hasGap ? event : undefined).flatMap(monthPoint),
            ...(hasGap ? [coordinate(event, comparison.before)] : []),
          ].join(" ")} />
        </g>}
        {(!comparison || hasGap) && plotLines.map(line => {
          const parts: number[][] = [];
          line.values.forEach((value, i) => {
            if (value === null || comparison && i < event) return;
            if (i === (comparison ? event : 0) || line.values[i - 1] === null) parts.push([]);
            parts.at(-1)!.push(i);
          });
          return <g key={line.label}>{parts.map((part, i) => {
            const points = part.flatMap(p => {
              const jump = line.jump;
              const balance = `${x(p)},${y(line.values[p]!)}`;
              if (jump?.month === months[p]) return [coordinate(p, jump.before), coordinate(p, jump.after), balance];
              if (comparison && p === event) return [coordinate(p, comparison.before), balance];
              return [balance];
            }).join(" ");
            return <g key={i}>
              {part.length === 1 && !line.jump ? <circle cx={x(part[0])} cy={y(line.values[part[0]]!)} r="4" fill={line.color} /> : <polyline points={points}
                fill="none" stroke={line.color} strokeWidth={line.primary ? "3.2" : annual ? "1.75" : "2.4"}
                strokeDasharray={line.dashPattern ?? (line.dashed ? "6 5" : undefined)} vectorEffect="non-scaling-stroke" />}
              {annual && part.includes(last) && part.length > 1 &&
                <circle cx={x(last)} cy={y(line.values[last]!)} r={line.primary ? 4 : 2.8} fill={line.color} stroke="white" />}
            </g>;
          })}</g>;
        })}
        </g>
        {index !== null && <line x1={x(index)} x2={x(index)} y1={top} y2={bottom} className="avd-crosshair" />}
        {index !== null && selectedBalance != null &&
          <circle className="avd-chart-selected-point" cx={x(index)} cy={y(selectedBalance)} r="5.5" fill={primary?.color} stroke="white" strokeWidth="2" />}
        {marker >= 0 && <g>
          <line x1={x(marker)} x2={x(marker)} y1={top} y2={bottom} className="avd-event" />
          {moveEvent ? <g className="avd-event-handle">
            {!monthly && <circle cx={x(marker)} cy={top + 5} r="5" className="avd-event-dot" />}
            {monthly && <>
            <rect x={x(marker) - 13} y={top} width={26} height={21} rx="6" className="avd-event-dot" />
            <path d={`M${x(marker) - 3} ${top + 6}v9m6 -9v9`} />
            </>}
            <rect x={x(marker) - 13} y={top} width={26} height={bottom - top} fill="transparent"
              className="avd-event-grab" data-testid="avd-crash-marker" />
          </g> : !monthly ? <circle cx={x(marker)} cy={top + 5} r="5" className="avd-event-dot" />
            : monthly.eventValue != null && <circle cx={x(marker)} cy={y(monthly.eventValue)}
            r="5" className="avd-event-dot avd-stress-equity-point" data-value={monthly.eventValue}>
            <title>Aktienquote vor dem Crash: {format(monthly.eventValue)}</title>
          </circle>}
        </g>}
      </svg>
      {index !== null && <div aria-hidden="true" className="avd-chart-tooltip"
        style={responsive ? { "--avd-chart-point": `${x(index) / width * 100}%` } as CSSProperties : { left: `${x(index) / width * 100}%` }}
        data-align={(responsive ? x(index) > width / 2 : index > last / 2) ? "left" : "right"}>
        <strong>{periodLabel(index)}{age !== null && <small>{age} Jahre</small>}</strong>
        {details.map(line => <span key={line.label} className={line.primary ? "avd-chart-primary" : undefined}>
          {responsive ? <span>{line.label}</span> : line.label}<b>{format(line.values[index])}</b>
        </span>)}
      </div>}
    </div>
    <div className="avd-chart-tools">
    {!monthly?.secondary && <label ref={responsive ? yearControl : undefined} className="avd-chart-keyboard">{annual ? "Jahreswerte erkunden" : "Monatswerte erkunden"}
      <input type="range" aria-label={`${annual ? "Jahreswerte" : "Monatswerte"} erkunden · ${title}`} min={0} max={Math.max(0, last)} value={index ?? last}
        aria-valuetext={`${periodLabel(index ?? last)}. ${pointAge(index ?? last) !== null ? pointAge(index ?? last) + " Jahre. " : ""}${details.map(line => line.label + " " + format(line.values[index ?? last])).join(". ")}${monthly?.describeLinked?.(index ?? last) ?? ""}`}
        onFocus={() => {
          if (annual) setAnnualSelection(current => current ?? { index: last, source: "range" });
          else { setFocus(true); setIndex(index ?? last); }
        }}
        onBlur={() => {
          if (annual) setAnnualSelection(current => current?.source === "range" ? null : current);
          else { setFocus(false); setIndex(null); }
        }}
        onKeyDown={e => {
          const next = keyIndex(e, index ?? last);
          if (next !== null) {
            if (annual) setAnnualSelection({ index: next, source: "range" });
            else setIndex(next);
          }
        }}
        onChange={e => {
          const next = Number(e.target.value);
          if (annual) setAnnualSelection({ index: next, source: "range" });
          else setIndex(next);
        }} />
    </label>}
    {!annual && <details className="avd-chart-alternative" onToggle={monthly ? e => setTableOpen(e.currentTarget.open) : undefined}><summary>Wertetabelle · {title}</summary>
      {(!monthly || tableOpen) && <div className="avd-table-scroll" tabIndex={0} role="region" aria-label={title}>
        <table><thead><tr><th scope="col">Monat</th>{details.map(line => <th key={line.label} scope="col">{line.label}</th>)}</tr></thead>
          <tbody>{months.map((month, i) => <tr key={month}><th scope="row">{i === 0 && monthly?.openingLabel || monthLabel(month)}</th>
            {details.map(line => <td key={line.label}>{format(line.values[i])}</td>)}</tr>)}</tbody></table>
      </div>}
    </details>}
    </div>
  </figure>;
}
