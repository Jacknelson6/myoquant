"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useAppStore } from "@/lib/store";
import { useToast } from "@/components/toast";
import { Button, Sheet, SkeletonBlock } from "@/components/ui";
import {
  AI_APP_LINKS, aiConnection, mesocycleHandoffPrompt, type AgentGrantRow, type AiConnection,
} from "@/lib/agents/handoff";

const noopSubscribe = () => () => {};
/** This copy's own connector link, so self-hosted copies hand out their own (myoquant.com/mcp in production). */
const useEndpoint = () => useSyncExternalStore(noopSubscribe, () => `${window.location.origin}/mcp`, () => "");

type Status = "checking" | "unknown" | AiConnection;

/** Build it with your AI: a ready prompt for Claude or ChatGPT, with connect steps first when nothing is connected yet. */
export function AiHandoffSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Build it with your AI" footer={<OpenLinks />}>
      <HandoffBody />
    </Sheet>
  );
}

function OpenLinks() {
  return (
    <div className="grid grid-cols-2 gap-3">
      {[AI_APP_LINKS.claude, AI_APP_LINKS.chatgpt].map((link) => (
        <a
          key={link.href}
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-12 items-center justify-center gap-2 rounded-[16px] bg-white/[0.08] text-sm font-medium text-foreground transition-transform duration-150 ease-out active:scale-[0.97]"
        >
          {link.label} <ExternalLink size={15} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

/** Mounted each time the sheet opens, so the connection check is always fresh. */
function HandoffBody() {
  const { user } = useAuth();
  const profile = useAppStore((s) => s.profile);
  const { showToast } = useToast();
  const endpoint = useEndpoint();
  const canCheck = isSupabaseConfigured && !!user;
  const [status, setStatus] = useState<Status>(canCheck ? "checking" : "unknown");
  const [copied, setCopied] = useState<"prompt" | "link" | null>(null);

  useEffect(() => {
    if (!canCheck) return;
    let live = true;
    supabase.rpc("agent_list_keys").then(
      ({ data, error }) => {
        if (!live) return;
        setStatus(error ? "unknown" : aiConnection((data ?? []) as AgentGrantRow[], Date.now()));
      },
      () => { if (live) setStatus("unknown"); },
    );
    return () => { live = false; };
  }, [canCheck]);

  const prompt = mesocycleHandoffPrompt(profile);

  async function copy(what: "prompt" | "link") {
    try {
      await navigator.clipboard.writeText(what === "prompt" ? prompt : endpoint);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      showToast("Couldn't copy. Press and hold the text to copy it.", "error");
    }
  }

  if (status === "checking") {
    return <div role="status" aria-label="Checking for a connected AI"><SkeletonBlock className="h-40 rounded-[20px]" /></div>;
  }

  const connected = status !== "unknown" && status.connected;

  return (
    <div className="space-y-5">
      {connected ? (
        <div className="text-sm leading-relaxed">
          <p className="text-foreground/90">Connected to {status.apps.join(" and ")}. Copy the prompt and paste it there.</p>
          {!status.canWritePlans && (
            <p className="mt-1 text-text-muted">This connection can&apos;t create plans yet. Reconnect it and allow plans when you approve.</p>
          )}
        </div>
      ) : (
        <section aria-labelledby="ai-connect-title">
          <h3 id="ai-connect-title" className="text-sm font-medium">Connect Myoquant first</h3>
          {!canCheck && (
            <p className="mt-1 text-xs text-text-muted">Your AI signs in to your Myoquant account, so this needs one.</p>
          )}
          <ol className="mt-3 space-y-3">
            {[
              "In Claude or ChatGPT, add a custom connector with this link.",
              "Approve Myoquant when it asks.",
              "Paste the prompt below into a new chat.",
            ].map((step, i) => (
              <li key={step} className="flex gap-3 text-sm leading-relaxed">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-xs tabular-nums text-text-muted">{i + 1}</span>
                <span className="pt-0.5 text-foreground/90">{step}</span>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => void copy("link")}
            aria-label={`Copy ${endpoint}`}
            className="mt-4 flex min-h-12 w-full items-center gap-3 rounded-[16px] bg-white/[0.06] px-4 py-3 text-left transition-transform duration-150 ease-out active:scale-[0.98]"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-sm">{endpoint}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-accent-text">
              {copied === "link" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {copied === "link" ? "Copied" : "Copy"}
            </span>
          </button>
          <p className="mt-2 hidden text-xs text-text-muted md:block">Full steps for each app are in Settings, under AI assistants.</p>
        </section>
      )}

      <section aria-labelledby="ai-prompt-title">
        <h3 id="ai-prompt-title" className="text-sm font-medium">Your prompt</h3>
        <p className="mt-1 text-xs text-text-muted">Replace the brackets with your priorities.</p>
        <pre className="card-flat mt-3 whitespace-pre-wrap break-words p-4 font-sans text-sm leading-relaxed text-foreground/90">{prompt}</pre>
        <Button block className="mt-3" onClick={() => void copy("prompt")}>
          {copied === "prompt" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
          {copied === "prompt" ? "Copied" : "Copy prompt"}
        </Button>
      </section>
    </div>
  );
}
