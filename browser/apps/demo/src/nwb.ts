import { isUnscaledPicoampCommand } from './current-units.ts'
import type { Sweep } from 'ipfx-browser'
import { Dataset, File as HdfFile, Group, ready } from 'h5wasm'

interface Series { name: string; number?: number; group: Group }

/** One response and its uniquely matched current-clamp stimulus, if present. */
export interface SweepRef { name: string; number?: number }

/** Open NWB response inventory. Read only the requested sweep's datasets. */
export interface NwbRecording {
  sweeps: SweepRef[]
  read(name: string): Sweep
  close(): void
}

function scalar(value: unknown): unknown {
  if (Array.isArray(value) && value.length === 1) return value[0]
  if (ArrayBuffer.isView(value) && 'length' in value && value.length === 1) {
    return (value as unknown as ArrayLike<unknown>)[0]
  }
  return value
}

function attrNumber(node: Dataset | Group, name: string): number | undefined {
  const value = scalar(node.attrs[name]?.value)
  if (typeof value !== 'number' && typeof value !== 'bigint') return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

function listSeries(group: unknown, types: string[]): Series[] {
  if (!(group instanceof Group)) return []
  const result: Series[] = []
  for (const name of group.keys()) {
    const entry = group.get(name)
    if (entry instanceof Group && types.includes(String(scalar(entry.attrs.neurodata_type?.value)))) {
      result.push({ name, number: attrNumber(entry, 'sweep_number'), group: entry })
    }
  }
  return result
}

function vector(data: Dataset, label: string): Float64Array {
  const shape = data.shape
  const values = data.value
  if (shape?.length !== 1 || !ArrayBuffer.isView(values) || !('length' in values)) {
    throw new Error(`${label} must be a one-dimensional numeric dataset.`)
  }
  return Float64Array.from(values as unknown as ArrayLike<number | bigint>, Number)
}

function readSeries(series: Series, unit: 'volts' | 'amperes') {
  const group = series.group
  const data = group.get('data')
  if (!(data instanceof Dataset)) throw new Error(`Missing data in ${series.name}.`)
  const storedUnit = String(scalar(data.attrs.unit?.value)).toLowerCase()
  const scales = unit === 'volts'
    ? new Map([['volts', 1e3], ['volt', 1e3], ['v', 1e3]])
    : new Map([
        ['amperes', 1e12], ['ampere', 1e12], ['a', 1e12],
        ['nanoamperes', 1e3], ['nanoampere', 1e3], ['na', 1e3],
        ['picoamperes', 1], ['picoampere', 1], ['pa', 1],
      ])
  const scale = scales.get(storedUnit)
  if (scale === undefined) throw new Error(`Unsupported ${unit} unit in ${series.name}: ${storedUnit}.`)
  const samples = vector(data, series.name)
  const conversion = attrNumber(data, 'conversion') ?? 1
  const offset = attrNumber(data, 'offset') ?? 0
  // CG209 stores pA samples under an amperes label with identity calibration.
  const outputScale = unit === 'amperes' && scale === 1e12 &&
    isUnscaledPicoampCommand(samples, attrNumber(data, 'conversion'), offset) ? 1 : scale
  for (let k = 0; k < samples.length; k++) samples[k] = (samples[k] * conversion + offset) * outputScale

  const timestamps = group.get('timestamps')
  if (timestamps instanceof Dataset) {
    const time = vector(timestamps, 'timestamps')
    if (time.length !== samples.length) throw new Error(`Invalid timestamps in ${series.name}.`)
    return { samples, time }
  }

  const startingTime = group.get('starting_time')
  if (!(startingTime instanceof Dataset)) throw new Error(`Missing clock in ${series.name}.`)
  const rate = attrNumber(startingTime, 'rate')
  const origin = scalar(startingTime.value)
  if (!rate || rate <= 0 || typeof origin !== 'number' || !Number.isFinite(origin)) {
    throw new Error(`Invalid clock in ${series.name}.`)
  }
  return { samples, time: Float64Array.from(samples, (_, index) => origin + index / rate) }
}

/** Open a local HDF5-backed NWB file. Pair series by unique sweep number. */
export async function openNwb(source: File): Promise<NwbRecording> {
  const { FS } = await ready
  const path = `/${crypto.randomUUID()}.nwb`
  FS.writeFile(path, new Uint8Array(await source.arrayBuffer()))
  let file: HdfFile | undefined
  let closed = false
  function close() {
    if (closed) return
    closed = true
    try { file?.close() } finally { FS.unlink(path) }
  }
  try {
    file = new HdfFile(path, 'r')
    const responses = listSeries(file.get('acquisition'), ['CurrentClampSeries', 'IZeroClampSeries'])
    const stimuli = listSeries(file.get('stimulus/presentation'), ['CurrentClampStimulusSeries'])
    if (!responses.length) throw new Error('No current-clamp voltage series found in /acquisition.')
    const sweeps = responses.map(({ name, number }) => ({ name, number }))
      .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.name.localeCompare(b.name))
    return {
      sweeps,
      read(name) {
        if (closed) throw new Error('The NWB file is closed.')
        const response = responses.find(series => series.name === name)
        if (!response) throw new Error(`Unknown sweep ${name}.`)
        const voltage = readSeries(response, 'volts')
        if (!voltage.time.length) throw new Error('Empty sweep.')
        const timeSeconds = voltage.time.map(t => t - voltage.time[0])
        const candidates = response.number === undefined ? [] : stimuli.filter(s => s.number === response.number)
        if (candidates.length > 1 || (candidates.length && responses.filter(s => s.number === response.number).length > 1)) {
          throw new Error(`Sweep ${response.number} has ambiguous stimulus pairing.`)
        }
        if (!candidates.length) return { timeSeconds, voltageMv: voltage.samples }
        const current = readSeries(candidates[0], 'amperes')
        if (current.time.length !== voltage.time.length ||
            current.time.some((time, index) => Math.abs(time - voltage.time[index]) > 1e-8)) {
          throw new Error('Response and stimulus must share the same sample clock.')
        }
        return { timeSeconds, voltageMv: voltage.samples, currentPa: current.samples }
      },
      close,
    }
  } catch (error) {
    close()
    throw error
  }
}
