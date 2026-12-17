import { EQUIPMENT_CATALOG, GARMENT_CATALOG } from '../data/exercises'
import { useI18n } from '../i18n'
import type { EquipmentLevel, GarmentId } from '../types'
import { ToggleChip } from './ui'

export function MyKitPanel({
  garments,
  equipment,
  onChange,
}: {
  garments: GarmentId[]
  equipment: EquipmentLevel[]
  onChange: (garments: GarmentId[], equipment: EquipmentLevel[]) => void
}) {
  const { t } = useI18n()
  const garmentLabels: Record<GarmentId, string> = {
    hytro_upper: t('settings.garmentUpper'),
    hytro_lower: t('settings.garmentLower'),
    pneumatic: t('settings.garmentPneumatic'),
    manual_band: t('settings.garmentBand'),
  }
  const equipmentLabels: Record<EquipmentLevel, string> = {
    bodyweight: t('settings.equipBodyweight'),
    bands_only: t('settings.equipBands'),
    home_gym: t('settings.equipHome'),
    full_gym: t('settings.equipFull'),
  }
  const onlyBodyweight = equipment.every((id) => id === 'bodyweight')

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-sm text-ghost">{t('onboarding.stepKit')}</p>
        <div className="grid grid-cols-2 gap-2">
          {GARMENT_CATALOG.map((id) => (
            <ToggleChip
              key={id}
              selected={garments.includes(id)}
              onClick={() =>
                onChange(
                  garments.includes(id) ? garments.filter((x) => x !== id) : [...garments, id],
                  equipment,
                )
              }
            >
              {garmentLabels[id]}
            </ToggleChip>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm text-ghost">{t('settings.sectionKit')}</p>
        <div className="grid grid-cols-2 gap-2">
          {EQUIPMENT_CATALOG.map((id) => (
            <ToggleChip
              key={id}
              selected={id === 'bodyweight' || equipment.includes(id)}
              onClick={() => {
                // bodyweight siempre está seleccionado y no se puede desmarcar
                if (id === 'bodyweight') return
                const next = equipment.includes(id)
                  ? equipment.filter((x) => x !== id)
                  : [...equipment, id]
                onChange(garments, next.includes('bodyweight') ? next : ['bodyweight', ...next])
              }}
            >
              {equipmentLabels[id]}
            </ToggleChip>
          ))}
        </div>
      </div>
      {onlyBodyweight && <p className="text-sm text-ghost">{t('settings.kitEmpty')}</p>}
    </div>
  )
}
