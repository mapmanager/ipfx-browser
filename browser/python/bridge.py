"""Array-only bridge used by the browser worker and native parity tests."""
import json
import math

import numpy as np

from ipfx import __version__, epochs, qc_features, subthresh_features
from ipfx.error import FeatureError
from ipfx.feature_extractor import SpikeFeatureExtractor, SpikeTrainFeatureExtractor
from ipfx.qc_feature_evaluator import load_default_qc_criteria, qc_current_clamp_sweep


def _array(value):
    # On Pyodide the input is a typed-array JsProxy; native callers use ndarray.
    return np.asarray(value.to_py() if hasattr(value, "to_py") else value, dtype=np.float64)


def _json_value(value):
    if isinstance(value, np.generic):
        return _json_value(value.item())
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, dict):
        return {key: _json_value(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [_json_value(item) for item in value]
    return value


def _available(value):
    return {"status": "ok", "value": value}


def _unavailable(reason):
    return {"status": "unavailable", "reason": reason}


def _window(window, t):
    return float(t[window["start"]]), float(t[window["end"]])


def _qc(t, v, stimulus, seal, criteria, sweep_number):
    """Apply Allen's stability/noise windows to the explicitly supplied step."""
    dt = np.diff(t)
    if not np.allclose(dt, dt[0], rtol=1e-5, atol=0):
        return _unavailable("Sweep QC requires evenly spaced samples.")
    hz = 1 / dt[0]
    start, end = stimulus["start"], stimulus["end"]
    recording_end = len(v) - 1
    baseline_start = seal["end"] + 1 if seal and seal["end"] < start else 0
    first_start, first_end = epochs.get_first_stability_epoch(start, hz)
    first = max(baseline_start, first_start), first_end
    last = epochs.get_last_stability_epoch(recording_end, hz)
    pre_noise = epochs.get_first_noise_epoch(max(baseline_start, start - int(epochs.PRESTIM_STABILITY_EPOCH * hz)), hz)
    post_noise = epochs.get_last_noise_epoch(recording_end, hz)
    windows = (first, last, pre_noise, post_noise)
    if (any(left < 0 or right - left < 2 or right > len(v) for left, right in windows)
            or pre_noise[1] > start or min(last[0], post_noise[0]) <= end):
        return _unavailable("Insufficient baseline before or after the stimulus for Allen sweep QC.")
    (pre_vm, slow_noise), (post_vm, _), (_, pre_rms), (_, post_rms) = (
        qc_features.measure_vm(v[left:right]) for left, right in windows
    )
    metrics = dict(pre_vm_mv=pre_vm, post_vm_mv=post_vm, slow_noise_rms_mv=slow_noise,
                   pre_noise_rms_mv=pre_rms, post_noise_rms_mv=post_rms,
                   vm_delta_mv=qc_features.measure_vm_delta(pre_vm, post_vm))
    reasons = qc_current_clamp_sweep(
        dict(metrics, sweep_number=sweep_number, stimulus_name="square"), False, criteria
    )
    return _available(dict(metrics=metrics, passed=not reasons, reasons=reasons))


def _passives(t, v, i, seal):
    """Measure each passive independently so a failed fit preserves other results."""
    start, end = _window(seal, t)
    left, right = seal["start"], seal["end"]
    if left < 2:
        return _unavailable("At least two baseline samples must precede the seal test.")
    holding = i[left - 1]
    if holding <= i[left] or not np.allclose(i[left:right + 1], i[left], rtol=0, atol=1e-6):
        return _unavailable("Select a hyperpolarizing square pulse.")
    # Allen's single-sweep resistance calculation assumes zero holding current.
    pulse = i - holding
    deviates = np.flatnonzero(np.abs(i[:left] - holding) > 1e-6)
    baseline_index = int(deviates[-1]) + 1 if deviates.size else 0
    if left - baseline_index < 2:
        return _unavailable("At least two constant-current baseline samples must precede the seal test.")
    baseline = min(0.1, start - t[baseline_index])

    def sag():
        if end - start <= 0.03:
            raise ValueError("Allen sag requires a pulse longer than its 30 ms steady-state window.")
        return subthresh_features.sag(t, v, pulse, start, end, baseline_interval=min(0.03, baseline))

    calculations = {
        "sagFraction": sag,
        "inputResistanceMOhm": lambda: subthresh_features.input_resistance([t], [pulse], [v], start, end, baseline_interval=baseline),
        "tauSeconds": lambda: subthresh_features.time_constant(t, v, pulse, start, end, baseline_interval=baseline),
    }
    values, issues = {}, {}
    for name, calculate in calculations.items():
        try:
            with np.errstate(divide="ignore", invalid="ignore"):
                value = float(calculate())
            if not math.isfinite(value):
                raise ValueError("The measurement is not finite.")
            values[name] = value
        except (FeatureError, ValueError, RuntimeError, FloatingPointError, AssertionError, TypeError, np.linalg.LinAlgError) as error:
            values[name] = None
            issues[name] = str(error)
    return _available(dict(values=values, issues=issues))


def analyze(time, voltage, current, request_json):
    """Run IPFX for one sweep and return strict JSON with units and resolved settings."""
    request = json.loads(request_json)
    t, v = _array(time), _array(voltage)
    i = _array(current) if request["hasCurrent"] else None
    settings = request["settings"]
    detector = settings["detection"]
    kwargs = dict(
        dv_cutoff=detector["dvCutoff"], max_interval=detector["maxIntervalSeconds"],
        min_height=detector["minHeightMv"], min_peak=detector["minPeakMv"],
        thresh_frac=detector["thresholdFraction"],
    )
    filter_setting = detector["filter"]
    if filter_setting["mode"] == "off":
        kwargs["filter"] = None
    elif filter_setting["mode"] == "custom":
        kwargs["filter"] = filter_setting["cutoffKhz"]
    stimulus = request.get("stimulus")
    seal = request.get("sealTest")
    start, end = _window(stimulus, t) if stimulus else (None, None)
    extractor = SpikeFeatureExtractor(start=start, end=end, **kwargs)
    fixed_rate = np.allclose(np.diff(t), t[1] - t[0], rtol=1e-5, atol=0)
    if filter_setting["mode"] == "custom" and not fixed_rate:
        raise ValueError("A custom filter requires evenly spaced samples.")
    if fixed_rate and extractor.filter and extractor.filter * 1000 >= (0.5 / (t[1] - t[0])) * (1 - 1e-10):
        raise ValueError("The detection cutoff must be below Nyquist. Choose a lower cutoff or turn it off.")
    spikes = extractor.process(t, v, i)
    train = (_available(SpikeTrainFeatureExtractor(start=start, end=end).process(
        t, v, i, spikes, exclude_clipped=settings["excludeClippedFromTrain"]
    )) if stimulus else _unavailable("Select a stimulus window."))
    criteria = load_default_qc_criteria()
    criteria.update(settings["qc"])
    used_criteria = {key: criteria[key] for key in (
        "pre_noise_rms_mv_max", "post_noise_rms_mv_max", "slow_noise_rms_mv_max", "vm_delta_mv_max"
    )}
    result = dict(
        spikes=spikes.to_dict(orient="records"),
        train=train,
        qc=_qc(t, v, stimulus, seal, criteria, request["sweepNumber"]) if stimulus
        else _unavailable("Select a stimulus window."),
        passives=_passives(t, v, i, seal) if seal and i is not None
        else _unavailable("Select a seal-test window on a sweep with a stimulus current trace."),
        provenance=dict(ipfxVersion=__version__, filterKhz=extractor.filter,
                        settings=settings, qcCriteria=used_criteria, stimulus=stimulus, sealTest=seal),
    )
    return json.dumps(_json_value(result), allow_nan=False)
