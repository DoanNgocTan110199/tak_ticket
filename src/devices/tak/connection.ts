import net from "net";
import { createHash } from "crypto";
import type { TagReadEvent } from "@/devices/tag-reader/types";
import {
  ackHeartFrame,
  ansHistoryFrame,
  closeDoorFrame,
  openDoorFrame,
  parseCardEvent,
  parseHeartIndexCmd,
  setTimeFrame,
  tryTakeFrame,
} from "@/devices/tak/protocol";

export type TakControllerConfig = {
  id: string;
  host: string;
  port: number;
  oemCode?: number;
  serialNo?: string;
};

type CardHandler = (event: TagReadEvent) => void;

export class TakControllerConnection {
  private socket: net.Socket | null = null;
  private buffer = Buffer.alloc(0);
  private serialNo = "";
  private connecting = false;
  private disposed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartCount = 0;
  private lastConnectLogAt = 0;
  private oemCode: number;
  private host: string;
  private port: number;
  private onCard: CardHandler | null = null;

  constructor(private readonly cfg: TakControllerConfig) {
    this.oemCode = cfg.oemCode ?? 23456;
    this.serialNo = cfg.serialNo ?? "";
    this.host = cfg.host;
    this.port = cfg.port;
  }

  updateConfig(cfg: TakControllerConfig) {
    const hostChanged = cfg.host !== this.host || cfg.port !== this.port;
    this.oemCode = cfg.oemCode ?? 23456;
    if (cfg.serialNo) this.serialNo = cfg.serialNo;
    this.host = cfg.host;
    this.port = cfg.port;
    if (hostChanged && !this.disposed) {
      this.reconnectNow();
    }
  }

  setCardHandler(handler: CardHandler | null) {
    this.onCard = handler;
  }

  get id() {
    return this.cfg.id;
  }

  get connected() {
    return !!this.socket && !this.socket.destroyed && (this.socket as net.Socket & { readyState?: string }).readyState !== "closed";
  }

  start() {
    this.disposed = false;
    this.ensureConnected();
  }

  stop() {
    this.disposed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.destroySocket("stop");
  }

