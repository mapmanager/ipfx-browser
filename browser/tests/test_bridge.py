"""Native reference tests for the exact wheel installed by the worker."""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

BROWSER = Path(__file__).resolve().parents[1]
VERSION = json.loads((BROWSER / "packages/ipfx-browser/analysis-wheel.json").read_text())["version"]
WHEEL = BROWSER / "apps/demo/public" / f"ipfx_analysis-{VERSION}-py3-none-any.whl"
sys.path.insert(0, str(WHEEL))

from ipfx_browser_bridge import analyze
from ipfx.feature_extractor import SpikeFeatureExtractor


def example():
    """Return a deterministic long-square sweep with an exponential seal response."""
    t = np.arange(60000) / 30000
    v = np.full_like(t, -70.0)
    i = np.zeros_like(t)
    i[4500:7500] = -50
    x = t[4500:7500] - t[4500]
    v[4500:7500] += -12 * (1 - np.exp(-x / 0.01)) + 4 * (1 - np.exp(-x / 0.03))
    i[18000:33000] = 150
    for peak in (0.75, 0.95):
        v += 105 * np.exp(-((t - peak) / 0.00055) ** 2)
        v -= 10 * np.exp(-((t - peak - 0.002) / 0.001) ** 2)
    return t, v, i


def request():
    """Return settings equivalent to the TypeScript defaults."""
    return {
        "hasCurrent": True,
        "sweepNumber": 0,
        "stimulus": {"start": 18000, "end": 32999},
        "sealTest": {"start": 4500, "end": 7499},
        "settings": {
            "detection": {"filter": {"mode": "default"}, "dvCutoff": 20,
                          "maxIntervalSeconds": 0.005, "minHeightMv": 2, "minPeakMv": -30,
                          "thresholdFraction": 0.05},
            "excludeClippedFromTrain": False, "qc": {},
        },
    }


class AnalysisTest(unittest.TestCase):
    def test_four_analysis_groups(self):
        t, v, i = example()
        data = request()
        result = json.loads(analyze(t, v, i, json.dumps(data)))
        direct = SpikeFeatureExtractor(start=t[18000], end=t[32999]).process(t, v, i)
        self.assertEqual(len(direct), 2)
        self.assertEqual([row["peak_index"] for row in result["spikes"]], list(direct.peak_index))
        self.assertAlmostEqual(result["train"]["value"]["avg_rate"], 4.000267, places=5)
        self.assertEqual(result["qc"]["status"], "ok")
        self.assertEqual(result["passives"]["status"], "ok")
        for value in result["passives"]["value"]["values"].values():
            self.assertGreater(value, 0)

    def test_no_spikes_or_protocol_context(self):
        t, _, _ = example()
        data = request()
        data.pop("stimulus")
        data.pop("sealTest")
        data["hasCurrent"] = False
        result = json.loads(analyze(t, np.full_like(t, -70), None, json.dumps(data)))
        self.assertEqual(result["spikes"], [])
        for key in ("train", "qc", "passives"):
            self.assertEqual(result[key]["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
