import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatalogInstrument, ClientRequest, Dataset, RefDataInstrument } from "./types.ts";

function readJson<T>(dir: string, file: string): T {
  const path = join(dir, file);
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    throw new Error(`Could not read dataset file ${path}: ${(error as Error).message}`);
  }
}

export function loadDataset(dir: string): Dataset {
  return {
    instruments: readJson<RefDataInstrument[]>(dir, "refdata-instruments.json"),
    catalog: readJson<CatalogInstrument[]>(dir, "acme-catalog.json"),
    requests: readJson<ClientRequest[]>(dir, "acme-requests.json"),
  };
}
