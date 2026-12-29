import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCommand } from '../src/console/parse';
import { toHex } from '../src/protocol/bytes';
import { reportLayout, encodeHidReports, HidFrameAssembler } from '../src/protocol/hid';
import {
  EMPTY_DIAGNOSIS,
  LOAD_TELEMETRY,
  applyDiagnosisFrame,
  firmwareCommand,
} from '../src/protocol/identity';
import {
  REG_CHARGER_BATTERY,
  REG_CHARGER_LEVEL,
  REG_HOLDER_CELL,
  REG_MODEL_CODE,
  REG_SERIAL,
  registerCommand,
} from '../src/protocol/registers';
import { classicFrame, extendedFrame } from '../src/protocol/scp';
import { LOAD_BRIGHTNESS, parseBrightness } from '../src/protocol/settings';
import type { HidGateway } from '../src/transport/link';
import type { WireEvent } from '../src/transport/session';
import { createHidGateway } from '../src/transport/web-hid';

type InputReportEvent = { readonly reportId: number; readonly data: DataView };

interface CollectionLike {
  readonly inputReports?: readonly {
    readonly reportId: number;
    readonly items?: readonly { readonly reportCount?: number }[];
  }[];
  readonly outputReports?: readonly { readonly reportId: number }[];
}

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

function firmwarePayload(): number[] {
  // parseFirmware reads bytes 6..9 of the frame: payload[2..5].
  return [0, 0, 141, 4, 1, 24, 0, 0, 0, 0, 0, 0, 0, 0];
}

function defaultResponder(frame: Uint8Array): Uint8Array | null {
  const hex = toHex(frame);
  if (hex === toHex(firmwareCommand('stick'))) {
    return classicFrame(0xc0, 0x88, 0x00, firmwarePayload());
  }
  if (hex === toHex(registerCommand(0xc0, REG_SERIAL))) {
    return classicFrame(0xc0, 0x89, 0x00, [...ascii('ABC12345678901')]);
  }
  if (hex === toHex(registerCommand(0xc9, REG_MODEL_CODE))) {
    return classicFrame(0x08, 0x84, 0x22, [...ascii('42PT')]);
  }
  if (hex === toHex(registerCommand(0xc0, REG_CHARGER_BATTERY))) {
    return classicFrame(0xc0, 0x85, 0x20, [0xe8, 0x01, 0x47, 0x1b]);
  }
  if (hex === toHex(LOAD_BRIGHTNESS)) {
    return classicFrame(0xc0, 0x86, 0x23, [0x64, 0x00, 0x00, 0x00]);
  }
  return null;
}

class FakeHidDevice {
  readonly vendorId = 0x2759;
  readonly productId = 0x0003;
  readonly productName: string;
  readonly collections: readonly CollectionLike[];
  opened = false;
  oninputreport: ((event: InputReportEvent) => void) | null = null;
  readonly sent: { reportId: number; data: Uint8Array }[] = [];
  private readonly assembler = new HidFrameAssembler();
  private readonly responder: (frame: Uint8Array) => Uint8Array | null;

  closeCalls = 0;
  private readonly hangOpen: boolean;
  private readonly openGate: Promise<void> | null;

  constructor(
    options: {
      readonly productName?: string;
      readonly wide?: boolean;
      readonly responder?: (frame: Uint8Array) => Uint8Array | null;
      readonly hangOpen?: boolean;
      readonly openGate?: Promise<void>;
    } = {},
  ) {
    this.hangOpen = options.hangOpen === true;
    this.openGate = options.openGate ?? null;
    this.productName = options.productName ?? 'IQOS ILUMA i';
    this.collections =
      options.wide === true
        ? [
            {
              inputReports: [{ reportId: 0x3f, items: [{ reportCount: 63 }] }],
              outputReports: [{ reportId: 0x3f }, { reportId: 0x40 }],
            },
          ]
        : [
            {
              inputReports: [{ reportId: 0x3f, items: [{ reportCount: 31 }] }],
              outputReports: [{ reportId: 0x3f }],
            },
          ];
    this.responder = options.responder ?? defaultResponder;
  }

