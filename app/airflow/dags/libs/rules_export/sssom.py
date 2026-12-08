"""
Serialise a scan report's concept mappings as an SSSOM (Simple Standard for Sharing
Ontological Mappings) TSV file: https://mapping-commons.github.io/sssom/

One row per mapping, from a source field (``carrot:<field>``) or a value in a field
(``carrot:<field>/<value>``) to an OMOP concept (``OMOP:<concept_id>``). The row's
``other`` column names the concept's vocabulary (``vocab:<vocabulary_id>``) and
``object_source_version`` gives that vocabulary's version.

A vocabulary ("V") mapping is a code in a field the data dictionary declares as
holding a vocabulary's codes, e.g. ICD10, matched to that vocabulary's concept_code
and then followed through OMOP's "Maps to". When the caller supplies the field's
vocabulary (``source_vocabulary``), its subject is the code in that vocabulary,
``<prefix>:<code>`` (e.g. ``ICD10:Z99.1``; see VOCABULARY_PREFIXES), with that
vocabulary's version as ``subject_source_version``: the same code means different
things in different vocabularies.

The metadata block holds the creator (the user who exported the file: their name,
and their ORCID iD if they've added it to their profile), the tool, its version and
the publication date, plus the mapping date when every mapping shares one.

Optionally (``include_author_ids``) each row also names its author: the ORCID iD
of the user who made that mapping, as ``author_id``.
"""

from __future__ import annotations

import csv
import io
import math
import re
from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from urllib.parse import quote

import yaml

MAPPING_TOOL = "carrot-mapper"

# carrot:<field>[/<value>] subjects. The same namespace on every Carrot instance, so
# the same term has the same IRI everywhere.
SUBJECT_PREFIX = "carrot"
SUBJECT_IRI = "https://carrot.ac.uk/registry/terms/"
# OMOP:<concept_id> objects. Expands to the concept's page in Athena, OHDSI's
# vocabulary browser, e.g. OMOP:8532 -> https://athena.ohdsi.org/search-terms/terms/8532
OMOP_CONCEPT_PREFIX = "OMOP"
OMOP_CONCEPT_IRI = "https://athena.ohdsi.org/search-terms/terms/"

# OMOP vocabulary_id -> (prefix, namespace) for the subjects of vocabulary ("V")
# mappings, <prefix>:<concept_code>. Namespaces are Bioregistry's
# (https://bioregistry.io: the RDF IRI where it has one, else its URI format) so
# the same codes published by others merge with ours in the registry; vocabularies
# Bioregistry doesn't cover use the Carrot namespace (VOCABULARY_FALLBACK_IRI).
# The registry reserves these names (registry_import's REGISTRY_PREFIXES, seeded
# by the API's registry migration 0011_vocabulary_prefixes: keep them in sync).
VOCABULARY_FALLBACK_IRI = "https://carrot.ac.uk/registry/vocabularies/"
VOCABULARY_PREFIXES: dict[str, tuple[str, str]] = {
    "SNOMED": ("SNOMED", "http://snomed.info/id/"),
    "ICD10": ("ICD10", "https://icd.who.int/browse10/2019/en#/"),
    "ICD10CM": ("ICD10CM", "https://www.icd10data.com/search?s="),
    "ICD9CM": (
        "ICD9CM",
        "http://icd9cm.chrisendres.com/index.php?action=search&srchtext=",
    ),
    "LOINC": ("LOINC", "https://loinc.org/"),
    "RxNorm": (
        "RxNorm",
        "https://mor.nlm.nih.gov/RxNav/search?searchBy=RXCUI&searchTerm=",
    ),
    "ATC": ("ATC", "http://www.whocc.no/atc_ddd_index/?code="),
    "MeSH": ("MeSH", "http://id.nlm.nih.gov/mesh/"),
    "HCPCS": ("HCPCS", "http://purl.bioontology.org/ontology/HCPCS/"),
    "CPT4": ("CPT4", "https://www.aapc.com/codes/cpt-codes/"),
    "NDC": (
        "NDC",
        "http://www.hipaaspace.com/Medical_Billing/Coding/National.Drug.Codes/",
    ),
    # Not in Bioregistry: Carrot namespace, reserved so no file can take the names
    "Read": ("Read", f"{VOCABULARY_FALLBACK_IRI}Read/"),
    "OPCS4": ("OPCS4", f"{VOCABULARY_FALLBACK_IRI}OPCS4/"),
    "ICDO3": ("ICDO3", f"{VOCABULARY_FALLBACK_IRI}ICDO3/"),
    "dm+d": ("dmd", f"{VOCABULARY_FALLBACK_IRI}dm%2Bd/"),
}

