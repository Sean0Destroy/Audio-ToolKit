"""AudioToolkit native effect benchmark. Run only trusted local plug-ins."""
import argparse
import json
import math
import platform
import statistics
import time
from pathlib import Path


def percentile(values, p):
    return sorted(values)[max(0, math.ceil(p * len(values)) - 1)]


def benchmark(plugin, blocks, rate, block_size, warmup, clock=time.perf_counter_ns, validate=lambda x: True):
    if not blocks or rate <= 0 or block_size <= 0 or warmup < 0:
        raise ValueError("Invalid benchmark settings")
    plugin.reset()
    for i in range(warmup):
        plugin.process(blocks[i % len(blocks)], rate, buffer_size=block_size, reset=False)
    times = []
    output_frames = 0
    invalid = 0
    for block in blocks:
        start = clock()
        output = plugin.process(block, rate, buffer_size=block_size, reset=False)
        elapsed = (clock() - start) / 1e6
        if elapsed < 0:
            raise ValueError("Non-monotonic clock")
        times.append(elapsed)
        output_frames += int(output.shape[-1])
        invalid += int(not validate(output))
    budget = 1000 * block_size / rate
    mean = statistics.fmean(times)
    return {
        "calls": len(times), "sample_rate": rate, "block_size": block_size,
        "warmup_calls": warmup, "budget_ms": budget, "mean_ms": mean,
        "median_ms": statistics.median(times), "p95_ms": percentile(times, .95),
        "p99_ms": percentile(times, .99), "max_ms": max(times),
        "mean_budget_percent": 100 * mean / budget,
        "p95_budget_percent": 100 * percentile(times, .95) / budget,
        "calls_over_budget": sum(t > budget for t in times),
        "input_frames": len(times) * block_size, "output_frames": output_frames,
        "nonfinite_output_calls": invalid,
        "note": "Host-inclusive wall-clock timings, not DAW CPU or latency. Output frame differences can reflect buffering; no tail flush or latency claim."
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plugin", type=Path, help="Trusted local .vst3 or .component effect")
    parser.add_argument("--rate", type=int, choices=[44100, 48000, 88200, 96000, 192000], default=48000)
    parser.add_argument("--block", type=int, choices=[32, 64, 128, 256, 512, 1024, 2048], default=128)
    parser.add_argument("--channels", type=int, choices=[1, 2], default=2)
    parser.add_argument("--calls", type=int, default=500)
    parser.add_argument("--warmup", type=int, default=50)
    parser.add_argument("--output", type=Path, help="New JSON file; existing files are never overwritten")
    args = parser.parse_args()
    if not 1 <= args.calls <= 10000 or not 0 <= args.warmup <= 10000:
        parser.error("calls must be 1–10000; warmup 0–10000")
    if args.calls * args.block * args.channels > 8_000_000:
        parser.error("synthetic input exceeds 8 million channel samples")
    if not args.plugin.exists() or args.plugin.suffix.lower() not in {".vst3", ".component"}:
        parser.error("choose an existing VST3 or AU component")
    try:
        import numpy as np
        import pedalboard
    except ImportError:
        parser.exit(2, "Install optional numpy and pedalboard in a virtual environment first.\n")
    plugin = pedalboard.load_plugin(str(args.plugin))
    if not plugin.is_effect:
        parser.error("this preview benchmarks audio effects, not instruments")
    n = args.block * args.calls
    t = np.arange(n, dtype=np.float64) / args.rate
    x = (.12 * np.sin(2 * np.pi * 110 * t) + .04 * np.sin(2 * np.pi * 997 * t)).astype(np.float32)
    audio = np.tile(x, (args.channels, 1))
    blocks = [np.ascontiguousarray(audio[:, i:i + args.block]) for i in range(0, n, args.block)]
    result = benchmark(plugin, blocks, args.rate, args.block, args.warmup, validate=lambda a: bool(np.isfinite(a).all()))
    result.update({"plugin": args.plugin.name, "channels": args.channels,
                   "platform": platform.platform(), "python": platform.python_version(),
                   "host": "pedalboard", "host_version": getattr(pedalboard, "__version__", "unknown")})
    report = json.dumps(result, indent=2, allow_nan=False)
    if args.output:
        with args.output.open("x", encoding="utf-8") as f:
            f.write(report + "\n")
    print(report)


if __name__ == "__main__":
    main()
