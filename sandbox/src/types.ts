export type AssetType = "fund" | "etf" | "structured_product" | "private_equity";

export type RefDataInstrument = {
  id: string;
  isin: string;
  name: string;
  share_class: string | null;
  fund_family_id: string | null;
  management_company: string | null;
  asset_type: AssetType;
  currency: string;
  distribution: "acc" | "dist" | null;
  domicile: string;
  inception_date: string | null;
  status: "active" | "liquidated";
  liquidation_date: string | null;
};

export type CatalogInstrument = {
  id: string;
  isin: string;
  name: string;
  refdata_instrument_id: string;
  added_at: string;
};

export type ClientRequest = {
  id: string;
  created_at: string;
  channel: "app" | "email" | "chat";
  client: { id: string; first_name: string };
  message: string;
};

export type Dataset = {
  instruments: RefDataInstrument[];
  catalog: CatalogInstrument[];
  requests: ClientRequest[];
};
