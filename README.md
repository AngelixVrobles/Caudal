# Caudal

Tus finanzas, claras y privadas. Una app web en español, pensada para República Dominicana, que se instala en el teléfono y la computadora.

## Publicarla con una dirección fija (gratis)

1. Entra a [vercel.com](https://vercel.com) y crea una cuenta con tu cuenta de GitHub (plan Hobby, gratis).
2. **Add New → Project**, importa este repositorio y pulsa **Deploy**. La configuración ya está en `vercel.json`.
3. Para sincronizar dispositivos: en el proyecto, abre **Storage**, crea una base de datos **Upstash for Redis** (plan gratis) y conéctala al proyecto. Luego vuelve a publicar: **Deployments**, menú de la última publicación, **Redeploy**.
4. Abre la dirección `…vercel.app` en el teléfono y en la computadora, e instálala desde el navegador.

Cada vez que subas un cambio a `main`, Vercel publica la versión nueva sola.

## Inteligencia artificial

El Asistente, la foto de la factura y el texto del banco usan Claude con **tu propia clave de API de Anthropic**:

1. Crea la clave en la [consola de Anthropic](https://platform.claude.com/) y ponle un límite de gasto mensual.
2. Pégala en **Ajustes → Inteligencia artificial**, en cada dispositivo.

La clave se guarda solo en ese navegador: no se sincroniza ni va en los respaldos. El uso se cobra a tu cuenta de Anthropic, aparte de tu plan de Claude.

## Sincronizar el teléfono y la computadora

En **Ajustes → Sincronizar dispositivos**, actívala en un dispositivo y escribe el código en el otro. Los datos se cifran en el dispositivo con una clave que sale de ese código. El servidor solo guarda datos cifrados que no puede leer. Guarda bien el código: sin él nadie puede recuperar la copia.

## Dictado privado

En Chrome para computadora, la voz se convierte en texto dentro del dispositivo, después de una descarga única del español. En los demás navegadores, Caudal pregunta antes de usar el dictado en línea del navegador (Google, Apple o Microsoft). Esa elección se cambia en **Ajustes → Dictado**.

## Desarrollo

```bash
npm ci
npm run dev:web      # la versión web, en http://localhost:5173
npm run build:web    # compila la versión web en dist-web
npm run build        # compila la versión para Claude en dist
npm run typecheck
```
