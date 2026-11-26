# Centinela — avisos de hurto para tiendas pequeñas (MVP)

Una cajita en el local mira las cámaras que ya tiene la tienda, detecta **comportamientos** sospechosos y manda al dueño un vídeo corto por Telegram. Él decide en el panel si fue un robo o una falsa alarma.

```
Cámaras IP (RTSP) ──► CAJITA (edge/)                          ──► Telegram del dueño
                      pose + seguimiento → reglas → clip
                      caras difuminadas → revisión IA (opcional)
                                │
                                ▼
                      SERVIDOR (server/, Railway) ──► Supabase (BD + clips) ◄── PANEL (panel/, Vercel)
```

| Carpeta | Qué es | Dónde corre |
|---|---|---|
| `edge/` | Agente Python (YOLO pose + ByteTrack + reglas) | Mini PC / Raspberry Pi 5 / Jetson en el local |
| `server/` | API Express: recibe avisos y latidos, admin, borrado a 30 días | Railway |
| `supabase/` | Esquema SQL con RLS + bucket privado `clips` | Supabase |
| `panel/` | React/Vite: avisos, cajitas, editor de zonas, locales | Vercel |

## Qué detecta

| Aviso | Regla |
|---|---|
| **Posible ocultación** | La mano está en la estantería ≥0,25 s con el brazo estirado y después va a bolsillo/cintura/interior de la chaqueta con el **codo doblado** ≥0,8 s. Un brazo que simplemente cuelga no cuenta. |
| **Salida sin pasar por caja** | Ha estado en estanterías ≥4 s y entra en la zona de salida sin haber pisado la zona de caja (las dos zonas tienen que estar en la misma cámara). |
| **Merodeo** | Más de 90 s en una zona marcada como sensible (licores, perfumes…). |

No se identifica a nadie: no hay reconocimiento facial, solo puntos del esqueleto y un número temporal por persona que desaparece al salir de cámara. Las caras se difuminan antes de guardar o enviar nada.

**Revisión con IA (recomendada):** antes de avisar, Claude mira 6 fotogramas del clip (con caras difuminadas). Si está razonablemente seguro de que no es sospechoso, el aviso no llega a Telegram y queda en el panel como "Descartada por la IA". En la prueba con un vídeo real de un pasillo, las reglas solas dieron 1 falsa alarma en 65 s con mucha gente cogiendo productos; ese es justo el caso que filtra la IA.

## Puesta en marcha (≈1 h la primera vez)

### 1. Supabase
1. Crea un proyecto y ejecuta `supabase/migrations/20261126000000_init.sql` en el SQL editor.
2. Crea tu usuario (Authentication → Users → Add user) y hazte admin:
   ```sql
   insert into app_admins (user_id) select id from auth.users where email = 'tu@email.com';
   ```
3. Authentication → URL configuration: pon la URL del panel en *Site URL* (para invitaciones y enlaces mágicos).

### 2. Servidor (Railway)
Despliega `server/` con las variables de `server/.env.example` (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PANEL_URL`). Comprueba `https://…/api/health`.

### 3. Panel (Vercel)
Despliega `panel/` (framework Vite) con `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_API_URL`. Sin esas variables, o abriendo `?demo`, arranca en **modo demostración** con datos sintéticos (útil para enseñarlo a clientes).

### 4. Alta de un cliente
Panel → **Locales** → *Crear local* → *Invitar dueño* (le llega un email) → *+ Cajita* (copia el código, solo se muestra una vez).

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
- Supabase y Vercel: plan gratuito al principio; Railway ≈5 $.
- IA: ≈0,2–0,5 céntimos por aviso revisado con Haiku (6 imágenes pequeñas). 10–20 avisos al día ≈ 1–3 € al mes por local.
- Telegram: gratis.

## Legal (España) — checklist antes de instalar en un cliente
No soy abogado: valida esto con un especialista en protección de datos antes del primer cliente real.
- [ ] **El local es el responsable del tratamiento; tú eres el encargado.** Firma un contrato de encargo (art. 28 RGPD) con cada cliente. Plantilla en la web de la AEPD.
- [ ] **Cartel de zona videovigilada** visible en la entrada, con quién es el responsable y dónde ejercer los derechos (modelo de la AEPD).
- [ ] **Registro de actividades** del local con este tratamiento y, muy probablemente, una **evaluación de impacto (EIPD)** por el análisis automatizado con IA. Puedes llevar un modelo hecho a cada cliente.
- [ ] **Trabajadores:** la empresa tiene que informarles de forma expresa (art. 89 LOPDGDD). No vendas ni configures el sistema para vigilar a la plantilla.
- [ ] **Sin reconocimiento facial ni "listas negras" con caras.** Este sistema no lo hace; no lo añadas.
- [ ] **Retención máxima 30 días** (ya está automatizado: cajita y servidor borran solos) salvo que haya que entregar un clip a la policía.
- [ ] Un aviso no es una prueba: el dueño decide; nada del sistema acusa a nadie.
- [ ] Clave de Anthropic: con cuenta API, los datos enviados no se usan para entrenar. Las imágenes van con caras difuminadas.

## Limitaciones conocidas del MVP
- Las reglas son heurísticas: hay que ajustar zonas y umbrales en cada local la primera semana, mirando falsas alarmas en el panel.
- "Salida sin caja" no cruza cámaras (si la caja y la puerta están en cámaras distintas, desactívala).
- Cámaras cenitales (en el techo, mirando hacia abajo) detectan peor la pose: mejor cámaras en ángulo.
- No sustituye a un sistema de alarma homologado ni a una CRA.
