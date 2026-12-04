/** Display and scientific meaning of an IPFX Browser result field. */
export interface ResultFieldMetadata {
  readonly label: string
  readonly unit: string | null
  readonly description: string
}

function field(label: string, unit: string | null, description: string): ResultFieldMetadata {
  return { label, unit, description }
}

const landmarks = [
  ['threshold', 'Threshold'], ['peak', 'Peak'], ['trough', 'Trough'],
  ['upstroke', 'Maximum upstroke'], ['downstroke', 'Maximum downstroke'],
  ['fast_trough', 'Fast trough'], ['adp', 'Afterdepolarization'], ['slow_trough', 'Slow trough'],
] as const

const spikeLandmarks: Record<string, ResultFieldMetadata> = {}
for (const [key, label] of landmarks) {
  spikeLandmarks[`${key}_index`] = field(`${label} index`, 'sample', `Zero-based index of the ${label.toLowerCase()} in the input sweep.`)
  spikeLandmarks[`${key}_t`] = field(`${label} time`, 's', `Input sample time at the ${label.toLowerCase()}.`)
  spikeLandmarks[`${key}_v`] = field(`${label} voltage`, 'mV', `Membrane voltage at the ${label.toLowerCase()}.`)
  if (key !== 'upstroke' && key !== 'downstroke') {
    spikeLandmarks[`${key}_i`] = field(`${label} current`, 'pA', `Command current at the ${label.toLowerCase()}, when supplied.`)
  }
}

const spikes: Readonly<Record<string, ResultFieldMetadata | undefined>> = {
  ...spikeLandmarks,
  clipped: field('Clipped', null, 'Whether IPFX flagged the spike as clipped.'),
  upstroke: field('Maximum upstroke', 'V/s', 'Maximum rising voltage derivative.'),
  downstroke: field('Maximum downstroke', 'V/s', 'Most negative falling voltage derivative.'),
  width: field('Spike width', 's', 'Spike width measured at the IPFX half-height level.'),
  isi_type: field('Interval type', null, 'IPFX reset classification for the following interspike interval.'),
  upstroke_downstroke_ratio: field('Upstroke/downstroke ratio', '1', 'Maximum upstroke divided by the magnitude of the maximum downstroke.'),
}

/** Versioned field descriptions, keyed by the names in the analysis results. */
export const analysisResultMetadata = {
  version: 1,
  spikes,
  train: {
    avg_rate: field('Average firing rate', 'Hz', 'Spike count divided by the duration of the stimulus window.'),
    latency: field('First-spike latency', 's', 'Time from stimulus start to the first spike threshold.'),
    adapt: field('Adaptation index', '1', 'Mean normalized difference of consecutive interspike intervals.'),
    isi_cv: field('ISI coefficient of variation', '1', 'Interspike interval standard deviation divided by its mean.'),
    mean_isi: field('Mean interspike interval', 's', 'Mean time between consecutive spike thresholds.'),
    median_isi: field('Median interspike interval', 's', 'Median time between consecutive spike thresholds.'),
    first_isi: field('First interspike interval', 's', 'Time between the first two spike thresholds.'),
  },
  qc: {
    passed: field('Passed sweep QC', null, 'Whether the sweep passed the applied QC criteria.'),
    reasons: field('QC failure reasons', null, 'Reasons reported for failing the applied QC criteria.'),
    metrics: {
      pre_vm_mv: field('Pre-stimulus membrane potential', 'mV', 'Mean voltage in the pre-stimulus stability window.'),
      post_vm_mv: field('Post-stimulus membrane potential', 'mV', 'Mean voltage in the post-stimulus stability window.'),
      slow_noise_rms_mv: field('Slow noise RMS', 'mV', 'Root mean square deviation from the mean in the pre-stimulus stability window.'),
      pre_noise_rms_mv: field('Pre-stimulus noise RMS', 'mV', 'Root mean square deviation from the mean in the pre-stimulus noise window.'),
      post_noise_rms_mv: field('Post-stimulus noise RMS', 'mV', 'Root mean square deviation from the mean in the post-stimulus noise window.'),
      vm_delta_mv: field('Membrane potential change', 'mV', 'Absolute difference between pre- and post-stimulus mean voltages.'),
    },
  },
  passives: {
    sagFraction: field('Sag fraction', '1', 'Fractional voltage recovery from the peak hyperpolarizing deflection toward baseline during the pulse.'),
    inputResistanceMOhm: field('Input resistance', 'MΩ', 'Single-sweep input resistance estimated from the hyperpolarizing step.'),
    tauSeconds: field('Membrane time constant', 's', 'Time constant fitted to the hyperpolarizing response.'),
  },
  fi: {
    rheobasePa: field('Observed rheobase', 'pA', 'Lowest strictly positive current step with a positive firing rate.'),
    rheobaseSweepId: field('Rheobase sweep', null, 'ID of the sweep that defines observed rheobase.'),
    points: {
      sweepId: field('Sweep', null, 'ID of the sweep that supplied this point.'),
      currentPa: field('Current step', 'pA', 'Command amplitude relative to holding current.'),
      rateHz: field('Firing rate', 'Hz', 'Average firing rate during the stimulus window.'),
    },
    fit: {
      slopeHzPerPa: field('f–I slope', 'Hz/pA', 'Slope of the least-squares firing-rate fit.'),
      interceptHz: field('f–I intercept', 'Hz', 'Fitted firing rate at zero current.'),
      sweepIds: field('Fitted sweeps', null, 'IDs of the sweeps included in the fit.'),
    },
  },
} as const
