# Manifiesto Ayni — Sistema de Diseño por Intención de K-Script

> *"La función se declara, la forma se hereda."*
>
> **Ayni (`🌱`) es el sistema de diseño por intención de K-Script (`@k-script/ayni` / K-Ayni).**  
> Escribís un bloque **Sintonía** (`Ui:`) dentro de tu archivo `.koko` y Ayni lo traduce en layout espacial, aire proporcional, vibraciones cromáticas y tokens reactivos.

### Familia Kokomari
- 🍃 **`.koko`**: Contenedores autónomos declarativos.
- 🌿 **K-Script**: El lenguaje y compilador 8D determinista.
- 🌱 **Ayni**: Sistema de diseño por intención y reciprocidad visual (`@k-script/ayni`).
- 💧 **Kori AI**: Núcleo de computación neuromórfica y simulación biótica.
- 😈 **Kokomari**: Motor evolutivo de enjambre y prueba de resiliencia del sistema.

---

## 1. Modelo Oficial de Dos Capas

Ayni mantiene un naming simple, claro y sin sobrecargas:

| Capa | Nombre oficial | Rol en el ecosistema | Dónde vive |
| :--- | :--- | :--- | :--- |
| **Sistema** | **Ayni** *(o **K-Ayni** en branding)* | El framework completo de diseño por intención y reciprocidad visual | Manifiesto, README, `@k-script/ayni`, identidad del producto |
| **Sintaxis** | **Sintonía** *(keyword técnico `Ui:`)* | El bloque declarativo dentro del `.koko` que expresa intención espacial, vibración y estilo | `Ui:General`, `🗺️[^] [^S] [<\|T] [□] [\|>] [v]`, `~Amatista`, `~aire:12`, `~alinear:centro` |

> **Nota técnica de compatibilidad:** En el parser y compilador (`korivm` y `KScriptV2`), la palabra clave de sintaxis se mantiene como `Ui:` por retrocompatibilidad y estabilidad binaria, mientras la especificación y la documentación denominan a estos bloques **bloques Sintonía** (sustantivo natural de `Sintonizar`, verbo `68` del diccionario canónico de K-Script, mapeado al núcleo `Calibrar`).

---

## 2. Principio Central: La Función se Declara, la Forma se Hereda

> **"En Ayni, cada componente declara su función. Su forma es libre. Su posición es libre. Su función no."**

Esta regla distingue a Ayni de CSS tradicional:
- En CSS, un botón es una etiqueta visual a la que luego se le pega comportamiento.
- En Ayni, un componente es una **intención funcional declarada** (por ejemplo, `Accion: play_pause` dentro de un reproductor) que viste una **piel visual** libre (`~Amatista`, un borde glass o incluso el dibujo hecho a mano en papel por un niño).
- Si movés el componente de un slot cardinal a otro, o si cambiás su forma y paleta, **su función permanece intacta**. La función se declara en el `.koko`; la forma se hereda del diseño.

---

## 3. Etimología Quechua e Inspiración Andina

El nombre del sistema y el del kernel nacen de raíces quechuas reales:

- **Ayni** *(reciprocidad sagrada)*: *"Hoy por ti, mañana por mí"*. En nuestro software representa el diálogo equilibrado entre todos los actores:
  - El **autor** da intención → **Ayni** devuelve geometría, contraste y estructura accesible.
  - Un **`.koko` maestro** da tokens (`REFERENCIA:`) → un **`.koko` hijo** los adopta de forma granular y puede revertir con `SNAPSHOT:` / `rollback`.
  - El **usuario** entrega una acción → la **interfaz** responde con feedback claro (`~hover:iluminar`, `~foco:activo`, `~activo:true`).
- **Kori** *(oro / luz vital)*: el corazón y pulso del kernel (`korivm`), encargado de ejecutar la `Rima` y resguardar sus invariantes constitucionales.

Como inspiración cultural de fondo, esta visión bebe también de nociones andinas como el encuentro armonioso de fuerzas complementarias (intención creativa humana y precisión determinista de máquina) y el cuidado afectuoso por el detalle bien hecho: interfaces legibles, aire justo (`-`, `--`, `---`) y cero ruido visual.

---

## 4. Vibraciones (`Vibes`) y Modificadores Críticos de Ayni

Ayni reemplaza listas interminables de píxeles por **Vibes** cohesivas y modificadores de intención:

| Vibe | Fondo | Primario | Acento | Texto | Radio | Blur | Tipografía |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `~Amatista` | `#1d1d1b` | `#af9aca` | `#e94e5a` | `#e3e0d2` | `8` | `12` | `Inter` |
| `~Cósmica` | `#0a0a0f` | `#b8b8d4` | `#ffffff` | `#e3e0d2` | `12` | `16` | `Inter` |
| `~Bosque` | `#1a2e1a` | `#7fa87f` | `#a8d5a8` | `#e3e0d2` | `4` | `8` | `IBM Plex Mono` |
| `~Fénix` | `#2e1a1a` | `#f59e0b` | `#e94e5a` | `#fef3c7` | `16` | `12` | `Playfair Display` |

