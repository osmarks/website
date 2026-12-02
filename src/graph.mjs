// Dependency-free, build-time HTML/SVG line graphs.
export const DEFAULT_COLORS = ["#0057b8", "#b00020", "#006b3c", "#6f2da8", "#9a4d00"]
    .map((color, i) => `var(--graph-series-${i + 1}, ${color})`);

const escape = value => String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);
export const formatNumber = n => String(Number(n.toPrecision(5)));
const pct = t => `${t * 100}%`;
const style = css => `style="${escape(css)}"`;
const cssWidth = width => typeof width === "number" ? `${width}px` : width;

// Shared axis mapping: normalized coordinates, in increasing data order.
// A numeric tick count means evenly spaced ticks in transformed coordinates.
// An omitted count gives decade ticks on log axes, or six ticks on linear axes.
function axis(values, {min, max, scale, ticks, label}) {
    if (!["linear", "log"].includes(scale)) throw new Error(`Unknown scale: ${scale}`);
    const log = scale === "log";
    const valid = v => Number.isFinite(v) && (!log || v > 0);
    if (!values.every(valid)) throw new Error(`Invalid ${scale} axis data`);
    const transform = log ? Math.log10 : x => x;
    const inverse = log ? x => 10 ** x : x => x;
    if (min == null) min = values.reduce((a, b) => Math.min(a, b), Infinity);
    if (max == null) max = values.reduce((a, b) => Math.max(a, b), -Infinity);
    if (!valid(min) || !valid(max)) throw new Error(`Invalid ${scale} axis bounds`);
    if (min === max) {
        const d = log ? 0.5 : Math.abs(min) * 0.05 || 0.5;
        [min, max] = [inverse(transform(min) - d), inverse(transform(max) + d)];
    }
    const a = transform(min), b = transform(max);
    if (!(b > a) || !Number.isFinite(b - a)) throw new Error("Invalid axis range");
    const at = v => (transform(v) - a) / (b - a);

    if (ticks == null && log) {
        const first = Math.ceil(a - 1e-12), last = Math.floor(b + 1e-12);
        ticks = Array.from({length: Math.max(0, last - first + 1)}, (_, i) => 10 ** (first + i));
        if (ticks.length < 2) ticks = [min, max];
    } else if (!Array.isArray(ticks)) {
        const n = ticks ?? 6;
        if (!Number.isInteger(n) || n < 2) throw new Error("Tick count must be >= 2");
        ticks = Array.from({length: n}, (_, i) => inverse(a + (b - a) * i / (n - 1)));
    }
    if (!ticks.every(valid)) throw new Error("Invalid ticks");
    ticks = [...new Set(ticks)].sort((a, b) => a - b)
        .map(v => ({v, t: at(v)}))
        .filter(({t}) => t >= -1e-10 && t <= 1 + 1e-10)
        .map(({v, t}) => ({v, t: Math.max(0, Math.min(1, t)), label: label(v)}));
    return {min, max, at, ticks};
}

/**
 * series: { name: [[x, y], ...], ... }
 * xScale/yScale: "linear" or "log" (base 10)
 * xTicks/yTicks: count, explicit values, or undefined for automatic ticks
 * xBands: [{ from, to, label?, color?, opacity? }] (vertical shaded ranges)
 * legendLabels: optional map from series name to display label
 * Returns an HTML fragment. Height excludes the wrapping HTML legend.
 */
