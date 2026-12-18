
"""
Sérialiseurs de réponse des rapports financiers.

Les rapports sont calculés côté serveur et renvoyés déjà agrégés :
ces sérialiseurs servent uniquement à documenter la forme des
réponses dans le schéma OpenAPI.
"""

from rest_framework import serializers


class OverviewReportSerializer(serializers.Serializer):
    """Indicateurs clés du tableau de bord."""

    students_active = serializers.IntegerField()
    enrollments_validated = serializers.IntegerField()
    total_due = serializers.IntegerField()
    total_paid = serializers.IntegerField()
    total_remaining = serializers.IntegerField()
    payment_percent = serializers.FloatField()
    payments_registered_pending = serializers.IntegerField()
    schedules_pending = serializers.IntegerField()
    installments_overdue = serializers.IntegerField()
    generated_at = serializers.DateTimeField()


class CollectionMonthSerializer(serializers.Serializer):
    month = serializers.IntegerField()
    label = serializers.CharField()
    amount = serializers.IntegerField()
    count = serializers.IntegerField()


class CollectionMethodSerializer(serializers.Serializer):
    amount = serializers.IntegerField()
    count = serializers.IntegerField()
    label = serializers.CharField()


class CollectionsReportSerializer(serializers.Serializer):
    """Encaissements validés par mois et par mode de règlement."""

    year = serializers.IntegerField()
    months = CollectionMonthSerializer(many=True)
    by_method = serializers.DictField(child=CollectionMethodSerializer())
    total = serializers.IntegerField()


class BreakdownItemSerializer(serializers.Serializer):
    label = serializers.CharField()
    due = serializers.IntegerField()
    paid = serializers.IntegerField()
    remaining = serializers.IntegerField()
    count = serializers.IntegerField()
    students = serializers.IntegerField()
    percent = serializers.FloatField()


class BreakdownReportSerializer(serializers.Serializer):
    """Dus / payés / restants par dimension choisie."""

    dimension = serializers.CharField()
    results = BreakdownItemSerializer(many=True)


class OutstandingItemSerializer(serializers.Serializer):
    enrollment_id = serializers.CharField()
    reference = serializers.CharField()
    matricule = serializers.CharField()
    student_name = serializers.CharField()
    academic_year = serializers.CharField()
    due = serializers.IntegerField()
    paid = serializers.IntegerField()
    remaining = serializers.IntegerField()


class OutstandingReportSerializer(serializers.Serializer):
    """Inscriptions présentant le plus fort solde restant."""

    count = serializers.IntegerField()
    results = OutstandingItemSerializer(many=True)
