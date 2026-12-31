// Injected on every click of the toolbar icon. The first run opens the inspector, the next closes it.
import { openPicker } from "./picker.ts";

const page = globalThis as typeof globalThis & { closeInspector?: () => void };

if (page.closeInspector) page.closeInspector();
else {
  page.closeInspector = openPicker(() => {
    delete page.closeInspector;
  });
}