  private reconnectNow() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.destroySocket("reconfig");
    this.ensureConnected();
  }

  private destroySocket(reason: string) {
    const socket = this.socket;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    if (!socket) return;
    try {
      socket.removeAllListeners("data");
      socket.removeAllListeners("error");
      socket.removeAllListeners("close");
      socket.removeAllListeners("connect");
      socket.destroy();
    } catch {
      /* ignore */
    }
    if (reason !== "stop" && reason !== "before-connect") {
      console.warn(`[tak] ${this.cfg.id} socket destroyed (${reason})`);
    }
  }

  openDoor(readerIndex: number): Promise<{ ok: true } | { ok: false; error: string }> {
    return this.sendCommand(openDoorFrame(readerIndex), `openDoor reader=${readerIndex}`);
  }

  closeDoor(readerIndex: number): Promise<{ ok: true } | { ok: false; error: string }> {
    return this.sendCommand(closeDoorFrame(readerIndex), `closeDoor reader=${readerIndex}`);
  }

  private sendCommand(frame: Buffer, label: string): Promise<{ ok: true } | { ok: false; error: string }> {
    return new Promise((resolve) => {
      if (!this.connected) {
        this.ensureConnected();
        resolve({ ok: false, error: `TAK ${this.cfg.id} chưa kết nối` });
        return;
      }
      try {
        this.socket!.write(frame, (err) => {
          if (err) resolve({ ok: false, error: `${label}: ${err.message}` });
          else resolve({ ok: true });
        });
      } catch (e) {
        resolve({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    });
  }

  private ensureConnected() {
    if (this.disposed || this.connecting || this.connected) return;
    this.connecting = true;
    this.destroySocket("before-connect");

    const socket = new net.Socket();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.heartCount = 0;

    socket.setKeepAlive(true, 10000);
    socket.setNoDelay(true);
    socket.on("data", (chunk) => this.onData(chunk));
    socket.on("error", (err) => {
      console.warn(`[tak] ${this.cfg.id} error: ${err.message}`);
    });
    socket.on("close", () => {
      const wasOurs = this.socket === socket;
      this.connecting = false;
      if (wasOurs) this.socket = null;
      if (!this.disposed && wasOurs) {
        console.warn(`[tak] ${this.cfg.id} disconnected — reconnect in 5s`);
        this.scheduleReconnect();
      }
    });

    socket.connect(this.port, this.host, () => {
      this.connecting = false;
      const now = Date.now();
      if (now - this.lastConnectLogAt > 2000) {
        console.info(`[tak] connected ${this.cfg.id} ${this.host}:${this.port}`);
        this.lastConnectLogAt = now;
      }
      setTimeout(() => {
        if (this.socket === socket && !socket.destroyed) {
          try {
            socket.write(setTimeFrame());
          } catch {
            /* ignore */
          }
        }
      }, 300);
    });
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || this.disposed) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected();
    }, 5000);
  }

  private onData(chunk: Buffer) {
    if (this.heartCount === 0 && this.buffer.length === 0) {
      console.info(
        `[tak] ${this.cfg.id} rx first ${chunk.length}B hex=${chunk.subarray(0, Math.min(64, chunk.length)).toString("hex")}`,
      );
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const taken = tryTakeFrame(this.buffer);
      if (!taken) break;
      this.buffer = Buffer.from(taken.rest);
      if (taken.frame.cmd === -2) break;
      if (taken.frame.cmd < 0) {
        if (taken.frame.raw.length) {
          console.warn(
            `[tak] ${this.cfg.id} bad frame, peek=${this.buffer.subarray(0, Math.min(24, this.buffer.length)).toString("hex")} drop=${taken.frame.raw.toString("hex")}`,
          );
        }
        continue;
      }
      this.handleFrame(taken.frame.cmd, taken.frame.raw);
    }
    if (this.buffer.length > 65536) {
      this.buffer = Buffer.from(this.buffer.subarray(this.buffer.length - 4096));
    }
  }

  private handleFrame(cmd: number, raw: Buffer) {
    if (cmd === 86) {
      const heart = parseHeartIndexCmd(raw);
      if (heart) {
        if (heart.serialNo) this.serialNo = heart.serialNo;
        try {
          this.socket?.write(ackHeartFrame(heart.indexCmd, this.oemCode));
        } catch {
          /* ignore */
        }
        this.heartCount++;
        if (this.heartCount <= 5 || this.heartCount % 60 === 0) {
          console.info(
            `[tak] ${this.cfg.id} heart #${this.heartCount} index=${heart.indexCmd} serial=${heart.serialNo || this.serialNo}`,
          );
        }
      } else {
        console.warn(`[tak] ${this.cfg.id} heart parse fail len=${raw.length} hex=${raw.subarray(0, 48).toString("hex")}`);
      }
      return;
    }

    if (cmd === 83) {
      const card = parseCardEvent(raw);
      if (!card) {
        console.warn(`[tak] ${this.cfg.id} card parse fail len=${raw.length} hex=${raw.toString("hex")}`);
        return;
      }
      try {
        this.socket?.write(ansHistoryFrame(83, card.index));
      } catch {
        /* ignore */
      }

      const deviceTime = card.deviceTime.toISOString();
      const receivedAtUtc = new Date().toISOString();
      const identity = `${this.cfg.id}|${card.door}|${card.reader}|${card.tagCode}|${deviceTime}|${card.eventType}`;
      const event: TagReadEvent = {
        eventId: createHash("sha256").update(identity).digest("hex"),
        controllerId: this.cfg.id,
        door: card.door,
        reader: card.reader,
        tagCode: card.tagCode,
        deviceTime,
        receivedAtUtc,
      };
      console.info(
        `[tak] CARD beep tag=${event.tagCode} ctrl=${event.controllerId} door=${event.door} reader=${event.reader} type=${card.eventType}`,
      );
      this.onCard?.(event);
      return;
    }

    // Log lạ 1 lần vài cmd khác để debug
    if (cmd !== 7) {
      console.info(`[tak] ${this.cfg.id} cmd=${cmd} len=${raw.length}`);
    }
    if (cmd === 82 || cmd === 84) {
      const index = raw.length > 20 ? raw[20] : 0;
      try {
        this.socket?.write(ansHistoryFrame(cmd, index));
      } catch {
        /* ignore */
      }
    }
  }
}

type GlobalTak = {
  takPool?: Map<string, TakControllerConnection>;
};

function pool(): Map<string, TakControllerConnection> {
  const g = globalThis as unknown as GlobalTak;
  if (!g.takPool) g.takPool = new Map();
  return g.takPool;
}

export function getTakConnection(cfg: TakControllerConfig): TakControllerConnection {
  const map = pool();
  let conn = map.get(cfg.id);
  if (!conn) {
    conn = new TakControllerConnection(cfg);
    map.set(cfg.id, conn);
  } else {
    conn.updateConfig(cfg);
  }
  return conn;
}

export function getTakConnectionById(id: string): TakControllerConnection | undefined {
  return pool().get(id);
}

export function stopAllTakConnections() {
  for (const conn of pool().values()) conn.stop();
  pool().clear();
}