CURIE_MAP = {
    SUBJECT_PREFIX: SUBJECT_IRI,
    OMOP_CONCEPT_PREFIX: OMOP_CONCEPT_IRI,
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "semapv": "https://w3id.org/semapv/vocab/",
}

# The creator's ORCID iD, as orcid:<id> (the prefix every official SSSOM example uses).
# The orcid prefix is only declared when a file has a creator_id.
ORCID_PREFIX = "orcid"
ORCID_IRI = "https://orcid.org/"
ORCID_PATTERN = re.compile(r"^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$")

# A Carrot mapping says which concept a source term is recorded as in the OMOP CDM,
# as OMOP's own "Maps to" does: the standard concept with the same meaning, or, when
# there is none, a broader one ("uphill" mapping). Carrot doesn't record which, so
# every mapping is a close match: SKOS's "similar enough to be used interchangeably
# in some applications", without claiming equivalence. Unlike skos:exactMatch it
# isn't transitive, so chaining mappings can't spread a broader match as an
# equivalence.
PREDICATE = "skos:closeMatch"

# Carrot ScanReportConcept.creation_type -> SEMAPV mapping justification.
MAPPING_JUSTIFICATIONS = {
    "M": "semapv:ManualMappingCuration",  # chosen by a user
    # source code matched to concept_code in the field's vocabulary, then OMOP's
    # existing "Maps to" mapping followed to the standard concept
    "V": "semapv:MappingChaining",
    "R": "semapv:MappingChaining",  # reused from an existing manual mapping
    "X": "semapv:LexicalMatching",  # source term matched to concept_name in a domain
}
DEFAULT_JUSTIFICATION = "semapv:UnspecifiedMatching"

COLUMNS = [
    "subject_id",
    "subject_label",
    "predicate_id",
    "object_id",
    "object_label",
    "object_category",
    "other",
    "subject_source_version",
    "object_source_version",
    "mapping_justification",
    "author_id",
    "mapping_cardinality",
    "confidence",
    "mapping_date",
    "comment",
]

# Always written as columns: the slots SSSOM requires on every mapping, and the
# vocabulary, its version and the cardinality (people look for them per mapping).
# Other columns are omitted when empty in every row.
ALWAYS_COLUMNS = {
    "subject_id",
    "subject_label",
    "predicate_id",
    "object_id",
    "mapping_justification",
    "other",
    "object_source_version",
    "mapping_cardinality",
}


def _clean(value: Any) -> str:
    """
    Normalise a value from the database driver to a string.

    NULL (None) and not-a-number become ''; NUMERIC values (Decimal) are written as
    floats, e.g. 0.9; timestamps become their date in UTC.
    """
    if value is None:
        return ""
    if isinstance(value, Decimal):
        value = float(value)  # NaN is caught below
    if isinstance(value, float) and math.isnan(value):
        return ""
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            value = value.astimezone(UTC)
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value).replace("\ufeff", "")


def _clean_int(value: Any) -> str:
    """An integer ID as a string, also accepting floats such as 8507.0."""
    value = _clean(value)
    return str(int(float(value))) if value else ""


