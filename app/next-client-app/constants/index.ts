import { env } from "next-runtime-env";
import { MAX_FILE_SIZE_BYTES } from "./config";

export const apiUrl = process.env.BACKEND_URL;

export const recommendationServiceBaseUrl =
  process.env.RECOMMENDATION_SERVICE_BASE_URL;

export const recommendationServiceApiKey =
  process.env.RECOMMENDATION_SERVICE_API_KEY;

export const enableReuseTriggerOption = env(
  "NEXT_PUBLIC_ENABLE_REUSE_TRIGGER_OPTION",
);

export const enableAIRecommendation = env(
  "NEXT_PUBLIC_ENABLE_AI_RECOMMENDATION",
);

export const enableStoredRecommendation = env(
  "NEXT_PUBLIC_ENABLE_STORED_RECOMMENDATION",
);

export const recommendationServiceName = env(
  "NEXT_PUBLIC_RECOMMENDATION_SERVICE",
);

export const enableMappingsRegistryFeatures = env(
  "NEXT_PUBLIC_ENABLE_MAPPINGS_REGISTRY_FEATURES",
);

// SSSOM file uploads to the Registry; off until the API's upload rate limits
// and prefix safeguards are in place.
export const enableRegistrySssomUploads = env(
  "NEXT_PUBLIC_ENABLE_REGISTRY_SSSOM_UPLOADS",
);

// Note and Note NLP table roles; off until enabled via env.
export const enableNoteTables = env("NEXT_PUBLIC_ENABLE_NOTE_TABLES");

export const registryContactEmail = env("NEXT_PUBLIC_REGISTRY_CONTACT_EMAIL");

// Re-export MAX_FILE_SIZE_BYTES from config.js
export { MAX_FILE_SIZE_BYTES };

// How a ScanReportConcept's `creation_type` maps to its label and
// explanation. Mirrors `CreationType` in app/api/mapping/models.py. Swatch
// colours live in ConceptColorLegend.tsx (next to the Tailwind classes they
// need to match, which must stay in a scanned `components/` path).
export const CONCEPT_CREATION_TYPES: Record<
  "V" | "M" | "R" | "X",
  { label: string; description: string }
> = {
  V: {
    label: "Vocab",
    description: "Matched via an OMOP vocabulary/code lookup",
  },
  M: {
    label: "Manual",
    description: "Added manually by entering a concept ID",
  },
  R: {
    label: "Reuse",
    description: "Reused from an existing mapping",
  },
  X: {
    label: "Matched",
    description: "Matched by exact text to a concept name",
  },
};

// Limits concept lookups for *_type_concept_id fields to type concepts
export const typeConceptFilter: ConceptFilter = { domainId: "Type Concept" };
