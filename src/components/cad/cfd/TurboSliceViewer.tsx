"use client";
import { useEffect, useRef, useState } from "react";
import { fetchBinary } from "@/lib/turbo/api";
import { decodeTsm1, type Tsm1Header } from "@/lib/turbo/binpack";
import { cssColor } from "@/lib/turbo/colormaps";

export function TurboSliceViewer({url, onHeader}: {url: string | null; onHeader: (h: Tsm1Header) => void}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    if (!url) return;
    setError("");
    void fetchBinary(url).then(buf => {
      if (!alive) return;
      const data = decodeTsm1(buf); onHeader(data.header);
      const s = data.header.surfaces[0];
      const x = data.view(s.a0), y = data.view(s.a1), v = data.view(s.val);
      const ctx = canvas.current?.getContext("2d");
      if (!ctx || !x.length) return;
      const xmin = Math.min(...x), xmax = Math.max(...x), ymin = Math.min(...y), ymax = Math.max(...y);
      const px = (i: number) => 40 + (x[i] - xmin) / Math.max(xmax - xmin, 1e-12) * 720;
      const py = (i: number) => 450 - (y[i] - ymin) / Math.max(ymax - ymin, 1e-12) * 410;
      ctx.clearRect(0, 0, 800, 500);
      for (let a = 0; a < s.rows-1; a++) for (let b = 0; b < s.cols-1; b++) {
        const i = a*s.cols+b, corners = [i, i+1, i+s.cols+1, i+s.cols];
        const scalar = corners.reduce((sum,k) => sum + v[k], 0)/4;
        if (!Number.isFinite(scalar)) continue;
        ctx.fillStyle = cssColor("turbo", Math.max(0, Math.min(1, (scalar-data.header.var.p01)/Math.max(data.header.var.p99-data.header.var.p01,1e-12))));
        ctx.beginPath(); corners.forEach((k,n) => n ? ctx.lineTo(px(k),py(k)) : ctx.moveTo(px(k),py(k))); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = "silver";
      ctx.fillText(data.header.slice?.kind === "b2b" ? "m (m) · theta (rad)" : "X (m) · R (m)",40,480);
    }).catch(e => { if (alive) setError(String(e)); });
    return () => { alive = false; };
  }, [url, onHeader]);
  return <div>{error && <p role="alert">{error}</p>}<canvas ref={canvas} width={800} height={500} aria-label="MULTALL slice" className="w-full" /></div>;
}
