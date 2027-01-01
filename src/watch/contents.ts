// Runs before flow.ts when the tester also wants to see what requests send and receive.
import { CONTENTS } from "./flow-events.ts";

(globalThis as unknown as Record<symbol, boolean>)[Symbol.for(CONTENTS)] = true;