  async open(): Promise<void> {
    if (this.openGate !== null) await this.openGate;
    else if (this.hangOpen) return new Promise(() => undefined);
    this.opened = true;
  }

  async close(): Promise<void> {
    this.closeCalls++;
    this.opened = false;
  }

  async sendReport(reportId: number, data: Uint8Array): Promise<void> {
    if (!this.opened) throw new Error('device is not open');
    this.sent.push({ reportId, data: Uint8Array.from(data) });
    const frame = this.assembler.push(reportId, data);
    if (frame === null) return;
    const response = this.responder(frame);
    if (response === null) return;
    const reports = encodeHidReports(response, reportLayout(this));
    await Promise.resolve();
    for (const report of reports) {
      this.oninputreport?.({
        reportId: report.reportId,
        data: new DataView(report.data.buffer.slice(0)),
      });
    }
  }
}

class FakeHid {
  readonly chooserRequests: unknown[] = [];
  chosen: FakeHidDevice | null;
  ondisconnect: ((event: { device?: FakeHidDevice }) => void) | null = null;

  constructor(chosen: FakeHidDevice | null = new FakeHidDevice()) {
    this.chosen = chosen;
  }

  async requestDevice(options: unknown): Promise<FakeHidDevice[]> {
    this.chooserRequests.push(options);
    if (this.chosen === null) {
      throw Object.assign(new Error('User cancelled the requestDevice() chooser.'), {
        name: 'NotFoundError',
      });
    }
    return [this.chosen];
  }
}

function install(hid: FakeHid | undefined, secure = true): HidGateway | null {
  vi.stubGlobal('navigator', hid === undefined ? {} : { hid });
  vi.stubGlobal('isSecureContext', secure);
  return createHidGateway();
}

