// The test session, kept on this computer until the tester clears it.
// Each finding has its own key, so that two tabs can add findings at the same time.

import type { Video } from "../video/state.ts";
import type { FlowEntry } from "./flow.ts";
import { NOTHING, type Problem, type Watch } from "./problems.ts";
import type { Report } from "./report.ts";
import { NO_SCENARIO, type Scenario } from "./scenario.ts";

export interface Finding {
  id: string;
  report: Report;
}

export interface Session {
  name: string;
  includeAddress: boolean;
  /** What the tester allowed the tool to watch. */
  watch: Watch;
}

const PREFIX = "finding:";
const EMPTY: Session = { name: "", includeAddress: false, watch: NOTHING };

/** A problem that came up during a recording, with the page where it did. */
export type KeptProblem = Problem & { path: string };

export async function readSession(): Promise<{
  session: Session;
  findings: Finding[];
  video: Video | undefined;
}> {
  const { session, ...rest } = await chrome.storage.local.get<Record<string, unknown>>(null);
  const findings = Object.entries(rest)
    .filter(([key]) => key.startsWith(PREFIX))
    .map(([key, report]) => ({ id: key.slice(PREFIX.length), report: report as Report }))
    // Ids start with the time.
    .sort((a, b) => a.id.localeCompare(b.id));
  const stored = session as Partial<Session> | undefined;
  return {
    session: { ...EMPTY, ...stored, watch: { ...NOTHING, ...stored?.watch } },
    findings,
    video: rest.video as Video | undefined,
  };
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
  const { session, findings } = await readSession();
  await chrome.storage.local.remove([...findings.map(({ id }) => PREFIX + id), "problems"]);
  // The next session starts with the same choice.
  await saveSession({ ...EMPTY, watch: session.watch });
}

export async function readScenario(): Promise<Scenario> {
  const { scenario } = await chrome.storage.local.get<Record<string, unknown>>("scenario");
  return { ...NO_SCENARIO, ...(scenario as Partial<Scenario> | undefined) };
}
export const saveScenario = (scenario: Scenario) => chrome.storage.local.set({ scenario });

/** Apart from the scenario, because it can be long and steps have to be saved fast. */
export const readFlow = async (): Promise<FlowEntry[]> =>
  ((await chrome.storage.local.get<Record<string, unknown>>("flow")).flow as FlowEntry[]) ?? [];
export const saveFlow = (flow: FlowEntry[]) => chrome.storage.local.set({ flow });

export const readProblems = async (): Promise<KeptProblem[]> =>
  ((await chrome.storage.local.get<Record<string, unknown>>("problems")).problems as
    | KeptProblem[]
    | undefined) ?? [];
export const forgetProblems = () => chrome.storage.local.remove("problems");

/** What the main button did last. */
export const readChoice = async (): Promise<unknown> =>
  (await chrome.storage.local.get<Record<string, unknown>>("choice")).choice;
export const saveChoice = (choice: string) => chrome.storage.local.set({ choice });

/** Whether the tester has closed the few lines about how to start. */
export const readIntroSeen = async (): Promise<boolean> =>
  (await chrome.storage.local.get<Record<string, unknown>>("introSeen")).introSeen === true;
export const saveIntroSeen = () => chrome.storage.local.set({ introSeen: true });

/** The reports as they may leave the computer: with an address only when the tester agreed. */
export const withAllowedAddress = (report: Report, includeAddress: boolean): Report => {
  if (report.keepAddress || includeAddress) return report;
  const { address: _, ...withoutAddress } = report;
  return withoutAddress;
};

/** The address without parameters. The path can still hold private data, so it is always shown. */
export const currentAddress = () => location.origin + location.pathname;
