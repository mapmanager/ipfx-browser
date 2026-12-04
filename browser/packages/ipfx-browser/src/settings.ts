import { z } from 'zod'

const positive = z.number().finite().positive()
const nonnegative = z.number().finite().nonnegative()

/** Runtime validation and Allen defaults for portable, JSON-compatible settings. */
export const settingsSchema = z.object({
  detection: z.object({
    filter: z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('default') }).strict(),
      z.object({ mode: z.literal('off') }).strict(),
      z.object({ mode: z.literal('custom'), cutoffKhz: positive }).strict(),
    ]).default({ mode: 'default' }),
    dvCutoff: positive.default(20),
    maxIntervalSeconds: positive.default(0.005),
    minHeightMv: nonnegative.default(2),
    minPeakMv: z.number().finite().default(-30),
    thresholdFraction: positive.max(1).default(0.05),
  }).strict().default({}),
  excludeClippedFromTrain: z.boolean().default(false),
  qc: z.object({
    pre_noise_rms_mv_max: nonnegative.optional(),
    post_noise_rms_mv_max: nonnegative.optional(),
    slow_noise_rms_mv_max: nonnegative.optional(),
    vm_delta_mv_max: nonnegative.optional(),
  }).strict().default({}),
}).strict()

/** Settings accepted by analyze; omitted fields resolve to Allen defaults. */
export type AnalysisSettings = z.input<typeof settingsSchema>
/** Validated settings with defaults applied. */
export type ResolvedSettings = z.output<typeof settingsSchema>
