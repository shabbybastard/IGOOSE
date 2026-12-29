import type { DeviceInfo } from '../protocol/gatt';
import type { DeviceModel } from '../protocol/model';
import type { Transport, WireEvent } from './session';

/** A connected device: an SCP transport plus what the link offers besides it. */
export interface DeviceLink {
  readonly kind: 'ble' | 'usb' | 'simulated';
  /** Browser-scoped device identifier. Opaque, and different on every origin. */
  readonly id: string;
  /** Advertised name, e.g. `IQOS ILUMA i`. */
  readonly name: string;
  readonly info: DeviceInfo;
  readonly transport: Transport;
  /** Charge percentage, 0-100. */
  readBatteryLevel(): Promise<number>;
  disconnect(): void;
}

export interface LinkHooks {
  readonly onWire?: (event: WireEvent) => void;
  /** Called once when the link goes away, whoever ended it. */
  readonly onDisconnect?: (reason: string) => void;
}

export type LinkSupport = 'ok' | 'unsupported' | 'insecure';

export type BluetoothSupport = LinkSupport;

export interface OpenRequest {
  /** A device seen before: reconnect to it without listing everything nearby. */
  readonly known?: { readonly id: string; readonly name: string };
  /** List every nearby device instead of only IQOS ones. */
  readonly acceptAll?: boolean;
}

/**
 * Opens simulated devices. The app wires one in on every build, including
 * production; tests may omit it.
 */
export interface SimulatorGateway {
  /** Open a simulated `model`. `unknown` is a device whose name names no model. */
  open(model: DeviceModel, hooks: LinkHooks): DeviceLink;
}

/** How the app reaches real hardware over Web Bluetooth. Absent in tests and unsupported browsers. */
export interface BluetoothGateway {
  support(): BluetoothSupport;
  open(request: OpenRequest, hooks: LinkHooks): Promise<DeviceLink>;
}

/** How the app reaches real hardware over WebHID. Absent where WebHID does not exist. */
export interface HidGateway {
  support(): LinkSupport;
  open(hooks: LinkHooks): Promise<DeviceLink>;
}
