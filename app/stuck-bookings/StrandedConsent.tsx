"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { Loader2, MessageSquareWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import api from "@/lib/api";

/** Backend contract: isaamm-io/jiive-backend#3069. The API sends no message text or phone. */
interface StrandedItem {
  userId: string;
  heldMessageId: string;
  heldAt: string;
  noticeMessageId: string;
}
type ContinueOutcome = "continued" | "not_stranded" | "window_closed" | "declined" | "already_consented";

const OUTCOME_TEXT: Record<ContinueOutcome, string> = {
  continued: "Lumi answered the held message.",
  not_stranded: "Not stranded any more — nothing to do.",
  window_closed: "The 24h WhatsApp window has closed — Lumi can't reply now.",
  declined: "The customer declined consent — not answered.",
  already_consented: "The customer already consented — nothing to do.",
};

/** WhatsApp only allows a free-form reply within 24h of the customer's message. */
const WINDOW_MS = 24 * 60 * 60 * 1000;

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

function windowLeft(iso: string): string {
  const ms = new Date(iso).getTime() + WINDOW_MS - Date.now();
  if (ms <= 0) return "window closed";
  const h = Math.floor(ms / 3_600_000);
  return h >= 1 ? `window closes in ${h}h` : `window closes in ${Math.max(1, Math.floor(ms / 60000))}m`;
}

/**
 * Customers whose first message is held behind the consent notice and who never
 * replied to it. "Continue" makes Lumi answer the held message now.
 */
export function StrandedConsent() {
  const [items, setItems] = useState<StrandedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState<StrandedItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    return api
      .get<{ items: StrandedItem[] }>("/admin/consent/stranded")
      .then((r) => { setItems(r.data.items ?? []); setError(false); })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function doContinue(item: StrandedItem) {
    setBusy(true);
    try {
      const { data } = await api.post<{ outcome: ContinueOutcome; heldMessageId: string }>(
        `/admin/consent/stranded/${encodeURIComponent(item.userId)}/continue`, {},
      );
      const text = OUTCOME_TEXT[data.outcome] ?? `Outcome: ${data.outcome}`;
      setOutcomes((o) => ({ ...o, [item.userId]: text }));
      if (data.outcome === "continued") toast.success(text); else toast.info(text);
    } catch {
      toast.error("Continue failed — try again.");
    } finally {
      setBusy(false);
      setConfirm(null);
      load();
    }
  }

  const lastOutcomes = Object.entries(outcomes).filter(([uid]) => !items.some((i) => i.userId === uid));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <MessageSquareWarning size={16} className="mt-0.5 shrink-0 text-amber-500" />
        <div>
          <h2 className="text-sm font-semibold">Stranded at consent notice{items.length > 0 && ` — ${items.length}`}</h2>
          <p className="max-w-2xl text-xs text-muted-foreground">
            Customers whose message is on hold behind the consent notice. Lumi hasn&apos;t replied yet.
          </p>
        </div>
      </div>

      {lastOutcomes.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs">
          {lastOutcomes.map(([uid, text]) => (
            <li key={uid}><span className="font-mono">{uid}</span>: {text}</li>
          ))}
        </ul>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-xs text-destructive">Couldn&apos;t load the stranded list.</p>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-border bg-card py-6 text-center text-sm text-muted-foreground">
          No one stranded
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-amber-500/30">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>Held</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((it) => (
                <TableRow key={it.userId}>
                  <TableCell className="font-mono text-xs">
                    <Link href={`/users/${encodeURIComponent(it.userId)}`} className="underline underline-offset-2">
                      {it.userId}
                    </Link>
                  </TableCell>
                  <TableCell className="text-xs">
                    {ago(it.heldAt)}{" "}
                    <span className="text-muted-foreground">· {windowLeft(it.heldAt)}</span>
                    {outcomes[it.userId] && (
                      <div className="text-muted-foreground">{outcomes[it.userId]}</div>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => setConfirm(it)}>Continue</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={confirm !== null} onOpenChange={(o) => { if (!o && !busy) setConfirm(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Continue this conversation?</DialogTitle>
            <DialogDescription>
              Lumi will answer this customer&apos;s held message now.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>Cancel</Button>
            <Button disabled={busy} onClick={() => confirm && doContinue(confirm)}>
              {busy && <Loader2 size={14} className="animate-spin" />}
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
