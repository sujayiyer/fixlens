// Turns a photo reading into search sub-queries. Rule-based on purpose:
// it is instant, deterministic, and spends none of the Gemini free-tier quota.
import type { PhotoReading } from "../types";

export interface SubQuery {
  kind: "error_code" | "symptom" | "part";
  query: string;
}

const PART_WORDS =
  /\b(nozzle|hotend|hot end|heater block|extruder|belt|bearing|bearings|carriage|fan|sensor|screw|rod|bed|motor|cable|filament)\b/gi;

export function plan(reading: PhotoReading): SubQuery[] {
  const queries: SubQuery[] = [];
  if (reading.error_code) {
    queries.push({ kind: "error_code", query: `${reading.error_code} ${reading.model_guess}`.trim() });
  }
  const context = [reading.model_guess, reading.led_state ? `LED ${reading.led_state}` : ""].filter(Boolean);
  queries.push({ kind: "symptom", query: [reading.symptom, ...context].join(" ") });
  const parts = [...new Set((reading.symptom.match(PART_WORDS) ?? []).map((p) => p.toLowerCase()))];
  if (parts.length) {
    queries.push({ kind: "part", query: `${parts.join(" ")} replacement ${reading.model_guess}`.trim() });
  }
  return queries;
}
