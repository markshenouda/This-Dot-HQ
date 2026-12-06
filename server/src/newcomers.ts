import { randomAppearance } from "../../shared/avatar";
import type { EmployeeActivationProfile } from "../../shared/protocol";

/** A shared access code creates independent visitors, never a shared player. */
export function createNewcomer(): EmployeeActivationProfile {
  return {
    id: `guest-${crypto.randomUUID()}`,
    name: "Guest",
    firstName: "Guest",
    isGuest: true,
    appearance: randomAppearance(),
  };
}
