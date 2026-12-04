/** Match the SanPy-Web repair for identity-calibrated current commands labeled A. */
export function isUnscaledPicoampCommand(samples: Float64Array, conversion: number | undefined, offset: number) {
  if (conversion !== 1 || offset !== 0) return false
  let peak = 0
  for (const value of samples) {
    if (!Number.isFinite(value)) return false
    peak = Math.max(peak, Math.abs(value))
  }
  return peak >= 1 && peak <= 10_000
}
