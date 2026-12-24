import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ackHeartFrame,
  buildFrame,
  parseCardEvent,
  parseHeartIndexCmd,
  readPayloadLen,
  tryTakeFrame,
} from "./protocol";

describe("tak protocol", () => {
  it("buildFrame checksum + etx", () => {
    const frame = buildFrame(44, 1, []);
    assert.equal(frame[0], 2);
    assert.equal(frame[2], 44);
    assert.equal(frame[frame.length - 1], 3);
    let xor = 0;
    for (let i = 0; i < frame.length - 2; i++) xor ^= frame[i]!;
    assert.equal(xor, frame[frame.length - 2]);
  });

  it("readPayloadLen matches CheckCs (byte5 high)", () => {
    const buf = Buffer.from([2, 0, 86, 0, 0, 0x00, 0x22]);
    assert.equal(readPayloadLen(buf), 34);
  });

  it("tryTakeFrame parses heart sample from BDK", () => {
    const hex =
      "02005600000022001a0b1209150b0f11003990000000000000830000314c33313331ffff00000000002b03";
    const raw = Buffer.from(hex, "hex");
    const taken = tryTakeFrame(raw);
    assert.ok(taken);
    assert.equal(taken!.frame.cmd, 86);
    assert.equal(taken!.rest.length, 0);
    const heart = parseHeartIndexCmd(taken!.frame.raw);
    assert.ok(heart);
    assert.equal(heart!.serialNo, "1L3131");
    assert.equal(heart!.indexCmd, 0);
  });

  it("ackHeartFrame is cmd 86", () => {
    const ack = ackHeartFrame(0, 23456);
    assert.equal(ack[2], 86);
    assert.equal(ack[ack.length - 1], 3);
  });

  it("parseCardEvent extracts tag/door/reader", () => {
    // Minimal RTCPCardEvent-sized buffer with card=15009004, door=1, reader bit clear
    const raw = Buffer.alloc(23, 0);
    raw[0] = 2;
    raw[2] = 83;
    raw[5] = 0;
    raw[6] = 14; // BE len if used; struct offsets still absolute
    raw.writeUInt32LE(15009004, 7);
    raw[11] = 1;
    raw[12] = 2;
    raw[13] = 3;
    raw[14] = 4;
    raw[15] = 5;
    raw[16] = 26;
    raw[17] = 1; // event type 1, reader 0
    raw[18] = 1; // door
    raw[19] = 1;
    raw[20] = 7; // index
    const card = parseCardEvent(raw);
    assert.ok(card);
    assert.equal(card!.tagCode, "15009004");
    assert.equal(card!.door, 1);
    assert.equal(card!.reader, 0);
    assert.equal(card!.index, 7);
  });
});
