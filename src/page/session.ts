// The test session, kept on this computer until the tester clears it.
// Each finding has its own key, so that two tabs can add findings at the same time.
import type { Report } from "./report.ts";

export interface Finding {
  id: string;
  report: Report;
}

export interface Session {
  name: string;
  includeAddress: boolean;
}

const PREFIX = "finding:";
const EMPTY: Session = { name: "", includeAddress: false };

export async function readSession(): Promise<{ session: Session; findings: Finding[] }> {
  const { session, ...rest } = await chrome.storage.local.get<Record<string, unknown>>(null);
  const findings = Object.entries(rest)
    .filter(([key]) => key.startsWith(PREFIX))
    .map(([key, report]) => ({ id: key.slice(PREFIX.length), report: report as Report }))
    // Ids start with the time.
    .sort((a, b) => a.id.localeCompare(b.id));
  return { session: { ...EMPTY, ...(session as Partial<Session> | undefined) }, findings };
}

export async function addFinding(report: Report): Promise<Finding> {
  const id = `${new Date().toISOString()}-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
  const finding = { id, report };
  await saveFinding(finding);
  return finding;
}

export const saveFinding = ({ id, report }: Finding) =>
  chrome.storage.local.set({ [PREFIX + id]: report });

export const removeFinding = (id: string) => chrome.storage.local.remove(PREFIX + id);

export const saveSession = (session: Session) => chrome.storage.local.set({ session });

export async function clearSession() {
  const { findings } = await readSession();
  await chrome.storage.local.remove(["session", ...findings.map(({ id }) => PREFIX + id)]);
}

/** The address without parameters. The path can still hold private data, so it is always shown. */
export const currentAddress = () => location.origin + location.pathname;
