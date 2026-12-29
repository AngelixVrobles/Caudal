<picture><source media="(max-width: 999px)" srcset=".github/readme/portada-movil.svg"><img src=".github/readme/portada.svg" width="100%" alt="Caudal. Mi app de finanzas personales. Contesta una pregunta: cuánto puedo gastar hoy y todavía llegar a fin de mes. Hecho con React, TypeScript, Tailwind y Claude API. En la imagen, se anota «2000 gasolina y 150 café ayer» en el teléfono y, al guardar, lo disponible para hoy baja de RD$1,179 a RD$1,077 también en la computadora."></picture>

El banco dice cuánto hay en la cuenta, pero no cuánto de eso ya tiene dueño: la luz del martes, la tarjeta del dieciocho, lo que uno quería ahorrar. Caudal hace esa resta y la deja en un solo número.

Habla español y piensa en pesos dominicanos. Se instala en el teléfono y en la computadora, y después abre sin internet. [Puedes probarla ahora con datos de ejemplo](https://angelixvrobles-caudal.vercel.app), sin cuenta ni correo.

## Cuánto puedes gastar hoy

### Dos cuentas, y vale la menor

Una sale del plan: lo que queda del límite del mes, entre los días que faltan. La otra sale del dinero que hay: lo que tienes, menos los pagos que vienen, entre los días que faltan para cobrar.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-cuenta-movil.svg"><img src=".github/readme/escena-cuenta.svg" width="100%" alt="Dos cuentas. Lo que planeaste: 42,000 pesos de límite, menos 14,087 gastados antes de hoy, entre 21 días, da RD$1,329 al día. Lo que hay en tus cuentas: 67,991, menos 4,180 de pagos y 5,000 de colchón, entre 4 días, da RD$14,703 al día. Se toma la menor, se restan los 150 de hoy y quedan RD$1,179."></picture>

### La misma laptop, de tres formas

«¿Me alcanza?» prueba una compra antes de hacerla. Mira cómo quedaría el saldo en los próximos 30 días y le pone precio a los intereses.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-alcanza-movil.svg"><img src=".github/readme/escena-alcanza.svg" width="100%" alt="La respuesta de la app a una compra de RD$65,000, de tres formas. De contado: mejor no por ahora, el saldo quedaría en negativo. En 12 cuotas sin intereses de RD$5,416.67: sí te alcanza. A crédito, 12 pagos de RD$7,333.66: sí te alcanza, pero el costo total sube a RD$88,003.92, con RD$23,003.92 de intereses."></picture>

## Anotar sin llenar formularios

### Escribes como hablas

Caudal entiende montos, fechas, comercios y cuentas. Lo resuelve en tu propio dispositivo, sin mandar la frase a ninguna parte.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-frases-movil.svg"><img src=".github/readme/escena-frases.svg" width="100%" alt="Lo que se escribe y lo que queda anotado. «350 colmado ayer con efectivo»: Colmado, ayer, súper, efectivo, menos RD$350. «45k nómina»: Nómina, salario, Cuenta Popular, más RD$45,000. «800 uber hace 2 días»: Uber, 9 de diciembre, transporte, menos RD$800. «5000 de débito a ahorro»: transferencia de Cuenta Popular a Ahorro BHD por RD$5,000."></picture>

También puedes dictar, fotografiar una factura o pegar el texto que manda el banco. Para esas dos últimas usa Claude, con tu propia clave.

## Lo que el estado de cuenta no dice

### El negocio aparte, y quién te debe

Lo que vende y gasta un negocio propio se lleva aparte, así que comprar harina no baja lo que puedes gastar hoy. Los clientes que pagan una mensualidad tienen su pantalla: el cobro aparece solo cada mes y se ve quién falta. Y para cobrar, el mensaje ya está escrito.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-negocio-movil.svg"><img src=".github/readme/escena-negocio.svg" width="100%" alt="La tarjeta de un negocio de repostería, con su ganancia del mes, RD$8,093, lo que está por cobrar y una gráfica de ingresos y gastos de seis meses. Al lado, el recordatorio para un préstamo: «Hola, Luis. Te escribo para recordarte lo pendiente», con el monto y la fecha, listo para enviar."></picture>

### Los cobros que se repiten

Caudal compara tus movimientos y encuentra lo que se cobra todos los meses. Avisa si una suscripción sube de precio o si una prueba gratis está por terminar.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-repetidos-movil.svg"><img src=".github/readme/escena-repetidos.svg" width="100%" alt="Dos avisos: Spotify subió 9 por ciento, RD$360 más al año, y la prueba de Max termina el lunes, después cobrarán RD$380. Debajo, los movimientos que se repiten cada mes y la persona no había registrado como fijos, con un botón para agregarlos."></picture>

### De dónde viene y a dónde va

Seis meses en una sola gráfica, desde cada ingreso hasta cada categoría. Cada gráfica de Reportes se puede leer también como tabla.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-flujo-movil.svg"><img src=".github/readme/escena-flujo.svg" width="100%" alt="Gráfica «De dónde viene y a dónde va»: el salario, la repostería y los rendimientos se reparten entre necesidades, deseos, negocios y lo que sobra, y de ahí a cada categoría, desde vivienda y súper hasta seguros."></picture>

## La copia que el servidor no puede leer

Los dispositivos se sincronizan con un código que solo tú tienes. Los datos salen de ellos ya cifrados: delante, lo que ves tú; detrás, lo que guarda el servidor.

<picture><source media="(max-width: 999px)" srcset=".github/readme/escena-copia-movil.svg"><img src=".github/readme/escena-copia.svg" width="100%" alt="En primer plano, un teléfono con los movimientos de diciembre: Café de la esquina, Uber, Shell, La Sirena. Detrás, llenando la imagen, esos mismos datos como los guarda el servidor: líneas de letras y números sin sentido."></picture>

## Decisiones técnicas

<details>
<summary><b>Gana la cuenta más baja</b></summary>
<br>

Un plan optimista no sirve si el dinero no está en la cuenta, y tener dinero en la cuenta no quiere decir que sobre. Por eso el número del día es el menor de los dos.

El coste es que puede bajar sin que hayas gastado nada: basta con registrar un pago que vence antes de cobrar.
</details>

<details>
<summary><b>Las frases las entienden reglas, no una IA</b></summary>
<br>

Anotar un café no puede depender de internet ni de una clave. Un [analizador propio](src/engine/parse.ts) reconoce montos, fechas, cuentas, 112 comercios y lo que ya anotaste antes.

El coste es que esa lista se mantiene a mano, y una frase rara puede quedar sin categoría.
</details>

<details>
<summary><b>El servidor guarda lo que no entiende</b></summary>
<br>

Del código salen una clave de cifrado AES-256, que nunca sale del dispositivo, y un permiso de acceso, que es lo único que recibe el servidor. Hasta los nombres de los documentos llegan convertidos en huellas.

El coste es que sin el código nadie puede recuperar esa copia, tampoco yo.
</details>

<details>
<summary><b>Dos dispositivos pueden cambiar a la vez</b></summary>
<br>

Cada documento lleva un número de versión. Si otro dispositivo se adelantó, el servidor devuelve su copia, se junta con lo que aún no se había enviado y se intenta de nuevo.

El coste es que, si los dos cambiaron el mismo dato, queda el último que llega.
</details>

<details>
<summary><b>La IA va con la clave de cada quien</b></summary>
<br>

El asistente, la foto de la factura y el texto del banco llaman a Claude directo desde el navegador. La clave se queda en ese dispositivo: no se sincroniza ni entra en los respaldos.

El coste es que cada persona tiene que crear la suya, y pagar su uso aparte.
</details>

## Calidad y límites

- Las catorce pantallas pasan axe, con las reglas WCAG 2.1 A y AA, en claro y en oscuro.
- Probé la sincronización con dos navegadores anotando sin conexión. Al volver la red, los dos tenían todo y en el servidor no había una palabra legible.
- No se conecta con los bancos: los movimientos se anotan o se importan en CSV.
- El dictado se queda en el dispositivo solo en Chrome para computadora. En los demás navegadores, la app pregunta antes de usar el del navegador.
- El PIN esconde la pantalla, pero no cifra lo guardado en ese dispositivo.
- Todavía no tiene pruebas automáticas, solo la revisión de tipos.

## Tu propia copia

La dirección de arriba es la mía. Para usarla de verdad conviene publicar la tuya, que es gratis y tarda unos minutos.

<details>
<summary><b>Publicarla en Vercel</b></summary>
<br>

1. Entra a [vercel.com](https://vercel.com) con tu cuenta de GitHub, elige **Add New → Project** e importa este repositorio. La configuración ya está en `vercel.json`.
2. Para sincronizar dispositivos, abre **Storage** en el proyecto, crea una base de datos **Upstash for Redis** y conéctala. Después, en **Deployments**, vuelve a publicar la última versión.
3. Abre la dirección en el teléfono y en la computadora, e instálala desde el navegador.
4. En **Ajustes → Sincronizar dispositivos**, actívala en uno y escribe el código en el otro. Guárdalo bien.
</details>

<details>
<summary><b>Activar la IA</b></summary>
<br>

1. Crea una clave en la [consola de Anthropic](https://platform.claude.com/) y ponle un límite de gasto mensual.
2. Pégala en **Ajustes → Inteligencia artificial**, en cada dispositivo.
</details>

<details>
<summary><b>Correrla en tu computadora</b></summary>
<br>

```bash
npm ci
npm run dev:web      # la versión web, en http://localhost:5173
npm run build:web    # la compila en dist-web
npm run build        # compila la versión para Claude en dist
npm run typecheck
```
</details>

## Mi parte y el código

Es un proyecto propio, de la idea al servidor. Las gráficas están dibujadas en SVG, sin librerías. Para leer el código, empieza por [el cálculo del día](src/engine/finance.ts), sigue con [el motor de sincronización](src/data/syncEngine.ts) y termina en [su servidor](api/sync.js), que cabe en 249 líneas.

[Angelix Vásquez R.](https://github.com/AngelixVrobles), desarrollador full-stack en República Dominicana.
