import { describe, expect, it } from 'vitest';
import { fromHex, toHex } from '../src/protocol/bytes';
import {
  ATOMIC_REPORT_ID,
  HidFrameAssembler,
  SEGMENT_CHUNK_SIZE,
  SEGMENT_REPORT_ID,
  SEGMENT_REPORT_SIZE,
  encodeHidReports,
  reportLayout,
  type HidReportLayout,
} from '../src/protocol/hid';
import { classicFrame, extendedFrame } from '../src/protocol/scp';
import {
  parseChargerBattery,
  parseHolderCell,
  parsePercent16,
  registerCommand,
  registerPayload,
  registerText,
} from '../src/protocol/registers';

const layout31: HidReportLayout = { atomicDataSize: 31, segmented: false };
const layout63: HidReportLayout = { atomicDataSize: 63, segmented: true };

describe('HID report framing', () => {
  it('encodes a classic frame as one 0x3F report, as captured from the official app', () => {
    // Serial read at C0:0x01 — the official web app sends `3F 04 C0 01 00 15`.
    const frame = fromHex('00 C0 01 00 15');
    const [report, ...rest] = encodeHidReports(frame, layout31);
    expect(rest).toEqual([]);
    expect(report?.reportId).toBe(ATOMIC_REPORT_ID);
    expect(report?.data.length).toBe(31);
    expect(toHex(report?.data.subarray(0, 5) ?? new Uint8Array())).toBe('04 C0 01 00 15');
    expect([...(report?.data.subarray(5) ?? [])].every((byte) => byte === 0)).toBe(true);
  });

  it('pads to the descriptor size: 31 bytes on ILUMA, 63 on ILUMA i', () => {
    const frame = fromHex('00 C0 00 03 09');
    expect(encodeHidReports(frame, layout31)[0]?.data.length).toBe(31);
    const wide = encodeHidReports(frame, layout63);
    expect(wide).toHaveLength(1);
    expect(wide[0]?.data.length).toBe(63);
    expect(toHex(wide[0]?.data.subarray(0, 6) ?? new Uint8Array())).toBe('04 C0 00 03 09 00');
  });

  it('rejects a frame that is too long without a segmented channel', () => {
    const long = extendedFrame(0xc9, 0x10, new Array<number>(80).fill(0));
    expect(() => encodeHidReports(long, layout31)).toThrow(/segmented/);
  });

  it('splits a long extended frame into 0x40 segments and reassembles it', () => {
    const payload = Array.from({ length: 80 }, (_, index) => index & 0xff);
    const frame = extendedFrame(0xc9, 0x10, payload);
    const rawLength = frame.length - 1;
    expect(rawLength).toBeGreaterThan(SEGMENT_CHUNK_SIZE);

    const reports = encodeHidReports(frame, layout63);
    expect(reports).toHaveLength(Math.ceil(rawLength / SEGMENT_CHUNK_SIZE));
    expect(reports.every((report) => report.reportId === SEGMENT_REPORT_ID)).toBe(true);
    expect(reports.every((report) => report.data.length === SEGMENT_REPORT_SIZE)).toBe(true);
    // First segment: top bit set, countdown = parts - 1, len = 1 + 61 chunk bytes.
    expect(reports[0]?.data[0]).toBe(1 + SEGMENT_CHUNK_SIZE);
    expect(reports[0]?.data[1]).toBe(0x80 | (reports.length - 1));
    // Last segment: countdown 0.
    expect(reports.at(-1)?.data[1]).toBe(0x00);

    const assembler = new HidFrameAssembler();
    let out: Uint8Array | null = null;
    for (const report of reports) out = assembler.push(report.reportId, report.data);
    expect(out).not.toBeNull();
    expect(toHex(out ?? new Uint8Array())).toBe(toHex(frame));
  });

  it('reassembles the largest extended frame, 261 bytes including the prefix', () => {
    const payload = Array.from({ length: 255 }, (_, index) => index & 0xff);
    const frame = extendedFrame(0xc9, 0x10, payload);
    expect(frame.length).toBe(261);
    const reports = encodeHidReports(frame, layout63);
    expect(reports).toHaveLength(5);
    const assembler = new HidFrameAssembler();
    let out: Uint8Array | null = null;
    for (const report of reports) out = assembler.push(report.reportId, report.data);
    expect(toHex(out ?? new Uint8Array())).toBe(toHex(frame));
  });

  it('ignores an idle atomic report in the middle of a segmented reply', () => {
    const frame = extendedFrame(0xc9, 0x10, Array.from({ length: 80 }, (_, index) => index & 0xff));
    const reports = encodeHidReports(frame, layout63);
    const assembler = new HidFrameAssembler();
    expect(assembler.push(reports[0]!.reportId, reports[0]!.data)).toBeNull();
    const idle = new Uint8Array(31);
    idle[0] = 1;
    expect(assembler.push(ATOMIC_REPORT_ID, idle)).toBeNull();
    let out: Uint8Array | null = null;
    for (const report of reports.slice(1)) out = assembler.push(report.reportId, report.data);
    expect(toHex(out ?? new Uint8Array())).toBe(toHex(frame));
  });

  it('drops a segmented reply larger than the maximum frame and recovers', () => {
    const assembler = new HidFrameAssembler();
    const make = (idByte: number): Uint8Array => {
      const data = new Uint8Array(SEGMENT_REPORT_SIZE);
      data[0] = 1 + SEGMENT_CHUNK_SIZE;
      data[1] = idByte;
      data.set(Array.from({ length: SEGMENT_CHUNK_SIZE }, (_, index) => index & 0xff), 2);
      return data;
    };
    expect(assembler.push(SEGMENT_REPORT_ID, make(0x84))).toBeNull();
    expect(assembler.push(SEGMENT_REPORT_ID, make(0x03))).toBeNull();
    expect(assembler.push(SEGMENT_REPORT_ID, make(0x02))).toBeNull();
    expect(assembler.push(SEGMENT_REPORT_ID, make(0x01))).toBeNull();
    // 5 × 61 = 305 bytes, past the 260-byte limit; the frame is dropped.
    expect(assembler.push(SEGMENT_REPORT_ID, make(0x00))).toBeNull();

    const data = new Uint8Array(31);
    data.set(fromHex('04 C0 01 00 15'), 0);
    expect(toHex(assembler.push(ATOMIC_REPORT_ID, data) ?? new Uint8Array())).toBe('00 C0 01 00 15');
  });

  it('decodes an atomic reply using the length byte and ignores the padding', () => {
    const data = new Uint8Array(31);
    data.set(fromHex('0A C0 89 00 33 00 5A 01 02 03 6C'), 0);
    const frame = new HidFrameAssembler().push(ATOMIC_REPORT_ID, data);
    expect(toHex(frame ?? new Uint8Array())).toBe('00 C0 89 00 33 00 5A 01 02 03 6C');
  });

  it('ignores idle, short and unknown reports', () => {
    const assembler = new HidFrameAssembler();
    const idle = new Uint8Array(31);
    idle[0] = 1;
    expect(assembler.push(ATOMIC_REPORT_ID, idle)).toBeNull();
    expect(assembler.push(ATOMIC_REPORT_ID, new Uint8Array(31))).toBeNull();
    expect(assembler.push(0x01, fromHex('04 C0 01 00 15'))).toBeNull();
    expect(assembler.push(ATOMIC_REPORT_ID, fromHex('04 C0 01'))).toBeNull();
  });

  it('drops a segmented reply whose numbering broke and recovers on the next frame', () => {
    const assembler = new HidFrameAssembler();
    const first = new Uint8Array(63);
    first[0] = 4;
    first[1] = 0x81;
    first.set(fromHex('AA BB CC'), 2);
    expect(assembler.push(SEGMENT_REPORT_ID, first)).toBeNull();

    const wrong = new Uint8Array(63);
    wrong[0] = 4;
    wrong[1] = 0x01; // expected the last segment (id 0), not another 1
    wrong.set(fromHex('AA BB CC'), 2);
    expect(assembler.push(SEGMENT_REPORT_ID, wrong)).toBeNull();

    const last = new Uint8Array(63);
    last[0] = 3;
    last[1] = 0x00;
    last.set(fromHex('DD EE'), 2);
    expect(assembler.push(SEGMENT_REPORT_ID, last)).toBeNull();

    const okFirst = new Uint8Array(63);
    okFirst[0] = 4;
    okFirst[1] = 0x81;
    okFirst.set(fromHex('01 02 03'), 2);
    const okLast = new Uint8Array(63);
    okLast[0] = 3;
    okLast[1] = 0x00;
    okLast.set(fromHex('04 05'), 2);
    expect(assembler.push(SEGMENT_REPORT_ID, okFirst)).toBeNull();
    expect(toHex(assembler.push(SEGMENT_REPORT_ID, okLast) ?? new Uint8Array())).toBe(
      '00 01 02 03 04 05',
    );
  });

  it('reads a 31-byte descriptor and a 63-byte one with 0x40 output', () => {
    const narrow = reportLayout({
      collections: [
        {
          inputReports: [{ reportId: 0x3f, items: [{ reportCount: 31 }] }],
          outputReports: [{ reportId: 0x3f }],
        },
      ],
    });
    expect(narrow).toEqual({ atomicDataSize: 31, segmented: false });

    const wide = reportLayout({
      collections: [
        {
          inputReports: [{ reportId: 0x3f, items: [{ reportCount: 63 }] }],
          outputReports: [{ reportId: 0x3f }, { reportId: 0x40 }],
        },
      ],
    });
    expect(wide).toEqual({ atomicDataSize: 63, segmented: true });

    // A broken descriptor falls back to the documented default.
    expect(reportLayout({})).toEqual({ atomicDataSize: 31, segmented: false });

    // A 63-byte atomic report without a 0x40 output report is not segmented.
    const wideOnly = reportLayout({
      collections: [
        {
          inputReports: [{ reportId: 0x3f, items: [{ reportCount: 63 }] }],
          outputReports: [{ reportId: 0x3f }],
        },
      ],
    });
    expect(wideOnly).toEqual({ atomicDataSize: 63, segmented: false });
    expect(() => encodeHidReports(extendedFrame(0xc9, 0x10, new Array<number>(80).fill(0)), wideOnly)).toThrow(
      /segmented/,
    );

    // Multiple input items add up to the report's data size.
    expect(
      reportLayout({
        collections: [{ inputReports: [{ reportId: 0x3f, items: [{ reportCount: 20 }, { reportCount: 11 }] }] }],
      }),
    ).toEqual({ atomicDataSize: 31, segmented: false });

    // An implausible report count falls back to the default too.
    expect(
      reportLayout({
        collections: [{ inputReports: [{ reportId: 0x3f, items: [{ reportCount: 2 }] }] }],
      }),
    ).toEqual({ atomicDataSize: 31, segmented: false });
  });

  it('refuses to encode an unassembled frame', () => {
    expect(() => encodeHidReports(fromHex('C0 01 00 15'), layout31)).toThrow(/reassembled/);
  });
});

