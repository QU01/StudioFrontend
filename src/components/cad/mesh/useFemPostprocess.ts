"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { getFemPreview, getFemSection, probeFem, type FemPreview, type FemProbe, type FemReferencePoint } from "@/lib/fem";

export function useFemPostprocess(runId: string | null, base: FemPreview | null, modal: boolean) {
  const [averaging, setAveraging] = useState<"region" | "element">("region");
  const [axis, setAxis] = useState<"none" | "x" | "y" | "z">("none");
  const [value, setValue] = useState(0);
  const [result, setResult] = useState<{ key: string; preview: FemPreview | null; error?: string } | null>(null);
  const [probeResult, setProbeResult] = useState<{ key: string; probe: FemProbe } | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const probeSeq = useRef(0);
  const key = `${runId}:${averaging}:${axis}:${value}`;
  useEffect(() => {
    if (!runId || !base || modal || (averaging === "region" && axis === "none")) return;
    let live = true;
    const timer = setTimeout(() => {
      void (axis === "none" ? getFemPreview(runId, averaging) : getFemSection(runId, axis, value, averaging))
        .then((preview) => { if (live) setResult({ key, preview, ...(preview ? {} : { error: "cad.solve.inspectionFailed" }) }); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [runId, base, modal, averaging, axis, value, key]);
  useEffect(() => () => { probeSeq.current += 1; }, [runId, averaging]);
  const inspect = useCallback(async (point: number[], body?: string, reference?: FemReferencePoint) => {
    if (!runId) return;
    const mine = ++probeSeq.current;
    setProbeError(null);
    try {
      const found = await probeFem(runId, point, averaging, body, reference);
      if (mine === probeSeq.current) { setProbeResult({ key: `${runId}:${averaging}`, probe: found }); setPicking(false); }
    } catch (e) { if (mine === probeSeq.current) setProbeError(String(e)); }
  }, [runId, averaging]);
  const basic = modal || (averaging === "region" && axis === "none");
  return { averaging, setAveraging, axis, setAxis, value, setValue, picking, setPicking, inspect,
    probe: probeResult?.key === `${runId}:${averaging}` ? probeResult.probe : null, probeError, preview: basic ? base : result?.key === key ? result.preview : null,
    error: !basic && result?.key === key ? result.error : null,
    loading: !!base && !basic && result?.key !== key };
}
