/**
 * WebHID adapter: finds an IQOS USB device, moves SCP frames in HID reports
 * and exposes the connection as a `DeviceLink`.
 *
 * This is the only module that touches `navigator.hid`. The report framing
 * itself lives in `protocol/hid.ts`; register helpers live in
 * `protocol/registers.ts`.
 */
import { copyBytes } from '../protocol/bytes';
import { readSerialPayload } from '../protocol/dusn';
import { SphereError, decodeError, describeError, transportError, usageError } from '../protocol/errors';
import { IQOS_MANUFACTURER, cleanDeviceText, type DeviceInfo } from '../protocol/gatt';
import { firmwareCommand, formatFirmware, parseFirmware } from '../protocol/identity';
import {
  HidFrameAssembler,
  IQOS_VENDOR_ID,
  encodeHidReports,
  hidReportBytes,
  reportLayout,
  type HidReportLayout,
} from '../protocol/hid';
import {
  CHARGER_ADDRESS,
  HOLDER_ADDRESS,
  REG_CHARGER_BATTERY,
  REG_CHARGER_LEVEL,
  REG_HOLDER_CELL,
  REG_MODEL_CODE,
  REG_SERIAL,
  parseChargerBattery,
  parseHolderCell,
  parsePercent16,
  registerCommand,
  registerPayload,
  registerText,
} from '../protocol/registers';
import type { BluetoothSupport, DeviceLink, HidGateway, LinkHooks } from './link';
import { ScpSession, type ScpPort, type Transport } from './session';

/** Budget for opening the device and reading its metadata at connect. */
const CONNECT_TIMEOUT_MS = 15_000;

/** Reject if a step does not settle within `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(transportError(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The parts of WebHID this adapter uses (not every TS DOM lib ships them). */
interface HidInputReportEventLike {
  readonly reportId: number;
  readonly data: DataView;
}

interface HidReportInfoLike {
  readonly reportId: number;
  readonly items?: readonly { readonly reportCount?: number }[];
}

interface HidCollectionLike {
  readonly inputReports?: readonly HidReportInfoLike[];
  readonly outputReports?: readonly { readonly reportId: number }[];
}

interface HidDeviceLike {
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  readonly opened: boolean;
  readonly collections?: readonly HidCollectionLike[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array): Promise<void>;
  oninputreport: ((event: HidInputReportEventLike) => void) | null;
}

interface HidDisconnectEventLike {
  readonly device?: HidDeviceLike;
}

interface HidNavigatorLike {
  requestDevice(options: {
    readonly filters: readonly { readonly vendorId?: number }[];
  }): Promise<HidDeviceLike[]>;
  ondisconnect: ((event: HidDisconnectEventLike) => void) | null;
}

function hidNavigator(): HidNavigatorLike | null {
  if (typeof navigator === 'undefined') return null;
  const hid = (navigator as unknown as { hid?: HidNavigatorLike }).hid;
  return hid ?? null;
}

export function createHidGateway(): HidGateway | null {
  const hid = hidNavigator();
  if (hid === null) return null;

  return {
    support: (): BluetoothSupport => (globalThis.isSecureContext ? 'ok' : 'insecure'),
    open: (hooks) => open(hid, hooks),
  };
}

async function open(hid: HidNavigatorLike, hooks: LinkHooks): Promise<DeviceLink> {
  const chosen = await hid.requestDevice({ filters: [{ vendorId: IQOS_VENDOR_ID }] });
  const device = chosen[0];
  if (device === undefined) throw usageError('No device was selected.', { key: 'error.noneSelected' });
  return openLink(hid, device, hooks);
}

let usbInstance = 0;

function usbDeviceId(device: HidDeviceLike): string {
  const instance = ++usbInstance;
  return `usb:${device.vendorId.toString(16)}:${device.productId.toString(16)}:${cleanDeviceText(device.productName ?? '')}:${instance}`;
}

async function openLink(
  hid: HidNavigatorLike,
  device: HidDeviceLike,
  hooks: LinkHooks,
): Promise<DeviceLink> {
  const layout = reportLayout(device);
  let session: ScpSession | null = null;
  let port: HidPort | null = null;
  let reported = false;

  const detachGlobal = (): void => {
    if (hid.ondisconnect === onDisconnect) hid.ondisconnect = null;
  };
  const report = (reason: string): void => {
    if (reported) return;
    reported = true;
    detachGlobal();
    port?.detach();
    session?.close(reason);
    hooks.onDisconnect?.(reason);
  };
  const onDisconnect = (event: HidDisconnectEventLike): void => {
    if (event.device === device) report('the device was unplugged');
  };

  // One budget covers opening and the metadata reads, as in Web Bluetooth.
  const deadline = Date.now() + CONNECT_TIMEOUT_MS;
  const step = <T>(promise: Promise<T>): Promise<T> =>
    withTimeout(promise, Math.max(0, deadline - Date.now()), 'the device did not answer');
  let opening: Promise<void> | null = null;
  try {
    if (!device.opened) {
      const openPromise = device.open();
      opening = openPromise;
      await step(openPromise);
    }
    port = new HidPort(device, layout);
    port.attach();
    hid.ondisconnect = onDisconnect;
    const activeSession = new ScpSession(port, hooks.onWire ? { onWire: hooks.onWire } : {});
    session = activeSession;
    const productName = device.productName ?? '';
    const info = await step(readUsbInfo(activeSession, productName));
    const name = cleanDeviceText(productName) || 'IQOS USB device';

    return {
      kind: 'usb',
      id: usbDeviceId(device),
      name,
      info,
      transport: activeSession,
      readBatteryLevel: () => readUsbBatteryLevel(activeSession),
      disconnect: () => {
        // Report first: closing the device must not read as an unplug.
        report('disconnected');
        if (device.opened) void device.close().catch(() => undefined);
      },
    };
  } catch (error) {
    detachGlobal();
    port?.detach();
    session?.close('connection setup failed');
    if (device.opened) {
      await device.close().catch(() => undefined);
    } else if (opening !== null) {
      // A timed-out open may still settle later; close it then so it does not
      // stay occupied with nobody attached.
      void opening.then(
        () => (device.opened ? device.close().catch(() => undefined) : undefined),
        () => undefined,
      );
    }
    throw error instanceof SphereError ? error : transportError(describeError(error), error);
  }
}