function gateway(hid: FakeHid): HidGateway {
  const created = install(hid);
  if (created === null) throw new Error('gateway unavailable');
  return created;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('createHidGateway', () => {
  it('is absent where WebHID does not exist', () => {
    expect(install(undefined)).toBeNull();
    vi.stubGlobal('navigator', undefined);
    expect(createHidGateway()).toBeNull();
  });

  it('reports whether the page is secure enough', () => {
    expect(install(new FakeHid())?.support()).toBe('ok');
    expect(install(new FakeHid(), false)?.support()).toBe('insecure');
  });
});

describe('opening a USB device', () => {
  it('asks the chooser for the IQOS vendor id and opens the device', async () => {
    const hid = new FakeHid();
    const wire: WireEvent[] = [];
    const link = await gateway(hid).open({ onWire: (event) => wire.push(event) });
    const device = hid.chosen;

    expect(hid.chooserRequests).toEqual([{ filters: [{ vendorId: 0x2759 }] }]);
    expect(link).toMatchObject({ kind: 'usb', name: 'IQOS ILUMA i' });
    expect(device?.opened).toBe(true);
    expect(device?.sent[0]?.reportId).toBe(0x3f);
    expect(device?.sent[0]?.data.length).toBe(31);
    expect(wire.map((event) => event.direction)).toContain('tx');
    expect(wire.map((event) => event.direction)).toContain('rx');
  });

  it('reads serial, model code and firmware from registers at connect', async () => {
    const hid = new FakeHid();
    const link = await gateway(hid).open({});
    expect(link.info).toEqual({
      serialNumber: 'ABC12345678901',
      modelNumber: '42PT',
      softwareRevision: 'v141.4.1.24',
      manufacturerName: 'Philip Morris Products S.A.',
    });
  });

  it('reads a binary DUSN serial, product-string model number and manufacturer', async () => {
    const hid = new FakeHid();
    const device = new FakeHidDevice({
      productName: 'THS 3.0 - IQOS 4.0I - M0001',
      responder: (frame) => {
        const hex = toHex(frame);
        if (hex === toHex(registerCommand(0xc0, REG_SERIAL))) {
          return classicFrame(0xc0, 0x89, 0x00, [0x33, 0x00, 0x5a, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        }
        if (
          hex === toHex(registerCommand(0xc9, REG_MODEL_CODE)) ||
          hex === toHex(registerCommand(0xc0, REG_MODEL_CODE))
        ) {
          return classicFrame(0x08, 0xa0, 0x22);
        }
        return defaultResponder(frame);
      },
    });
    hid.chosen = device;
    const link = await gateway(hid).open({});
    expect(link.info).toMatchObject({
      serialNumber: '0x0033005A000000000000',
      modelNumber: 'M0001',
      manufacturerName: 'Philip Morris Products S.A.',
    });
  });

  it('reads the battery percentage from the charger register', async () => {
    const hid = new FakeHid();
    const link = await gateway(hid).open({});
    expect(await link.readBatteryLevel()).toBe(71);
  });

  it('falls back to the holder cell and the 0x90 register on a one-piece device', async () => {
    const hid = new FakeHid();
    const device = new FakeHidDevice({
      productName: 'IQOS ILUMA i ONE',
      wide: true,
      responder: (frame) => {
        const hex = toHex(frame);
        if (hex === toHex(registerCommand(0xc0, REG_CHARGER_BATTERY))) {
          return classicFrame(0xc0, 0x85, 0x20, [0x02, 0x00, 0xff, 0x07]);
        }
        if (hex === toHex(registerCommand(0xc9, REG_HOLDER_CELL))) {
          return classicFrame(0x08, 0xa1, 0x24); // device error: holder cell not present
        }
        if (hex === toHex(registerCommand(0xc0, REG_CHARGER_LEVEL))) {
          return classicFrame(0xc0, 0x84, 0x24, [0x3c, 0x00, 0x00, 0x00]);
        }
        return defaultResponder(frame);
      },
    });
    hid.chosen = device;
    const link = await gateway(hid).open({});
    expect(await link.readBatteryLevel()).toBe(60);
  });

  it('runs the existing settings commands over USB reports', async () => {
    const hid = new FakeHid();
    const link = await gateway(hid).open({});
    expect(parseBrightness(await link.transport.request(LOAD_BRIGHTNESS))).toBe('high');
    const last = hid.chosen?.sent.at(-1);
    expect(last?.reportId).toBe(0x3f);
    expect(toHex(last?.data.subarray(0, 5) ?? new Uint8Array())).toBe('04 C0 02 23 C3');
  });

  it('reassembles a segmented 0x40 reply on a 63-byte device', async () => {
    const hid = new FakeHid();
    const records = Array.from({ length: 8 }, () => [0, 0, 0, 0, 0, 0, 0, 0x17]);
    records[7] = [0, 0, 0, 0, 0xd2, 0x04, 0, 0x8e]; // value 1234, tag 0x8e
    const response = extendedFrame(0x08, 0x90, [0x01, 0x01, ...records.flat()]);
    expect(response.length - 1).toBeGreaterThan(62);

    const device = new FakeHidDevice({
      wide: true,
      responder: (frame) =>
        toHex(frame) === toHex(LOAD_TELEMETRY) ? response : defaultResponder(frame),
    });
    hid.chosen = device;
    const link = await gateway(hid).open({});
    const reply = await link.transport.request(LOAD_TELEMETRY);
    expect(toHex(reply)).toBe(toHex(response));
    const diagnosis = applyDiagnosisFrame(EMPTY_DIAGNOSIS, reply);
    expect(diagnosis.puffCount).toBe(1234);
    expect(device.sent.at(-1)?.reportId).toBe(0x3f);
  });

  it('gives each opened USB link an id of its own', async () => {
    const hid = new FakeHid();
    const first = await gateway(hid).open({});
    first.disconnect();
    const second = await gateway(hid).open({});
    expect(hid.chooserRequests).toHaveLength(2);
    expect(second.id).not.toBe(first.id);
  });

  it('gives up when opening the device itself never settles, without double prefixes', async () => {
    const hid = new FakeHid(new FakeHidDevice({ hangOpen: true }));
    const opened = gateway(hid);
    vi.useFakeTimers();
    const pending = opened.open({});
    const caught = pending.then(() => { throw new Error('expected a rejection'); }, (error: unknown) => error as Error);
    await vi.advanceTimersByTimeAsync(15_001);
    const error = await caught;
    expect(error.message).toBe('the device did not answer');
    expect(hid.chosen?.opened).toBe(false);
  });

  it('closes a device whose open finishes after the handshake timeout', async () => {
    vi.useFakeTimers();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const hid = new FakeHid(new FakeHidDevice({ openGate: gate }));
    const pending = gateway(hid).open({});
    const rejection = expect(pending).rejects.toThrow(/the device did not answer/);
    await vi.advanceTimersByTimeAsync(15_001);
    await rejection;
    expect(hid.chosen?.opened).toBe(false);
    expect(hid.chosen?.closeCalls).toBe(0);

    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(hid.chosen?.opened).toBe(false);
    expect(hid.chosen?.closeCalls).toBe(1);
  });

  it('shares one 15s budget between opening and reading metadata', async () => {
    vi.useFakeTimers();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const device = new FakeHidDevice({ openGate: gate, responder: () => null });
    const hid = new FakeHid(device);
    const pending = gateway(hid).open({});
    const rejection = expect(pending).rejects.toThrow(/the device did not answer/);
    await vi.advanceTimersByTimeAsync(14_000);
    release();
    await vi.advanceTimersByTimeAsync(1_001);
    await rejection;
    expect(device.opened).toBe(false);
  });

  it('stops waiting for connect reads after the shared budget', async () => {
    const hid = new FakeHid(new FakeHidDevice({ responder: () => null }));
    const opened = gateway(hid);
    vi.useFakeTimers();
    const pending = opened.open({});
    const rejection = expect(pending).rejects.toThrow(/the device did not answer/);
    await vi.advanceTimersByTimeAsync(15_001);
    await rejection;
    expect(hid.chosen?.opened).toBe(false);
  });

  it('reports an unplug through the disconnect hook', async () => {
    const hid = new FakeHid();
    const reasons: string[] = [];
    const link = await gateway(hid).open({ onDisconnect: (reason) => reasons.push(reason) });
    const device = hid.chosen;
    if (device === null) throw new Error('no device');
    hid.ondisconnect?.({ device });
    expect(reasons).toEqual(['the device was unplugged']);
    expect(hid.ondisconnect).toBeNull();
    await Promise.resolve();
    link.disconnect();
    expect(reasons).toEqual(['the device was unplugged']);
  });

  it('reports a user disconnect once and closes the device', async () => {
    const hid = new FakeHid();
    const reasons: string[] = [];
    const link = await gateway(hid).open({ onDisconnect: (reason) => reasons.push(reason) });
    link.disconnect();
    expect(reasons).toEqual(['disconnected']);
    expect(hid.chosen?.opened).toBe(false);
    expect(hid.ondisconnect).toBeNull();
  });

  it('rejects when the chooser is cancelled', async () => {
    const hid = new FakeHid(null);
    await expect(gateway(hid).open({})).rejects.toMatchObject({ name: 'NotFoundError' });
  });
});

describe('the console', () => {
  it('accepts connect usb', () => {
    expect(parseCommand('connect usb')).toEqual({ name: 'connect', target: { kind: 'usb' } });
    expect(parseCommand('connect USB')).toEqual({ name: 'connect', target: { kind: 'usb' } });
  });

  it('reads a raw register by address and register number', () => {
    expect(parseCommand('register C0 81')).toEqual({ name: 'register', address: 0xc0, register: 0x81 });
    expect(parseCommand('register c9 1ff')).toEqual({ name: 'register', address: 0xc9, register: 0x1ff });
    expect(() => parseCommand('register C0')).toThrow(/Usage/);
    expect(() => parseCommand('register GG 81')).toThrow(/Usage/);
    expect(() => parseCommand('register C0 400')).toThrow(/out of range/);
  });
});
