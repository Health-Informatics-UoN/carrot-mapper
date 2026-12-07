from django.urls import path

from registry import views

urlpatterns = [
    # Read: discovery, search, filter
    path("licenses/", views.LicenseListView.as_view(), name="registry-license-list"),
    path(
        "mapping-sets/",
        views.MappingSetListView.as_view(),
        name="registry-mapping-set-list",
    ),
    # A mapping set (series) and its versions. The series id is the uuid of a
    # Carrot set_uri, so {CARROT_MAPPING_SET_NAMESPACE}{uuid} resolves here.
    path(
        "mapping-sets/<uuid:series_pk>/",
        views.MappingSetSeriesDetailView.as_view(),
        name="registry-mapping-set-series-detail",
    ),
    path(
        "mapping-sets/<uuid:series_pk>/versions/<uuid:pk>/",
        views.MappingSetDetailView.as_view(),
        name="registry-mapping-set-detail",
    ),
    path(
        "mapping-sets/<uuid:series_pk>/versions/<uuid:pk>/download/",
        views.MappingSetDownloadView.as_view(),
        name="registry-mapping-set-download",
    ),
    path(
        "mapping-sets/<uuid:series_pk>/versions/<uuid:pk>/mappings/",
        views.MappingSetMappingsView.as_view(),
        name="registry-mapping-set-mappings",
    ),
    path("mappings/", views.MappingListView.as_view(), name="registry-mapping-list"),
    path(
        "mappings/<int:pk>/",
        views.MappingDetailView.as_view(),
        name="registry-mapping-detail",
    ),
    path("terms/", views.TermListView.as_view(), name="registry-term-list"),
    path(
        "terms/<int:pk>/", views.TermDetailView.as_view(), name="registry-term-detail"
    ),
    path(
        "terms/<int:pk>/mappings/",
        views.TermMappingsView.as_view(),
        name="registry-term-mappings",
    ),
    path(
        "predicates/",
        views.PredicateListView.as_view(),
        name="registry-predicate-list",
    ),
    path(
        "justifications/",
        views.MappingJustificationListView.as_view(),
        name="registry-justification-list",
    ),
    # Write
    path("imports/", views.ImportJobListView.as_view(), name="registry-import-list"),
    path(
        "imports/validate/",
        views.ImportValidateView.as_view(),
        name="registry-import-validate",
    ),
    path(
        "imports/<uuid:pk>/",
        views.ImportJobDetailView.as_view(),
        name="registry-import-detail",
    ),
    path(
        "mapping-sets/<uuid:series_pk>/versions/<uuid:pk>/publish/",
        views.MappingSetPublishView.as_view(),
        name="registry-mapping-set-publish",
    ),
    path(
        "mapping-sets/<uuid:series_pk>/versions/<uuid:pk>/withdraw/",
        views.MappingSetWithdrawView.as_view(),
        name="registry-mapping-set-withdraw",
    ),
    path(
        "scanreports/<int:pk>/registry-publish/",
        views.ScanReportRegistryPublishView.as_view(),
        name="registry-scan-report-publish",
    ),
]
