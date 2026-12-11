"use client";

import { useRouter } from "next/navigation";
import { AiSetupGuideView } from "@/components/agent/AiSetupGuideView";

export default function AiSetupPage() {
  const router = useRouter();
  return (
    <AiSetupGuideView
      active
      onActivated={() => router.push("/")}
      onBack={() => router.push("/")}
    />
  );
}
