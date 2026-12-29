/**
 * IQOS device serial numbers (DUSN) and the component models they identify.
 *
 * Register `0x01` returns a 14-byte payload. The first ten bytes are the
 * DUSN: two little-endian words for the platform and product family, then
 * site and device bytes. The official web app turns those bytes into
 * `0x…` and maps the first two words (see `getDeviceTypeBySerialNumber`).
 * The same frame is available over Bluetooth and USB.
 */
import { u16le } from './bytes';
import {
  type ChargerModel,
  type DeviceComponents,
  type DeviceModel,
  type HolderModel,
  componentsFor,
  hasHolder,
  kitModelFor,
} from './model';

export type DusnDeviceType =
  | 'P1V40V_CHARGER'
  | 'P1V40V_HOLDER_CONTROL'
  | 'P1V40C_CHARGER'
  | 'P1V40C_HOLDER_CONTROL'
  | 'P1V40D_CONTROL'
  | 'P1V41P_CHARGER'
  | 'P1V41P_HOLDER_CONTROL'
  | 'P1V41M_CHARGER'
  | 'P1V41M_HOLDER_CONTROL'
  | 'P1V41B_CHARGER'
  | 'P1V41B_HOLDER_CONTROL'
  | 'P1V41J_CONTROL'
  | 'P1V41A_CONTROL'
  | 'P1V41AU3_CONTROL'
  | 'UNKNOWN';

export interface Dusn {
  readonly platform: number;
  readonly product: number;
  readonly site: number;
  readonly device: number;
  /** The `0x…` string the official app shows and uses as the serial. */
  readonly serial: string;
}

export interface SerialPayload {
  /** Printable serial, or the DUSN string when the payload is binary. */
  readonly serial?: string;
  readonly dusn?: Dusn;
  readonly type?: DusnDeviceType;
}

/** Decode a DUSN payload (register 0x01) the way the official app does. */
export function parseDusn(payload: Uint8Array): Dusn | null {
  if (payload.length < 10) return null;
  const bytes = payload.subarray(0, 10);
  const platform = u16le(bytes, 0);
  const product = u16le(bytes, 2);
  const site = u16le(bytes, 4);
  const device = (u16le(bytes, 6) | (u16le(bytes, 8) << 16)) >>> 0;
  const reversed = (start: number, end: number): string =>
    Array.from(bytes.subarray(start, end))
      .reverse()
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  const hex = (
    reversed(0, 2) +
    reversed(2, 4) +
    reversed(4, 6) +
    reversed(6, 10)
  ).toUpperCase();
  return { platform, product, site, device, serial: `0x${hex}` };
}

/**
 * Register 0x01 carries a binary DUSN on real devices. Tests and older
 * stand-ins may return plain ASCII; keep that readable instead of treating
 * it as a DUSN.
 */
export function readSerialPayload(payload: Uint8Array): SerialPayload {
  let end = payload.length;
  while (end > 0 && payload[end - 1] === 0x00) end--;
  const text = payload.subarray(0, end);
  if (text.length > 0 && text.every((byte) => byte >= 0x20 && byte <= 0x7e)) {
    return { serial: new TextDecoder().decode(text) };
  }
  const dusn = parseDusn(payload);
  if (dusn === null) return {};
  return { serial: dusn.serial, dusn, type: deviceTypeFromDusn(dusn) };
}

/** The official web app's DUSN → device-type table, limited to ILUMA families. */
export function deviceTypeFromDusn(dusn: Dusn): DusnDeviceType {
  const { platform: n, product: i } = dusn;
  if (i === 87 && n === 51) return 'P1V40V_CHARGER';
  if (i === 85 && n === 50) return 'P1V40V_HOLDER_CONTROL';
  if (i === 90 && n === 51) return 'P1V40C_CHARGER';
  if (i === 92 && n === 52) return 'P1V40D_CONTROL';
  if (i === 105 && n === 51) return 'P1V41P_CHARGER';
  if (i === 102 && (n === 50 || n === 57)) return 'P1V41P_HOLDER_CONTROL';
  if (i === 106 && n === 51) return 'P1V41M_CHARGER';
  if (i === 123 && n === 66) return 'P1V41B_CHARGER';
  if (i === 122 && n === 65) return 'P1V41B_HOLDER_CONTROL';
  if (i === 104 && n === 52) return 'P1V41J_CONTROL';
  if (i === 114 && n === 58) return 'P1V41A_CONTROL';
  if (i === 126 && n === 68) return 'P1V41AU3_CONTROL';
  return 'UNKNOWN';
}

const ONE_PIECE: Readonly<Partial<Record<DusnDeviceType, Exclude<DeviceModel, 'unknown'>>>> = {
  P1V40D_CONTROL: 'iluma-one',
  P1V41J_CONTROL: 'iluma-i-one',
  P1V41A_CONTROL: 'iluma-i-one',
  P1V41AU3_CONTROL: 'iluma-i-one',
};

