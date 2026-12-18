
from rest_framework import serializers

from .models import AcademicYear, Level, Program, ProgramLevel


class AcademicYearSerializer(serializers.ModelSerializer):
    class Meta:
        model = AcademicYear
        fields = [
            'id',
            'name',
            'start_date',
            'end_date',
            'is_current',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate(self, attrs):
        start = attrs.get(
            'start_date',
            self.instance.start_date if self.instance else None,
        )
        end = attrs.get(
            'end_date',
            self.instance.end_date if self.instance else None,
        )

        if start and end and end <= start:
            raise serializers.ValidationError({
                'end_date': "La fin doit être postérieure au début.",
            })

        is_current = attrs.get(
            'is_current',
            self.instance.is_current if self.instance else False,
        )

        if is_current:
            qs = AcademicYear.objects.filter(is_current=True)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({
                    'is_current': (
                        "Une année académique est déjà déclarée active."
                    ),
                })

        return attrs


class ProgramSerializer(serializers.ModelSerializer):
    levels = serializers.SerializerMethodField()

    class Meta:
        model = Program
        fields = [
            'id',
            'code',
            'name',
            'description',
            'is_active',
            'levels',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_levels(self, obj) -> list:
        return [
            {
                'id': str(item.id),
                'code': item.level.code,
                'name': item.level.name,
                'rank': item.level.rank,
                'is_active': item.is_active,
            }
            for item in obj.program_levels.select_related('level')
        ]


class LevelSerializer(serializers.ModelSerializer):
    class Meta:
        model = Level
        fields = [
            'id',
            'code',
            'name',
            'rank',
            'description',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class ProgramLevelSerializer(serializers.ModelSerializer):
    program_name = serializers.CharField(source='program.name', read_only=True)
    level_name = serializers.CharField(source='level.name', read_only=True)

    class Meta:
        model = ProgramLevel
        fields = [
            'id',
            'program',
            'program_name',
            'level',
            'level_name',
            'is_active',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']
