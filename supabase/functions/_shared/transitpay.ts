// TransitPay eSIM API v1 client (docs/extra.md, «eSIM Travel»), for the edge
// functions only: the key never reaches a browser.
//
// One method per endpoint. Money stays a decimal string ("1.9500"): the
// database reads it as numeric (rule 6 of TransitPay's guide). Errors become
// TransitPayError with the HTTP status and errors[].errorCode — never the
// text of `detail` (rule 10) and never a response body, which may hold
// installation data (rule 11).

export const TRANSITPAY_URL = "https://b2b-api.transitpay.net/api/v1";

export type TpPackage = {
  id: string;
  isAvailable: boolean;
  priceAmount: string;
  currency: string;
  [field: string]: unknown;
};

/** The short order form (create, list) and the fields of the full one. */
export type TpOrder = {
  id: string;
  clientRequestId: string;
  status: string;
  priceAmount: string;
  currency: string;
  installation?: TpInstallation | null;
  [field: string]: unknown;
};

export type TpInstallation = {
  activationCode: string;
  smdpAddress: string;
  matchingId: string;
  apn: string | null;
};

export type TpAccount = {
  currency: string;
  balance: string;
  reservedAmount: string;
  availableAmount: string;
};

export type TpPage<T> = { items: T[]; page: number; pageSize: number; hasNext: boolean };

/**
 * kind: "http" — TransitPay answered with an error status; "network" — no
 * answer (timeout, dropped connection); "invalid" — an answer that is not
 * the documented JSON.
 */
export class TransitPayError extends Error {
  kind: "http" | "network" | "invalid";
  status: number | null;
  codes: string[];

  constructor(
    kind: "http" | "network" | "invalid",
    status: number | null,
    codes: string[],
    message: string,
  ) {
    super(message);
    this.name = "TransitPayError";
    this.kind = kind;
    this.status = status;
    this.codes = codes;
  }

  /** The key is missing, invalid or revoked, or eSIM is not enabled (rule 9). */
  get stopsAll(): boolean {
    return this.kind === "http" && (this.status === 401 || this.status === 403);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** errors[].errorCode of a problem+json body; [] for the short form or anything else. */
function errorCodes(body: unknown): string[] {
  const errors = (body as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(errors)) return [];
  return errors
    .map((e) => (e as { errorCode?: unknown } | null)?.errorCode)
    .filter((c): c is string => typeof c === "string" && /^[A-Za-z0-9_]{1,100}$/.test(c));
}

export type TransitPayClient = ReturnType<typeof transitPay>;

export function transitPay(options: {
  apiKey: string;
  baseUrl?: string | undefined;
  timeoutMs?: number | undefined;
  fetch?: typeof fetch | undefined;
}) {
  const base = (options.baseUrl || TRANSITPAY_URL).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 20_000;
  const doFetch = options.fetch ?? fetch;

  async function call<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<{ status: number; data: T }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    let text: string;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: {
          "X-Api-Key": options.apiKey,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      text = await res.text();
    } catch (e) {
      const timeout = controller.signal.aborted;
      throw new TransitPayError(
        "network",
        null,
        [],
        `${method} ${path}: ${timeout ? "timeout" : "network error"}`,
      );
    } finally {
      clearTimeout(timer);
    }

    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = undefined;
    }
    if (!res.ok) {
      throw new TransitPayError(
        "http",
        res.status,
        errorCodes(data),
        `${method} ${path}: HTTP ${res.status}`,
      );
    }
    if (data === undefined || data === null || typeof data !== "object") {
      throw new TransitPayError("invalid", res.status, [], `${method} ${path}: not JSON`);
    }
    return { status: res.status, data: data as T };
  }

  const items = <T>(page: unknown, path: string): T[] => {
    const list = (page as { items?: unknown }).items;
    if (!Array.isArray(list))
      throw new TransitPayError("invalid", 200, [], `GET ${path}: no items`);
    return list as T[];
  };

  const order = (o: unknown, path: string): TpOrder => {
    const x = o as Partial<TpOrder>;
    if (typeof x.id !== "string" || !UUID.test(x.id) || typeof x.clientRequestId !== "string") {
      throw new TransitPayError("invalid", 200, [], `${path}: not an order`);
    }
    return x as TpOrder;
  };

  return {
    /** GET /esim/packages — the whole catalogue with our prices. */
    async listPackages(): Promise<TpPackage[]> {
      const { data } = await call<TpPage<TpPackage>>("GET", "/esim/packages");
      return items<TpPackage>(data, "/esim/packages");
    },

    /** GET /esim/packages/{id} — one package, sold or not. */
    async getPackage(id: string): Promise<TpPackage> {
      if (!UUID.test(id))
        throw new TransitPayError("invalid", null, [], "package id is not a uuid");
      const { data } = await call<TpPackage>("GET", `/esim/packages/${id}`);
      return data;
    },

    /**
     * POST /esim/orders. 202: a new order, its price reserved; 200: the same
     * clientRequestId again — the existing order. Neither means issued.
     */
    async createOrder(
      packageId: string,
      clientRequestId: string,
    ): Promise<{ created: boolean; order: TpOrder }> {
      const { status, data } = await call<TpOrder>("POST", "/esim/orders", {
        packageId,
        clientRequestId,
      });
      return { created: status === 202, order: order(data, "POST /esim/orders") };
    },

    /** GET /esim/orders?clientRequestId= — the order of one purchase, or null. */
    async findOrder(clientRequestId: string): Promise<TpOrder | null> {
      const path = `/esim/orders?clientRequestId=${encodeURIComponent(clientRequestId)}`;
      const { data } = await call<TpPage<TpOrder>>("GET", path);
      const found = items<TpOrder>(data, "/esim/orders");
      return found.length ? order(found[0], "GET /esim/orders") : null;
    },

    /** GET /esim/orders/{id} — the whole order; installation once Issued. */
    async getOrder(id: string): Promise<TpOrder> {
      if (!UUID.test(id)) throw new TransitPayError("invalid", null, [], "order id is not a uuid");
      const { data } = await call<TpOrder>("GET", `/esim/orders/${id}`);
      return order(data, "GET /esim/orders/{id}");
    },

    /** GET /account — balance, reserved and available amounts. */
    async getAccount(): Promise<TpAccount> {
      const { data } = await call<TpAccount>("GET", "/account");
      return data;
    },

    /** GET /account/operations — the latest balance operations. */
    async listOperations(pageSize = 20): Promise<unknown[]> {
      const path = `/account/operations?page=1&pageSize=${pageSize}`;
      const { data } = await call<TpPage<unknown>>("GET", path);
      return items<unknown>(data, "/account/operations");
    },
  };
}