const CHARGERS: Readonly<Partial<Record<DusnDeviceType, ChargerModel>>> = {
  P1V40C_CHARGER: 'iluma',
  P1V40V_CHARGER: 'iluma-prime',
  P1V41M_CHARGER: 'iluma-i',
  P1V41P_CHARGER: 'iluma-i-prime',
  P1V41B_CHARGER: 'iluma-i',
};

const HOLDERS: Readonly<Partial<Record<DusnDeviceType, HolderModel>>> = {
  P1V40V_HOLDER_CONTROL: 'iluma',
  P1V40C_HOLDER_CONTROL: 'iluma',
  P1V41P_HOLDER_CONTROL: 'iluma-i',
  P1V41M_HOLDER_CONTROL: 'iluma-i',
  P1V41B_HOLDER_CONTROL: 'iluma-i',
};

export interface HardwareDetection {
  /** A one-piece device identified by its charger/control DUSN. */
  readonly onePiece?: Exclude<DeviceModel, 'unknown'>;
  readonly charger?: ChargerModel;
  readonly holder?: HolderModel;
  /** Internal platform id shown as the model number, e.g. `P1V41M`. */
  readonly internalId?: string;
  readonly serial?: string;
}

const INTERNAL_IDS: Readonly<Record<DusnDeviceType, string | undefined>> = {
  P1V40V_CHARGER: 'P1V40V',
  P1V40V_HOLDER_CONTROL: 'P1V40V',
  P1V40C_CHARGER: 'P1V40C',
  P1V40C_HOLDER_CONTROL: 'P1V40C',
  P1V40D_CONTROL: 'P1V40D',
  P1V41P_CHARGER: 'P1V41P',
  P1V41P_HOLDER_CONTROL: 'P1V41P',
  P1V41M_CHARGER: 'P1V41M',
  P1V41M_HOLDER_CONTROL: 'P1V41M',
  P1V41B_CHARGER: 'P1V41B',
  P1V41B_HOLDER_CONTROL: 'P1V41B',
  P1V41J_CONTROL: 'P1V41J',
  P1V41A_CONTROL: 'P1V41A',
  P1V41AU3_CONTROL: 'P1V41AU3',
  UNKNOWN: undefined,
};

/** The `P1Vxx` family id behind a DUSN device type. */
export function internalIdFor(type: DusnDeviceType | undefined): string | undefined {
  return type === undefined ? undefined : INTERNAL_IDS[type];
}

export function hardwareFromTypes(
  charger: DusnDeviceType | undefined,
  holder: DusnDeviceType | undefined,
  serial?: string,
): HardwareDetection | null {
  if (charger !== undefined) {
    const onePiece = ONE_PIECE[charger];
    if (onePiece !== undefined) {
      const internalId = internalIdFor(charger);
      return {
        onePiece,
        ...(internalId === undefined ? {} : { internalId }),
        ...(serial === undefined ? {} : { serial }),
      };
    }
  }
  const chargerModel = charger === undefined ? undefined : CHARGERS[charger];
  const holderModel = holder === undefined ? undefined : HOLDERS[holder];
  if (chargerModel === undefined && holderModel === undefined) return null;
  const internalId = internalIdFor(charger) ?? internalIdFor(holder);
  return {
    ...(chargerModel === undefined ? {} : { charger: chargerModel }),
    ...(holderModel === undefined ? {} : { holder: holderModel }),
    ...(internalId === undefined ? {} : { internalId }),
    ...(serial === undefined ? {} : { serial }),
  };
}

export interface ResolvedKit {
  readonly model: DeviceModel;
  readonly components: DeviceComponents | null;
}

/**
 * Combine detected component types with the advertised-name fallback. DUSN
 * evidence wins over the name; if only one half was readable, keep the other
 * half from the standard kit for that half.
 */
export function resolveKit(
  detection: HardwareDetection | null,
  detectedModel: DeviceModel,
  modelHint?: DeviceModel,
  componentsHint?: DeviceComponents,
): ResolvedKit {
  if (detection?.onePiece !== undefined) return { model: detection.onePiece, components: null };
  if (detection !== null && (detection.charger !== undefined || detection.holder !== undefined)) {
    if (detection.charger !== undefined && detection.holder !== undefined) {
      const components = { holder: detection.holder, charger: detection.charger };
      return { model: kitModelFor(components) ?? detection.charger, components };
    }
    if (detection.charger !== undefined) {
      const components = componentsFor(detection.charger);
      return { model: detection.charger, components };
    }
    const fallback =
      detectedModel !== 'unknown' && hasHolder(detectedModel)
        ? detectedModel
        : modelHint !== undefined && hasHolder(modelHint)
          ? modelHint
          : null;
    const charger: ChargerModel =
      fallback === null ? (detection.holder === 'iluma-i' ? 'iluma-i' : 'iluma') : componentsFor(fallback)!.charger;
    const components = { holder: detection.holder!, charger };
    return { model: kitModelFor(components) ?? charger, components };
  }

  const model = detectedModel !== 'unknown' ? detectedModel : (modelHint ?? 'unknown');
  const standard = componentsFor(model);
  if (standard !== null) {
    const components = componentsHint ?? standard;
    return { model: kitModelFor(components) ?? components.charger, components };
  }
  return { model, components: null };
}
