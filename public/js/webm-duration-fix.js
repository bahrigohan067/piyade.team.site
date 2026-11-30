/**
 * ==============================================================================
 * 🔧 PIYADE WORLD — SAF JS WEBM DURATION & CUES YAMASI (public/js/webm-duration-fix.js)
 * ==============================================================================
 * - Chrome / Edge MediaRecorder çıktısı WebM dosyalarında eksik kalan EBML
 *   Info/Duration (0x4489), bilinen Segment boyutu ve Cues (0x1C53BB6B)
 *   atlama tablosunu harici paket (ffmpeg/ebml) OLMADAN saf JavaScript ile yazar.
 * - Hem tarayıcıda (window.WebmDurationFix) hem Node.js'te (require) çalışır.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WebmDurationFix = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const ID_EBML = 0x1a45dfa3;
  const ID_SEGMENT = 0x18538067;
  const ID_INFO = 0x1549a966;
  const ID_TIMECODE_SCALE = 0x2ad7b1;
  const ID_DURATION = 0x4489;
  const ID_TRACKS = 0x1654ae6b;
  const ID_TRACK_ENTRY = 0xae;
  const ID_TRACK_NUMBER = 0xd7;
  const ID_CLUSTER = 0x1f43b675;
  const ID_CLUSTER_TIMECODE = 0xe7;
  const ID_SIMPLE_BLOCK = 0xa3;
  const ID_BLOCK_GROUP = 0xa0;
  const ID_BLOCK = 0xa1;
  const ID_CUES = 0x1c53bb6b;
  const ID_CUE_POINT = 0xbb;
  const ID_CUE_TIME = 0xb3;
  const ID_CUE_TRACK_POSITIONS = 0xb7;
  const ID_CUE_TRACK = 0xf7;
  const ID_CUE_CLUSTER_POSITION = 0xf1;

  function toUint8(input) {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    return new Uint8Array(0);
  }

  function readEbmlVint(u8, offset, keepMarker) {
    if (offset < 0 || offset >= u8.length) return null;
    const first = u8[offset];
    if (first === 0) return null;
    let mask = 0x80;
    let length = 1;
    while (length <= 8 && (first & mask) === 0) {
      mask >>= 1;
      length += 1;
    }
    if (length > 8 || offset + length > u8.length) return null;

    let value = keepMarker ? first : first & ~mask;
    let allOnes = (first & ~mask) === (mask - 1);
    for (let i = 1; i < length; i += 1) {
      const b = u8[offset + i];
      value = value * 256 + b;
      if (b !== 0xff) allOnes = false;
    }
    if (!keepMarker && allOnes) {
      return { value: -1, length, unknown: true };
    }
    return { value, length, unknown: false };
  }

  function encodeElementId(id) {
    if (id <= 0xff) return new Uint8Array([id]);
    if (id <= 0xffff) return new Uint8Array([(id >>> 8) & 0xff, id & 0xff]);
    if (id <= 0xffffff) return new Uint8Array([(id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]);
    return new Uint8Array([(id >>> 24) & 0xff, (id >>> 16) & 0xff, (id >>> 8) & 0xff, id & 0xff]);
  }

  function encodeVintSize(size, fixedBytes = 0) {
    const val = Math.max(0, Math.floor(Number(size) || 0));
    let len = fixedBytes;
    if (!len) {
      if (val < 0x7f) len = 1;
      else if (val < 0x3fff) len = 2;
      else if (val < 0x1fffff) len = 3;
      else if (val < 0x0fffffff) len = 4;
      else len = 8;
    }
    const out = new Uint8Array(len);
    let rem = val;
    for (let i = len - 1; i >= 0; i -= 1) {
      out[i] = rem % 256;
      rem = Math.floor(rem / 256);
    }
    out[0] |= 1 << (8 - len);
    return out;
  }

  function encodeUintBE(val) {
    const n = Math.max(0, Math.floor(Number(val) || 0));
    if (n === 0) return new Uint8Array([0]);
    const bytes = [];
    let rem = n;
    while (rem > 0) {
      bytes.unshift(rem % 256);
      rem = Math.floor(rem / 256);
    }
    return new Uint8Array(bytes);
  }

  function encodeFloat64BE(num) {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, Number(num), false);
    return new Uint8Array(buf);
  }

  function readUintBE(u8, offset, length) {
    let val = 0;
    for (let i = 0; i < length; i += 1) {
      val = val * 256 + u8[offset + i];
    }
    return val;
  }

  function concatUint8(arrays) {
    let total = 0;
    for (const a of arrays) total += a.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const a of arrays) {
      out.set(a, pos);
      pos += a.length;
    }
    return out;
  }

  function makeElement(id, payload, fixedSizeBytes = 0) {
    const idBytes = encodeElementId(id);
    const szBytes = encodeVintSize(payload.length, fixedSizeBytes);
    return concatUint8([idBytes, szBytes, payload]);
  }

  /**
   * Bilinmeyen boyutlu bir Cluster içindeki bir sonraki üst düzey Cluster veya Cues başlangıcını bulur.
   */
  function findNextSegmentChildOffset(u8, fromOffset, limit) {
    for (let i = fromOffset; i + 4 <= limit; i += 1) {
      const b0 = u8[i];
      if (b0 === 0x1f && u8[i + 1] === 0x43 && u8[i + 2] === 0xb6 && u8[i + 3] === 0x75) {
        return i;
      }
      if (b0 === 0x1c && u8[i + 1] === 0x53 && u8[i + 2] === 0xbb && u8[i + 3] === 0x6b) {
        return i;
      }
    }
    return limit;
  }

  /**
   * Cluster gövdesinden Cluster Timecode ve SimpleBlock/Block maksimum göreli zamanını okur.
   */
  function parseClusterTiming(u8, start, end) {
    let timecode = 0;
    let maxRelTimecode = 0;
    let p = start;
    while (p < end) {
      const cid = readEbmlVint(u8, p, true);
      if (!cid) break;
      p += cid.length;
      const csz = readEbmlVint(u8, p, false);
      if (!csz || csz.value < 0) break;
      p += csz.length;
      if (p + csz.value > end) break;

      if (cid.value === ID_CLUSTER_TIMECODE && csz.value >= 1 && csz.value <= 8) {
        timecode = readUintBE(u8, p, csz.value);
      } else if (cid.value === ID_SIMPLE_BLOCK && csz.value >= 4) {
        const trackVint = readEbmlVint(u8, p, false);
        if (trackVint && trackVint.length + 2 <= csz.value) {
          const tcOff = p + trackVint.length;
          let rel = (u8[tcOff] << 8) | u8[tcOff + 1];
          if (rel >= 0x8000) rel -= 0x10000;
          if (rel > maxRelTimecode) maxRelTimecode = rel;
        }
      } else if (cid.value === ID_BLOCK_GROUP) {
        let bp = p;
        const bEnd = p + csz.value;
        while (bp < bEnd) {
          const bid = readEbmlVint(u8, bp, true);
          if (!bid) break;
          bp += bid.length;
          const bsz = readEbmlVint(u8, bp, false);
          if (!bsz || bsz.value < 0) break;
          bp += bsz.length;
          if (bp + bsz.value > bEnd) break;
          if (bid.value === ID_BLOCK && bsz.value >= 4) {
            const trackVint = readEbmlVint(u8, bp, false);
            if (trackVint && trackVint.length + 2 <= bsz.value) {
              const tcOff = bp + trackVint.length;
              let rel = (u8[tcOff] << 8) | u8[tcOff + 1];
              if (rel >= 0x8000) rel -= 0x10000;
              if (rel > maxRelTimecode) maxRelTimecode = rel;
            }
          }
          bp += bsz.value;
        }
      }
      p += csz.value;
    }
    return { timecode, maxRelTimecode };
  }

  /**
   * Tracks bloğundan ilk video parça numarasını (varsayılan 1) bulur.
   */
  function parseFirstTrackNumber(u8, start, end) {
    let p = start;
    while (p < end) {
      const id = readEbmlVint(u8, p, true);
      if (!id) break;
      p += id.length;
      const sz = readEbmlVint(u8, p, false);
      if (!sz || sz.value < 0) break;
      p += sz.length;
      if (p + sz.value > end) break;
      if (id.value === ID_TRACK_ENTRY) {
        let tp = p;
        const tEnd = p + sz.value;
        while (tp < tEnd) {
          const tid = readEbmlVint(u8, tp, true);
          if (!tid) break;
          tp += tid.length;
          const tsz = readEbmlVint(u8, tp, false);
          if (!tsz || tsz.value < 0) break;
          tp += tsz.length;
          if (tp + tsz.value > tEnd) break;
          if (tid.value === ID_TRACK_NUMBER && tsz.value >= 1 && tsz.value <= 4) {
            return readUintBE(u8, tp, tsz.value) || 1;
          }
          tp += tsz.value;
        }
      }
      p += sz.value;
    }
    return 1;
  }

  /**
   * WebM ikili tamponuna eksik Info/Duration (0x4489), bilinen Segment boyutu
   * ve Cues (0x1C53BB6B) atlama tablosu ekler.
   *
   * @param {Uint8Array|Buffer|ArrayBuffer} input
   * @param {number|null} [durationMsHint]
   * @returns {{ buffer: Uint8Array, patched: boolean, durationMs: number|null, cuesCount: number, reason?: string }}
   */
  function patchWebmDuration(input, durationMsHint = null) {
    const u8 = toUint8(input);
    if (u8.length < 16) {
      return { buffer: u8, patched: false, durationMs: null, cuesCount: 0, reason: 'TOO_SHORT' };
    }

    // 1) Üst düzey EBML + Segment konumlarını bul
    let offset = 0;
    let ebmlEnd = -1;
    let segStart = -1;
    let segDataStart = -1;
    let segDataEnd = u8.length;
    let segUnknownSize = false;

    while (offset < u8.length) {
      const id = readEbmlVint(u8, offset, true);
      if (!id) break;
      const elemStart = offset;
      offset += id.length;
      const sz = readEbmlVint(u8, offset, false);
      if (!sz) break;
      offset += sz.length;

      if (id.value === ID_EBML) {
        if (sz.value < 0) break;
        ebmlEnd = offset + sz.value;
        offset = ebmlEnd;
        continue;
      }
      if (id.value === ID_SEGMENT) {
        segStart = elemStart;
        segDataStart = offset;
        segUnknownSize = Boolean(sz.unknown);
        segDataEnd = sz.value >= 0 ? Math.min(u8.length, offset + sz.value) : u8.length;
        break;
      }
      if (sz.value < 0) break;
      offset += sz.value;
    }

    if (segStart === -1 || segDataStart === -1) {
      return { buffer: u8, patched: false, durationMs: null, cuesCount: 0, reason: 'NO_SEGMENT' };
    }

    // 2) Segment çocuklarını tara: Info, Tracks, Cluster'lar, Cues
    let infoElem = null;
    let trackNumber = 1;
    let hasExistingCues = false;
    let hasExistingDuration = false;
    let existingDurationMs = null;
    let timecodeScale = 1_000_000;
    const children = [];
    const clusters = [];

    let p = segDataStart;
    while (p < segDataEnd) {
      const elemStart = p;
      const cid = readEbmlVint(u8, p, true);
      if (!cid) break;
      p += cid.length;
      const csz = readEbmlVint(u8, p, false);
      if (!csz) break;
      const dataStart = p + csz.length;
      let elemEnd;
      if (csz.value >= 0) {
        elemEnd = Math.min(segDataEnd, dataStart + csz.value);
      } else if (cid.value === ID_CLUSTER) {
        elemEnd = findNextSegmentChildOffset(u8, dataStart + 1, segDataEnd);
      } else {
        elemEnd = segDataEnd;
      }

      if (cid.value === ID_INFO) {
        infoElem = { start: elemStart, dataStart, end: elemEnd };
        // Info içeriğini oku
        let ip = dataStart;
        while (ip < elemEnd) {
          const iid = readEbmlVint(u8, ip, true);
          if (!iid) break;
          ip += iid.length;
          const isz = readEbmlVint(u8, ip, false);
          if (!isz || isz.value < 0) break;
          ip += isz.length;
          if (ip + isz.value > elemEnd) break;
          if (iid.value === ID_TIMECODE_SCALE && isz.value >= 1 && isz.value <= 8) {
            const val = readUintBE(u8, ip, isz.value);
            if (val > 0) timecodeScale = val;
          } else if (iid.value === ID_DURATION) {
            hasExistingDuration = true;
            const dv = new DataView(u8.buffer, u8.byteOffset + ip, isz.value);
            const raw = isz.value === 4 ? dv.getFloat32(0, false) : isz.value === 8 ? dv.getFloat64(0, false) : 0;
            if (Number.isFinite(raw) && raw > 0) {
              existingDurationMs = Math.round((raw * timecodeScale) / 1_000_000);
            }
          }
          ip += isz.value;
        }
        children.push({ type: 'info', start: elemStart, dataStart, end: elemEnd });
      } else if (cid.value === ID_TRACKS) {
        trackNumber = parseFirstTrackNumber(u8, dataStart, elemEnd);
        children.push({ type: 'raw', start: elemStart, end: elemEnd });
      } else if (cid.value === ID_CUES) {
        hasExistingCues = true;
        children.push({ type: 'cues', start: elemStart, end: elemEnd });
      } else if (cid.value === ID_CLUSTER) {
        const timing = parseClusterTiming(u8, dataStart, elemEnd);
        const clusterEntry = {
          type: 'cluster',
          start: elemStart,
          dataStart,
          end: elemEnd,
          unknownSize: Boolean(csz.unknown),
          timecode: timing.timecode,
          maxRelTimecode: timing.maxRelTimecode,
        };
        clusters.push(clusterEntry);
        children.push(clusterEntry);
      } else {
        children.push({ type: 'raw', start: elemStart, end: elemEnd });
      }

      p = elemEnd;
    }

    if (!infoElem) {
      return { buffer: u8, patched: false, durationMs: null, cuesCount: 0, reason: 'NO_INFO' };
    }

    // Zaten hem Duration hem Cues hem de bilinen Segment boyutu varsa dokunma
    if (hasExistingDuration && existingDurationMs && hasExistingCues && !segUnknownSize) {
      return {
        buffer: u8,
        patched: false,
        durationMs: existingDurationMs,
        cuesCount: clusters.length,
        reason: 'ALREADY_VALID',
      };
    }

    // 3) Final süreyi belirle (ms)
    let estimatedMs = 0;
    for (const c of clusters) {
      const endUnits = c.timecode + Math.max(0, c.maxRelTimecode);
      const ms = (endUnits * timecodeScale) / 1_000_000;
      if (ms > estimatedMs) estimatedMs = ms;
    }
    if (estimatedMs > 0) estimatedMs += 40; // Son kare süresi tahmini (~25fps)

    const hintNum = Number(durationMsHint);
    const finalDurationMs =
      Number.isFinite(hintNum) && hintNum > 0
        ? Math.round(hintNum)
        : existingDurationMs && existingDurationMs > 0
          ? existingDurationMs
          : estimatedMs > 0
            ? Math.round(estimatedMs)
            : 1000;

    const durationInScale = (finalDurationMs * 1_000_000) / timecodeScale;

    // 4) Info gövdesini Duration ile yeniden inşa et (mevcut Duration varsa değiştir)
    const infoParts = [];
    let ip = infoElem.dataStart;
    while (ip < infoElem.end) {
      const subStart = ip;
      const iid = readEbmlVint(u8, ip, true);
      if (!iid) break;
      ip += iid.length;
      const isz = readEbmlVint(u8, ip, false);
      if (!isz || isz.value < 0) break;
      ip += isz.length;
      const subEnd = Math.min(infoElem.end, ip + isz.value);
      if (iid.value !== ID_DURATION) {
        infoParts.push(u8.subarray(subStart, subEnd));
      }
      ip = subEnd;
    }
    infoParts.push(makeElement(ID_DURATION, encodeFloat64BE(durationInScale)));
    const newInfoElement = makeElement(ID_INFO, concatUint8(infoParts));

    // 5) Segment çocuklarını birleştir ve her Cluster'ın yeni Segment-içi göreli ofsetini kaydet
    const segmentParts = [];
    const cueEntries = [];
    let runningOffset = 0;

    for (const ch of children) {
      if (ch.type === 'info') {
        segmentParts.push(newInfoElement);
        runningOffset += newInfoElement.length;
      } else if (ch.type === 'cues' && !hasExistingCues) {
        // yok
      } else if (ch.type === 'cluster') {
        cueEntries.push({ timecode: ch.timecode, position: runningOffset });
        let clusterBytes;
        if (ch.unknownSize) {
          // Bilinmeyen boyutlu Cluster'ı kesin boyutla yeniden başlıklandır
          const body = u8.subarray(ch.dataStart, ch.end);
          clusterBytes = makeElement(ID_CLUSTER, body);
        } else {
          clusterBytes = u8.subarray(ch.start, ch.end);
        }
        segmentParts.push(clusterBytes);
        runningOffset += clusterBytes.length;
      } else {
        const raw = u8.subarray(ch.start, ch.end);
        segmentParts.push(raw);
        runningOffset += raw.length;
      }
    }

    // 6) Cues eksikse Cluster konumlarıyla standart EBML Cues bloğu ekle
    if (!hasExistingCues && cueEntries.length > 0) {
      const cuePointBufs = cueEntries.map((ce) => {
        const cueTimeEl = makeElement(ID_CUE_TIME, encodeUintBE(ce.timecode));
        const cueTrackEl = makeElement(ID_CUE_TRACK, encodeUintBE(trackNumber));
        const cuePosEl = makeElement(ID_CUE_CLUSTER_POSITION, encodeUintBE(ce.position));
        const trackPosEl = makeElement(ID_CUE_TRACK_POSITIONS, concatUint8([cueTrackEl, cuePosEl]));
        return makeElement(ID_CUE_POINT, concatUint8([cueTimeEl, trackPosEl]));
      });
      const cuesEl = makeElement(ID_CUES, concatUint8(cuePointBufs));
      segmentParts.push(cuesEl);
      runningOffset += cuesEl.length;
    }

    // 7) Bilinen 8-bayt boyutlu Segment başlığı + ön EBML başlığıyla son dosyayı oluştur
    const prefix = u8.subarray(0, segStart);
    const segmentPayload = concatUint8(segmentParts);
    const newSegment = makeElement(ID_SEGMENT, segmentPayload, 8);
    const finalBuf = concatUint8([prefix, newSegment]);

    return {
      buffer: finalBuf,
      patched: true,
      durationMs: finalDurationMs,
      cuesCount: cueEntries.length,
    };
  }

  return {
    readEbmlVint,
    encodeVintSize,
    encodeUintBE,
    patchWebmDuration,
  };
});