def _encode(name: str) -> str:
    """Percent-encode a field name, value or vocabulary for use in a CURIE."""
    return quote(name, safe="-._~")


def subject_id(field: str, value: str = "") -> str:
    """carrot:<field>, or carrot:<field>/<value> for a value mapping."""
    local = _encode(field) + (f"/{_encode(value)}" if value else "")
    return f"{SUBJECT_PREFIX}:{local}"


_NOT_NCNAME_CHAR = re.compile(r"[^A-Za-z0-9_.\-]")


def vocabulary_prefix(vocabulary_id: str) -> tuple[str, str]:
    """
    (prefix, namespace) for the codes of an OMOP vocabulary: VOCABULARY_PREFIXES,
    else the vocabulary_id made a valid prefix name (an NCName: other characters
    become "_", and "_" goes first if it doesn't start with a letter) in the
    Carrot namespace, e.g. "UK Biobank" ->
    ("UK_Biobank", "https://carrot.ac.uk/registry/vocabularies/UK%20Biobank/").
    """
    if vocabulary_id in VOCABULARY_PREFIXES:
        return VOCABULARY_PREFIXES[vocabulary_id]
    prefix = _NOT_NCNAME_CHAR.sub("_", vocabulary_id)
    if not prefix[:1].isalpha():
        prefix = f"_{prefix}"
    return prefix, f"{VOCABULARY_FALLBACK_IRI}{_encode(vocabulary_id)}/"


def vocab_curie(vocabulary_id: str, code: str) -> str:
    """<prefix>:<code> for a code in an OMOP vocabulary, e.g. ICD10:Z99.1."""
    return f"{vocabulary_prefix(vocabulary_id)[0]}:{_encode(code)}"


def is_concept_field(omop_field: str) -> bool:
    return omop_field.endswith("_concept_id")


def _mapping_row(rule: Mapping[str, Any]) -> dict[str, str]:
    """One row for one ScanReportConcept, from one of its *_concept_id rules."""
    sr_concept_id = rule.get("sr_concept_id")
    source_field = _clean(rule.get("source_field"))
    source_value = _clean(rule.get("term_mapping_value"))
    concept_id = _clean_int(rule.get("concept_id"))
    if not concept_id:
        raise ValueError(f"Rule {sr_concept_id} has no concept_id")
    if not source_field:
        raise ValueError(f"Rule {sr_concept_id} has no source_field")

    vocabulary = _clean(rule.get("concept_vocabulary"))
    creation_type = _clean(rule.get("creation_type"))
    # A vocabulary mapping's code, in the vocabulary of its field
    source_vocabulary = _clean(rule.get("source_vocabulary"))
    if creation_type == "V" and source_vocabulary and source_value:
        subject = vocab_curie(source_vocabulary, source_value)
        subject_source_version = _clean(rule.get("source_vocabulary_version"))
    else:
        source_vocabulary = ""
        subject = subject_id(source_field, source_value)
        subject_source_version = ""
    return {
        "subject_id": subject,
        # the value for a value mapping, the field name for a field mapping
        "subject_label": source_value or source_field,
        "predicate_id": PREDICATE,
        "object_id": f"{OMOP_CONCEPT_PREFIX}:{concept_id}",
        "object_label": _clean(rule.get("concept_name")),
        "object_category": _clean(rule.get("concept_domain")),
        "other": f"vocab:{_encode(vocabulary)}" if vocabulary else "",
        "subject_source_version": subject_source_version,
        "object_source_version": _clean(rule.get("vocabulary_version")),
        "mapping_justification": MAPPING_JUSTIFICATIONS.get(
            creation_type, DEFAULT_JUSTIFICATION
        ),
        "author_id": "",  # filled in by build_mapping_rows when asked for
        "mapping_cardinality": "",  # filled in once all rows are known
        "confidence": _clean(rule.get("confidence")),
        "mapping_date": _clean(rule.get("created_at")),
        "comment": _clean(rule.get("description")),
        # not a column: the vocabulary of the subject's prefix, for the curie_map
        "_source_vocabulary": source_vocabulary,
    }


