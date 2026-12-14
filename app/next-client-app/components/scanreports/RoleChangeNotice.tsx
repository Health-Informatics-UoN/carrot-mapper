import { Alert, AlertDescription } from "@/components/ui/alert";
import { isNoteRole } from "@/constants/note-fields";

// What a change to or from a note role does to what's already set up
export function RoleChangeNotice({
  from,
  to,
}: {
  from: TableRole;
  to: TableRole;
}) {
  if (!isNoteRole(from) && !isNoteRole(to)) {
    return null;
  }
  return (
    <Alert
      className="mt-2 bg-destructive/10 border-destructive/20"
      variant="destructive"
    >
      <AlertDescription>
        {isNoteRole(from) && (
          <p>
            What you chose for each column
            {from === "note_nlp"
              ? ", any fixed values and which terms are about the patient "
              : " and any fixed values "}
            will be cleared when you save.
          </p>
        )}
        {isNoteRole(to) ? (
          <p>
            If you&apos;ve already mapped concepts on this table, they&apos;re
            kept, but no records are created from them until you choose what
            their columns are used for. You can do that on the next page.
          </p>
        ) : (
          <p>
            If you&apos;ve mapped concepts on this table, records will be
            created from all of them.
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
}
