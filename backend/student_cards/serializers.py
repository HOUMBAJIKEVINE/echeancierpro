
"""Sérialiseurs de réponse de la carte numérique étudiante."""

from rest_framework import serializers


class CardStudentSerializer(serializers.Serializer):
    matricule = serializers.CharField()
    full_name = serializers.CharField()
    photo_url = serializers.CharField(allow_null=True)
    gender = serializers.CharField()
    date_of_birth = serializers.DateField()


class CardAcademicSerializer(serializers.Serializer):
    program = serializers.CharField()
    program_code = serializers.CharField()
    level = serializers.CharField()
    level_code = serializers.CharField()
    academic_year = serializers.CharField()
    enrollment_reference = serializers.CharField()
    enrollment_date = serializers.DateField()


class CardFinancialsSerializer(serializers.Serializer):
    total_due = serializers.IntegerField()
    total_paid = serializers.IntegerField()
    remaining = serializers.IntegerField()
    payment_percent = serializers.FloatField()
    payment_status = serializers.CharField()


class CardValiditySerializer(serializers.Serializer):
    issued_at = serializers.DateTimeField()
    valid_until = serializers.DateField()


class CardQrSerializer(serializers.Serializer):
    image = serializers.CharField()
    verify_url = serializers.CharField()
    token = serializers.CharField()


class StudentCardSerializer(serializers.Serializer):
    """Contenu complet de la carte numérique."""

    card_number = serializers.CharField()
    student = CardStudentSerializer()
    academic = CardAcademicSerializer()
    financials = CardFinancialsSerializer()
    validity = CardValiditySerializer()
    qr = CardQrSerializer()


class VerifyStudentSerializer(serializers.Serializer):
    matricule = serializers.CharField()
    full_name = serializers.CharField()
    gender = serializers.CharField()


class VerifyAcademicSerializer(serializers.Serializer):
    program = serializers.CharField()
    level = serializers.CharField()
    academic_year = serializers.CharField()


class CardVerifySerializer(serializers.Serializer):
    """
    Réponse de la vérification serveur du QR.

    Jamais de montants exacts : uniquement un statut indicatif.
    """

    valid = serializers.BooleanField()
    card_number = serializers.CharField()
    student = VerifyStudentSerializer()
    academic = VerifyAcademicSerializer()
    payment_status = serializers.CharField()
    payment_percent = serializers.FloatField()
    valid_until = serializers.DateField()
    checked_at = serializers.DateTimeField()
    disclaimer = serializers.CharField()
