# Centinela · sistema visual del panel

Mundo: señalética del Metro de Barcelona aplicada a una herramienta de trabajo. El mundo aporta tipo, color, densidad y un gesto propio; la navegación y los controles son los estándar.

## Color
| Token | Valor | Uso |
|---|---|---|
| `--shell` | #14202B | Cabecera, barra de estado del servicio, botón primario (panel de andén) |
| `--ground` / `--surface` | #F3F5F7 / #FFFFFF | Fondo frío y superficies |
| `--ink` / `--ink-2` / `--ink-3` | #121A22 / #44515E / #66727E | Texto |
| `--rhombus` | #D9251D | Marca (rombo), marcador "Ahora", pestaña activa |
| `--l1` | #D9251D | Tipo: ocultación (línea 1) |
| `--l4` | #F7B500 (texto #3B2A00) | Tipo: salida sin caja (línea 4) |
| `--l5` | #1F6FB8 | Tipo: merodeo (línea 5) |
| `--ok` / `--bad` | #1D8A4C / #C3261E | Estado del servicio, "Es un robo" |

## Tipo
Archivo Variable (eje de anchura, 85–92 % en títulos), autoalojada vía @fontsource. Escala fija en rem: 1.45 / 1.15 / 1 / 0.9 / 0.78. Números tabulares en todo el panel.

## Gesto propio
**La línea de hoy**: el día (8:00–22:00) como una línea de metro; cada aviso es una estación del color de su tipo. Rellena = robo confirmado; gris = falsa alarma; gris discontinua = descartada por la IA; pendiente = anillo que late suavemente y hora encima.

## Componentes
Roundel (círculo con número de línea + nombre corto del tipo), pill de estado, fila de aviso con miniatura 16:9, botones de 44 px de alto mínimo, radios de 6/10 px, una sola sombra suave. Movimiento: 150–250 ms, solo para estados; `prefers-reduced-motion` lo desactiva.

## Responsive
≤920 px: lista o detalle a pantalla completa (con "Volver a la lista"). ≤640 px: la navegación pasa a una barra inferior y la línea de hoy se desplaza en horizontal, mostrando primero los últimos avisos.
