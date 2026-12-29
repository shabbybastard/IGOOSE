/** Holder generations: the original ILUMA holder and the ILUMA i holder. */
export type HolderModel = 'iluma' | 'iluma-i';

/** Charger (case) models. The holder shares a generation, the charger names the finish. */
export type ChargerModel = 'iluma' | 'iluma-prime' | 'iluma-i' | 'iluma-i-prime';

export interface DeviceComponents {
  readonly holder: HolderModel;
  readonly charger: ChargerModel;
}

export const HOLDER_MODELS: readonly HolderModel[] = ['iluma', 'iluma-i'];
export const CHARGER_MODELS: readonly ChargerModel[] = [
  'iluma',
  'iluma-prime',
  'iluma-i',
  'iluma-i-prime',
];

/** Known IQOS device models. `unknown` covers anything not yet modelled. */
export type DeviceModel =
  | 'iluma-one'
  | 'iluma'
  | 'iluma-prime'
  | 'iluma-i-one'
  | 'iluma-i'
  | 'iluma-i-prime'
  | 'unknown';

/** Device-level feature flags. */
export type Capability =
  | 'brightness'
  | 'vibration'
  | 'flexpuff'
  | 'flexbattery'
  | 'smartgesture'
  | 'autostart'
  | 'lock'
  | 'charge-vibration';

/** Models a user can select by name, in the order the CLI documents them. */
export const KNOWN_MODELS: readonly Exclude<DeviceModel, 'unknown'>[] = [
  'iluma-i',
  'iluma-i-one',
  'iluma-i-prime',
  'iluma',
  'iluma-one',
  'iluma-prime',
];

const MODEL_LABELS: Record<DeviceModel, string> = {
  'iluma-one': 'ILUMA ONE',
  iluma: 'ILUMA',
  'iluma-prime': 'ILUMA PRIME',
  'iluma-i-one': 'ILUMA i ONE',
  'iluma-i': 'ILUMA i',
  'iluma-i-prime': 'ILUMA i PRIME',
  unknown: 'unknown model',
};

export function modelLabel(model: DeviceModel): string {
  return MODEL_LABELS[model];
}

/** Infer a model from a BLE local name such as `IQOS ILUMA i PRIME`. */
export function modelFromLocalName(name: string): DeviceModel {
  const normalized = name.trim().toUpperCase();
  if (normalized.includes('ILUMA I PRIME')) return 'iluma-i-prime';
  if (normalized.includes('ILUMA I ONE')) return 'iluma-i-one';
  if (normalized.includes('ILUMA I')) return 'iluma-i';
  if (normalized.includes('ILUMA PRIME')) return 'iluma-prime';
  if (normalized.includes('ILUMA ONE')) return 'iluma-one';
  if (normalized.includes('ILUMA')) return 'iluma';
  return 'unknown';
}

/** Parse a model selector the way the CLI's `--model` option does. */
export function parseModelSelector(value: string): DeviceModel | null {
  const normalized = value.trim().toLowerCase().replace(/[_ ]/g, '-');
  return (KNOWN_MODELS as readonly string[]).includes(normalized)
    ? (normalized as DeviceModel)
    : null;
}

export function isIlumaIFamily(model: DeviceModel): boolean {
  return model === 'iluma-i-one' || model === 'iluma-i' || model === 'iluma-i-prime';
}

/** Whether the model is a holder plus charger rather than a one-piece device. */
export function hasHolder(model: DeviceModel): boolean {
  return (
    model === 'iluma' || model === 'iluma-prime' || model === 'iluma-i' || model === 'iluma-i-prime'
  );
}

/** The standard holder and charger a two-piece model is sold with; `null` otherwise. */
export function componentsFor(model: DeviceModel): DeviceComponents | null {
  switch (model) {
    case 'iluma':
      return { holder: 'iluma', charger: 'iluma' };
    case 'iluma-prime':
      return { holder: 'iluma', charger: 'iluma-prime' };
    case 'iluma-i':
      return { holder: 'iluma-i', charger: 'iluma-i' };
    case 'iluma-i-prime':
      return { holder: 'iluma-i', charger: 'iluma-i-prime' };
    default:
      return null;
  }
}

/** The standard kit a component pair forms, or `null` when the two halves differ in generation. */
export function kitModelFor(components: DeviceComponents): Exclude<DeviceModel, 'unknown'> | null {
  if (components.holder === 'iluma') {
    if (components.charger === 'iluma') return 'iluma';
    if (components.charger === 'iluma-prime') return 'iluma-prime';
    return null;
  }
  if (components.charger === 'iluma-i') return 'iluma-i';
  if (components.charger === 'iluma-i-prime') return 'iluma-i-prime';
  return null;
}

export function isMixedComponents(components: DeviceComponents | null): boolean {
  return components !== null && kitModelFor(components) === null;
}

/**
 * Capabilities of a two-piece kit. Settings that live on the holder's
 * firmware (FlexPuff, FlexBattery, Auto Start) belong to the ILUMA i holder;
 * the case finish does not add or remove them.
 */
export function supportsComponents(components: DeviceComponents, capability: Capability): boolean {
  switch (capability) {
    case 'brightness':
    case 'vibration':
    case 'lock':
    case 'smartgesture':
    case 'charge-vibration':
      return true;
    case 'flexpuff':
    case 'flexbattery':
    case 'autostart':
      return components.holder === 'iluma-i';
  }
}

/** Capabilities of the device in hand: components when known, otherwise the model alone. */
export function supportsDevice(
  model: DeviceModel,
  components: DeviceComponents | null,
  capability: Capability,
): boolean {
  return components === null ? supports(model, capability) : supportsComponents(components, capability);
}

/**
 * Capability matrix:
 * - brightness, vibration, lock: every known model;
 * - flexpuff, flexbattery: ILUMA i and ILUMA i PRIME;
 * - smartgesture: ILUMA, ILUMA PRIME and the ILUMA i series;
 * - autostart: the ILUMA i series;
 * - charge-vibration: holder models.
 */
export function supports(model: DeviceModel, capability: Capability): boolean {
  switch (capability) {
    case 'brightness':
    case 'vibration':
    case 'lock':
      return model !== 'unknown';
    case 'flexpuff':
    case 'flexbattery':
      return model === 'iluma-i' || model === 'iluma-i-prime';
    case 'smartgesture':
      return model === 'iluma' || model === 'iluma-prime' || isIlumaIFamily(model);
    case 'autostart':
      return isIlumaIFamily(model);
    case 'charge-vibration':
      return hasHolder(model);
  }
}
