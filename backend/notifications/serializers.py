
from rest_framework import serializers

from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    age_seconds = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = [
            'id',
            'kind',
            'title',
            'message',
            'link',
            'entity',
            'entity_id',
            'is_read',
            'read_at',
            'created_at',
            'age_seconds',
        ]
        read_only_fields = fields

    def get_age_seconds(self, obj) -> int:
        delta = timezone_now() - obj.created_at
        return int(delta.total_seconds())


def timezone_now():
    from django.utils import timezone

    return timezone.now()
