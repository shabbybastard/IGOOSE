/**
 * Classic register reads.
 *
 * A register is a 10-bit number: `00 <addr> <reg & 3> <reg >> 2> <crc8>`.
 * The same frames work over USB and BLE. Addresses: `C0` is the charger (or
 * the whole device on one-piece models), `C9` is the holder. Register layouts
 * follow `iqos-lab/docs/REGISTERS.md`; each parser documents what was verified
 * on which model.
 */
import { u16le } from './bytes';
import { decodeError } from './errors';
import { classicFrame } from './scp';

export const CHARGER_ADDRESS = 0xc0;
export const HOLDER_ADDRESS = 0xc9;

export const REG_FIRMWARE = 0x00;
export const REG_SERIAL = 0x01;
export const REG_VOLTAGE_FACTOR = 0x80;
export const REG_CELL_VOLTAGE = 0x181;
export const REG_CHARGER_BATTERY = 0x81;
export const REG_CHARGER_LEVEL = 0x90;
export const REG_HOLDER_CELL = 0x91;
export const REG_MODEL_CODE = 0x88;
export const REG_VOLTAGE = 0x84;

/** Build a classic register-read frame. */
export function registerCommand(address: number, register: number): Uint8Array {
  if (register < 0 || register > 0x3ff) throw decodeError(`register out of range: ${register}`);
  return classicFrame(address, register & 0x03, register >> 2);
}

/** Bytes between the register header and the trailing CRC. */
export function registerPayload(frame: Uint8Array): Uint8Array {
  if (frame.length < 5) throw decodeError('invalid register response: frame too short');
  return frame.subarray(4, frame.length - 1);
}

/** ASCII text from a register payload, stopping at the first NUL. */
export function registerText(payload: Uint8Array): string {
  let text = '';
  for (const byte of payload) {
    if (byte === 0x00) break;
    if (byte >= 0x20 && byte <= 0x7e) text += String.fromCharCode(byte);
  }
  if (text === '') throw decodeError('register response is not text');
  return text;
}

/** Plausible Li-ion cell voltage, in volts. Rejects model-dependent garbage. */
export function isPlausibleVoltage(volts: number): boolean {
  return Number.isFinite(volts) && volts >= 2.5 && volts <= 5.0;
}

/** `C0 0x80` voltage factor (u16). */
export function parseVoltageFactor(payload: Uint8Array): number | undefined {
  if (payload.length < 2) return undefined;
  const factor = u16le(payload, 0);
  return factor > 0 ? factor : undefined;
}

/** Charger battery voltage estimate from `C0 0x81` raw and `C0 0x80` factor. */
export function estimateChargerVoltage(rawVoltage: number, factor: number): number {
  return ((factor + 1) * rawVoltage) / 65536;
}

/** A raw millivolt reading (holder registers 0x84/0x83), in volts. */
export function parseMillivolts(payload: Uint8Array): number | undefined {
  if (payload.length < 2) return undefined;
  const mv = u16le(payload, 0);
  return mv > 0 ? mv / 1000 : undefined;
}

/** One-piece cell voltage (`C0 0x181`): u16 in 2 mV units. */
export function parseCellVoltage(payload: Uint8Array): number | undefined {
  if (payload.length < 2) return undefined;
  const raw = u16le(payload, 0);
  return raw > 0 ? (raw * 2) / 1000 : undefined;
}

export interface ChargerBattery {
  /** Raw cell reading; volts ≈ (voltageFactor + 1) * raw / 65536. */
  readonly rawVoltage: number;
  /** Charge percentage when present (ILUMA holder models; 0xFF on one-piece). */
  readonly percent?: number;
  /** Temperature in degrees Celsius, as reported. */
  readonly temperatureC?: number;
}

/** `C0 0x81` on holder models: raw u16, charge %, temperature °C. */
export function parseChargerBattery(payload: Uint8Array): ChargerBattery {
  if (payload.length < 4) throw decodeError('invalid charger battery response: too short');
  const rawVoltage = u16le(payload, 0);
  const percent = payload[2] ?? 0xff;
  return {
    rawVoltage,
    ...(percent <= 100 ? { percent } : {}),
    temperatureC: payload[3] ?? 0,
  };
}

export interface HolderCell {
  readonly percent: number;
  readonly health: number;
  readonly capacity: number;
}

/** `C9 0x91`: holder cell percentage, health and capacity (units unknown). */
export function parseHolderCell(payload: Uint8Array): HolderCell {
  if (payload.length < 4) throw decodeError('invalid holder cell response: too short');
  const percent = payload[0] ?? 0xff;
  if (percent > 100) throw decodeError('invalid holder cell percentage');
  return { percent, health: payload[1] ?? 0, capacity: u16le(payload, 2) };
}

/** A 0-100 value from a u16 at the start of a register payload, if plausible. */
export function parsePercent16(payload: Uint8Array): number | undefined {
  if (payload.length < 2) return undefined;
  const value = u16le(payload, 0);
  return value <= 100 ? value : undefined;
}
