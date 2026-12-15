from activity_log.views import ScanReportActivityLogView
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)
from files.views import FileDownloadView
from jobs.views import JobView
from notifications.views import (
    NotificationListView,
    NotificationMarkAllReadView,
    NotificationMarkReadView,
    NotificationUnreadCountView,
)

from api import views

urlpatterns = [
    path("v2/datasets/", include("datasets.urls")),
    path("v2/registry/", include("registry.urls")),
    path("projects/", include("projects.urls")),
    path(
        "v2/scanreports/", views.ScanReportIndexV2.as_view(), name="scan-report-index"
    ),
    path(
        "v2/scanreports/concepts/",
        views.ScanReportConceptListV2.as_view(),
        name="scan-report-concepts",
    ),
    path(
        "v2/scanreports/concepts/<int:pk>/",
        views.ScanReportConceptDetailV2.as_view(),
        name="scan-report-concepts",
    ),
    path(
        "v2/scanreports/<int:pk>/",
        views.ScanReportDetailV2.as_view(),
        name="scan-report-detail",
    ),
    path(
        "v2/scanreports/<int:pk>/jobs/",
        JobView.as_view(),
        name="scan-report-jobs",
    ),
    path(
        "v2/scanreports/<int:pk>/logs/",
        ScanReportActivityLogView.as_view(),
        name="scan-report-logs",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/",
        views.ScanReportTableIndexV2.as_view(),
        name="scan-report-tables",
    ),
    path(
        r"v2/scanreports/<int:pk>/download/",
        views.DownloadScanReportViewSet.as_view({"get": "list"}),
    ),
    path(
        r"v2/scanreports/<int:pk>/analyse/",
        views.AnalyseRulesV2.as_view(),
        name="scan-reports-analyse",
    ),
    path(
        "v2/scanreports/<int:pk>/permissions/",
        views.ScanReportPermissionView.as_view(),
        name="scan-report-permissions",
    ),
    path(
        "scanreports/<int:pk>/mapping_rules/",
        views.MappingRulesList.as_view(),
        name="scan-report-rules-download-svg",
    ),
    path(
        "v2/scanreports/<int:pk>/rules/",
        views.RulesListV2.as_view(),
        name="scan-report-rules-list",
    ),
    path(
        "v2/scanreports/<int:pk>/rules/summary/",
        views.SummaryRulesListV2.as_view(),
        name="scan-report-rules-list-summary",
    ),
    path(
        "v2/scanreports/<int:scanreport_pk>/rules/downloads/",
        FileDownloadView.as_view(),
        name="scan-reports-downloads",
    ),
    path(
        "v2/scanreports/<int:scanreport_pk>/rules/downloads/<int:pk>/",
        FileDownloadView.as_view(),
        name="scan-report-downloads-get",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/",
        views.ScanReportTableDetailV2.as_view(),
        name="scan-report-table-detail",
    ),
    path(
        "v2/scanreports/<int:pk>/note-tables/",
        views.ScanReportNoteTablesV2.as_view(),
        name="scan-report-note-tables",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/field-mappings/",
        views.ScanReportTableFieldMappingsV2.as_view(),
        name="scan-report-table-field-mappings",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/nlp-settings/",
        views.ScanReportTableNlpSettingsV2.as_view(),
        name="scan-report-table-nlp-settings",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/fields/",
        views.ScanReportFieldIndexV2.as_view(),
        name="scan-report-fields",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/fields/<int:field_pk>/",
        views.ScanReportFieldDetailV2.as_view(),
        name="scan-report-fields-detail",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/fields/<int:field_pk>/uses/",
        views.ScanReportColumnUsesV2.as_view(),
        name="scan-report-column-uses",
    ),
    path(
        "v2/scanreports/<int:pk>/tables/<int:table_pk>/fields/<int:field_pk>/values/",
        views.ScanReportValueListV2.as_view(),
        name="scan-report-values",
    ),
    path(
        "v3/scanreports/<int:pk>/tables/<int:table_pk>/fields/<int:field_pk>/values/",
        views.ScanReportValueListV3.as_view(),
        name="scan-report-values",
    ),
    path(
        "v3/scanreports/<int:pk>/tables/<int:table_pk>/fields/<int:field_pk>/values/<int:value_pk>/concepts/<int:concept_pk>/",
        views.ScanReportConceptDetailV3.as_view(),
        name="scan-report-concepts-detail",
    ),
    path(
        "v3/scanreports/<int:pk>/tables/<int:table_pk>/fields/",
        views.ScanReportFieldIndexV3.as_view(),
        name="scan-report-fields-v3",
    ),
    path(
        "v2/notifications/",
        NotificationListView.as_view(),
        name="notification-list",
    ),
    path(
        "v2/notifications/unread-count/",
        NotificationUnreadCountView.as_view(),
        name="notification-unread-count",
    ),
    path(
        "v2/notifications/read-all/",
        NotificationMarkAllReadView.as_view(),
        name="notification-mark-all-read",
    ),
    path(
        "v2/notifications/<int:pk>/read/",
        NotificationMarkReadView.as_view(),
        name="notification-mark-read",
    ),
    path(r"user/me/", views.UserDetailView.as_view(), name="currentuser"),
    path(r"v2/users/", views.UserViewSet.as_view(), name="users-list"),
    path(r"v2/usersfilter/", views.UserFilterViewSet.as_view(), name="usersfilter"),
    path(
        r"v2/users/<int:pk>/",
        views.UserProfileDetailView.as_view(),
        name="user-profile-detail",
    ),
    path(
        r"v2/users/<int:pk>/shared-projects/",
        views.UserSharedProjectsView.as_view(),
        name="user-shared-projects",
    ),
    path(r"v2/datapartners/", views.DataPartnerViewSet.as_view(), name="datapartners"),
    path(
        r"v2/omop/conceptsfilter/",
        views.ConceptFilterViewSetV2.as_view(),
        name="v2conceptsfilter",
    ),
    path(
        r"v2/omop/vocabularies/",
        views.VocabularyListView.as_view(),
        name="vocabularies-list",
    ),
    path("v2/schema/", SpectacularAPIView.as_view(), name="schema"),
    path(
        "v2/schema/swagger-ui/",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="schema-swagger-ui",
    ),
    path(
        "v2/schema/redoc/",
        SpectacularRedocView.as_view(url_name="schema"),
        name="schema-redoc",
    ),
]