Además de la **Rosa de los Vientos** (`[^] [^S] [<|] [<|T] [□] [|>] [v]`) y la **Escala de Aire** (`-`, `--`, `---`, `~aire:N`), los modificadores críticos incluyen:
- **Alineación:** `~alinear:centro | izquierda | derecha | space-between | space-around`
- **Escala tipográfica:** `~tipo:h1 | h2 | h3 | display | cuerpo | caption`
- **Grillas reales:** `~grid:[NxM]` (ej. `~grid:[3x3]`) o `~grid:auto-fit`
- **Estados:** `~hover:...`, `~foco:activo`, `~activo:true`

---

## 5. Relación con el Estado 8D y la Escala Solfeggio

En K-Script, el diseño convive con el estado semántico de 8 dimensiones dentro de la bola hiperbólica de Poincaré ($\|x_{0..3}\| < 0.999$) y el piso ético constitucional ($\eta = x[4] \ge 0.85$):

$$x = [c, \tau, \rho, \chi, \eta, \varepsilon, \omega, \upsilon]$$

- **`x[0..3]` (`Conceptual`, `Temporal`, `Espacial`, `Causal`):** orientan la densidad de contenido, la cadencia de transiciones, la escala espacial de los slots y la respuesta causal ante eventos.
- **`x[4]` (`Etica >= 0.85`):** impide patrones manipulativos u ocultamiento de estado; si cae por debajo del umbral, la evaluación falla de forma cerrada (*fail-closed*).
- **`x[5]` (`Energetica`):** modula la carga de renderizado junto a módulos `Lazy[true]` y `Sandbox[true]`.
- **`x[6]` (`Resonancia` — Solfeggio `174–963 Hz`):** sincroniza el ritmo armónico declarado en `FRECUENCIAS:` y `ARMONICOS:` (por ejemplo `528 Hz`) con las pulsaciones visuales y las Vibes de Ayni.
- **`x[7]` (`Incertidumbre`):** regula la variación orgánica sin comprometer la legibilidad.

---

## 6. Ejemplos de Bloques Sintonía (`Ui:`) en `.koko`

### Ejemplo 1: Panel con Vibe `~Amatista`, Rosa de los Vientos y grilla `3x3`

```koko
RIMA: EstudioAyni_HolaMundo
VERSION: "3.0.0";
AUTOR: "Mariano_Leguiza";

INVARIANT: Etica >= 0.85;
FRECUENCIAS: 0.174 | 0.432 | 0.528 | 0.963;
RESONANCIA: Vector[0.40, 0.15, 0.50, 0.20, 0.96, 0.25, 0.528, 0.06];

// Bloque Sintonía General con Vibe ~Amatista y mapa completo
Ui:General
🗺️[^] [^S] [<|T] [□] [|>] [v] ~Amatista ~aire:12 ~curva:8

// Cabecera con aire proporcional y alineación centrada
Ui:Header
[^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes- ~alinear:centro ~tipo:h2

// Galería con grilla declarativa y estados activos
Ui:Galeria
[□]: Tarjeta_1 | Tarjeta_2 | Tarjeta_3 ~grid:[3x3] ~alinear:space-between ~foco:activo ~activo:true

// Mutación responsiva: el dock Oeste Total baja al Sur en pantalla móvil
Ui:Responsivo
[<|T] > móvil > [v] ~aire:8
```

### Ejemplo 2: Design System Maestro enlazado con Reciprocidad (`REFERENCIA:`)

```koko
RIMA: AppConAyni
MANIFIESTO: Tipo["app"] | Descripcion["App hija conectada al maestro Ayni"] | Formato["koko-app"];
INVARIANT: Etica >= 0.85;

REFERENCIA: Archivo["ayni_master_brand.koko"] | Importar["Paleta", "Boton_Pastilla", "Fondo_Glass"];

Ui:Cabecera
[^]: ---Inicio--Mi Proyecto--Publicar--- ~Bosque ~alinear:space-between
```

---

## 7. Posicionamiento y Principio de Honestidad

> **"Ayni no compite con CSS. Compite con 'abrir una app web que tarda 4 segundos en cargar y pesa 30MB'. Ahí gana por goleada. Donde pierde, pierde honestamente."**

Por eso los archivos `.koko` declaran en Capa 0 su presupuesto de ejecución mediante `RECURSOS:` (`Memoria_Max`, `GPU_Max`, `CPU_Max`): si el dispositivo no puede garantizarlo (por ejemplo, un nodo embebido con `512KB` frente a un `.koko` de `128MB`), el runtime rechaza la carga de forma honesta y determinista antes de desperdiciar memoria o batería.

---

*Ayni: la función se declara, la forma se hereda.*
