# Migration manuelle : refonte du module paiements.
#
# ÉchéancierPro ne réalise aucun encaissement : le modèle Payment devient
# un REGISTRE des paiements déjà effectués auprès de l'établissement.
# Cette migration :
#   - supprime les modèles Commission / Reçu officiel / Événement FedaPay ;
#   - convertit les anciens statuts PENDING/CONFIRMED/FAILED en
#     REGISTERED/VALIDATED/CANCELLED ;
#   - renomme principal_amount -> amount et confirmed_at -> cancelled_at ;
#   - ajoute la référence du reçu officiel, la date de règlement,
#     le frais ciblé et la traçabilité de validation/annulation.
#
# Les paiements legacy sans frais cible sont supprimés (impossibles à
# rattacher de façon fiable au nouveau modèle).

import uuid
from datetime import timezone as dt_timezone

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def _convert_status(apps, schema_editor):
    Payment = apps.get_model('payments', 'Payment')

    mapping = {
        'PENDING': 'REGISTERED',
        'CONFIRMED': 'VALIDATED',
        'FAILED': 'CANCELLED',
    }

    for old, new in mapping.items():
        Payment.objects.filter(status=old).update(status=new)

    # Anciens paiements sans mode valide : mode constaté par défaut.
    Payment.objects.filter(
        method__in=['ONLINE', '', None],
    ).update(method='OTHER')

    # Renseignements obligatoires du nouveau modèle.
    for payment in Payment.objects.all():
        updates = {}

        if not payment.payment_date:
            source = payment.created_at or dt_timezone.now()
            updates['payment_date'] = source.date()

        if not payment.official_receipt_reference:
            updates['official_receipt_reference'] = (
                f"LEGACY-{payment.reference}"
            )

        if not payment.source:
            updates['source'] = 'MANUAL'

        if updates:
            Payment.objects.filter(pk=payment.pk).update(**updates)


def _drop_orphan_payments(apps, schema_editor):
    Payment = apps.get_model('payments', 'Payment')

    orphans = Payment.objects.filter(student_fee__isnull=True)

    for payment in orphans:
        payment.allocations.all().delete()

    orphans.delete()


