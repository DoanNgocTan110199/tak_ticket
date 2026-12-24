/** TAK.01 binary framing — ported from TcpClass ClassTCPCmd / ClassTCPCmdBase. */

export function buildFrame(command: number, doorAddr: number, data: number[] = []): Buffer {
  const payloadLen = data.length;
  const headerLen = 7;
  const buf = Buffer.alloc(headerLen + payloadLen + 2);
  buf[0] = 2; // STX
  buf[1] = 0;
  buf[2] = command & 0xff;
  buf[3] = 0xff;
  buf[4] = doorAddr & 0xff;
  buf[5] = payloadLen & 0xff;
  buf[6] = (payloadLen >> 8) & 0xff;
  for (let i = 0; i < payloadLen; i++) buf[headerLen + i] = data[i] & 0xff;

  let xor = 0;
  const beforeCs = headerLen + payloadLen;
  for (let i = 0; i < beforeCs; i++) xor ^= buf[i];
  buf[beforeCs] = xor;
  buf[beforeCs + 1] = 3; // ETX
  return buf;
}

export function openDoorFrame(readerIndex: number): Buffer {
  return buildFrame(44, readerIndex + 1);
}

export function closeDoorFrame(readerIndex: number): Buffer {
  return buildFrame(46, readerIndex + 1);
}

export function ackHeartFrame(indexCmd: number, oemCode: number, extra: number[] = []): Buffer {
  const data = [
    (oemCode >> 8) & 0xff,
    oemCode & 0xff,
    0,
    0,
    indexCmd & 0xff,
    (indexCmd >> 8) & 0xff,
    (indexCmd >> 16) & 0xff,
    (indexCmd >> 24) & 0xff,
    ...extra,
  ];
  return buildFrame(86, 1, data);
}

export function ansHistoryFrame(command: number, index: number): Buffer {
  return buildFrame(command, 1, [index & 0xff]);
}

/** SetTime cmd=7 — khớp ClassTCPCmd.SetTime (có DayOfWeek). */
export function setTimeFrame(now = new Date()): Buffer {
  const data = [
    now.getSeconds() & 0xff,
    now.getMinutes() & 0xff,
    now.getHours() & 0xff,
    now.getDay() + 1, // DayOfWeek 1..7 như .NET
    now.getDate() & 0xff,
    (now.getMonth() + 1) & 0xff,
    (now.getFullYear() - 2000) & 0xff,
  ];
  return buildFrame(7, 1, data);
}

export type ParsedFrame = {
  cmd: number;
  raw: Buffer;
  payload: Buffer;
};

/**
 * Độ dài payload theo CheckCs (.NET): buff[5]*256 + buff[6] (byte5 = high).
 * BuildCS khi TX ghi ngược (low@5) — thiết bị vẫn nhận; RX từ thiết bị theo CheckCs.
 */
export function readPayloadLen(buffer: Buffer, offset = 0): number {
  return buffer[offset + 5]! * 256 + buffer[offset + 6]!;
}

/** Extract one complete frame from buffer; returns null if incomplete. */
export function tryTakeFrame(buffer: Buffer): { frame: ParsedFrame; rest: Buffer } | null {
  const stx = buffer.indexOf(2);
  if (stx < 0) {
    // không có STX — giữ tối đa 1 byte phòng STX về sau
    if (buffer.length <= 1) return null;
    return {
      frame: { cmd: -2, raw: Buffer.alloc(0), payload: Buffer.alloc(0) },
      rest: buffer.subarray(buffer.length - 1),
    };
  }
  if (stx > 0) {
    return tryTakeFrame(buffer.subarray(stx));
  }
  if (buffer.length < 9) return null;

  // Ưu tiên cách .NET CheckCs; fallback LE nếu BE ra payload vô lý
  let payloadLen = readPayloadLen(buffer);
  let endian: "be" | "le" = "be";
  if (payloadLen > 512) {
    const le = buffer[5]! | (buffer[6]! << 8);
    if (le <= 512) {
      payloadLen = le;
      endian = "le";
    }
  }
  if (payloadLen > 512) {
    return {
      frame: { cmd: -1, raw: Buffer.from([2]), payload: Buffer.alloc(0) },
      rest: buffer.subarray(1),
    };
  }
  const total = 7 + payloadLen + 2;
  if (buffer.length < total) return null;
  const raw = buffer.subarray(0, total);
  if (raw[raw.length - 1] !== 3) {
    return {
      frame: { cmd: -1, raw: Buffer.from([2]), payload: Buffer.alloc(0) },
      rest: buffer.subarray(1),
    };
  }
  let xor = 0;
  for (let i = 0; i < raw.length - 2; i++) xor ^= raw[i]!;
  if (xor !== raw[raw.length - 2]) {
    return {
      frame: {
        cmd: -1,
        raw: Buffer.from(raw.subarray(0, Math.min(16, raw.length))),
        payload: Buffer.alloc(0),
      },
      rest: buffer.subarray(1),
    };
  }
  void endian;
  return {
    frame: {
      cmd: raw[2]!,
      raw: Buffer.from(raw),
      payload: Buffer.from(raw.subarray(7, 7 + payloadLen)),
    },
    rest: buffer.subarray(total),
  };
}

export type TakCardEvent = {
  tagCode: string;
  door: number;
  reader: number;
  eventType: number;
  deviceTime: Date;
  index: number;
  serialNo?: string;
};

export function parseCardEvent(raw: Buffer): TakCardEvent | null {
  // RTCPCardEvent layout Pack=1
  if (raw.length < 21) return null;
  const card = raw.readUInt32LE(7);
  if (card === 0) return null;
  const second = raw[11];
  const minute = raw[12];
  const hour = raw[13];
  const day = raw[14];
  const month = raw[15];
  const year = raw[16] + 2000;
  const event = raw[17];
  const door = raw[18];
  const index = raw[20];
  const reader = (event & 0x80) >> 7;
  const eventType = event & 0x7f;
  let deviceTime = new Date();
  try {
    deviceTime = new Date(year, month - 1, day, hour, minute, second);
  } catch {
    /* keep now */
  }
  return {
    tagCode: String(card),
    door,
    reader,
    eventType,
    deviceTime,
    index,
  };
}

/**
 * RTCPStatus Pack=1 (offsets):
 * 0..6 header, 7 N1, 8..13 Time, 14..25 status fields,
 * 26..27 OEM, 28..33 Serial, 34..35 Input, 36..39 IndexCmd, 40 CmdOK
 */
export function parseHeartIndexCmd(raw: Buffer): { indexCmd: number; serialNo: string; cmdOk: number } | null {
  if (raw.length < 41) return null;
  const indexCmd = raw.readUInt32LE(36);
  const cmdOk = raw[40];
  const serialNo = raw.subarray(28, 34).toString("ascii").replace(/\0/g, "").trim();
  return { indexCmd, serialNo, cmdOk };
}
