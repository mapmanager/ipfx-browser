import wheel from '../analysis-wheel.json' with { type: 'json' }

/** Python analysis wheel version required by this client. */
export const analysisWheelVersion = wheel.version
/** Static asset filename produced by the IPFX wheel builder for this client. */
export const analysisWheelFilename = `ipfx_analysis-${analysisWheelVersion}-py3-none-any.whl`
