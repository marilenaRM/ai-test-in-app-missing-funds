import { Acme, type AcmeRequest, RefData } from "./apis.js";
import type { Config } from "./config.js";
import type { Lookups } from "./decide.js";
import { CachedModelExtractor } from "./extract.js";

export function liveLookups(cfg: Config, acme = new Acme(cfg), refdata = new RefData(cfg), extractor = new CachedModelExtractor(cfg)): Lookups {
  const byClient = new Map<string, Promise<AcmeRequest[]>>();
  return {
    extract: (m) => extractor.extract(m),
    refdataByIsin: (i) => refdata.byIsin(i),
    refdataSearch: (q) => refdata.search(q),
    refdataInstrument: (id) => refdata.instrument(id),
    shareClasses: (f) => refdata.shareClasses(f),
    catalogByIsin: (i) => acme.catalogByIsin(i),
    clientRequests: (clientId) => {
      let p = byClient.get(clientId);
      if (!p) {
        p = acme.requests({ client_id: clientId }).then((rs) => [...rs].sort((a, b) => a.created_at.localeCompare(b.created_at)));
        byClient.set(clientId, p);
      }
      return p;
    },
  };
}
