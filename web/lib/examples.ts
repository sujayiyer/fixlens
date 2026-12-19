// Example photos (iFixit images) with pre-written readings, so the demo works without a Gemini key.
import examplesJson from "@/data/examples.json";
import type { PhotoReading } from "./types";

export interface Example {
  id: string;
  label: string;
  image: string;
  reading: Omit<PhotoReading, "via">;
}

export const examples = examplesJson as Example[];

export function getExample(id: string): Example | undefined {
  return examples.find((e) => e.id === id);
}
