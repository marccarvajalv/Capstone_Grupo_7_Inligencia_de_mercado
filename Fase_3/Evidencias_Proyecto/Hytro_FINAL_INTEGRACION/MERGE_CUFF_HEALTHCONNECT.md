# Hytro Precision — Health Connect + Cuff Check IA

Esta versión consolida la rama de smartwatch/Health Connect con el Cuff Check desarrollado y probado en Android.

## Cuff Check integrado
- Cámara real mediante `getUserMedia`.
- MediaPipe Pose Landmarker Full.
- Brazos: hombro → codo → muñeca y validación de postura 70–110°.
- Piernas: cadera → rodilla → tobillo, sin exigir 90°.
- Zona articular de exclusión + zona proximal de referencia normalizada por longitud anatómica.
- Detector cromático del cuff azul limitado al ROI anatómico.
- Estados: banda correcta, demasiado distal, sobre articulación, no concluyente.
- UI compacta: botón **Validar postura y analizar Cuff**, tarjeta de postura y resultado.
- Fallback manual solo si la detección automática no concluye.
- CRT solo después de una verificación de zona válida.
- Acceso a entrenamiento bloqueado si el Cuff Check no quedó en zona segura o el CRT es de peligro.
- Historial de Cuff Check con método, pose, posición de banda, CRT, fecha y extremidad.
- Detector de reloj eliminado exclusivamente del Cuff Check; los flujos de Ejercicios/Sensores no se modifican.

## Smartwatch / Health Connect
Se conserva la integración Samsung Health / Galaxy y Mi Fitness / Xiaomi mediante Health Connect incluida en esta rama.

## Compilar
```powershell
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

Si `android/` ya existe, omite `npx cap add android`.

### Permiso de cámara
Después de crear Android, confirma en `android/app/src/main/AndroidManifest.xml`, fuera de `<application>`:

```xml
<uses-permission android:name="android.permission.CAMERA" />
```

Luego:
```powershell
npx cap sync android
```

## Nota
Los porcentajes de zona proximal incluidos en el código son parámetros técnicos configurables del MVP y no deben presentarse como límites clínicos validados.
