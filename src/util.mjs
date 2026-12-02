const metricPrefixes = ["", "k", "M", "G", "T", "P", "E", "Z", "Y"]
for (const [k, v] of Object.entries(["m", "μ", "n", "p", "f", "a", "z", "y"])) {
    metricPrefixes[-k - 1] = v
}
export const applyMetricPrefix = (x, unit="", overrideMaxFractionDigits=Infinity) => {
    let log = Math.log10(x)
    let exp = x !== 0 ? Math.floor(log / 3) : 0
    let val = x / Math.pow(10, exp * 3)
    return (exp !== 0 ? val.toFixed(Math.min(3 - (log - exp * 3), overrideMaxFractionDigits)) : val) + metricPrefixes[exp] + unit
}
