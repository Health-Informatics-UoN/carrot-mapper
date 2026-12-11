"""
Fuzzy search for the registry, backed by Postgres ``pg_trgm``.

Matches are tiered and ranked in this order:

    0. exact CURIE / IRI / set_uri match (case-insensitive)
    1. prefix match (case-insensitive) on the label / title or identifier
    2. trigram word-similarity match (typos, partial words)

Every tier is written so the GIN ``gin_trgm_ops`` indexes serve it: ``ILIKE``
for the exact and prefix tiers (see ``ILike``) and the ``%>`` operator for the
trigram tier. Its cut-off is the session setting
``pg_trgm.word_similarity_threshold``, set on every new connection from
``settings.REGISTRY_TRIGRAM_THRESHOLD`` (see ``RegistryConfig.ready``).
"""

from django.contrib.postgres.search import TrigramWordSimilarity
from django.db.models import (
    Case,
    CharField,
    F,
    FloatField,
    IntegerField,
    Lookup,
    Q,
    QuerySet,
    TextField,
    Value,
    When,
)
from django.db.models.functions import Greatest

from registry.models import MappingSet, Term

RANK_EXACT = 0
RANK_PREFIX = 1
RANK_FUZZY = 2


class ILike(Lookup):
    """
    ``field__ilike=pattern``: Postgres ``ILIKE`` with the pattern as given.

    Django's ``iexact`` / ``istartswith`` compile to ``UPPER(col) = UPPER(%s)``
    and ``UPPER(col) LIKE UPPER(%s)``, which the ``gin_trgm_ops`` indexes can't
    serve. One such branch in an OR with the trigram match makes Postgres scan
    the whole table and compute similarity for every row. ``ILIKE`` is served
    by the same GIN indexes, so every tier of the search stays on the index.
    Build patterns with ``_ilike_exact`` / ``_ilike_prefix`` so the user's
    ``%``, ``_`` and ``\\`` are matched literally.
    """

    lookup_name = "ilike"

    def as_sql(self, compiler, connection):
        lhs, lhs_params = self.process_lhs(compiler, connection)
        rhs, rhs_params = self.process_rhs(compiler, connection)
        return f"{lhs} ILIKE {rhs}", [*lhs_params, *rhs_params]


CharField.register_lookup(ILike)
TextField.register_lookup(ILike)


def _like_escape(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _ilike_exact(q: str) -> str:
    return _like_escape(q)


def _ilike_prefix(q: str) -> str:
    return f"{_like_escape(q)}%"


def _clean(q: str | None) -> str:
    return (q or "").strip()


def search_terms(qs: QuerySet[Term], q: str | None) -> QuerySet[Term]:
    """
    Filter ``qs`` to terms matching ``q`` and annotate ``match_rank`` and
    ``similarity``. Does not order; call ``order_by_relevance`` for that.
    """
    q = _clean(q)
    if not q:
        return qs

    exact = Q(canonical_iri__ilike=_ilike_exact(q))
    prefix = Q(label__ilike=_ilike_prefix(q)) | Q(canonical_iri__ilike=_ilike_prefix(q))
    fuzzy = Q(label__trigram_word_similar=q) | Q(canonical_iri__trigram_word_similar=q)

    return qs.filter(exact | prefix | fuzzy).annotate(
        match_rank=Case(
            When(exact, then=Value(RANK_EXACT)),
            When(prefix, then=Value(RANK_PREFIX)),
            default=Value(RANK_FUZZY),
            output_field=IntegerField(),
        ),
        similarity=Greatest(
            TrigramWordSimilarity(q, "label"),
            TrigramWordSimilarity(q, "canonical_iri"),
            output_field=FloatField(),
        ),
    )


def search_term_labels(qs: QuerySet[Term], q: str | None) -> QuerySet[Term]:
    """Filter ``qs`` to terms whose label prefix- or trigram-matches ``q``."""
    q = _clean(q)
    if not q:
        return qs
    return qs.filter(
        Q(label__ilike=_ilike_prefix(q)) | Q(label__trigram_word_similar=q)
    )


def search_mapping_sets(
    qs: QuerySet[MappingSet], q: str | None
) -> QuerySet[MappingSet]:
    """
    Filter ``qs`` to sets whose set_uri, title or description match ``q``,
    annotating ``match_rank`` and ``similarity``.
    """
    q = _clean(q)
    if not q:
        return qs

    exact = Q(series__set_uri__ilike=_ilike_exact(q))
    prefix = Q(title__ilike=_ilike_prefix(q))
    fuzzy = Q(title__trigram_word_similar=q) | Q(description__trigram_word_similar=q)

    return qs.filter(exact | prefix | fuzzy).annotate(
        match_rank=Case(
            When(exact, then=Value(RANK_EXACT)),
            When(prefix, then=Value(RANK_PREFIX)),
            default=Value(RANK_FUZZY),
            output_field=IntegerField(),
        ),
        similarity=Greatest(
            TrigramWordSimilarity(q, "title"),
            TrigramWordSimilarity(q, "description"),
            output_field=FloatField(),
        ),
    )


def order_by_relevance(qs: QuerySet, *tiebreak: str) -> QuerySet:
    """Order a ``search_*`` result: best tier first, then most similar."""
    return qs.order_by("match_rank", F("similarity").desc(nulls_last=True), *tiebreak)
