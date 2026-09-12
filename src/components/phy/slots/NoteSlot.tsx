"use client";

// NoteSlot (08-12, UI-SPEC §S2.2 `note`) — un aviso que el modelo DECLARA en su
// manifest: `Notice` con el tono declarado por el slot y el texto literal del
// backend. El cliente no lo reformula ni lo resume (T-08-44: texto React).

import type { PhySlot } from "@/lib/phyModels";
import { Notice } from "../ui";

type Tone = "warn" | "err" | "info";

function toneOf(raw: unknown): Tone {
  return raw === "warn" || raw === "err" || raw === "info" ? raw : "info";
}

export function NoteSlot({ slot }: { slot: PhySlot }) {
  const text = typeof slot.text === "string" ? slot.text : slot.note ?? "";
  return (
    <Notice tone={toneOf(slot.tone)}>
      {slot.title ? <span style={{ fontWeight: 600 }}>{slot.title}: </span> : null}
      {text}
    </Notice>
  );
}

export default NoteSlot;
