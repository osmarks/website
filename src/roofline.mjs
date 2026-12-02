import { lineGraph, formatNumber } from "./graph.mjs";
import { applyMetricPrefix } from "./util.mjs";

// Bandwidth in GB/s, peak compute in TFLOP/s, intensity in FLOP/byte.
// Kept the original export name for compatibility; returns HTML, not bare SVG.
export function rooflineGraph(series, {
    xMin = 0.1, xMax = 10000, yMin = 0.001, yMax = 1000,
    decodeRange = [1, 4], // null disables the decode annotation
    xBands = [],
    ...options
} = {}) {
    const positive = n => Number.isFinite(n) && n > 0;
    if (![xMin, xMax, yMin, yMax].every(positive) || xMin >= xMax || yMin >= yMax)
        throw new Error("Invalid roofline axis bounds");
    if (decodeRange != null && (!Array.isArray(decodeRange) || decodeRange.length !== 2 ||
        !decodeRange.every(positive) || decodeRange[0] >= decodeRange[1]))
        throw new Error("Invalid decodeRange");

    const rows = Object.entries(series);
    const curves = Object.fromEntries(rows.map(([name, {bandwidth, compute}]) => {
        if (!positive(bandwidth) || !positive(compute)) throw new Error("Expected positive bandwidth and compute");
        const b = bandwidth / 1000; // GB/s × FLOP/byte → GFLOP/s → TFLOP/s
        const ridge = compute / b;
        const xs = [xMin, ...(xMin < ridge && ridge < xMax ? [ridge] : []), xMax];
        // In log-log coordinates these are exact straight segments.
        // The common SVG viewport clips them to the requested y range.
        return [name, xs.map(x => [x, Math.min(compute, b * x)])];
    }));
    const legendLabels = Object.fromEntries(rows.map(([name, {bandwidth, compute}]) =>
        [name, `${name}: ${formatNumber(bandwidth)} GB/s, ${formatNumber(compute)} TFLOP/s`]));
    const bands = [...xBands];
    if (decodeRange) {
        const [from, to] = decodeRange;
        bands.unshift({from, to, label: `Single-stream decode`});
    }

    return lineGraph(curves, {
        marginLeft: 78,
        xLabel: n => n >= 1000 ? `${formatNumber(n / 1000)}k` : formatNumber(n),
        xTitle: "Arithmetic intensity (FLOPs/byte)",
        yTitle: "Compute throughput (TFLOP/s)",
        legendLabels,
        className: "line-graph roofline-graph",
        description: "Theoretically achievable compute versus arithmetic intensity.",
        ...options,
        xMin, xMax, yMin, yMax, xScale: "log", yScale: "log", xBands: bands,
    });
}
