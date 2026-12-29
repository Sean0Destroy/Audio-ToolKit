import unittest
from pluginbench import benchmark, percentile


class Output:
    shape = (2, 48)


class FakePlugin:
    def __init__(self):
        self.calls = []
        self.resets = 0
    def reset(self):
        self.resets += 1
    def process(self, block, rate, buffer_size, reset):
        self.calls.append((block, rate, buffer_size, reset))
        return Output()


class BenchTests(unittest.TestCase):
    def test_percentile(self):
        self.assertEqual(percentile([4, 1, 3, 2], .95), 4)
    def test_metrics_and_warmup(self):
        p = FakePlugin()
        clock = iter([0, 500_000, 1_000_000, 2_500_000])
        r = benchmark(p, [1, 2], 48000, 48, 3, lambda: next(clock))
        self.assertEqual(p.resets, 1)
        self.assertEqual(len(p.calls), 5)
        self.assertTrue(all(c[-1] is False for c in p.calls))
        self.assertEqual(r["calls_over_budget"], 1)
        self.assertEqual(r["mean_budget_percent"], 100)
        self.assertEqual(r["p95_ms"], 1.5)
        self.assertEqual(r["output_frames"], 96)
    def test_nonfinite_flag(self):
        r = benchmark(FakePlugin(), [1], 48000, 48, 0, iter([0, 1]).__next__, lambda _: False)
        self.assertEqual(r["nonfinite_output_calls"], 1)
    def test_invalid_input(self):
        with self.assertRaises(ValueError):
            benchmark(FakePlugin(), [], 48000, 48, 0)


if __name__ == "__main__":
    unittest.main()
