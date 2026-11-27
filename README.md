# Centinela — avisos de hurto para tiendas pequeñas (MVP)

Una cajita en el local mira las cámaras que ya tiene la tienda, detecta **comportamientos** sospechosos y manda al dueño un vídeo corto por Telegram. Él decide en el panel si fue un robo o una falsa alarma.

```
Cámaras IP (RTSP) ──► CAJITA (edge/)                          ──► Telegram del dueño
                      pose + seguimiento → reglas → clip
                      caras difuminadas → revisión IA (opcional)
                                │
                                ▼
                      VERCEL (panel/): web pública en /, panel en /admin, funciones /api
                                │
                                ▼
                      NEON (Fráncfort): Postgres + usuarios (Managed Better Auth) + clips (Object Storage)
```

| Carpeta | Qué es | Dónde corre |
|---|---|---|
| `edge/` | Agente Python (YOLO pose + ByteTrack + reglas) | Mini PC / Raspberry Pi 5 / Jetson en el local |
| `panel/` | React/Vite: web para clientes (`/`), panel (`/admin`) y funciones `/api` (reciben avisos y latidos, admin, firma de clips, formulario, borrado a 30 días) | Vercel |
| `neon/` | Esquema SQL con RLS (ejecutar en orden) | Neon |

## Qué detecta

| Aviso | Regla |
|---|---|
| **Posible ocultación** | La mano está en la estantería ≥0,25 s con el brazo estirado y después va a bolsillo/cintura/interior de la chaqueta con el **codo doblado** ≥0,8 s. Un brazo que simplemente cuelga no cuenta. |
| **Salida sin pasar por caja** | Ha estado en estanterías ≥4 s y entra en la zona de salida sin haber pisado la zona de caja (las dos zonas tienen que estar en la misma cámara). |
| **Merodeo** | Más de 90 s en una zona marcada como sensible (licores, perfumes…). |

No se identifica a nadie: no hay reconocimiento facial, solo puntos del esqueleto y un número temporal por persona que desaparece al salir de cámara. Las caras se difuminan antes de guardar o enviar nada.

**Revisión con IA (recomendada):** antes de avisar, Claude mira 6 fotogramas del clip (con caras difuminadas). Si está razonablemente seguro de que no es sospechoso, el aviso no llega a Telegram y queda en el panel como "Descartada por la IA". En la prueba con un vídeo real de un pasillo, las reglas solas dieron 1 falsa alarma en 65 s con mucha gente cogiendo productos; ese es justo el caso que filtra la IA.

## Puesta en marcha (≈1 h la primera vez)

### 1. Neon (desde Vercel)
1. Vercel → proyecto → **Storage** → *Create Database* → **Neon**, región **Frankfurt (eu-central-1)**, conectado al proyecto. Esto añade `DATABASE_URL`.
2. En la rama principal de Neon: activa **Auth** (Managed Better Auth) y el **Data API** (con Managed Better Auth), y crea un bucket privado `clips` en **Storage**.
3. Ejecuta `neon/001_init.sql` y `neon/002_leads.sql` en el SQL Editor.
4. Crea una credencial de Storage (`storage:read` + `storage:write`).

### 2. Variables en Vercel
Las de `panel/.env.example`: `VITE_NEON_URL`, `NEON_AUTH_URL`, `CLIPS_S3_*`, `CLIPS_BUCKET`, `CRON_SECRET`. Vuelve a desplegar y comprueba `https://…/api/health` (`auth` y `storage` deben salir `true`). Sin `VITE_NEON_URL`, o abriendo `/admin?demo`, el panel arranca en **modo demostración** con datos sintéticos.

### 3. Tu usuario de administrador
Entra en `/admin` con tu email (te llega un código de 6 cifras) y luego, en el SQL Editor de Neon:
```sql
insert into app_admins (user_id) select id from neon_auth."user" where lower(email) = 'tu@email.com';
```

### 4. Alta de un cliente
Panel → **Locales** → *Crear local* → *Invitar dueño* (dile que entre en `/admin` con ese email; al validar el código verá solo su local) → *+ Cajita* (copia el código, solo se muestra una vez).

