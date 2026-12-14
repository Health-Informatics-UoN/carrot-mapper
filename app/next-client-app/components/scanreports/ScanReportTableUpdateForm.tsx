"use client";

import { Button } from "@/components/ui/button";
import { lookupConcept } from "@/api/concepts";
import { updateScanReportTable } from "@/api/scanreports";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { FormDataFilter } from "../form-components/FormikUtils";
import { Formik } from "formik";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import { FormikSelect } from "../form-components/FormikSelect";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Checkbox } from "../ui/checkbox";
import { enableReuseTriggerOption, typeConceptFilter } from "@/constants";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RequiredIndicator } from "@/components/ui/required-indicator";
import { USUAL_TYPE_CONCEPTS, isNoteRole } from "@/constants/note-fields";
import { ConceptIdInput } from "./ConceptIdInput";

interface FormData {
  personId: number | null;
  dateEvent: number | null;
  triggerReuse: boolean;
  tableRole: TableRole;
  typeConcept: string;
}

const TABLE_ROLES: { value: TableRole; label: string; description: string }[] =
  [
    {
      value: "standard",
      label: "Standard",
      description:
        "Concepts are mapped to the OMOP table their domain points to, e.g. Condition concepts to condition_occurrence.",
    },
    {
      value: "death",
      label: "Death",
      description:
        "Mapping rules for this table will have Destination table as Death, concepts will be recognised as Cause of Death, and the Date Event will map to the Death date field in OMOP CDM.",
    },
    {
      value: "note",
      label: "Note",
      description:
        "Each row is a clinical note and becomes a record in the note table. Once saved, the table's page is where you choose what each column is used for.",
    },
    {
      value: "note_nlp",
      label: "Note NLP",
      description:
        "Each row is a term an NLP system found in a note. Its mapped concepts become note_nlp records linked to their note, and records in their domain's table (e.g. conditions), marked as NLP-derived by the type concept. Once saved, the table's page is where you choose what each column is used for.",
    },
  ];