def set_cardinality(rows: list[dict[str, str]]) -> None:
    """
    Fill mapping_cardinality, counting over the whole file the distinct objects of
    each subject and the distinct subjects of each object (SSSOM spec-model,
    "mapping cardinality"; the same computation as sssom-py's infer_cardinality).
    """
    objects_by_subject: defaultdict[str, set[str]] = defaultdict(set)
    subjects_by_object: defaultdict[str, set[str]] = defaultdict(set)
    for row in rows:
        objects_by_subject[row["subject_id"]].add(row["object_id"])
        subjects_by_object[row["object_id"]].add(row["subject_id"])
    for row in rows:
        many_objects = len(objects_by_subject[row["subject_id"]]) > 1
        many_subjects = len(subjects_by_object[row["object_id"]]) > 1
        row["mapping_cardinality"] = (
            f"{'n' if many_subjects else '1'}:{'n' if many_objects else '1'}"
        )


def build_mapping_rows(
    rules: Iterable[Mapping[str, Any]], include_author_ids: bool = False
) -> list[dict[str, str]]:
    """
    One SSSOM row per distinct mapping (subject, concept) in the temp-table rules.

    Each ScanReportConcept's row comes from its first ``*_concept_id`` rule; its
    other rules (source value, person_id, dates...) only say how Transform applies
    the mapping. The table isn't part of the subject, so the same field/value mapped
    to the same concept in several tables gives one row.

    With ``include_author_ids``, each row's author_id is the ORCID iD (the rule's
    ``author_orcid``) of the user who made the mapping, when they have one.
    """
    seen_concepts: set[str] = set()
    rows: dict[tuple[str, str], dict[str, str]] = {}
    for rule in rules:
        key = _clean_int(rule.get("sr_concept_id"))
        if key in seen_concepts or not is_concept_field(_clean(rule.get("dest_field"))):
            continue
        seen_concepts.add(key)
        row = _mapping_row(rule)
        if include_author_ids:
            row["author_id"] = orcid_curie(rule.get("author_orcid"))
        rows.setdefault((row["subject_id"], row["object_id"]), row)
    result = list(rows.values())
    set_cardinality(result)
    return result


def vocabulary_prefixes(rows: Iterable[Mapping[str, Any]]) -> dict[str, str]:
    """
    The vocabulary prefixes (name -> namespace) the rows' subjects use.

    Raises ValueError when two vocabularies give the same prefix with different
    namespaces (e.g. "UK Biobank" and "UK/Biobank" are both UK_Biobank): the
    curie_map can bind a prefix only once, so the codes of one would expand to IRIs
    in the other's namespace.
    """
    used: dict[str, str] = {}
    vocabularies: defaultdict[str, set[str]] = defaultdict(set)
    for row in rows:
        vocabulary_id = row.get("_source_vocabulary")
        if vocabulary_id:
            prefix, namespace = vocabulary_prefix(vocabulary_id)
            vocabularies[prefix].add(vocabulary_id)
            if used.setdefault(prefix, namespace) != namespace:
                names = ", ".join(repr(v) for v in sorted(vocabularies[prefix]))
                raise ValueError(
                    f"Vocabularies {names} all give the prefix {prefix!r}, "
                    "with different namespaces"
                )
    return used


def creator_label(username: str | None) -> str:
    """
    A display name from a Carrot username, which is forename_surname:
    "john_smith" -> "John Smith". Only first letters are capitalised, so names like
    "McDonald" keep their capitals. A username without "_" is kept as one name.
    """
    parts = [p for p in (username or "").strip().split("_") if p]
    return " ".join(p[0].upper() + p[1:] for p in parts)


