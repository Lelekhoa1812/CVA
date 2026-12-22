import { buildApiUrl } from "@/lib/api";
import type { StyleOption } from "@/components/resume/types";

/** The pictures are printed by the app itself: run `npm run samples:styles` after changing a layout. */
const option = (id: StyleOption["id"], label: string, summary: string): StyleOption => ({ id, label, summary, image: buildApiUrl(`/styles/${id}.webp`) });

export const STYLE_OPTIONS: StyleOption[] = [
  option("style1", "Harvard", "Classic, one column, centred name"),
  option("style2", "Chronological", "Skills up top, then your work history"),
  option("style3", "Modern", "Two columns with a grey side panel"),
  option("style4", "Creative", "Coloured banner and boxed sections"),
  option("style5", "Ledger", "Skills band over two columns"),
];
