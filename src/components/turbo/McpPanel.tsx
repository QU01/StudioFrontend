"use client";

// McpPanel — how to hand this engine to an agent.
//
// The app DOES NOT start the MCP server, and that is the whole reason this panel exists
// instead of a toggle. An MCP server's life belongs to the client that spawned it: if
// Turbo Studio started one, it would outlive the client that stopped talking to it, or a
// second one would appear and the two would fight over the same `%APPDATA%`. So the panel
// hands over the command and the JSON, and the client owns the process.

import { useCallback, useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { api, desktop } from "@/lib/turbo/api";
import { FieldLabel } from "@/components/turbo/Quantity";

// Where the frozen executable sits once installed. Shown as a placeholder until the
// engine reports its own path — a made-up path in a copy-paste block is worse than none,
// because it looks right.
const FALLBACK_EXE = "…\\turbostudio.exe";

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard?.writeText(value).then(
      () => {
        setDone(true);
        window.setTimeout(() => setDone(false), 1600);
      },
      () => undefined,
    );
  }, [value]);

  return (
    <div className="mt-2">
      <FieldLabel>{label}</FieldLabel>
      <div
        className="mt-2 flex items-start gap-3 rounded-md p-3"
        style={{ background: "var(--surface-3)", border: "1px solid var(--border)" }}
      >
        <pre
          className="m-0 min-w-0 flex-1 overflow-x-auto"
          style={{
            fontFamily: "var(--quasar-font-mono)",
            fontSize: "var(--text-xs)",
            lineHeight: 1.6,
            color: "var(--ink-primary)",
            whiteSpace: "pre",
          }}
        >
          {value}
        </pre>
        <button
          type="button"
          onClick={copy}
          title="Copy"
          className="shrink-0 rounded-md p-2"
          style={{
            border: "1px solid var(--border)",
            background: "var(--surface-2)",
            color: done ? "var(--success)" : "var(--ink-muted)",
            cursor: "pointer",
          }}
        >
          {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

export function McpPanel() {
  const [exe, setExe] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // The engine knows where its own binaries live; the executable sits one level up from
    // `resources\multall\bin`. Asking beats guessing: an install path typed from memory
    // is a command that fails silently on someone else's machine.
    api
      .binaries()
      .then((b) => {
        if (!alive || !b.bin_dir) return;
        const m = /^(.*)[\\/]multall[\\/]bin[\\/]?$/i.exec(b.bin_dir);
        setExe(
          m ? `${m[1]}\\backend\\turbostudio\\turbostudio.exe` : null,
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const path = exe ?? FALLBACK_EXE;
  const command = `claude mcp add turbostudio -- "${path}" serve-mcp`;
  const config = JSON.stringify(
    { mcpServers: { turbostudio: { command: path, args: ["serve-mcp"] } } },
    null,
    2,
  );

  return (
    <section
      className="rounded-lg p-5"
      style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
    >
      <h2
        className="m-0"
        style={{
          fontFamily: "var(--quasar-font-display)",
          fontSize: "var(--text-lg)",
          fontWeight: 600,
        }}
      >
        MCP integration
      </h2>
      <p
        className="mt-3"
        style={{
          fontSize: "var(--text-sm)",
          color: "var(--ink-muted)",
          lineHeight: 1.6,
          maxWidth: "74ch",
        }}
      >
        The same engine, for an agent instead of a window: 22 tools that create a case,
        validate a deck, run the chain, read the convergence and write a dataset. Turbo
        Studio does not start this server — the client that uses it does, and it dies with
        it.
      </p>

      <CopyRow label="Claude Code" value={command} />
      <CopyRow label="Claude Desktop · claude_desktop_config.json" value={config} />

      {!exe && (
        <p
          className="mt-4 rounded-md p-3"
          style={{
            background: "var(--surface-3)",
            borderLeft: "3px solid var(--warning)",
            fontSize: "var(--text-xs)",
            color: "var(--ink-muted)",
            lineHeight: 1.5,
          }}
        >
          The engine did not report where it is installed, so the path above is a
          placeholder — replace it with the real one. In a development tree the command is{" "}
          <code>python backend/cli.py serve-mcp</code>.
        </p>
      )}

      <p
        className="mt-4"
        style={{
          fontSize: "var(--text-xs)",
          color: "var(--ink-dim)",
          lineHeight: 1.55,
          maxWidth: "74ch",
        }}
      >
        {/* The one thing an agent gets wrong on its own, said where it will be read. */}
        A run takes minutes, so no tool waits for it: <code>turbo_run_start</code> returns
        a run id and the agent polls <code>turbo_run_status</code>. While a run is going,{" "}
        <code>turbo_get_summary</code> answers <code>summary: null</code> rather than
        partial numbers.
        {desktop() ? "" : " Running from a browser, the paths above are the ones on the machine hosting the engine."}
      </p>
    </section>
  );
}

export default McpPanel;
