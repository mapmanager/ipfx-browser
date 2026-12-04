"""Build a deterministic pure-Python wheel from the fork's analysis modules."""
import base64
import csv
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[2]
VERSION = json.loads((ROOT / "browser/packages/ipfx-browser/analysis-wheel.json").read_text())["version"]
MODULES = """
__init__ error epochs feature_extractor qc_features qc_feature_evaluator
spike_detector spike_features spike_train_features subthresh_features
sweep_props time_series_utils
""".split()


def build():
    """Write the wheel to the demo's static assets directory."""
    name = f"ipfx_analysis-{VERSION}"
    metadata = f"{name}.dist-info"
    target = ROOT / "browser/apps/demo/public" / f"{name}-py3-none-any.whl"
    target.parent.mkdir(parents=True, exist_ok=True)
    files = {f"ipfx/{module}.py": (ROOT / f"ipfx/{module}.py").read_bytes()
             for module in MODULES}
    files["ipfx/defaults/qc_criteria.json"] = (ROOT / "ipfx/defaults/qc_criteria.json").read_bytes()
    files["ipfx/_version.py"] = f"__version__ = {VERSION!r}\n".encode()
    files["ipfx_browser_bridge.py"] = Path(__file__).with_name("bridge.py").read_bytes()
    files[f"{metadata}/licenses/LICENSE"] = (ROOT / "LICENSE").read_bytes()
    files[f"{metadata}/METADATA"] = (
        f"Metadata-Version: 2.4\nName: ipfx-analysis\nVersion: {VERSION}\n"
        "Requires-Python: >=3.11\nRequires-Dist: numpy\nRequires-Dist: pandas\n"
        "Requires-Dist: scipy\nLicense-File: LICENSE\n\n"
    ).encode()
    files[f"{metadata}/WHEEL"] = b"Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n"
    record = io.StringIO(newline="")
    writer = csv.writer(record)
    for path, content in sorted(files.items()):
        digest = base64.urlsafe_b64encode(hashlib.sha256(content).digest()).decode().rstrip("=")
        writer.writerow((path, f"sha256={digest}", len(content)))
    writer.writerow((f"{metadata}/RECORD", "", ""))
    files[f"{metadata}/RECORD"] = record.getvalue().encode()
    with ZipFile(target, "w") as archive:
        for path, content in sorted(files.items()):
            archive.writestr(ZipInfo(path), content, compress_type=ZIP_DEFLATED)
    print(target)


if __name__ == "__main__":
    build()