/**
 * A `ScpPort` backed by HID reports. `ScpSession` hands it BLE-style
 * fragments; it joins them back into one SCP frame and sends the HID
 * report(s). Replies arrive as whole SCP frames with the leading `00`.
 */
class HidPort implements ScpPort {
  private readonly assembler = new HidFrameAssembler();
  private readonly listeners = new Set<(chunk: Uint8Array) => void>();
  private parts: number[] = [];
  private remaining: number | null = null;

  constructor(
    private readonly device: HidDeviceLike,
    private readonly layout: HidReportLayout,
  ) {}

  attach(): void {
    this.device.oninputreport = (event) => {
      const frame = this.assembler.push(event.reportId, hidReportBytes(event.data));
      if (frame === null) return;
      for (const listener of [...this.listeners]) listener(frame);
    };
  }

  detach(): void {
    this.device.oninputreport = null;
  }

  subscribe(listener: (chunk: Uint8Array) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async write(chunk: Uint8Array): Promise<void> {
    const countdown = chunk[0];
    if (countdown === undefined) throw transportError('empty USB write fragment');

    if (this.remaining === null) {
      this.parts = [];
      this.remaining = countdown;
    } else if (this.remaining - 1 !== countdown) {
      this.resetFragments();
      throw transportError('out-of-order USB write fragment');
    }

    for (let index = 1; index < chunk.length; index++) this.parts.push(chunk[index] ?? 0);
    this.remaining = countdown;

    if (countdown !== 0) return;

    const frame = Uint8Array.from([0x00, ...this.parts]);
    this.resetFragments();
    for (const report of encodeHidReports(frame, this.layout)) {
      await this.device.sendReport(report.reportId, copyBytes(report.data));
    }
  }

  private resetFragments(): void {
    this.parts = [];
    this.remaining = null;
  }
}

// ── Register-based reads over USB ───────────────────────────────────────────

async function readRegister(
  transport: Transport,
  address: number,
  register: number,
): Promise<Uint8Array> {
  return registerPayload(await transport.request(registerCommand(address, register)));
}

async function best<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

/** Battery percentage: charger register, holder cell, then the 0x90 fallback. */
export async function readUsbBatteryLevel(transport: Transport): Promise<number> {
  const attempts: (() => Promise<number | undefined>)[] = [
    async () =>
      parseChargerBattery(await readRegister(transport, CHARGER_ADDRESS, REG_CHARGER_BATTERY)).percent,
    async () => parseHolderCell(await readRegister(transport, HOLDER_ADDRESS, REG_HOLDER_CELL)).percent,
    async () => parsePercent16(await readRegister(transport, CHARGER_ADDRESS, REG_CHARGER_LEVEL)),
  ];
  let lastError: unknown = decodeError('battery level is not available over USB');
  for (const attempt of attempts) {
    try {
      const level = await attempt();
      if (level !== undefined) return level;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

/** The label model number in a USB product string such as `… - M0001`. */
function productModelNumber(productName: string): string | undefined {
  return /\b([A-Z]\d{4})\b/.exec(productName)?.[1];
}

async function readUsbInfo(transport: Transport, productName: string): Promise<DeviceInfo> {
  const serialReg = await best(async () =>
    readSerialPayload(await readRegister(transport, CHARGER_ADDRESS, REG_SERIAL)),
  );
  const serialNumber = serialReg?.serial;
  const modelNumber =
    (await best(async () => registerText(await readRegister(transport, HOLDER_ADDRESS, REG_MODEL_CODE)))) ??
    (await best(async () => registerText(await readRegister(transport, CHARGER_ADDRESS, REG_MODEL_CODE)))) ??
    productModelNumber(productName);
  const softwareRevision = await best(async () => {
    const frame = await transport.request(firmwareCommand('stick'));
    return formatFirmware(parseFirmware(frame, 'stick'));
  });
  return {
    ...(serialNumber === undefined ? {} : { serialNumber }),
    ...(modelNumber === undefined ? {} : { modelNumber }),
    ...(softwareRevision === undefined ? {} : { softwareRevision }),
    manufacturerName: IQOS_MANUFACTURER,
  };
}