class Migration(migrations.Migration):

    dependencies = [
        ('payments', '0002_remove_payment_payment_method_provider_valid_and_more'),
        ('finance', '0001_initial'),
        ('schedules', '0001_initial'),
        ('enrollments', '0001_initial'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        # ----------------------------------------------------------
        # 1. Contraintes et index de l'ancien modèle
        # ----------------------------------------------------------
        migrations.RemoveConstraint(
            model_name='payment',
            name='payment_principal_positive',
        ),
        migrations.RemoveConstraint(
            model_name='payment',
            name='payment_rate_nonnegative',
        ),
        migrations.RemoveConstraint(
            model_name='payment',
            name='payment_total_positive',
        ),
        migrations.RemoveConstraint(
            model_name='payment',
            name='payment_total_consistent',
        ),
        migrations.RemoveConstraint(
            model_name='payment',
            name='payment_method_provider_valid',
        ),
        migrations.RemoveIndex(
            model_name='payment',
            name='payment_created_idx',
        ),

        # ----------------------------------------------------------
        # 2. Renommages conservant les données existantes
        # ----------------------------------------------------------
        migrations.RenameField(
            model_name='payment',
            old_name='principal_amount',
            new_name='amount',
        ),
        migrations.RenameField(
            model_name='payment',
            old_name='confirmed_at',
            new_name='cancelled_at',
        ),

        # ----------------------------------------------------------
        # 3. Suppression des champs encaissement / commission
        # ----------------------------------------------------------
        migrations.RemoveField(
            model_name='payment',
            name='commission_rate',
        ),
        migrations.RemoveField(
            model_name='payment',
            name='commission_amount',
        ),
        migrations.RemoveField(
            model_name='payment',
            name='total_amount',
        ),
        migrations.RemoveField(
            model_name='payment',
            name='provider',
        ),
        migrations.RemoveField(
            model_name='payment',
            name='provider_transaction_id',
        ),
        migrations.RemoveField(
            model_name='payment',
            name='confirmation_source',
        ),
        migrations.RemoveField(
            model_name='payment',
            name='confirmed_by',
        ),

        # ----------------------------------------------------------
        # 4. Nouveaux champs
        # ----------------------------------------------------------
        migrations.AddField(
            model_name='payment',
            name='student_fee',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name='payments',
                to='finance.studentfee',
            ),
        ),
        migrations.AddField(
            model_name='payment',
            name='schedule_installment',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name='payments',
                to='schedules.scheduleinstallment',
            ),
        ),
        migrations.AddField(
            model_name='payment',
            name='payment_date',
            field=models.DateField(null=True, blank=True),
        ),
        migrations.AddField(
            model_name='payment',
            name='official_receipt_reference',
            field=models.CharField(blank=True, default='', max_length=40),
        ),
        migrations.AddField(
            model_name='payment',
            name='source',
            field=models.CharField(
                choices=[
                    ('MANUAL', 'Saisie comptable'),
                    ('IMPORT', 'Import de fichier'),
                    ('API', 'Synchronisation externe'),
                ],
                default='MANUAL',
                max_length=10,
            ),
        ),
        migrations.AddField(
            model_name='payment',
            name='validated_by',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name='validated_payments',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='payment',
            name='validated_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='payment',
            name='cancelled_by',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name='cancelled_payments',
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name='payment',
            name='cancellation_reason',
            field=models.TextField(blank=True),
        ),

        # ----------------------------------------------------------
        # 5. Conversion des données
        # ----------------------------------------------------------
        migrations.RunPython(
            _convert_status,
            migrations.RunPython.noop,
        ),
        migrations.RunPython(
            _drop_orphan_payments,
            migrations.RunPython.noop,
        ),

        # ----------------------------------------------------------
        # 6. Champs désormais obligatoires
        # ----------------------------------------------------------
        migrations.AlterField(
            model_name='payment',
            name='payment_date',
            field=models.DateField(),
        ),
        migrations.AlterField(
            model_name='payment',
            name='official_receipt_reference',
            field=models.CharField(max_length=40),
        ),
        migrations.AlterField(
            model_name='payment',
            name='student_fee',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.PROTECT,
                related_name='payments',
                to='finance.studentfee',
            ),
        ),
        migrations.AlterField(
            model_name='payment',
            name='method',
            field=models.CharField(
                choices=[
                    ('CASH', 'Espèces'),
                    ('BANK_TRANSFER', 'Virement bancaire'),
                    ('MOBILE_MONEY', 'Mobile Money'),
                    ('CHEQUE', 'Chèque'),
                    ('OTHER', 'Autre mode constaté'),
                ],
                max_length=20,
            ),
        ),
        migrations.AlterField(
            model_name='payment',
            name='status',
            field=models.CharField(
                choices=[
                    ('REGISTERED', 'Enregistré'),
                    ('VALIDATED', 'Validé'),
                    ('CANCELLED', 'Annulé'),
                ],
                db_index=True,
                default='REGISTERED',
                max_length=12,
            ),
        ),
        migrations.AlterModelOptions(
            name='payment',
            options={
                'ordering': ['-payment_date', '-created_at'],
                'verbose_name': 'Paiement enregistré',
                'verbose_name_plural': 'Paiements enregistrés',
            },
        ),

        # ----------------------------------------------------------
        # 7. Contraintes et index du nouveau modèle
        # ----------------------------------------------------------
        migrations.AddConstraint(
            model_name='payment',
            constraint=models.CheckConstraint(
                condition=models.Q(('amount__gt', 0)),
                name='payment_amount_positive',
            ),
        ),
        migrations.AddConstraint(
            model_name='payment',
            constraint=models.UniqueConstraint(
                condition=models.Q(
                    ('status', 'CANCELLED'),
                    _negated=True,
                ),
                fields=('enrollment', 'official_receipt_reference'),
                name='unique_official_receipt_per_enrollment',
            ),
        ),
        migrations.AddConstraint(
            model_name='payment',
            constraint=models.UniqueConstraint(
                condition=models.Q(
                    ('status', 'CANCELLED'),
                    _negated=True,
                ),
                fields=('student_fee', 'official_receipt_reference'),
                name='unique_official_receipt_per_fee',
            ),
        ),
        migrations.AddIndex(
            model_name='payment',
            index=models.Index(
                fields=['student_fee', 'status'],
                name='payment_fee_status_idx',
            ),
        ),
        migrations.AddIndex(
            model_name='payment',
            index=models.Index(
                fields=['payment_date'],
                name='payment_date_idx',
            ),
        ),
        migrations.AddIndex(
            model_name='payment',
            index=models.Index(
                fields=['official_receipt_reference'],
                name='payment_receipt_ref_idx',
            ),
        ),

        # ----------------------------------------------------------
        # 8. Répartitions : le frais est toujours obligatoire
        # ----------------------------------------------------------
        migrations.RemoveConstraint(
            model_name='paymentallocation',
            name='allocation_exactly_one_target',
        ),
        migrations.RemoveConstraint(
            model_name='paymentallocation',
            name='unique_payment_fee',
        ),
        migrations.RemoveConstraint(
            model_name='paymentallocation',
            name='unique_payment_installment',
        ),
        migrations.AlterField(
            model_name='paymentallocation',
            name='student_fee',
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.PROTECT,
                related_name='payment_allocations',
                to='finance.studentfee',
            ),
        ),
        migrations.AddConstraint(
            model_name='paymentallocation',
            constraint=models.UniqueConstraint(
                fields=('payment', 'student_fee'),
                name='unique_payment_fee',
            ),
        ),
        migrations.AddIndex(
            model_name='paymentallocation',
            index=models.Index(
                fields=['student_fee'],
                name='allocation_fee_idx',
            ),
        ),

        # ----------------------------------------------------------
        # 9. Suppression des modèles encaissement / commission / reçu
        # ----------------------------------------------------------
        migrations.RemoveConstraint(
            model_name='paymentgatewayevent',
            name='unique_gateway_event',
        ),
        migrations.RemoveIndex(
            model_name='paymentgatewayevent',
            name='gateway_provider_status_idx',
        ),
        migrations.RemoveIndex(
            model_name='paymentgatewayevent',
            name='gateway_transaction_idx',
        ),
        migrations.RemoveIndex(
            model_name='platformcommission',
            name='commission_status_date_idx',
        ),
        migrations.RemoveConstraint(
            model_name='platformcommission',
            name='commission_base_positive',
        ),
        migrations.RemoveConstraint(
            model_name='platformcommission',
            name='commission_rate_nonnegative',
        ),
        migrations.DeleteModel(name='PaymentReceipt'),
        migrations.DeleteModel(name='PlatformCommission'),
        migrations.DeleteModel(name='PaymentGatewayEvent'),

        # ----------------------------------------------------------
        # 10. Historique des corrections
        # ----------------------------------------------------------
        migrations.CreateModel(
            name='PaymentCorrection',
            fields=[
                (
                    'id',
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ('changes', models.JSONField(default=dict)),
                ('reason', models.TextField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                (
                    'corrected_by',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name='payment_corrections',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    'payment',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name='corrections',
                        to='payments.payment',
                    ),
                ),
            ],
            options={
                'verbose_name': 'Correction de paiement',
                'verbose_name_plural': 'Corrections de paiements',
                'ordering': ['-created_at'],
            },
        ),
    ]