describe('register reads', () => {
  it('builds the frames documented for the charger and holder', () => {
    expect(toHex(registerCommand(0xc0, 0x84))).toBe('00 C0 00 21 E7');
    expect(toHex(registerCommand(0xc0, 0x81))).toBe(toHex(classicFrame(0xc0, 0x01, 0x20)));
    expect(toHex(registerCommand(0xc9, 0x86))).toBe(toHex(classicFrame(0xc9, 0x02, 0x21)));
    expect(toHex(registerCommand(0xc0, 0x0c))).toBe(toHex(classicFrame(0xc0, 0x00, 0x03)));
  });

  it('extracts and reads ASCII payloads', () => {
    const response = classicFrame(0xc0, 0x89, 0x00, [...new TextEncoder().encode('ABC12345678901')]);
    expect(registerText(registerPayload(response))).toBe('ABC12345678901');
    const withNul = classicFrame(0xc0, 0x88, 0x22, [0x34, 0x32, 0x50, 0x54, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(registerText(registerPayload(withNul))).toBe('42PT');
  });

  it('parses the charger battery and holder cell registers', () => {
    expect(parseChargerBattery(fromHex('E8 01 47 1B'))).toEqual({
      rawVoltage: 488,
      percent: 71,
      temperatureC: 27,
    });
    expect(parseChargerBattery(fromHex('02 00 FF 07'))).toEqual({
      rawVoltage: 2,
      temperatureC: 7,
    });
    expect(parseHolderCell(fromHex('64 61 BB 00'))).toEqual({ percent: 100, health: 97, capacity: 187 });
    expect(parsePercent16(fromHex('3C 00'))).toBe(60);
    expect(parsePercent16(fromHex('90 01'))).toBeUndefined();
    expect(parsePercent16(fromHex('3C'))).toBeUndefined();
  });

});
