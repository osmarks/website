---
title: So you want a cheap ML workstation
description: Now focusing on LLM inference.
created: 25/02/2024
updated: 03/12/2026
slug: mlrig
katex: true
tags: ["hardware", "ai"]
---
::: epigraph attribution=@jckarter link=https://twitter.com/jckarter/status/1441441401439358988
Programmers love talking about the “bare metal”, when in fact the logic board is composed primarily of plastics and silicon oxides.
:::

In these dark times, we all want to use big LLMs, and perhaps other [big neural nets](http://www.incompleteideas.net/IncIdeas/BitterLesson.html), but OpenAI, Anthropic and Google are annoying (in different ways), and DRAM and other computer components are very expensive. What are we to do? Using other providers and APIs is possible, of course, but unpleasant[^2]. It's fundamentally less economical to run locally (because of batching and duty cycle), but it's still possible. The key characteristics to worry about in your hardware are:

- Memory (CPU RAM/VRAM) capacity - this determines what you can fit.
    - If one pool of memory is too small you can [bring in data from others](#offload-strategies) (for example, CPU RAM to VRAM, or disks to CPU RAM), but limited bandwidth between them is usually a bottleneck (~64GB/s at most for CPU to GPU).
    - For GPUs and desktop CPUs, this is ~10GB-100GB.
    - Server platforms can support hundreds of gigabytes, but expensively.
    - Quantization of models, and for training optimizations like QLoRA, can reduce memory requirements, but not indefinitely, and these are already assumed most of the time.
- Memory bandwidth (to compute) - how fast you can get data (model weights) to where the matrices are multiplied.
    - Modern consumer GPUs have memory bandwidth of ~400GB/s to ~2TB/s.
    - Modern desktop CPUs have memory bandwidth of <100GB/s with all channels populated.
    - Modern server CPUs have memory bandwidth of <~500GB/s per CPU socket.
    - Modern SSDs can read at ~10GB/s.
- Compute performance - how fast arithmetic operations are.
    - There are lots of different kinds of "FLOP" (floating point operation): historically the relevant figures would have been FP16 or BF16 with FP32/TF32/FP16 accumulation, but now various FP8 and sometimes even FP4 formats can be useful.
    - The highest-end datacentre accelerators can do ~5PFLOP/s at the useful precisions.
    - Modern consumer GPUs can do ~500TFLOP/s.
    - Older accessible GPUs can do ~200TFLOP/s.
    - A modern desktop CPU can do ~10TFLOP/s.

"Arithmetic intensity" is the ratio compute performance / memory bandwidth, which cancels to FLOPs/byte. This is a property of workloads or of compute hardware (strictly, for hardware, it's called "machine balance"), describing how much computation has to be done per unit data loaded either to perform the task or to keep the compute units busy, respectively.

Generally, LLM "prefill"/"prompt processing" - that is, "reading" your input in parallel and converting it into K/V cache (internal states representing it for the model) - has high arithmetic intensity, because one copy of the weights is loaded for all of the input tokens at once, so it runs as fast as compute allows. Conversely, "decode"/"generation" - generating output, token-by-token - has low arithmetic intensity (usually about 1 to 4: ~2 FLOPs/token/parameter and 4-16 bits per parameter), because it runs on a single token at a time, so it runs as fast as necessary weights can be loaded from memory. When a workload's arithmetic intensity is lower than the hardware's machine balance, it's called memory-bandwidth-bound; when it's higher, it's compute-bound. When they aren't terrible-Python-code-bound or latency-bound, non-LLM ML workloads are generally compute-bound, because these tend to use smaller models and can usually be rescaled more flexibly for the available hardware. Symbolically:

$\text{decode t/s} < \frac{\text{memory bandwidth}}{\text{bytes read per token}}$, where $\text{bytes read per token}\approx\text{active parameters} \cdot \text{quantization bytes per parameter}$.

$\text{prefill t/s} < \frac{\text{compute throughput}}{\text{FLOPs per token}}$ where $\text{FLOPs per token}\approx\text{active parameters} \cdot 2$.

The smallest useful LLMs for modern agent systems require ~25GB of memory, and in practice I think you want at least 30 tokens per second for a bearable experience, because of long (~10k tokens) chains of thought. Because of Mixture of Experts sparsity, they don't load all of this for each token (usually ~3GB of active parameters, increasing sublinearly as model size goes up to ~50GB for the biggest models). If you want to run multiple streams at the same time (batching), a consequence of this is that you generally won't get anywhere near linear scaling, whereas you would (roughly) with a dense (non-MoE) model, because different inputs require different expert data to be loaded[^3]. Longer prompts/more context consume additional memory (for K/V caching), but this is not a big effect at local scale with the newest architectures.

This is illustrated in this roofline diagram, which shows how much compute is achievable at various arithmetic intensities on various hardware[^5]:

```build-js
import { rooflineGraph } from "./roofline.mjs";

export default rooflineGraph({
    "Recent desktop CPU": { bandwidth: 80, compute: 10 },
    "Consumer GPU":  { bandwidth: 1000, compute: 500 },
    "~2020 server CPU":  { bandwidth: 200, compute: 10 }, // sketchy, depends on precision and such
}, {
    decodeRange: [1, 4],
    height: 400,
});
```

Your serious options are:

<div class="wider">
<table>
<tr>
<th>Option</th>
<th>Cost</th>
<th>Jankiness</th>
<th>Compute</th>
<th>Memory bandwidth</th>
<th>Memory capacity</th>
<th>Expandability</th>
</tr>

<tr>
<td>Consumer desktop with single GPU</td>
<td>Low</td>
<td>Low</td>
<td>Medium</td>
<td>Medium</td>
<td>Low</td>
<td>Medium</td>
</tr>

<tr>
<td>Consumer desktop with [two GPUs](#multi-gpu)</td>
<td>Medium</td>
<td>Low</td>
<td>Medium</td>
<td>Medium</td>
<td>Medium</td>
<td>Low</td>
</tr>

<tr>
<td>Unified memory computer</td>
<td>Medium</td>
<td>Low</td>
<td>Low</td>
<td>Low</td>
<td>High</td>
<td>Low</td>
</tr>
<tr><td colspan=7>(e.g. [Strix Halo](https://www.amd.com/en/blogs/2025/amd-ryzen-ai-max-395-processor-breakthrough-ai-.html), [DGX Spark](https://www.nvidia.com/en-us/products/workstations/dgx-spark/), [Mac Studio](https://www.apple.com/mac-studio/) (higher bandwidth))</td></tr>

<tr>
<td>[Server](#server-platforms), potentially with GPU(s)</td>
<td>Medium</td>
<td>Medium</td>
<td>Low</td>
<td>Medium</td>
<td>High</td>
<td>High</td>
</tr>

<tr>
<td>[Many](#multi-gpu) consumer/workstation GPUs</td>
<td>High</td>
<td>High</td>
<td>High</td>
<td>High</td>
<td>Medium</td>
<td>High</td>
</tr>

<tr>
<td>Higher-end used [datacentre accelerators](#datacentre-cards)</td>
<td>High</td>
<td>High</td>
<td>High</td>
<td>High</td>
<td>Medium</td>
<td>High</td>
</tr>

</table>
</div>

The exact part lists and pricing are sensitive to your local markets and global conditions. Consult your AIs.

## Details

### Do not fear hardware (much)

If you mostly touch software, you might be worried about interacting with the physical world, such as by buying and assembling computer hardware. Don't be. Desktop computer hardware is heavily standardized, and assembly of a computer from parts can easily be done in a few hours by anyone with functional fine motor control and a screwdriver (there are many free high-quality guides available). Non-exotic part selections can be automatically checked for compatibility [by PCPartPicker](https://pcpartpicker.com/), and many online communities (e.g. [r/buildapc](https://www.reddit.com/r/buildapc/)) offer free human review. LLMs can also do this now.

### Software support

A previous version of this guide recommended using only Nvidia GPUs, because only Nvidia had robust software support. This is somehow still true[^16], but it now matters less. Sufficiently powerful LLMs can [fix everything](/graphcorer/) which isn't broken in hardware or firmware and do heroic performance engineering, albeit inelegantly and with some effort for now, and projects like [llama.cpp](https://github.com/ggml-org/llama.cpp) give basic, mediocre-speed inference on more or less any reasonable hardware.

However, performance is still very sensitive to inference software quality, particularly with complicated MoE architectures running at high speeds, because they can become latency-bound. You can use optimized code like [ExllamaV3](https://github.com/turboderp-org/exllamav3) with some hardware/model/quantization combinations, or go full ["vibe performance engineering"](https://huggingface.co/blog/inkling-2-mini-inference-hillclimb). LLMs may complain about a lack of plausible optimizations, but if you point them to a roofline graph or profile, they'll often think of something.

### Datacentre cards

Old Nvidia Tesla GPUs are available in quantity quite cheaply, but most of these aren't good. K80 GPUs are now 12 years old and have very poor compute performance and mediocre bandwidth, as well as the complexity of being two GPU chips on a single card. Tesla M40s, P40s and P100s have similar problems. V100s are the oldest reasonable generation, with about the performance of an RTX 3090. Idle power is worse, so they may be unsuitable if you're somewhere like Britain.

These are designed for servers and have different power supply cabling requirements, and need external fans for airflow, but this is not especially technically difficult.

Non-Nvidia GPUs, or non-GPU AI hardware, is sometimes available, though the market is efficient enough that they aren't very cheap now. AMD Instinct MI200 or newer GPUs are a good option if you can somehow get them cheaply. Nvidia mining cards [have been unlocked to higher performance](https://blog.kate.land/posts/using-voltage-glitching-to-unlock-the-a100/), but are now very expensive, and are probably not wholly stable. Some of these come in [OAM or SXM form factors](/diypc/#cabled-pcie), which requires an adapter board or specialized external baseboard and 48V power supply equipment. Do not buy Intel Data Center Max GPUs (Ponte Vecchio), except possibly for memory capacity: the architecture is [very broken](https://chipsandcheese.com/p/intels-ponte-vecchio-chiplets-gone-crazy) and does not get anywhere near theoretical performance. Anything else will practically be a speculative reverse engineering project.

### Workstation cards

Nvidia's workstation cards typically cost enormously more than similarly-performing consumer cards[^17], for [artificially gated features](https://www.reddit.com/r/hardware/comments/1c2dyat/geohot_hacked_4090_driver_to_enable_p2p/) such as PCIe P2P (sometimes useful) and ECC memory (not important), and more VRAM. This may be worth it for you if VRAM is the binding constraint, but a reasonable alternative is just to use several consumer cards if you can tolerate jankiness. This consumes more power, if not necessarily noticeably more at idle, and increases software complexity, but gives you more aggregate compute and memory bandwidth too.

Intel and AMD workstation hardware is more worthwhile. I currently favour Intel because of better compute performance and memory per $, though software is rougher.

### Multi-GPU

A dual-GPU system is quite easy: with sufficient power delivery (and PCIe slot spacing if using multiple cards) you can simply plug two GPUs in, assuming your motherboard and CPU support x8 on each slot. There are [some products](https://www.maxsun.com/products/intel-arc-pro-b60-dual-48g-turbo) with multiple GPU chips on one card, too, though you may not be able to run two of these due to PCIe bifurcation limitations (separately from whether you can run two slots).

It is technically possible to use more on a consumer platform, but it's electrically and mechanically difficult (it won't fit in a case and you'll need riser cables/splitters), and will reduce the bandwidth available to each GPU. If you want to go above this you practically want a [server platform](#server-platforms).

The link between GPUs will go through the CPU, unless you have one of the few GPUs with something like NVLink, and so will be limited to (indicatively) about 30GB/s[^6], much less than each GPU's VRAM bandwidth. This means that you will have to worry about parallelism strategies. The easiest is data parallelism (running isolated instances of your model on each GPU), but this requires that your whole workload fit onto each GPU and can be split up that way. Slightly more complex is pipeline parallelism, which splits by layers, which allows fitting larger things and has low inter-GPU bandwidth requirements but is bad for decode performance (since the GPUs are active sequentially). Tensor parallelism (and, situationally, expert parallelism) requires more bandwidth and low latency but improves decode performance. [llama.cpp supports TP/PP](https://github.com/ggml-org/llama.cpp/blob/master/docs/multi-gpu.md) (and implicitly DP), and more complex schemes (such as context parallelism) are available in specialized inference engines.

### Offload strategies

As I've mentioned, it's possible to use CPU RAM to augment GPU RAM, and similar. This is generally bad for performance, because of limited bandwidth and [Amdahl's law](https://en.wikipedia.org/wiki/Amdahl%27s_law) (the slow transfers/computations dominate). There are several ways this can work for most models:

- layer offloading (llama.cpp `-ngl`) keeps some weights on CPU if they don't fit onto GPU. For the CPU layers, you then get CPU compute/bandwidth.
- expert offloading (similar, but with MoE experts rather than layers).
- [expert caching](https://github.com/ggml-org/llama.cpp/blob/master/docs/moe-cache.md), which puts recently used experts on the faster device (it can compute on CPU or move to GPU and compute there, depending on configuration). Benefits are limited because MoE routing (selection of experts) doesn't necessarily have much advance predictability, though there's enough that e.g. [Strata](https://atomic.chat/blog/guides/strata-llm-inference-engine) benefits from it.
- weight streaming (transferring weights to the GPU for compute as needed) is mostly useful for prefill.

[DeepSeek V4.1 Flash](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash) has an "engram" component which keeps extra lookup tables on CPU (RAM or disk). The table lookup is very fast even on CPU, but memory-hungry.

This diagram (roughly) indicates the tiers of memory in a consumer GPU and its surrounding system, with the height of each box corresponding to bandwidth (log-scaled) and width corresponding to capacity (log-scaled). The times shown are capacity / bandwidth, which can be thought of as how often you can read each piece of data (assuming the memory is full and you use it evenly) using all the memory bandwidth. This is helpful for getting an intuition for offloading (although note that the lower tiers aren't necessarily accessible to the GPU that fast).

```build-js
import { DEFAULT_COLORS } from "./graph.mjs"
import { applyMetricPrefix } from "./util.mjs"

const baselinecap = 1e5
const baselineband = 1e5

const hierarchy = [
    {capacity: 30e6, bandwidth: 10e12, name: "Registers", description: "Direct inputs to compute"},
    {capacity: 5e7, bandwidth: 5e12, name: "Cache", description: "Small on-chip storage"},
    {capacity: 20e9, bandwidth: 1e12, name: "VRAM", description: "High-speed memory on GPU"},
    {capacity: 100e9, bandwidth: 100e9, name: "CPU RAM", description: "Slower memory attached to CPU"},
    {capacity: 5e12, bandwidth: 10e9, name: "SSD", description: "Persistent storage attached to CPU over PCIe"}
].map(x => ({...x, logCapacity: Math.log(x.capacity / baselinecap), logBandwidth: Math.log(x.bandwidth / baselineband)}))

const maxlogcap = Math.max(...hierarchy.map(x => x.logCapacity))
const maxlogband = Math.max(...hierarchy.map(x => x.logBandwidth))

let content = hierarchy.map((x, i) => `<div style="width: ${100 * x.logCapacity / maxlogcap}%; height: ${100 * x.logBandwidth / maxlogband}px; background: color-mix(in hsl, ${DEFAULT_COLORS[i]} 50%, var(--box-bg) 50%); padding: 4px">${x.name}<br>${applyMetricPrefix(x.capacity / x.bandwidth, "s", 0)}</div>`)

export default `<div>${content.join("")}</div>`
```

Consider the following intuitive example for why offloading can be problematic. These boxes do different amounts of work (represented by area) at different rates (labelled), with time represented as width. We see that the fastest box (on the right) is doing the vast majority of the work, yet speeding it up by a factor of 3 improves overall time nowhere near proportionally, because it just allows the slowest parts to dominate.

```build-js
import { DEFAULT_COLORS } from "./graph.mjs"
import { applyMetricPrefix } from "./util.mjs"

const workUnits = [100, 100, 500]
const workSpeeds = [1, 2, 3]
const heightScale = 30

const compute = (workUnits, workSpeeds) => {
    return workSpeeds.map((speed, i) => {
        const work = workUnits[i]
        const time = work / speed
        const height = work / time
        return {work, time, height, speed}
    })
}

const data = compute(workUnits, workSpeeds)

const totalTime = data.map(x => x.time).reduce((x, y) => x + y)

const render = data => {
    let maxHeight = 0
    let content = data.map(({ work, time, height, speed }, i) => {
        maxHeight = Math.max(height * heightScale, maxHeight)
    
        return `<div style="width: calc(${100 * time / totalTime}%); height: ${height * heightScale}px; background: color-mix(in hsl, ${DEFAULT_COLORS[i]} 50%, var(--box-bg) 50%); padding: 4px; flex-shrink: 0">${speed.toFixed(0)}/s</div>`
    })
    
    return `<div style="width: 100%; height: ${maxHeight}px; display: flex">${content.join("")}</div>`
}

export default render(data) + "<br/>" + render(compute(workUnits, [1, 2, 9]))
```

### Power consumption

GPUs are power-hungry. PCPartPicker will make a good estimate of maximum power draw in most cases, but Ampere (RTX 3XXX) GPUs are said to have brief power spikes to far above their rated TDP[^10]. A good PSU may handle these without tripping overcurrent/overpower protection, but it's safer to assume that a RTX 3090 has a maximum power draw of 600W and choose a power supply accordingly.

Newer GPUs are generally more efficient because of newer manufacturing processes and matrix engine optimizations. GPUs can generally be power-limited from software, e.g. `nvidia-smi -pl [watts]` on Nvidia, with moderate loss of performance.

::: captioned src=/assets/images/rtx-4090-power-scaling.webp
Thanks to "snowy χατγιρλ/acc" on #off-topic for the benchmark. Other GPUs will have different behaviour. This is something of a worst case though - you'll lose less to power limits in real workloads.
:::

Over several years of operation, differences in power consumption can make a big difference to total cost of ownership: `100W * 0.28GBP/kWh * 1 year` is about £250.

### Other components

You probably want lots of RAM for inefficient code and/or CPU offload for larger models. This is unfortunate because it is currently expensive. To some extent you can compensate with swap space on your disks. At least make sure to populate all memory channels on your CPU (2, for consumer systems; refer to your motherboard manual) and enable XMP/EXPO if relevant, or you'll lose bandwidth.

Also note that modern GPUs are very big. You should be sure that your case supports the length and width of your GPU, as well as the height of your GPU plus its power cables.

### Server platforms

Servers have bigger but slower (per core) CPUs, more memory channels (running now-extremely-expensive RDIMMs, not now-pretty-expensive desktop UDIMMs) and more PCIe slots for more GPUs, but tend to use more power at idle, often have restrictive/proprietary-form-factor cases which it is hard to fit large GPUs in, are loud, sometimes have firmware issues with new cards, and cost more at equal age. However, slightly older (2020 or later, with at least PCIe 4) server platforms can be a good option. A few people have successfully made multi-GPU systems this way:

* [Building WOPR: A 7x4090 AI Server](https://www.mov-axbx.com/wopr/wopr_concept.html).
* [[nonint's] deep learning rig](https://nonint.com/2022/05/30/my-deep-learning-rig/) (8x 3090).
* [geohot's tinyboxes](https://tinygrad.org/) (currently, AMD R9700s).

These don't fit in standard cases and have janky power arrangements, but they can work.

CPU-only systems for big MoE inference [have been](https://digitalspaceport.com/how-to-run-deepseek-r1-671b-fully-locally-on-2000-epyc-rig/) [done](https://x.com/carrigmat/status/1884244369907278106), though they now suffer from high memory costs, take some engineering work to get good/"good" performance out of (software doesn't support [NUMA](https://github.com/ggml-org/llama.cpp/discussions/19102) (data split across multiple sockets) well) and are slow even when they do work (because of low bandwidth). They can be quite suitable for smaller (~100B) MoEs, especially with speculative decoding[^4].

If you don't care much about interactive speed, a plausible approach is [Optane Persistent Memory](https://www.reddit.com/r/LocalLLaMA/comments/1taeg8h/computer_build_using_intel_optane_persistent/), a discontinued Intel product which slotted between normal DRAM and SSDs. It can be bought much more cheaply than normal RAM, but has lower bandwidth and is only supported on certain outdated Intel server platforms. Also, software support is bad by default.

[CXL memory expanders](https://www.servethehome.com/quick-guide-to-show-cxl-memory-in-a-system-amd-asus/) are an upcoming way to add more bandwidth and capacity, and to reuse older memory, but are currently not very accessible to the average user.

### Multiple nodes

Datacentre-sized deployments split models across multiple nodes to make use of parallelism across multiple computers. You can do this in principle, with used high-speed networking gear (≥40Gbps) or Thunderbolt/USB4[^1]. However, it's difficult to get good performance with heterogeneous computers. There is [some](https://github.com/OpenCPIL/prima.cpp) [software](https://github.com/ggml-org/llama.cpp/tree/master/tools/rpc) [available](https://github.com/exo-explore/exo), but it is janky and immature still, though an LLM can most likely program something okay specific to your hardware.

## Future architectural changes

If small local models become more economically important we might see architectures optimized more for them, by better using the memory hierarchies of local hardware and using spare compute better. [Inkling 2 Mini](https://huggingface.co/thinkingmachines/Inkling-2-Mini) uses looping to get more "effective parameters" in the same memory capacity, though does not save bandwidth (directly). MoE routing designed to reuse the same experts more often would make caching work better. Lookup tables could be incorporated and offloaded to SSD, like in [Gemma 3n](https://gemma.ai/models/gemma-3n/#ple-caching). [Speculative decoding](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md) uses more compute relative to memory bandwidth, and so would (currently mostly impractical) diffusion LLMs. More aggressive quantization algorithms could also help, because dequantization uses compute to save bandwidth.

A related approach is to use more parallel inference rather than serialization, typified by "agent swarms". Swarm scaling is [worse than](https://www.tobyord.com/writing/swarm-scaling) just having a single stream think for longer and is mostly a way to get answers quicker - or perhaps to use local hardware more efficiently. Unfortunately, because of different streams using different experts, the aggregate output speed scales much slower than number of streams, so this is probably not worth it without model changes, extreme parallelism or oddly swarmable tasks.

<details>
<summary>Derivation</summary>

DeepSeek-R1, for example, [uses](https://huggingface.co/deepseek-ai/DeepSeek-R1/blob/main/config.json) 8 of 256 experts per token and 58 MoE layers. If we assume memory-bandwidth-bound inference at 4 bits per weight and ignore K/V caches, we have ~8GB of shared weights and ~22MB per expert per layer. If we assume uniform-random expert selection between streams, an expert is used by anything in the batch with probability $\left(1 - \left(1-\frac{k}{n}\right)^r \right)$, where $r$ is number of streams, $k$ is the number of active experts per token, and $n$ is the total number of experts. So total traffic per batch in MB is $T(r) = 8000 + 22 \cdot 58 \cdot 256 \cdot \left(1 - \left(1-\frac{8}{256}\right)^r \right)$. Assuming 200GB/s of bandwidth (for the sake of round numbers; this is linear in bandwidth):

```build-js
import { lineGraph, formatNumber } from "./graph.mjs"

const sharedWeights = 8.09548e9
const expertSize = 22.020e6
const bytesPerWeight = 0.5
const bandwidth = 200e9
const flops = 200e12
const traffic = r => sharedWeights + expertSize * 58 * 256 * (1 - (1 - (8/256))**r)
const baseline = traffic(1)
const approxFlops = r => 2 * r * (baseline / bytesPerWeight)
const computeBoundBps = r => flops / approxFlops(r)
const max = 32
const bigMax = 512
const xs = new Array(max).fill(null).map((_, i) => i + 1)
const curves = {
    "Actual scaling (MoE)": xs.map(r => [r, r * Math.min(bandwidth / traffic(r), computeBoundBps(r))]),
    "Ideal scaling (dense model)": xs.map(r => [r, r * Math.min(bandwidth / baseline, computeBoundBps(r))]),
}

const bigActual = new Array(bigMax).fill(null).map((_, i) => i + 1).map(r => [r, r * Math.min(bandwidth / traffic(r), computeBoundBps(r))])

const opts = {
    marginLeft: 78,
    xLabel: n => n.toFixed(0), // oh well
    xTitle: "Number of streams",
    yTitle: "Aggregate tokens per second",
    className: "line-graph",
    description: "DeepSeek-R1 theoretical scaling",
    xMin: 1,
    xMax: max,
    yMin: 0,
}

export default lineGraph(curves, {
    ...opts
}) + lineGraph({ "Actual scaling (MoE)": curves["Actual scaling (MoE)"] }, {
    ...opts,
    description: "DeepSeek-R1 theoretical scaling (without ideal)"
}) + lineGraph({ "Actual scaling (MoE)": bigActual }, {
    ...opts,
    xMax: bigMax,
    description: "DeepSeek-R1 theoretical scaling (zoomed out, without ideal)"
})
```

It's very difficult to reach the compute ceiling here, and you would probably run out of memory for context before you got very far. However, MoE routing isn't uniformly random, so real tasks might be better.

</details>

## Questions to consider

* What models are good enough for your anticipated uses, and at what context length?
* How much memory do they need, including K/V caches and overheads?
* What inference speed do you want and at what batch size?
* What hardware can deliver enough memory bandwidth, compute and memory capacity for that?
* What relevant benchmarks exist to check the theoretical performance against? Are they with the same software and quantization you want to use?
* What is its TCO, including electricity?
* Will it still be good for the next generation of models? What could change to make it impractical?

[^1]: It is possible to use less bandwidth than this, but you'll be limited to pipeline parallelism.

[^2]: You can also rent cloud GPUs, but this is awkward and quite expensive. It might be worth it if you use them intensively in bursts.

[^3]: A datacentre-sized deployment processes so much in parallel that all experts will have to be used almost all the time.

[^4]: Speculative decoding is not free in terms of bandwidth with MoEs but user experience is generally that it is an improvement.

[^5]: These are not real performance numbers, as they don't correspond exactly to any specific hardware and there are annoying differences in vector compute implementation, but the FLOP/s loosely represents 16-bit FLOPs.

[^6]: PCIe 5.0 x8 or PCIe 4.0 x16; this will vary depending on setup.

[^10]: See the "PSUs" section [here](https://nonint.com/2022/05/30/my-deep-learning-rig/).

[^16]: It's an astonishing skill issue on the part of hundred-billion-dollar companies, but there have been lots of those.

[^17]: Often they perform worse than the closest consumer card would, because of power limits and use of slower memory.
