/// <reference lib="webworker" />
/**
 * Inflates an archive away from the UI thread. The main thread falls back to
 * `unzipSync` when workers are unavailable (Node tests, exotic browsers).
 */
import { unzipSync } from "fflate";
import { makeCartridgeFilter, type ZipWorkerFile, type ZipWorkerReply, type ZipWorkerRequest } from "./zipFilter.ts";

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<ZipWorkerRequest>) => {
  const { bytes, limits } = event.data;
  try {
    const files = unzipSync(new Uint8Array(bytes), { filter: makeCartridgeFilter(limits) });
    const out: ZipWorkerFile[] = [];
    for (const [name, data] of Object.entries(files)) {
      if (!data || data.length === 0) continue;
      const copy = new Uint8Array(data);
      out.push({ name, data: copy.buffer as ArrayBuffer });
    }
    const reply: ZipWorkerReply = { ok: true, files: out };
    scope.postMessage(reply, out.map((file) => file.data));
  } catch (error) {
    const reply: ZipWorkerReply = { ok: false, error: error instanceof Error ? error.message : "archive could not be read" };
    scope.postMessage(reply);
  }
};
