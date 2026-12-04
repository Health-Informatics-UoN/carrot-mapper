"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Ban, CloudUpload, Globe, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  publishMappingSetVersion,
  withdrawMappingSetVersion,
} from "@/api/registry";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import { Textarea } from "@/components/ui/textarea";
import type { MappingSetDetail } from "@/types/mapping-registry";

// The API's limit on a withdrawal reason.
const REASON_MAX_LENGTH = 2000;

/**
 * Lifecycle controls for one mapping set version: publish a draft, or
 * withdraw a published version with a reason. Only rendered for callers the
 * API says may manage the version (its publisher, the set's owner, admins).
 */
export function MappingSetVersionActions({
  mappingSet,
}: {
  mappingSet: MappingSetDetail;
}) {
  if (!mappingSet.can_manage) return null;

  // A status can only change once the version's import has succeeded.
  const importStatus = mappingSet.import_job?.status;
  const importUnfinished = !!importStatus && importStatus !== "SUCCEEDED";

  if (mappingSet.status === "DRAFT") {
    return (
      <PublishVersionDialog
        mappingSet={mappingSet}
        disabledReason={
          !importUnfinished
            ? undefined
            : importStatus === "FAILED"
              ? "The import of this draft failed, so it can't be published."
              : "This draft can be published once its import has finished."
        }
      />
    );
  }
  if (mappingSet.status === "PUBLISHED") {
    return <WithdrawVersionDialog mappingSet={mappingSet} />;
  }
  return null;
}

function PublishVersionDialog({
  mappingSet,
  disabledReason,
}: {
  mappingSet: MappingSetDetail;
  disabledReason?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handlePublish = async () => {
    setIsSubmitting(true);
    setError("");
    try {
      const result = await publishMappingSetVersion(
        mappingSet.series,
        mappingSet.id,
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(`Version ${mappingSet.set_version} published.`);
      setOpen(false);
      router.refresh();
    } catch {
      setError("Could not publish this version. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isSubmitting) return;
        setOpen(next);
        if (next) setError("");
      }}
    >
      <div className="flex flex-col items-end gap-1">
        <DialogTrigger asChild>
          <Button size="sm" disabled={!!disabledReason}>
            <Globe className="size-4" /> Publish
          </Button>
        </DialogTrigger>
        {disabledReason && (
          <p className="max-w-64 text-right text-xs text-muted-foreground">
            {disabledReason}
          </p>
        )}
      </div>

      <DialogContent>
        <DialogHeader className="text-start">
          <DialogTitle>Publish version {mappingSet.set_version}</DialogTitle>
          <DialogDescription>
            Publishing makes {mappingSet.title} v{mappingSet.set_version}{" "}
            visible to everyone, and lists it in Registry search. You can
            withdraw it later, but it can&apos;t be returned to a draft.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter className="gap-2">
          <DialogClose asChild>
            <Button variant="outline" disabled={isSubmitting}>
              Cancel
            </Button>
          </DialogClose>
          <Button onClick={handlePublish} disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CloudUpload className="size-4" />
            )}
            {isSubmitting ? "Publishing..." : "Publish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WithdrawVersionDialog({
  mappingSet,
}: {
  mappingSet: MappingSetDetail;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const trimmedReason = reason.trim();
  const reasonError = !trimmedReason
    ? "A reason is required."
    : trimmedReason.length > REASON_MAX_LENGTH
      ? `The reason must be ${REASON_MAX_LENGTH} characters or fewer.`
      : "";

  const handleWithdraw = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (reasonError) return;

    setIsSubmitting(true);
    setError("");
    try {
      const result = await withdrawMappingSetVersion(
        mappingSet.series,
        mappingSet.id,
        trimmedReason,
      );
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(`Version ${mappingSet.set_version} withdrawn.`);
      setOpen(false);
      router.refresh();
    } catch {
      setError("Could not withdraw this version. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isSubmitting) return;
        setOpen(next);
        // Each opening starts from an empty form.
        if (next) {
          setReason("");
          setTouched(false);
          setError("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="text-destructive">
          <Ban className="size-4" /> Withdraw
        </Button>
      </DialogTrigger>

      <DialogContent>
        <form onSubmit={handleWithdraw} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>Withdraw version {mappingSet.set_version}</DialogTitle>
            <DialogDescription>
              {mappingSet.title} v{mappingSet.set_version} will no longer be
              listed or searchable. Everyone else will still see its details and
              the reason you give below, but only its publisher, the mapping
              set&apos;s owner and registry admins will be able to see its
              mappings or download it. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="withdrawal-reason">
              Reason <RequiredIndicator />
            </Label>
            <Textarea
              id="withdrawal-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              onBlur={() => setTouched(true)}
              rows={4}
              maxLength={REASON_MAX_LENGTH}
              aria-required="true"
              aria-invalid={!!(touched && reasonError)}
              aria-describedby={
                touched && reasonError ? "withdrawal-reason-error" : undefined
              }
              placeholder="e.g. Contains incorrect concept mappings; superseded by v2.0.0."
            />
            {touched && reasonError && (
              <p
                id="withdrawal-reason-error"
                className="text-xs text-destructive"
              >
                {reasonError}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isSubmitting}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Ban className="size-4" />
              )}
              {isSubmitting ? "Withdrawing..." : "Withdraw"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