def orcid_curie(orcid: str | None) -> str:
    """orcid:<id> for an ORCID iD in the profile's 0000-0000-0000-0000 format, else ''."""
    orcid = (orcid or "").strip().upper()
    return f"{ORCID_PREFIX}:{orcid}" if ORCID_PATTERN.match(orcid) else ""


def build_metadata(
    rows: list[dict[str, str]],
    created: datetime,
    mapper_version: str | None = None,
    creator_username: str | None = None,
    creator_orcid: str | None = None,
) -> dict[str, Any]:
    metadata: dict[str, Any] = {"curie_map": dict(CURIE_MAP)}
    # The creator applies to every mapping in the file, so it's given once here
    # (creator_id and creator_label are multivalued: written as lists). creator_id
    # is left out when the user hasn't added an ORCID iD to their profile.
    creator_curie = orcid_curie(creator_orcid)
    if creator_curie:
        metadata["creator_id"] = [creator_curie]
    if creator_curie or any(r.get("author_id") for r in rows):
        metadata["curie_map"][ORCID_PREFIX] = ORCID_IRI
    for prefix, namespace in sorted(vocabulary_prefixes(rows).items()):
        metadata["curie_map"][prefix] = namespace
    label = creator_label(creator_username)
    if label:
        metadata["creator_label"] = [label]
    metadata["mapping_tool"] = MAPPING_TOOL
    if mapper_version:
        metadata["mapping_tool_version"] = mapper_version
    # A mapping date shared by every mapping is written once here instead of per row
    # (SSSOM "condensation").
    dates = {r["mapping_date"] for r in rows}
    if len(dates) == 1 and "" not in dates:
        metadata["mapping_date"] = dates.pop()
    metadata["publication_date"] = created.date().isoformat()
    return metadata


# Mapping set slots a caller may set through write_sssom_tsv(set_metadata=...),
# written first in the metadata block in this order. These identify and describe
# the set, so they're what the mappings registry supplies when it publishes.
SET_METADATA_SLOTS = (
    "mapping_set_id",
    "mapping_set_version",
    "mapping_set_title",
    "mapping_set_description",
    "license",
)


# The set slots a mappings registry (CMR) needs before it accepts a file: the API's
# registry/validation.py REQUIRED_SET_SLOTS and registry_import's
# full_validate_and_load_checks.REQUIRED_SET_SLOTS (keep in sync; not imported,
# as registry_import imports this module), plus the title, which CMR requires
# for a set's first version. slot -> what to add, for registry_notes.
REGISTRY_REQUIRED_SLOTS = {
    "mapping_set_id": "a URI identifying the set, the same for every version",
    "mapping_set_version": 'a SemVer version, e.g. "1.0.0"',
    "license": (
        "an open license the registry accepts, e.g. "
        "https://creativecommons.org/publicdomain/zero/1.0/"
    ),
    "mapping_set_title": "a title (required for a set's first version)",
}


def registry_notes_lines(
    metadata: Mapping[str, Any],
    copied_slots: Iterable[str] = (),
    copied_from_version: str | None = None,
) -> list[str]:
    """
    YAML comment lines (without the leading '#'): which of ``copied_slots`` (in
    ``metadata``) were copied from the set's latest version in the registry,
    ``copied_from_version``, and the slots a registry needs that ``metadata``
    lacks. Empty when there's nothing to say.
    """
    lines = []
    copied = [s for s in copied_slots if metadata.get(s) not in (None, "")]
    if copied:
        version = (
            f"version {copied_from_version}, the latest published version"
            if copied_from_version
            else "the latest published version"
        )
        lines.append(
            f"# {' and '.join(copied)} copied from {version} of this set in the "
            "mappings registry (CMR): check "
            f"{'they still describe' if len(copied) > 1 else 'it still describes'}"
            " these mappings."
        )
    missing = [s for s in REGISTRY_REQUIRED_SLOTS if metadata.get(s) in (None, "")]
    if missing:
        lines += [
            "# To publish this file to a mappings registry (e.g. CMR), add to "
            "this block:",
            *(f"#   {slot}: {REGISTRY_REQUIRED_SLOTS[slot]}" for slot in missing),
            "# Tip: edit this file in a plain text editor (e.g. VS Code, or TextEdit in "
            "plain-text mode) to avoid line wrapping or unexpected formatting.",
        ]
    return lines


