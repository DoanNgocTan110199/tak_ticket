import { loadDevicesConfig, type FaceBoxConfig } from "@/lib/config";

export type EnrollResult = { ok: true; uid: string; marker: string } | { ok: false; error: string };
export type DeleteResult = { ok: true; deleted: number } | { ok: false; error: string };

type CgiMap = Record<string, string>;
type CgiStep = "login" | "uploadfile" | "upload%" | "setWhitelist" | "getWhitelist" | string;

const BODY_LOG_MAX = 800;
const UPLOAD_POLL_MS = 250;
const UPLOAD_TIMEOUT_MS = 30_000;
const UPLOAD_IDLE_LIMIT = 8;

function clip(text: string, max = BODY_LOG_MAX) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…(+${t.length - max}B)`;
}

/**
 * Port từ X.LprGateway / TAK_Terminal CgiParser:
 * - bỏ root. prefix
 * - HTML rỗng / "ok" = bare OK (ACK upload)
 */
function parseCgi(body: string): CgiMap & { __bareOk?: boolean } {
  const map: CgiMap & { __bareOk?: boolean } = {};
  for (const rawLine of body.split("\n")) {
    const line = rawLine.replace(/^\uFEFF/, "").trim();
    if (!line || line.startsWith("<")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    let key = line.slice(0, separator).trim();
    if (key.startsWith("root.")) key = key.slice("root.".length);
    if (!key) continue;
    map[key] = line.slice(separator + 1);
  }

  if (Object.keys(map).length === 0 && isOkToken(body)) {
    map.__bareOk = true;
  }
  return map;
}

function isOkToken(text: string) {
  const compact = text.replace(/[\s\uFEFF]/g, "");
  const visible = text
    .replace(/<[^>]*>/g, "")
    .replace(/[\s\uFEFF]/g, "");
  return (
    compact.toLowerCase() === "ok" ||
    compact.toLowerCase() === "<html>ok</html>" ||
    visible.toLowerCase() === "ok" ||
    // FaceGate ACK upload: `<html> </html>` không có KEY=VAL
    compact.toLowerCase() === "<html></html>"
  );
}

function cgiGet(map: CgiMap, ...keys: string[]) {
  for (const k of keys) {
    if (map[k] != null && map[k] !== "") return map[k];
  }
  return undefined;
}

function isCgiOk(map: CgiMap & { __bareOk?: boolean }) {
  if (map.__bareOk) return true;
  const errNo = cgiGet(map, "ERR.no");
  const errDes = cgiGet(map, "ERR.des");
  return errNo === "0" && (errDes == null || errDes.toLowerCase() === "ok");
}

function ensureOk(
  map: CgiMap & { __bareOk?: boolean },
  ctx: { step: CgiStep; boxId: string; url?: string; status?: number; body?: string },
) {
  if (isCgiOk(map)) return;

  const errNo = cgiGet(map, "ERR.no");
  const errDes = cgiGet(map, "ERR.des");

  // Login BoardType: có LOGIN.ulevel + không ERR lỗi
  if (
    ctx.step === "login" &&
    cgiGet(map, "LOGIN.ulevel") != null &&
    (errNo == null || errNo === "0")
  ) {
    return;
  }

  if (ctx.step !== "login" && cgiGet(map, "LOGIN.ulevel") != null) {
    console.warn("[facebox:cgi] FAIL got LOGIN page", {
      step: ctx.step,
      boxId: ctx.boxId,
      bodyPreview: ctx.body != null ? clip(ctx.body) : null,
    });
    throw new Error(`FaceBox CGI lỗi: session/login page @ ${ctx.step}`);
  }

  const errLabel = errDes || errNo || "unknown";
  console.warn("[facebox:cgi] FAIL", {
    step: ctx.step,
    boxId: ctx.boxId,
    url: ctx.url,
    httpStatus: ctx.status,
    errNo: errNo ?? null,
    errDes: errDes ?? null,
    cgiKeys: Object.keys(map)
      .filter((k) => !k.startsWith("__"))
      .slice(0, 40),
    bodyPreview: ctx.body != null ? clip(ctx.body) : null,
  });
  throw new Error(`FaceBox CGI lỗi: ${errLabel} @ ${ctx.step}`);
}

/**
 * Port EnsureUploadAccepted (TAK_Terminal):
 * HTTP 200 không kèm ERR = ACK, kể cả HTML rỗng.
 */
function ensureUploadAccepted(
  map: CgiMap & { __bareOk?: boolean },
  ctx: { boxId: string; url?: string; status?: number; body?: string },
) {
  if (isCgiOk(map)) return;
  const errNo = cgiGet(map, "ERR.no");
  const errDes = cgiGet(map, "ERR.des");
  if (!errNo && !errDes) return; // empty HTML ACK
  ensureOk(map, { ...ctx, step: "uploadfile" });
}

function authHeader(box: FaceBoxConfig) {
  const token = Buffer.from(`${box.username}:${box.password}`).toString("base64");
  return `Basic ${token}`;
}

function randomSessionId() {
  // TAK_Terminal SessionIds: 8 chữ số
  return String(Math.floor(10000000 + Math.random() * 90000000));
}

function nonce() {
  return String(Math.floor(1 + Math.random() * 0x7fffffff));
}

/**
 * Port TAK_Terminal.CgiQuery.Encode:
 * giữ `/` `:` `,` (URLSearchParams encode `:` → `%3A` làm FaceGate hỏng LIST.utext).
 */
function cgiEncode(value: string): string {
  const bytes = Buffer.from(value, "utf8");
  let out = "";
  for (const b of bytes) {
    const ch = String.fromCharCode(b);
    if (
      (b >= 0x30 && b <= 0x39) ||
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      ch === "-" ||
      ch === "_" ||
      ch === "." ||
      ch === "~" ||
      ch === "/" ||
      ch === ":" ||
      ch === ","
    ) {
      out += ch;
    } else {
      out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return out;
}

function buildCgiUrl(
  baseUrl: string,
  path: string,
  query: Record<string, string>,
  cacheBust = false,
): string {
  const q = { ...query };
  if (cacheBust) q.nRanId = String(Math.floor(100000 + Math.random() * 900000000));
  const qs = Object.entries(q)
    .map(([k, v]) => `${cgiEncode(k)}=${cgiEncode(v)}`)
    .join("&");
  return `${baseUrl.replace(/\/$/, "")}${path}?${qs}`;
}

function collectProfiles(map: CgiMap): Array<{ uid: string; marker: string; name?: string }> {
  const items: Array<{ uid: string; marker: string; name?: string }> = [];
  const seen = new Set<string>();

  const push = (uid?: string, marker?: string, name?: string) => {
    if (!uid || !marker || seen.has(uid)) return;
    seen.add(uid);
    items.push({ uid, marker, name });
  };

  // LIST.ITEM{n}.*
  for (const key of Object.keys(map)) {
    const m = /^LIST\.ITEM(\d+)\.utext$/.exec(key);
    if (!m) continue;
    const i = m[1];
    push(map[`LIST.ITEM${i}.uid`], map[key], map[`LIST.ITEM${i}.uname`]);
  }
  // LIST{n}.*
  for (const key of Object.keys(map)) {
    const m = /^LIST(\d+)\.utext$/.exec(key);
    if (!m) continue;
    const i = m[1];
    push(map[`LIST${i}.uid`], map[key], map[`LIST${i}.uname`]);
  }
  // single LIST.*
  push(map["LIST.uid"], map["LIST.utext"], map["LIST.uname"]);
  return items;
}

/**
 * Form giống web FaceGate / TAK_Terminal.BrowserPhotoForm:
 * - field ảnh: `vfileselector` (không phải `file`)
 * - kèm field `txt` = nonce
 * - boundary không quote
 */
function buildBrowserPhotoForm(fileName: string, photoJpeg: Buffer, contentType = "image/jpeg") {
  const boundary = `----TakTerminal${Date.now().toString(16)}${Math.floor(Math.random() * 1e6)}`;
  const type = contentType.split(";")[0]!.trim();
  const preamble =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="vfileselector"; filename="${fileName}"\r\n` +
    `Content-Type: ${type}\r\n\r\n`;
  const closing =
    `\r\n--${boundary}\r\n` +
    `Content-Disposition: form-data; name="txt"\r\n\r\n` +
    `${nonce()}\r\n--${boundary}--\r\n`;
  const body = Buffer.concat([
    Buffer.from(preamble, "ascii"),
    photoJpeg,
    Buffer.from(closing, "ascii"),
  ]);
  return {
    body,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function uploadFailureMessage(state: number) {
  if (state >= 101 && state <= 103) return "Terminal báo lỗi file/hệ thống khi xử lý ảnh";
  if (state === 104) return "Vượt số lượng danh sách tối đa của terminal";
  if (state === 105) return "Không tìm thấy khuôn mặt trong ảnh";
  if (state === 106) return "Terminal báo người đã tồn tại";
  if (state === 107) return "Ảnh sai định dạng";
  return `Terminal trả trạng thái upload ${state}`;
}

/** Giống FaceTerminalPusher: Conflict / Person already exist → coi enroll OK. */
function isConflictError(message: string) {
  const m = message.toLowerCase();
  return (
    m.includes("đã tồn tại") ||
    m.includes("already exist") ||
    m.includes("person already") ||
    m.includes("conflict") ||
    m.includes("upload 106") ||
    m.includes("trạng thái upload 106")
  );
}

function deviceNowRange() {
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}/${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const end = new Date();
  const begin = new Date(end.getTime() - 365 * 24 * 3600 * 1000);
  return { begintime: fmt(begin), endtime: fmt(end) };
}

export class FaceTerminalClient {
  constructor(private readonly box: FaceBoxConfig) {}

  private tag() {
    return `${this.box.id}@${this.box.baseUrl}`;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: authHeader(this.box),
      ...extra,
    };
  }

  private async login() {
    const url = buildCgiUrl(
      this.box.baseUrl,
      "/webs/login",
      { action: "list", group: "LOGIN" },
      true,
    );
    console.info("[facebox:cgi] login →", this.tag(), "user=", this.box.username);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: this.headers(),
        cache: "no-store",
      });
    } catch (e) {
      console.warn("[facebox:cgi] login network error", {
        box: this.tag(),
        error: e instanceof Error ? e.message : String(e),
      });
      throw e;
    }
    const text = await res.text();
    const map = parseCgi(text);
    console.info("[facebox:cgi] login ←", {
      box: this.tag(),
      status: res.status,
      errNo: cgiGet(map, "ERR.no") ?? null,
      errDes: cgiGet(map, "ERR.des") ?? null,
      loginLevel: cgiGet(map, "LOGIN.ulevel") ?? null,
      bodyPreview: clip(text),
    });
    ensureOk(map, {
      step: "login",
      boxId: this.box.id,
      url,
      status: res.status,
      body: text,
    });
  }

  private async getCgi(path: string, query: Record<string, string>, step?: CgiStep) {
    const url = buildCgiUrl(this.box.baseUrl, path, query, true);
    const res = await fetch(url, {
      headers: this.headers(),
      cache: "no-store",
    });
    const text = await res.text();
    const map = parseCgi(text);
    const errDes = cgiGet(map, "ERR.des");
    if (errDes?.toLowerCase() === "logintimeout") {
      console.warn("[facebox:cgi] logintimeout → re-login", path, this.tag());
      await this.login();
      const url2 = buildCgiUrl(this.box.baseUrl, path, query, true);
      const res2 = await fetch(url2, {
        headers: this.headers(),
        cache: "no-store",
      });
      const text2 = await res2.text();
      const map2 = parseCgi(text2);
      ensureOk(map2, {
        step: step || `GET ${path} (retry)`,
        boxId: this.box.id,
        url: url2,
        status: res2.status,
        body: text2,
      });
      return map2;
    }
    ensureOk(map, {
      step: step || `GET ${path}`,
      boxId: this.box.id,
      url,
      status: res.status,
      body: text,
    });
    return map;
  }

  private async postCgi(path: string, query: Record<string, string>, step?: CgiStep): Promise<CgiMap> {
    const url = buildCgiUrl(this.box.baseUrl, path, query, false);
    console.info("[facebox:cgi] POST →", path, this.tag(), {
      action: query.action,
      group: query.group,
      utext: query["LIST.utext"],
      urlPreview: clip(url, 200),
    });
    // TAK_Terminal NonceContent: body = nonce, Content-Type text/html
    const res = await fetch(url, {
      method: "POST",
      headers: this.headers({ "Content-Type": "text/html; charset=UTF-8" }),
      body: nonce(),
      cache: "no-store",
    });
    const text = await res.text();
    const map = parseCgi(text);
    console.info("[facebox:cgi] POST ←", path, {
      box: this.tag(),
      status: res.status,
      errNo: cgiGet(map, "ERR.no") ?? null,
      errDes: cgiGet(map, "ERR.des") ?? null,
      bodyPreview: clip(text),
    });
    const errDes = cgiGet(map, "ERR.des");
    if (errDes?.toLowerCase() === "logintimeout") {
      console.warn("[facebox:cgi] logintimeout → re-login", path, this.tag());
      await this.login();
      return this.postCgi(path, query, step);
    }
    ensureOk(map, {
      step: step || `POST ${path}`,
      boxId: this.box.id,
      url,
      status: res.status,
      body: text,
    });
    return map;
  }

  private async waitUpload(sessionId: string): Promise<{
    filetype: string;
    fileindex: string;
    filepos: string;
  }> {
    const started = Date.now();
    let idle = 0;
    while (Date.now() - started < UPLOAD_TIMEOUT_MS) {
      const pct = await this.getCgi(
        "/webs/getUploadPercent",
        {
          action: "list",
          group: "UPLOAD",
          sessionid: sessionId,
        },
        "upload%",
      );

      const returned = cgiGet(pct, "UPLOAD.sessionid");
      if (returned && returned !== sessionId) {
        throw new Error("UPLOAD.sessionid trả về không khớp session đã gửi");
      }

      const stateText = cgiGet(pct, "UPLOAD.state") ?? "-1";
      const state = Number.parseInt(stateText, 10);
      const stateNum = Number.isFinite(state) ? state : -1;

      if (stateNum === 0) idle += 1;
      else if (stateNum > 0) idle = 0;

      console.info("[facebox:enroll] upload%", {
        box: this.tag(),
        state: stateNum,
        idle,
        filetype: cgiGet(pct, "UPLOAD.dwfiletype", "UPLOAD.filetype"),
        fileindex: cgiGet(pct, "UPLOAD.dwfileindex", "UPLOAD.fileindex"),
        filepos: cgiGet(pct, "UPLOAD.dwfilepos", "UPLOAD.filepos"),
      });

      if (idle >= UPLOAD_IDLE_LIMIT) {
        throw new Error("Terminal không bắt đầu xử lý ảnh vừa gửi");
      }
      if (stateNum >= 101) {
        throw new Error(uploadFailureMessage(stateNum));
      }
      if (stateNum === 100) {
        if (returned && returned !== sessionId) {
          throw new Error("Upload hoàn tất nhưng UPLOAD.sessionid không khớp");
        }
        const filetype = cgiGet(pct, "UPLOAD.dwfiletype", "UPLOAD.filetype");
        const fileindex = cgiGet(pct, "UPLOAD.dwfileindex", "UPLOAD.fileindex");
        const filepos = cgiGet(pct, "UPLOAD.dwfilepos", "UPLOAD.filepos");
        if (!filetype || !fileindex || !filepos) {
          throw new Error("Upload hoàn tất nhưng thiếu tham chiếu ảnh (dwfiletype/index/pos)");
        }
        return { filetype, fileindex, filepos };
      }

      await new Promise((r) => setTimeout(r, UPLOAD_POLL_MS));
    }
    throw new Error("Timeout chờ upload FaceBox");
  }

  async createProfile(input: {
    name: string;
    marker: string;
    photoJpeg?: Buffer | null;
    fileName?: string;
    /** Số thẻ đẩy LIST.MjCardNo / uRFIdCardNum — chỉ dùng hồ sơ thẻ, không gắn vào hồ sơ mặt. */
    cardNo?: string | null;
  }): Promise<EnrollResult> {
    const started = Date.now();
    try {
      const photoJpeg = input.photoJpeg && input.photoJpeg.length > 0 ? input.photoJpeg : null;
      const cardNo = input.cardNo?.trim() || "";
      if (!photoJpeg && !cardNo) {
        return { ok: false, error: "Thiếu ảnh hoặc số thẻ để enroll FaceBox" };
      }

      if (loadDevicesConfig().simulateDevices) {
        console.info(
          `[facebox:simulate] enroll ${this.box.id} marker=${input.marker}${cardNo ? ` card=${cardNo}` : ""}`,
        );
        return { ok: true, uid: `sim-${input.marker}`, marker: input.marker };
      }

      const fileName = (input.fileName || `${input.marker}.jpg`).replace(/[^\x21-\x7e]/g, "_");
      const name = input.name.slice(0, 48);
      const marker = input.marker.slice(0, 64);
      console.info("[facebox:enroll] start", {
        box: this.tag(),
        marker,
        photoBytes: photoJpeg?.length ?? 0,
        cardNo: cardNo || null,
        fileName,
      });

      await this.login();

      let meta: { filetype: string; fileindex: string; filepos: string } | null = null;
      if (photoJpeg) {
        const sessionId = randomSessionId();
        const form = buildBrowserPhotoForm(fileName, photoJpeg);

        const uploadUrl = buildCgiUrl(this.box.baseUrl, "/webs/uploadfile", {
          action: "LISTADD",
          group: "UPLOAD",
          sessionid: sessionId,
          IsCheckSim: "1",
        });

        console.info("[facebox:enroll] upload →", {
          box: this.tag(),
          sessionId,
          url: uploadUrl,
          photoBytes: photoJpeg.length,
          multipartBytes: form.body.length,
          field: "vfileselector",
        });

        let upRes: Response;
        try {
          upRes = await fetch(uploadUrl, {
            method: "POST",
            headers: this.headers({ "Content-Type": form.contentType }),
            body: form.body,
            cache: "no-store",
            signal: AbortSignal.timeout(20_000),
          });
        } catch (e) {
          console.warn("[facebox:enroll] upload network error", {
            box: this.tag(),
            error: e instanceof Error ? e.message : String(e),
          });
          throw e;
        }

        const upText = await upRes.text();
        const upMap = parseCgi(upText);
        console.info("[facebox:enroll] upload ←", {
          box: this.tag(),
          status: upRes.status,
          cgiKeys: Object.keys(upMap).filter((k) => !k.startsWith("__")).slice(0, 30),
          bareOk: !!upMap.__bareOk,
          bodyPreview: clip(upText),
        });
        if (upRes.status < 200 || upRes.status > 299) {
          throw new Error(`Terminal trả HTTP ${upRes.status} @ uploadfile`);
        }
        ensureUploadAccepted(upMap, {
          boxId: this.box.id,
          url: uploadUrl,
          status: upRes.status,
          body: upText,
        });

        try {
          meta = await this.waitUpload(sessionId);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          // FaceTerminalPusher: Conflict → reuse marker, coi như enroll OK
          if (isConflictError(msg)) {
            console.info("[facebox:enroll] conflict (face already on device) → OK", {
              box: this.tag(),
              marker,
              msg,
            });
            const found = await this.findByMarker(marker, name);
            return { ok: true, uid: found?.uid || `exist:${marker}`, marker };
          }
          throw e;
        }
        console.info("[facebox:enroll] upload done", { box: this.tag(), ...meta });
      }

      const listFields: Record<string, string> = {
        action: "add",
        group: "LIST",
        "LIST.uname": name,
        "LIST.utext": marker,
        "LIST.utype": "0",
        "LIST.usex": "0",
        "LIST.ulisttype": "0",
        "LIST.uIsCheckSim": photoJpeg ? "1" : "0",
        "LIST.uid": "-1",
        "LIST.dwfiletype": meta?.filetype || "-1",
        "LIST.dwfileindex": meta?.fileindex || "0",
        "LIST.dwfilepos": meta?.filepos || "0",
      };
      if (cardNo && !photoJpeg) {
        listFields["LIST.ucardtype"] = "2";
        listFields["LIST.MjCardNo"] = cardNo;
        listFields["LIST.uRFIdCardNum"] = cardNo;
      }

      // setWhitelist add — Person already exist! cũng OK (FaceTerminalPusher Conflict)
      try {
        await this.postCgi("/webs/setWhitelist", listFields, "setWhitelist");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!isConflictError(msg)) throw e;
        console.info("[facebox:enroll] setWhitelist conflict → OK", {
          box: this.tag(),
          marker,
          msg,
        });
      }

      const found = await this.findByMarker(marker, name);
      if (!found) {
        // Máy đã nhận add (ERR.ok / conflict) nhưng getWhitelist search hay miss
        // → vẫn cho qua (đúng thực tế bạn kiểm tra trên box).
        console.warn("[facebox:enroll] add OK nhưng search miss — vẫn OK", {
          box: this.tag(),
          marker,
        });
        return { ok: true, uid: `pending:${marker}`, marker };
      }
      console.info("[facebox:enroll] ok", {
        box: this.tag(),
        marker,
        uid: found.uid,
        fileMeta: meta,
        ms: Date.now() - started,
      });
      return { ok: true, uid: found.uid, marker };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (isConflictError(msg)) {
        console.info("[facebox:enroll] conflict → OK", {
          box: this.tag(),
          marker: input.marker,
          msg,
        });
        return { ok: true, uid: `exist:${input.marker}`, marker: input.marker };
      }
      console.warn("[facebox:enroll] fail", {
        box: this.tag(),
        marker: input.marker,
        ms: Date.now() - started,
        error: msg,
      });
      return { ok: false, error: msg };
    }
  }

  async deleteByMarker(
    marker: string,
    searchName?: string,
  ): Promise<DeleteResult> {
    try {
      if (loadDevicesConfig().simulateDevices) {
        console.info(`[facebox:simulate] delete ${this.box.id} marker=${marker}`);
        return { ok: true, deleted: 1 };
      }
      await this.login();
      let deleted = 0;
      // Xóa hết bản ghi khớp (có thể trùng trên máy); thử marker rồi name.
      for (let i = 0; i < 5; i++) {
        const found =
          (await this.findByMarker(marker, searchName)) ||
          (searchName ? await this.findByMarker(marker, undefined) : null);
        if (!found) break;
        await this.postCgi(
          "/webs/setWhitelist",
          {
            action: "del",
            group: "LIST",
            "LIST.uid": found.uid,
          },
          "setWhitelist",
        );
        deleted++;
        console.info("[facebox:delete] removed", {
          box: this.tag(),
          marker: found.marker,
          uid: found.uid,
        });
      }
      if (deleted === 0) {
        console.info("[facebox:delete] không thấy profile", {
          box: this.tag(),
          marker,
          searchName: searchName || null,
        });
      }
      return { ok: true, deleted };
    } catch (e) {
      console.warn("[facebox:delete] fail", {
        box: this.tag(),
        marker,
        error: e instanceof Error ? e.message : String(e),
      });
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private async findByMarker(
    marker: string,
    searchName?: string,
  ): Promise<{ uid: string; marker: string } | null> {
    const { begintime, endtime } = deviceNowRange();
    // 1) Searchname (TAK_Terminal FindByMarker)
    // 2) UI FaceGate: utype=3 + khoảng thời gian (bwlist.js logSearch)
    const queries: Record<string, string>[] = [];
    if (searchName) {
      queries.push({
        action: "list",
        group: "LIST",
        uflag: "0",
        Searchname: searchName.slice(0, 48),
        sequence: "1",
        beginno: "0",
        reqcount: "50",
        sessionid: "0",
      });
    }
    queries.push({
      action: "list",
      group: "LIST",
      uflag: "0",
      Searchname: marker.slice(0, 48),
      sequence: "1",
      beginno: "0",
      reqcount: "50",
      sessionid: "0",
    });
    for (const utype of ["3", "0"]) {
      queries.push({
        action: "list",
        group: "LIST",
        uflag: "0",
        usex: "2",
        uage: "0-100",
        MjCardNo: "",
        pfsel: "0",
        bIsPicNormal: "2",
        begintime,
        endtime,
        utype,
        sequence: "1",
        beginno: "0",
        reqcount: "50",
        sessionid: "0",
      });
    }

    for (const base of queries) {
      let sessionId = base.sessionid || "0";
      let begin = 0;
      for (let page = 0; page < 10; page++) {
        const query: Record<string, string> = {
          ...base,
          beginno: String(begin),
          sessionid: sessionId,
        };
        const map = await this.getCgi("/webs/getWhitelist", query, "getWhitelist");
        sessionId = cgiGet(map, "LIST.sessionid") || sessionId;
        const profiles = collectProfiles(map);
        const total = Number(cgiGet(map, "LIST.totalcount") || 0);
        const rsp = Number(cgiGet(map, "LIST.rspcount") || profiles.length);

        if (page === 0) {
          console.info("[facebox:enroll] whitelist page", {
            box: this.tag(),
            searchName: query.Searchname ?? `(utype=${query.utype ?? "-"})`,
            total,
            rsp,
            sample: profiles.slice(0, 5).map((p) => ({
              uid: p.uid,
              marker: p.marker,
              name: p.name,
            })),
          });
        }

        const matched = profiles.find((p) => p.marker === marker);
        if (matched) return { uid: matched.uid, marker: matched.marker };

        if (rsp === 0 || (total > 0 && begin + rsp >= total)) break;
        begin += rsp > 0 ? rsp : 50;
      }
    }
    return null;
  }
}

export function createFaceClient(box: FaceBoxConfig) {
  return new FaceTerminalClient(box);
}
