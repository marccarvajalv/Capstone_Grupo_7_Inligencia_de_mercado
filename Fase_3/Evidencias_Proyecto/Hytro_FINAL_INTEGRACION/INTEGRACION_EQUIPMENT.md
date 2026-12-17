# Integración 1 — Mi Kit / Equipment

Base: Hytro_HealthConnect_Cuff_Final_Source
Fuente integrada: proyecto hytro-precision del compañero

## Conservado de la base
- @capgo/capacitor-health
- src/lib/healthConnect.ts
- src/lib/blueBandDetector.ts
- src/lib/poseLandmarker.ts
- flujo Health Connect en SettingsPage
- Cuff Check / banda
- onboarding y lógica médica de la base

## Integrado
- src/components/MyKitPanel.tsx
- catálogo único EQUIPMENT_CATALOG / GARMENT_CATALOG
- bodyweight siempre disponible
- normalización del equipamiento
- filtro de Entrenar por equipamiento
- filtro de Entrenar por restricciones de la Meta
- GET/PUT /equipment con read/write:equipment
- validación INVALID_EQUIPMENT
- scripts/equipment.test.mjs
- verify:api con equipment-validation
- traducción kitEmpty ES/EN/FR

## No integrado deliberadamente en esta etapa
Los cambios del proyecto del compañero relacionados con GoalEditor / goalRules se dejaron fuera para no mezclar otra funcionalidad en el mismo merge. Se pueden integrar como siguiente bloque de forma controlada.
