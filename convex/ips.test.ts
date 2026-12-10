/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { IP_LIFETIME_MS, TYPE } from "./constants";
import { fleet } from "./fleet";
import { type Demo, settle, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const get = (t: Demo, id: string) => t.run((ctx) => fleet.get(ctx, id));

describe("reserved IPs", () => {
  test("a server created with an IP is pinned to its location", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    expect(await get(t, ip)).toMatchObject({
      status: "created",
      location: "fsn1",
    });
    const server = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
      reservedIp: ip,
    });
    await settle(t);
    expect(await get(t, server)).toMatchObject({
      status: "created",
      account: "sim-a",
      location: "fsn1",
      reservedIp: ip,
    });
    // Only a pinned create carries the IP to the provider.
    const ipProviderId = (await get(t, ip))?.providerId;
    const create = fake.calls.find((c) => c.method === "servers.create");
    expect(
      (create?.args[0] as { reservedIp?: { providerId: string } } | undefined)
        ?.reservedIp?.providerId,
    ).toBe(ipProviderId);
  });

  test("a server id is not an IP, and an IP in its last minutes takes no server", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    const other = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    await expect(
      as.mutation(api.servers.create, {
        expiry: 5,
        callsHome: false,
        reservedIp: other,
      }),
    ).rejects.toMatchObject({ data: { code: "NOT_YOURS" } });
    vi.advanceTimersByTime(IP_LIFETIME_MS - 60_000);
    await expect(
      as.mutation(api.servers.create, {
        expiry: 5,
        callsHome: false,
        reservedIp: ip,
      }),
    ).rejects.toMatchObject({ data: { code: "EXPIRING" } });
  });

  test("out of stock at the IP's location fails with no failover", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    fake.setStock("fsn1", TYPE, false);
    const server = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
      reservedIp: ip,
    });
    await settle(t);
    const mine = await as.query(api.servers.mine, {});
    const chain = mine.find((c) => c.id === server);
    expect(chain?.attempts.map((a) => [a.location, a.status])).toEqual([
      ["fsn1", "failed"],
    ]);
  });

  test("deleting the server keeps the IP row live, and a second server takes it", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    const first = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
      reservedIp: ip,
    });
    await settle(t);
    await as.mutation(api.servers.remove, { id: first });
    await settle(t);
    expect((await get(t, first))?.status).toBe("deleted");
    expect((await get(t, ip))?.status).toBe("created");
    const second = await as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
      reservedIp: ip,
    });
    await settle(t);
    expect(await get(t, second)).toMatchObject({
      status: "created",
      reservedIp: ip,
    });
  });

  test("a third live IP is refused", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    await as.mutation(api.ips.create, {});
    await as.mutation(api.ips.create, {});
    await expect(as.mutation(api.ips.create, {})).rejects.toMatchObject({
      data: { code: "YOUR_LIMIT" },
    });
  });

  test("ips.remove refuses another person's IP, and a server id", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const ip = await a.as.mutation(api.ips.create, {});
    const server = await a.as.mutation(api.servers.create, {
      expiry: 5,
      callsHome: false,
    });
    await settle(t);
    await expect(
      b.as.mutation(api.ips.remove, { id: ip }),
    ).rejects.toMatchObject({
      data: { code: "NOT_YOURS" },
    });
    await expect(
      a.as.mutation(api.ips.remove, { id: server }),
    ).rejects.toMatchObject({
      data: { code: "NOT_YOURS" },
    });
    await expect(
      b.as.mutation(api.servers.create, {
        expiry: 5,
        callsHome: false,
        reservedIp: ip,
      }),
    ).rejects.toMatchObject({ data: { code: "NOT_YOURS" } });
    await a.as.mutation(api.ips.remove, { id: ip });
    await settle(t);
    expect((await get(t, ip))?.status).toBe("deleted");
    expect((await b.as.query(api.ips.mine, {})).length).toBe(0);
  });

  test("ipExpiry deletes the server holding a 20-minute-old IP, then the IP", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const { as } = await signUp(t);
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    const server = await as.mutation(api.servers.create, {
      expiry: 10,
      callsHome: false,
      reservedIp: ip,
    });
    await settle(t);
    vi.advanceTimersByTime(IP_LIFETIME_MS + 1000);
    await t.mutation(internal.ipExpiry.run, {});
    // The server first; the IP waits while its server is being deleted.
    expect((await get(t, ip))?.status).toBe("created");
    await settle(t);
    expect((await get(t, server))?.status).toBe("deleted");
    await t.mutation(internal.ipExpiry.run, {});
    await settle(t);
    expect((await get(t, ip))?.status).toBe("deleted");
  });

  test("an IP is gone 20 minutes after creation", async () => {
    vi.useFakeTimers();
    const { t, fake } = setup();
    const { as } = await signUp(t);
    const ip = await as.mutation(api.ips.create, {});
    await settle(t);
    vi.advanceTimersByTime(IP_LIFETIME_MS - 60_000);
    await t.mutation(internal.ipExpiry.run, {});
    await settle(t);
    expect((await get(t, ip))?.status).toBe("created");
    vi.advanceTimersByTime(61_000);
    await t.mutation(internal.ipExpiry.run, {});
    await settle(t);
    expect((await get(t, ip))?.status).toBe("deleted");
    expect(fake.resources("reservedIp")).toHaveLength(0);
  });
});