### 5. La cajita en el local
```bash
# en la cajita (Ubuntu / Raspberry Pi OS 64-bit / JetPack)
scp -r edge/ usuario@cajita:~/centinela && ssh usuario@cajita
cd ~/centinela && sudo ./install.sh
sudo nano /opt/centinela/.env          # código de la cajita, token del bot, clave de Anthropic, contraseñas de cámaras
sudo nano /opt/centinela/config.yaml   # cámaras y zonas
sudo systemctl start centinela && journalctl -u centinela -f
```
- **Cámaras:** usa el *substream* RTSP (resolución baja, p. ej. canal `102` en Hikvision, `subtype=1` en Dahua). Sobra y gasta mucho menos.
- **Zonas:** `python -m centinela snapshot --camera cam1 -o foto.jpg` → súbela en Panel → **Zonas**, dibuja y copia el bloque al `config.yaml`.
- **Telegram:** crea un bot con @BotFather; el dueño le escribe `/start` y saca su id con @userinfobot. Prueba con `python -m centinela test-telegram`.
- **Probar sin cámaras:** pon como `source` la ruta a un vídeo y ejecuta `python -m centinela run -c config.yaml --debug-out debug.mp4` (dibuja esqueletos, zonas y avisos).
- Pruebas de las reglas: `cd edge && python -m pytest tests -q`.

### Hardware orientativo
| Cajita | Cámaras a 8 fps | Modelo |
|---|---|---|
| Mini PC Intel N100 (≈150 €) | 1–2 | `yolo11n-pose.pt` |
| Raspberry Pi 5 + AI HAT (≈180 €) | 2–3 | `yolo11n-pose` exportado a Hailo |
| Jetson Orin Nano (≈300 €) | 4–6 | `yolo11s-pose.pt` (más preciso) |

Si la cajita se queda sin internet, guarda los avisos y los sube cuando vuelve la conexión.

## Costes mensuales aproximados
- Vercel y Neon: plan gratuito al principio.
- IA: ≈0,2–0,5 céntimos por aviso revisado con Haiku (6 imágenes pequeñas). 10–20 avisos al día ≈ 1–3 € al mes por local.
- Telegram: gratis.

## Legal (España) — checklist antes de instalar en un cliente
No soy abogado: valida esto con un especialista en protección de datos antes del primer cliente real.
- [ ] **El local es el responsable del tratamiento; tú eres el encargado.** Firma un contrato de encargo (art. 28 RGPD) con cada cliente. Plantilla en la web de la AEPD.
- [ ] **Cartel de zona videovigilada** visible en la entrada, con quién es el responsable y dónde ejercer los derechos (modelo de la AEPD).
- [ ] **Registro de actividades** del local con este tratamiento y, muy probablemente, una **evaluación de impacto (EIPD)** por el análisis automatizado con IA. Puedes llevar un modelo hecho a cada cliente.
- [ ] **Trabajadores:** la empresa tiene que informarles de forma expresa (art. 89 LOPDGDD). No vendas ni configures el sistema para vigilar a la plantilla.
- [ ] **Sin reconocimiento facial ni "listas negras" con caras.** Este sistema no lo hace; no lo añadas.
- [ ] **Retención máxima 30 días** (ya está automatizado: la cajita y un cron diario de Vercel borran solos) salvo que haya que entregar un clip a la policía.
- [ ] Un aviso no es una prueba: el dueño decide; nada del sistema acusa a nadie.
- [ ] Clave de Anthropic: con cuenta API, los datos enviados no se usan para entrenar. Las imágenes van con caras difuminadas.

## Limitaciones conocidas del MVP
- Las reglas son heurísticas: hay que ajustar zonas y umbrales en cada local la primera semana, mirando falsas alarmas en el panel.
- "Salida sin caja" no cruza cámaras (si la caja y la puerta están en cámaras distintas, desactívala).
- Cámaras cenitales (en el techo, mirando hacia abajo) detectan peor la pose: mejor cámaras en ángulo.
- No sustituye a un sistema de alarma homologado ni a una CRA.
