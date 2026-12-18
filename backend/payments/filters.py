
"""
Filtres de l'API des paiements.

`payment_date_after` / `payment_date_before` : plage de dates ;
`program` : UUID de la filière (via l'inscription).
"""

import django_filters

from .models import Payment


class PaymentFilter(django_filters.FilterSet):
    """Filtres du tableau des paiements (dashboard comptable)."""

    payment_date_after = django_filters.DateFilter(
        field_name='payment_date',
        lookup_expr='gte',
    )
    payment_date_before = django_filters.DateFilter(
        field_name='payment_date',
        lookup_expr='lte',
    )
    program = django_filters.UUIDFilter(
        field_name='enrollment__program_level__program',
    )

    class Meta:
        model = Payment
        fields = [
            'status',
            'method',
            'enrollment',
            'student_fee',
            'payment_date',
        ]
