import { ConvexError } from "convex/values";

export const BUSY = "The demo is busy, try again in a moment.";
export const DAILY_LIMIT =
  "The demo's daily limit is reached. Try again tomorrow.";
export const TOO_FAST = "Slow down a little, then try again.";
export const YOUR_LIMIT = "You have 3 servers running. Delete one first.";
export const YOUR_IP_LIMIT = "You have 2 reserved IPs. Delete one first.";
export const YOUR_DAILY_CREATES =
  "You've used this session's creates for today.";
export const YOUR_DAILY_PLANTS =
  "You've used this session's planted resources for today.";
export const IP_EXPIRING = "That IP is about to expire. Create another one.";
export const NOT_YOURS = "That isn't yours, or it's gone.";
export const SIGN_IN = "Sign in to use the demo.";

/** Refuse with a message production shows (it redacts plain `Error`s). */
export function refuse(code: string, message: string): never {
  throw new ConvexError({ code, message });
}
