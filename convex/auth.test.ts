/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import { REGION } from "./constants";
import { fleet } from "./fleet";
import { owns, signedIn, tagOf, throttle } from "./guard";
import { drain, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

describe("sign-up", () => {
  test("sign-up creates a user", async () => {
    const { t } = setup();
    const { id, as } = await signUp(t);
    const me = await as.query(api.users.me, {});
    expect(me?.id).toBe(id);
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(1);
  });

  test("a burst refusal spends no daily budget and creates nothing", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    for (let i = 0; i < 10; i++) await signUp(t);
    const daily = () =>
      t.run((ctx) =>
        ctx.runQuery(components.rateLimiter.lib.getValue, {
          name: "signUpDaily",
          config: {
            kind: "fixed window",
            rate: 1000,
            period: 86_400_000,
            start: 0,
          },
        }),
      );
    const before = await daily();
    await expect(
      t.mutation(api.auth.signUpWithUsernamePassword, {
        username: "p-refusedburstaccount",
        password: "a-long-enough-password-0123456789",
      }),
    ).rejects.toMatchObject({ data: { code: "BUSY" } });
    expect((await daily()).value).toBe(before.value);
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(10);
  });

  test("only sign-up is exported", async () => {
    const modules = import.meta.glob("./auth.ts");
    const loaded = (await modules["./auth.ts"]?.()) as Record<string, unknown>;
    expect(Object.keys(loaded).sort()).toEqual(
      [
        "isAuthenticated",
        "refreshSession",
        "signOut",
        "signUpWithUsernamePassword",
      ].sort(),
    );
  });
});

describe("the caller guard", () => {
  test("signedIn returns the users id", async () => {
    const { t } = setup();
    const { id, as } = await signUp(t);
    expect(await as.run((ctx) => signedIn(ctx))).toBe(id);
  });

  test("signedIn refuses without a session", async () => {
    const { t } = setup();
    await expect(t.run((ctx) => signedIn(ctx))).rejects.toMatchObject({
      data: { code: "UNAUTHENTICATED" },
    });
  });

  test("signedIn refuses once the users row is gone", async () => {
    const { t } = setup();
    const { id, as } = await signUp(t);
    await t.run((ctx) => ctx.db.delete(id));
    await expect(as.run((ctx) => signedIn(ctx))).rejects.toMatchObject({
      data: { code: "UNAUTHENTICATED" },
    });
  });

  test("throttle refuses past the person's writes bucket, per person", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    for (let i = 0; i < 10; i++) await t.run((ctx) => throttle(ctx, a.id));
    await expect(t.run((ctx) => throttle(ctx, a.id))).rejects.toMatchObject({
      data: { code: "TOO_FAST" },
    });
    await t.run((ctx) => throttle(ctx, b.id));
  });

  test("tagOf is six stable name-safe characters, distinct per person", async () => {
    const { t } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    expect(tagOf(a.id)).toMatch(/^[a-z0-9]{6}$/);
    expect(tagOf(a.id)).toBe(tagOf(a.id));
    expect(tagOf(a.id)).not.toBe(tagOf(b.id));
  });

  test("owns refuses another person's row and a malformed id", async () => {
    vi.useFakeTimers();
    const { t } = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await t.run((ctx) =>
      fleet.createServer(ctx, {
        region: REGION,
        name: `${tagOf(a.id)}-1`,
        tenant: a.id,
      }),
    );
    await drain(t);
    expect((await t.run((ctx) => owns(ctx, a.id, id))).id).toBe(id);
    await expect(t.run((ctx) => owns(ctx, b.id, id))).rejects.toMatchObject({
      data: { code: "NOT_YOURS" },
    });
    for (const bad of ["not-an-id", "", "users:123"]) {
      await expect(t.run((ctx) => owns(ctx, a.id, bad))).rejects.toMatchObject({
        data: { code: "NOT_YOURS" },
      });
    }
  });
});
