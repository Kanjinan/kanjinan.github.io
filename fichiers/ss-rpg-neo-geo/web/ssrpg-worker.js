// Worker : verifie (SHA-1) et convertit une piste audio du CD en ADPCM-B.
import { encodeTrack } from "./ssrpg-core.js";

self.onmessage = async (e) => {
  const { n, buf, music } = e.data;
  try {
    const sha1 = hex(await crypto.subtle.digest("SHA-1", buf));
    const enc = encodeTrack(new Int16Array(buf, 0, buf.byteLength >> 1), music);
    self.postMessage({ n, sha1, enc }, [enc.buffer]);
  } catch (err) {
    self.postMessage({ n, error: String(err) });
  }
};

function hex(b) {
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}
