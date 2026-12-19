import { Suspense } from "react";
import { FixView } from "@/components/FixView";

export default function FixPage() {
  return (
    <Suspense>
      <FixView />
    </Suspense>
  );
}
