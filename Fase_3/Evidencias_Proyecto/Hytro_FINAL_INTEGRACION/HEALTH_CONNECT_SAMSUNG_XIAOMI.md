# Demo Health Connect — Samsung + Xiaomi

## Qué hace esta versión
- Samsung Health / Galaxy Watch: Hytro solicita acceso a Health Connect y lee frecuencia cardíaca + pasos.
- Mi Fitness / Xiaomi: mismo flujo mediante Health Connect.
- En Ajustes > Apps de fitness, cada proveedor muestra FC, pasos y `sourceName`/fuente devuelta por Health Connect.

## Requisitos teléfono
- Android 14+: Health Connect viene integrado.
- Android 8–13: instalar Health Connect desde Google Play si el sistema lo solicita.

## Samsung
1. Sincroniza el Galaxy Watch con Samsung Health.
2. Samsung Health > Ajustes > Health Connect > permisos.
3. Permite a Samsung Health compartir al menos pasos y frecuencia cardíaca.
4. En Hytro > Ajustes > Apps de fitness > Samsung Health, toca Conectar.
5. Acepta lectura de pasos y frecuencia cardíaca.
6. Si no aparecen datos, abre Samsung Health y fuerza una sincronización.

## Xiaomi
1. Sincroniza el reloj/pulsera con Mi Fitness.
2. Mi Fitness > Health Connect y habilita compartir datos.
3. En Hytro > Ajustes > Apps de fitness > Mi Fitness / Xiaomi, toca Conectar.
4. Acepta lectura de pasos y frecuencia cardíaca.
5. Si no aparecen datos, abre Mi Fitness, sincroniza el wearable y vuelve a Hytro > Actualizar.

## Compilar
```powershell
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

Si `android/` ya existe, omite `npx cap add android`.

## Nota de demo
Health Connect es el puente común. Hytro no se conecta por Bluetooth directamente al reloj; lee datos que Samsung Health o Mi Fitness publican en Health Connect.
