/**
 * IQOS vendor USB-HID report framing.
 *
 * The ILUMA family exposes a vendor-defined HID interface (VID 0x2759, usage
 * page 0xFF00). SCP frames travel in HID reports:
 *
 * - report `0x3F` carries one atomic frame: `[len, addr, header, ...crc]`,
 *   padded with zeroes to the report's declared size (31 or 63 data bytes);
 * - report `0x40` carries one segment of a long frame (63 data bytes):
 *   `[len, segId, chunk...]`, where bit 7 of `segId` marks the first segment
 *   and bits 0-6 count down to zero on the last one.
 *
 * The formats are taken from the official IQOS web app's `HIDCommunicatorClient`
 * and match the captures in `iqos-lab`/`iqos_cli`. Report sizes come from the
 * HID report descriptor, so a 31-byte ILUMA and a 63-byte ILUMA i both work.
 */
import { encodeError } from './errors';
import { MAX_FRAME_LENGTH } from './scp';

export const IQOS_VENDOR_ID = 0x2759;
export const ATOMIC_REPORT_ID = 0x3f;
export const SEGMENT_REPORT_ID = 0x40;
/** Data bytes of a 0x3F report when the descriptor cannot be read. */
export const DEFAULT_REPORT_COUNT = 31;
/** Data bytes of a 0x40 segment report (64-byte report including the id). */
export const SEGMENT_REPORT_SIZE = 63;
/** Payload bytes carried by one 0x40 segment (63 minus len and segId bytes). */
export const SEGMENT_CHUNK_SIZE = 61;

export interface HidReport {
  readonly reportId: number;
  readonly data: Uint8Array;
}

/** What the connected model's HID descriptor allows. */
export interface HidReportLayout {
  /** Bytes in a 0x3F report. 31 on older ILUMA, 63 on ILUMA i/63-byte models. */
  readonly atomicDataSize: number;
  /** Whether long frames can use the 0x40 segmented channel. */
  readonly segmented: boolean;
}

/** Encode one complete SCP frame (leading `00` included) as HID report(s). */
export function encodeHidReports(frame: Uint8Array, layout: HidReportLayout): HidReport[] {
  if (frame[0] !== 0x00) throw encodeError('SCP frame has not been reassembled');
  const raw = frame.subarray(1);
  if (raw.length === 0) throw encodeError('empty SCP frame');

  if (1 + raw.length <= layout.atomicDataSize) {
    const data = new Uint8Array(layout.atomicDataSize);
    data[0] = raw.length;
    data.set(raw, 1);
    return [{ reportId: ATOMIC_REPORT_ID, data }];
  }

  if (!layout.segmented) {
    throw encodeError('frame is too long for this device USB report and it has no segmented channel');
  }
  const count = Math.ceil(raw.length / SEGMENT_CHUNK_SIZE);
  if (count > 0x80) throw encodeError('frame needs too many USB segments');

  const reports: HidReport[] = [];
  for (let index = 0; index < count; index++) {
    const chunk = raw.subarray(index * SEGMENT_CHUNK_SIZE, (index + 1) * SEGMENT_CHUNK_SIZE);
    const data = new Uint8Array(SEGMENT_REPORT_SIZE);
    data[0] = 1 + chunk.length;
    data[1] = (index === 0 ? 0x80 : 0x00) | (count - 1 - index);
    data.set(chunk, 2);
    reports.push({ reportId: SEGMENT_REPORT_ID, data });
  }
  return reports;
}

/**
 * Reassemble HID input reports into complete SCP frames.
 *
 * Returns a frame with the leading `00` SCP prefix, or `null` while a
 * segmented frame is still incomplete or the report carries nothing usable.
 * One instance belongs to one device: segmented state is not shared.
 */
export class HidFrameAssembler {
  private segments: number[] = [];
  private expected: number | null = null;

  push(reportId: number, data: Uint8Array): Uint8Array | null {
    if (reportId === ATOMIC_REPORT_ID) return this.atomic(data);
    if (reportId === SEGMENT_REPORT_ID) return this.segment(data);
    return null;
  }

  reset(): void {
    this.segments = [];
    this.expected = null;
  }

  private atomic(data: Uint8Array): Uint8Array | null {
    const length = data[0];
    // Idle and malformed reports carry no frame and must not disturb a
    // segmented reply that is still arriving.
    if (length === undefined || length < 4 || 1 + length > data.length) return null;
    // A real atomic frame interrupts any segmented response left behind.
    this.reset();
    return Uint8Array.from([0x00, ...data.subarray(1, 1 + length)]);
  }

  private segment(data: Uint8Array): Uint8Array | null {
    const length = data[0];
    const idByte = data[1];
    if (length === undefined || idByte === undefined || length < 2 || 1 + length > data.length) {
      this.reset();
      return null;
    }
    const first = (idByte & 0x80) !== 0;
    const id = idByte & 0x7f;
    if (first) {
      this.segments = [];
      this.expected = id;
    }
    if (this.expected !== id) {
      this.reset();
      return null;
    }
    for (const byte of data.subarray(2, 1 + length)) this.segments.push(byte);
    // Raw bytes without the SCP leading `00`: at most MAX_FRAME_LENGTH - 1.
    if (this.segments.length > MAX_FRAME_LENGTH - 1) {
      this.reset();
      return null;
    }
    if (id !== 0) {
      this.expected = id - 1;
      return null;
    }
    const frame = Uint8Array.from([0x00, ...this.segments]);
    this.reset();
    return frame;
  }
}

/** A HID report descriptor's atomic size and segmented support. */
export function reportLayout(input: {
  readonly collections?: readonly {
    readonly inputReports?: readonly { readonly reportId: number; readonly items?: readonly { readonly reportCount?: number }[] }[];
    readonly outputReports?: readonly { readonly reportId: number }[];
  }[];
}): HidReportLayout {
  let atomicDataSize = DEFAULT_REPORT_COUNT;
  let segmented = false;
  for (const collection of input.collections ?? []) {
    for (const report of collection.inputReports ?? []) {
      if (report.reportId !== ATOMIC_REPORT_ID) continue;
      const items = report.items ?? [];
      let count = 0;
      let valid = items.length > 0;
      for (const item of items) {
        const value = item.reportCount;
        if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
          valid = false;
          break;
        }
        count += value;
      }
      if (valid && count >= 8 && count <= 255) atomicDataSize = count;
    }
    for (const report of collection.outputReports ?? []) {
      if (report.reportId === SEGMENT_REPORT_ID) segmented = true;
    }
  }
  return { atomicDataSize, segmented };
}

/** Decode a data view from an input report event into bytes. */
export function hidReportBytes(view: DataView): Uint8Array {
  return Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
}

