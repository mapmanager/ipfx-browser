"""Write a minimal NWB fixture and its native IPFX reference for browser tests."""
import json
import sys
from pathlib import Path

import h5py

from test_bridge import analyze, example, request


def main(directory):
    t, v, i = example()
    with h5py.File(directory / "sweep.nwb", "w") as file:
        for path, kind, unit, values in (
            ("acquisition/response", "CurrentClampSeries", "volts", v / 1000),
            ("stimulus/presentation/stimulus", "CurrentClampStimulusSeries", "amperes", i / 1e12),
        ):
            series = file.create_group(path)
            series.attrs["neurodata_type"] = kind
            series.attrs["sweep_number"] = 0
            data = series.create_dataset("data", data=values)
            data.attrs["unit"] = unit
            clock = series.create_dataset("starting_time", data=0.0)
            clock.attrs["rate"] = 30000.0
    config = request()
    config["settings"]["detection"]["filter"] = {"mode": "off"}
    directory.joinpath("reference.json").write_text(analyze(t, v, i, json.dumps(config)))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