def write_sssom_tsv(
    rules: Iterable[Mapping[str, Any]],
    created: datetime | None = None,
    mapper_version: str | None = None,
    creator_username: str | None = None,
    creator_orcid: str | None = None,
    set_metadata: Mapping[str, str] | None = None,
    include_author_ids: bool = False,
    registry_notes: bool = False,
    copied_slots: Iterable[str] = (),
    copied_from_version: str | None = None,
) -> str:
    """
    Render rules (dict-like rows from the temp rules table) as an SSSOM TSV string.

    Expected keys per rule: sr_concept_id, source_field, term_mapping_value,
    dest_field, concept_id, concept_name, creation_type; and optionally
    concept_domain, concept_vocabulary, vocabulary_version, confidence, created_at,
    description, and, for a vocabulary ("V") mapping, source_vocabulary (the OMOP
    vocabulary_id of its field) and source_vocabulary_version. ``creator_username`` / ``creator_orcid`` are the exporting user's
    username and profile ORCID iD, for the creator_label / creator_id metadata.

    ``set_metadata`` adds the mapping set's identity, keyed by the slots in
    SET_METADATA_SLOTS (empty values are left out). A plain rules export gives
    the mapping_set_id, plus the title and description of the set's latest
    version in the registry when it has one (never its version, as the
    mappings may have changed since, nor its license, which the publisher
    chooses each time); publishing to the registry passes them all, which
    makes the file fully SSSOM-conformant.

    ``include_author_ids`` writes each mapping's author_id (see
    build_mapping_rows); rules then need ``author_orcid``. Off by default: an
    author's ORCID iD is only published when they've agreed to it.

    ``registry_notes`` ends the metadata block with YAML comments naming the
    set slots a registry needs that the file lacks, and which slots
    (``copied_slots``) came from version ``copied_from_version`` in the
    registry (see registry_notes_lines), so a file exported without
    publishing says how to make it publishable.
    """
    created = created or datetime.now()
    rows = build_mapping_rows(rules, include_author_ids)
    metadata = build_metadata(
        rows, created, mapper_version, creator_username, creator_orcid
    )
    if set_metadata:
        unknown = set(set_metadata) - set(SET_METADATA_SLOTS)
        if unknown:
            raise ValueError(f"Unsupported set_metadata slots: {sorted(unknown)}")
        identity = {
            slot: set_metadata[slot]
            for slot in SET_METADATA_SLOTS
            if set_metadata.get(slot)
        }
        metadata = {**identity, **metadata}

    out = io.StringIO()
    header = yaml.safe_dump(
        metadata, sort_keys=False, allow_unicode=True, default_flow_style=False
    )
    for line in header.splitlines():
        out.write(f"#{line}\n")
    if registry_notes:
        for line in registry_notes_lines(metadata, copied_slots, copied_from_version):
            out.write(f"#{line}\n")

    # "There SHOULD be no empty columns": skip optional slots nobody has a value for.
    columns = [
        c
        for c in COLUMNS
        if c not in metadata and (c in ALWAYS_COLUMNS or any(r[c] for r in rows))
    ]

    # csv's QUOTE_MINIMAL with a tab delimiter is exactly the SSSOM/TSV quoting rule:
    # values containing tabs, line breaks or double quotes are enclosed in double
    # quotes, with embedded double quotes doubled.
    writer = csv.writer(
        out, delimiter="\t", quoting=csv.QUOTE_MINIMAL, lineterminator="\n"
    )
    writer.writerow(columns)
    for row in rows:
        writer.writerow([row[c] for c in columns])
    return out.getvalue()