export function ScanReportTableUpdateForm({
  scanreportFields,
  scanreportTable,
  permissions,
  personId,
  dateEvent,
  typeConceptName,
}: {
  scanreportFields: ScanReportField[];
  scanreportTable: ScanReportTable;
  permissions: Permission[];
  personId: ScanReportField;
  dateEvent: ScanReportField;
  typeConceptName: string | null;
}) {
  const router = useRouter();
  const canUpdate =
    permissions.includes("CanEdit") || permissions.includes("CanAdmin");

  const fieldOptions = FormDataFilter<ScanReportField>(scanreportFields);

  const initialPersonId = FormDataFilter<ScanReportField>(personId);
  const initialDateEvent = FormDataFilter<ScanReportField>(dateEvent);

  const initialTypeConcept = scanreportTable.type_concept?.toString() ?? "";

  const [suggestion, setSuggestion] = useState("");

  // Fills in a note role's usual type concept if none is set and the vocabulary
  // has it, and takes it out again if the role changes before saving
  const suggestTypeConcept = async (
    role: TableRole,
    current: string,
    setFieldValue: (field: string, value: string) => void,
  ) => {
    const suggested = Object.values(USUAL_TYPE_CONCEPTS).includes(current);
    if (current && (!suggested || current === initialTypeConcept)) {
      return;
    }
    const usual = isNoteRole(role) ? USUAL_TYPE_CONCEPTS[role] : "";
    const found =
      usual && (await lookupConcept(Number(usual), typeConceptFilter));
    setFieldValue("typeConcept", found ? usual : "");
    setSuggestion(found ? usual : "");
  };

  const handleSubmit = async (data: FormData) => {
    if (!data.personId || !data.dateEvent) {
      toast.error("Some required fields are incomplete");
      return;
    }

    // Checked here as well as in the input, which may not have finished (or
    // started) its own lookup when the form is submitted
    if (data.typeConcept) {
      const concept = /^\d+$/.test(data.typeConcept)
        ? await lookupConcept(Number(data.typeConcept), typeConceptFilter)
        : null;
      if (!concept) {
        toast.error(
          `Not saved: ${data.typeConcept} wasn't found as a type concept. Enter the ID of a concept in the Type Concept domain, or clear the field.`,
        );
        return;
      }
    }

    const submittingData = {
      person_id: data.personId,
      date_event: data.dateEvent,
      trigger_reuse: data.triggerReuse,
      table_role: data.tableRole,
      type_concept: data.typeConcept ? Number(data.typeConcept) : null,
    };

    const response = await updateScanReportTable(
      scanreportTable.scan_report,
      scanreportTable.id,
      submittingData,
    );
    if (response) {
      toast.error(
        `Update Scan Report Table failed. Error: ${response.errorMessage}`,
      );
    } else {
      toast.success("Update Scan Report Table successful!");
      if (isNoteRole(data.tableRole)) {
        // Next is choosing what its columns are used for, on the table's page
        router.push(
          `/scanreports/${scanreportTable.scan_report}/tables/${scanreportTable.id}`,
        );
      } else {
        router.push(`/scanreports/${scanreportTable.scan_report}/`);
      }
    }
  };

  return (
    <Formik
      initialValues={{
        dateEvent: initialDateEvent[0].value,
        personId: initialPersonId[0].value,
        triggerReuse: scanreportTable.trigger_reuse,
        tableRole: scanreportTable.table_role,
        typeConcept: initialTypeConcept,
      }}
      onSubmit={handleSubmit}
    >
      {({ handleSubmit, isSubmitting, values, setFieldValue }) => (
        <form className="w-full max-w-2xl" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-5">
            <FormItem>
              <FormLabel>
                Person ID <RequiredIndicator />
              </FormLabel>
              <FormDescription>
                Every CDM object must contain at least one person ID.
              </FormDescription>
              <FormControl>
                <FormikSelect
                  options={fieldOptions}
                  name="personId"
                  placeholder="Choose a Person ID"
                  isMulti={false}
                  isDisabled={!canUpdate}
                />
              </FormControl>
            </FormItem>

            <FormItem>
              <FormLabel>
                Date Event <RequiredIndicator />
              </FormLabel>
              <FormDescription>
                {values.tableRole === "note_nlp"
                  ? "The date of the note each term was found in. Records derived from the terms, such as conditions, get this date."
                  : values.tableRole === "note"
                    ? "The date of each note."
                    : "Every CDM object must contain at least one date_event."}
              </FormDescription>
              <FormControl>
                <FormikSelect
                  options={fieldOptions}
                  name="dateEvent"
                  placeholder="Choose a Date Event"
                  isMulti={false}
                  isDisabled={!canUpdate}
                />
              </FormControl>
            </FormItem>

            <FormItem>
              <FormLabel htmlFor="tableRole">Target OMOP table</FormLabel>
              <FormDescription>
                What is the target OMOP table for this table?
              </FormDescription>
              <FormControl>
                <Select
                  value={values.tableRole}
                  onValueChange={(role: TableRole) => {
                    setFieldValue("tableRole", role);
                    suggestTypeConcept(role, values.typeConcept, setFieldValue);
                  }}
                  disabled={!canUpdate}
                >
                  <SelectTrigger id="tableRole" className="max-w-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TABLE_ROLES.map((role) => (
                      <SelectItem key={role.value} value={role.value}>
                        {role.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormControl>
              <FormDescription>
                {
                  TABLE_ROLES.find((role) => role.value === values.tableRole)
                    ?.description
                }
              </FormDescription>
              {values.tableRole !== scanreportTable.table_role && (
                <RoleChangeNotice
                  from={scanreportTable.table_role}
                  to={values.tableRole}
                />
              )}
            </FormItem>

            <FormItem>
              <FormLabel htmlFor="typeConcept">Type concept</FormLabel>
              <FormDescription>
                Optional. Records the provenance of every record built from this
                table in its *_type_concept_id field, e.g. 32858 (NLP) for a
                Note NLP table, 32831 (EHR note) or 32817 (EHR). Check the ID in
                your vocabulary.
              </FormDescription>
              <FormControl>
                <ConceptIdInput
                  // Remounted for a suggested value, so it's looked up
                  key={suggestion}
                  id="typeConcept"
                  value={values.typeConcept}
                  initialName={
                    values.typeConcept === initialTypeConcept
                      ? typeConceptName
                      : null
                  }
                  filter={typeConceptFilter}
                  onChange={(value) => setFieldValue("typeConcept", value)}
                  disabled={!canUpdate}
                />
              </FormControl>
            </FormItem>

            {enableReuseTriggerOption === "true" && (
              <FormField name="triggerReuse">
                {({ field }) => (
                  <FormItem>
                    <div className="flex gap-2 items-center">
                      <FormLabel>
                        Do you want to trigger the reuse of existing concepts?
                      </FormLabel>
                      <FormControl>
                        <Checkbox
                          checked={values.triggerReuse}
                          onCheckedChange={(checked) => {
                            setFieldValue("triggerReuse", checked);
                          }}
                          disabled={!canUpdate}
                          className="size-5"
                        />
                      </FormControl>
                      <span className="text-sm">
                        {values.triggerReuse === true ? "Yes" : "No"}
                      </span>
                    </div>
                    <FormDescription>
                      If Yes, concepts added to other scan reports which are in
                      same parent dataset will be reused, based on the matching
                      value and field. This feature may make the auto mapping
                      process longer to run.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              </FormField>
            )}

            <div className="flex mt-3">
              <Button type="submit" disabled={!canUpdate || isSubmitting}>
                <Save className="h-4 w-4" />
                Save
              </Button>
            </div>
          </div>
        </form>
      )}
    </Formik>
  );
}

// What a change to or from a note role does to what's already set up
function RoleChangeNotice({ from, to }: { from: TableRole; to: TableRole }) {
  if (!isNoteRole(from) && !isNoteRole(to)) {
    return null;
  }
  return (
    <Alert className="mt-2 bg-destructive/10 border-destructive/20" variant="destructive">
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