export function lineGraph(series, {
    width = "100%", height = 400,
    xMin, xMax, yMin, yMax,
    xScale = "linear", yScale = "linear",
    xTicks, yTicks, xLabel = formatNumber, yLabel = formatNumber,
    xTitle = "", yTitle = "", xGrid = true, yGrid = true,
    marginLeft = 64, marginRight = 16, marginTop = 16, marginBottom = 48,
    foreground = "var(--box-border, #000)",
    background = "var(--box-bg, #fff)",
    gridColor = null, colors = DEFAULT_COLORS,
    xBands = [], legend = true, legendLabels = {},
    description, className = "line-graph",
} = {}) {
    if (!gridColor) {
        gridColor = `color-mix(in hsl, ${foreground} 20%, ${background} 80%)`
    }

    const rows = Object.entries(series).filter(([, points]) => points.length);
    const points = rows.flatMap(([, points]) => points);
    if (!points.length || !colors.length) throw new Error("Expected nonempty series and colors");
    if (points.some(p => !Array.isArray(p) || p.length !== 2)) throw new Error("Expected [x, y] points");
    if (![height, marginLeft, marginRight, marginTop, marginBottom].every(v => Number.isFinite(v) && v >= 0) ||
        (typeof width === "number" && (!Number.isFinite(width) || width <= 0)))
        throw new Error("Invalid graph dimensions");
    const plotHeight = height - marginTop - marginBottom;
    const titleWidth = yTitle ? 20 : 0;
    const tickHeight = xTitle ? 24 : marginBottom;
    if (plotHeight <= 0 || marginLeft <= titleWidth || marginBottom < tickHeight)
        throw new Error("Plot too small for margins");

    const x = axis(points.map(p => p[0]), {min: xMin, max: xMax, scale: xScale, ticks: xTicks, label: xLabel});
    const y = axis(points.map(p => p[1]), {min: yMin, max: yMax, scale: yScale, ticks: yTicks, label: yLabel});
    const W = 1000, H = plotHeight;
    const sx = v => W * x.at(v), sy = v => H * (1 - y.at(v));
    const svg = [], keys = [];
    const line = (x1, y1, x2, y2, stroke, sw = 1) => svg.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${escape(stroke)}" stroke-width="${sw}" vector-effect="non-scaling-stroke"/>`
    );
    const swatch = (label, css) => `<span ${style("display:inline-flex;align-items:center;gap:6px;max-width:100%;min-width:0")}><span aria-hidden="true" ${style(`display:inline-block;width:23px;flex:none;${css}`)}></span><span ${style("overflow-wrap:anywhere")}>${escape(label)}</span></span>`;

    for (const {from, to, label, color = foreground, opacity = 0.08} of xBands) {
        if (![from, to, opacity].every(Number.isFinite) || from >= to || opacity < 0 || opacity > 1)
            throw new Error("Invalid x band");
        const lo = Math.max(from, x.min), hi = Math.min(to, x.max);
        if (lo >= hi) continue;
        svg.push(`<rect x="${sx(lo)}" y="0" width="${sx(hi) - sx(lo)}" height="${H}" fill="${escape(color)}" opacity="${opacity}"/>`);
        if (label) keys.push(swatch(label, `height:12px;background:${color};opacity:${opacity}`));
    }
    if (xGrid) for (const {t} of x.ticks) line(t * W, 0, t * W, H, gridColor);
    if (yGrid) for (const {t} of y.ticks) line(0, (1 - t) * H, W, (1 - t) * H, gridColor);

    const seriesKeys = [];
    rows.forEach(([name, points], i) => {
        const color = colors[i % colors.length];
        const coords = points.map(([x, y]) => `${sx(x)},${sy(y)}`);
        // Duplicate singletons so they have a round-capped stroke as a marker.
        if (coords.length === 1) coords.push(coords[0]);
        svg.push(`<polyline points="${coords.join(" ")}" fill="none" stroke="${escape(color)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" data-series="${escape(name)}"/>`);
        seriesKeys.push(swatch(Object.hasOwn(legendLabels, name) ? legendLabels[name] : name,
            `height:0;border-top:2px solid ${color}`));
    });
    line(0, 0, 0, H, foreground);
    line(0, H, W, H, foreground);

    // SVG only contains geometry; the outer grid and all text are ordinary HTML.
    const yLabels = y.ticks.map(({t, label}) =>
        `<span ${style(`position:absolute;right:6px;top:${pct(1-t)};transform:translateY(-50%);white-space:nowrap`)}>${escape(label)}</span>`).join("");
    const xLabels = x.ticks.map(({t, label}) => {
        const pos = t < 1e-10 ? "left:0" : t > 1 - 1e-10 ? "right:0" : `left:${pct(t)};transform:translateX(-50%)`;
        return `<span ${style(`position:absolute;top:6px;white-space:nowrap;${pos}`)}>${escape(label)}</span>`;
    }).join("");
    const alt = description ?? `${yTitle || "Y"} versus ${xTitle || "X"}. Series: ${rows.map(([name]) => name).join(", ")}.`;
    // incomprehensible.
    return `<div class="${escape(className)}" role="img" aria-label="${escape(alt)}" ${style(`width:${cssWidth(width)};max-width:100%;box-sizing:border-box;background:${background};color:${foreground};font-family:inherit;font-size:12px;line-height:1.3`)}>
<div ${style(`display:grid;grid-template-columns:${titleWidth}px ${marginLeft-titleWidth}px minmax(0,1fr) ${marginRight}px;grid-template-rows:${H}px ${tickHeight}px ${marginBottom-tickHeight}px;padding-top:${marginTop}px;box-sizing:border-box`)}>
${yTitle ? `<div class="line-graph-y-title" ${style("grid-column:1;grid-row:1;align-self:center;justify-self:center;writing-mode:vertical-rl;transform:rotate(180deg);text-align:center")}>${escape(yTitle)}</div>` : ""}
<div class="line-graph-y-labels" ${style("grid-column:2;grid-row:1;position:relative")}>${yLabels}</div>
<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="line-graph-plot" aria-hidden="true" ${style(`grid-column:3;grid-row:1;display:block;width:100%;height:${H}px;overflow:hidden;max-width:none`)}>
${svg.join("\n")}
</svg>
<div class="line-graph-x-labels" ${style("grid-column:3;grid-row:2;position:relative")}>${xLabels}</div>
${xTitle ? `<div class="line-graph-x-title" ${style("grid-column:3;grid-row:3;text-align:center;align-self:center")}>${escape(xTitle)}</div>` : ""}
</div>
${legend ? `<div class="line-graph-legend" ${style(`display:flex;flex-wrap:wrap;align-items:center;gap:5px 16px;padding:4px ${marginRight}px 8px ${marginLeft}px`)}>${[...seriesKeys, ...keys].join("\n")}</div>` : ""}
</div>`;
}
